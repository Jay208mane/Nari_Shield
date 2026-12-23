const crypto = require('node:crypto');
const User = require('../models/User');
const { generateToken } = require('../utils/generateToken');

const EMAIL_RE = /^\S+@\S+\.\S+$/;
const RESET_TOKEN_RE = /^[A-Za-z0-9_-]{32,128}$/;
const RESET_TOKEN_TTL_MS = 15 * 60 * 1000;

function sha256Hex(value) {
  return crypto.createHash('sha256').update(value).digest('hex');
}

function escapeHtml(raw) {
  return String(raw)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function sanitizeUser(user, hasPasswordOverride) {
  return {
    id: user._id,
    name: user.name,
    email: user.email,
    phone: user.phone || '',
    role: user.role,
    isVerified: user.isVerified,
    authProvider: user.authProvider || 'local',
    hasPassword: hasPasswordOverride !== undefined ? hasPasswordOverride : Boolean(user.password),
    googleLinked: Boolean(user.googleId),
    createdAt: user.createdAt,
    updatedAt: user.updatedAt,
  };
}

function resolveAppOrigin(req) {
  const configured = (process.env.APP_URL || '').trim();
  if (configured) {
    try {
      const parsed = new URL(configured);
      if (parsed.protocol === 'https:' || parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1') {
        return parsed.origin;
      }
    } catch {
      // Fall through to validated host header
    }
  }
  const rawHost = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim();
  const safeHost = /^[a-zA-Z0-9.-]+(?::[0-9]{1,5})?$/.test(rawHost) ? rawHost : 'localhost:5000';
  const isLocal = /^(localhost|127\.0\.0\.1)(:\d+)?$/i.test(safeHost);
  return `${isLocal ? 'http' : 'https'}://${safeHost}`;
}

async function verifyGoogleOrFirebaseToken(idToken) {
  // 1) Try Firebase Admin verification if FIREBASE_PROJECT_ID is configured
  const firebaseProjectId = (process.env.FIREBASE_PROJECT_ID || '').trim();
  if (firebaseProjectId) {
    try {
      const { initializeApp, getApps, getApp } = require('firebase-admin/app');
      const { getAuth } = require('firebase-admin/auth');
      const adminApp = getApps().length ? getApp() : initializeApp({ projectId: firebaseProjectId });
      const decoded = await getAuth(adminApp).verifyIdToken(idToken);
      return {
        uid: decoded.uid,
        email: typeof decoded.email === 'string' ? decoded.email.trim().toLowerCase() : '',
        emailVerified: decoded.email_verified === true,
        name: typeof decoded.name === 'string' ? decoded.name.trim() : '',
      };
    } catch {
      // Fall through only if GOOGLE_CLIENT_ID is also configured
    }
  }

  // 2) Standard Google Sign-In ID token verification via Google tokeninfo endpoint
  const googleClientId = (process.env.GOOGLE_CLIENT_ID || '').trim();
  if (!googleClientId) {
    throw new Error('GOOGLE_AUTH_NOT_CONFIGURED');
  }

  const res = await fetch(`https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(idToken)}`);
  if (!res.ok) {
    throw new Error('INVALID_GOOGLE_TOKEN');
  }
  const payload = await res.json();
  if (payload.aud !== googleClientId) {
    throw new Error('INVALID_GOOGLE_TOKEN');
  }
  return {
    uid: String(payload.sub || ''),
    email: typeof payload.email === 'string' ? payload.email.trim().toLowerCase() : '',
    emailVerified: payload.email_verified === 'true' || payload.email_verified === true,
    name: typeof payload.name === 'string' ? payload.name.trim() : '',
  };
}

async function sendPasswordResetEmail(toEmail, userName, resetUrl) {
  const apiKey = (process.env.RESEND_API_KEY || '').trim();
  const from = (process.env.EMAIL_FROM || '').trim();
  if (!apiKey || !from) return false;

  const safeName = escapeHtml(userName || 'there');
  const safeUrl = escapeHtml(resetUrl);
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      from,
      to: [toEmail],
      subject: 'Reset your NariShield password',
      text: `Hello ${userName || 'there'},\n\nReset your password within 15 minutes:\n${resetUrl}\n\nIf you did not request this, ignore this email.`,
      html: `<div style="font-family:system-ui,sans-serif;max-width:480px;margin:0 auto;padding:24px;color:#1F181D;"><h2 style="color:#8B1A4A;">Reset your NariShield password</h2><p>Hello ${safeName},</p><p>Click below within 15 minutes to choose a new password:</p><p><a href="${safeUrl}" style="display:inline-block;background:#8B1A4A;color:#fff;padding:12px 20px;border-radius:10px;text-decoration:none;font-weight:600;">Reset Password</a></p></div>`,
    }),
  });
  return res.ok;
}

// ── Register ─────────────────────────────────────────────────────────────────
// POST /api/auth/register
const register = async (req, res) => {
  try {
    const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const phone = typeof req.body?.phone === 'string' ? req.body.phone.trim() : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';

    if (!name || !email || !phone || !password) {
      return res.status(400).json({
        success: false,
        message: 'Please provide name, email, phone, and password.',
      });
    }

    const existingUser = await User.findOne({
      $or: [{ email }, { phone }],
    });

    if (existingUser) {
      const field = existingUser.email === email ? 'email' : 'phone';
      return res.status(409).json({
        success: false,
        message: `An account with this ${field} already exists.`,
      });
    }

    const user = await User.create({ name, email, phone, password, authProvider: 'local' });
    const token = generateToken(user._id);

    res.status(201).json({
      success: true,
      message: 'Account created successfully.',
      token,
      user: sanitizeUser(user, true),
    });
  } catch (error) {
    if (error.name === 'ValidationError') {
      const messages = Object.values(error.errors).map((e) => e.message);
      return res.status(400).json({ success: false, message: messages.join(', ') });
    }
    if (error.code === 11000) {
      const field = Object.keys(error.keyPattern)[0];
      return res.status(409).json({
        success: false,
        message: `An account with this ${field} already exists.`,
      });
    }
    console.error('Register error:', error.message);
    res.status(500).json({ success: false, message: 'Server error during registration.' });
  }
};

// ── Login ────────────────────────────────────────────────────────────────────
// POST /api/auth/login
const login = async (req, res) => {
  try {
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';

    if (!email || !password) {
      return res.status(400).json({
        success: false,
        message: 'Please provide email and password.',
      });
    }

    const user = await User.findOne({ email }).select('+password +googleId');
    if (!user) {
      return res.status(401).json({
        success: false,
        message: 'Invalid email or password.',
      });
    }

    if (!user.password) {
      return res.status(401).json({
        success: false,
        message: 'This account uses Google Sign-In. Continue with Google or use Forgot password to add a password.',
      });
    }

    const isMatch = await user.comparePassword(password);
    if (!isMatch) {
      return res.status(401).json({
        success: false,
        message: 'Invalid email or password.',
      });
    }

    const token = generateToken(user._id);
    res.status(200).json({
      success: true,
      message: 'Login successful.',
      token,
      user: sanitizeUser(user, true),
    });
  } catch (error) {
    console.error('Login error:', error.message);
    if (
      error.name === 'MongooseError' ||
      error.name === 'MongooseServerSelectionError' ||
      error.name === 'MongoNetworkError' ||
      error.name === 'MongoNotConnectedError'
    ) {
      return res.status(503).json({
        success: false,
        message: 'Database is temporarily unavailable. Please try again shortly.',
      });
    }
    res.status(500).json({ success: false, message: 'Server error during login.' });
  }
};

// ── Google Sign-In / Sign-Up ─────────────────────────────────────────────────
// POST /api/auth/google
const googleAuth = async (req, res) => {
  try {
    const idToken = typeof req.body?.idToken === 'string' ? req.body.idToken.trim() : '';
    if (!idToken || idToken.length > 8192) {
      return res.status(400).json({ success: false, message: 'Valid Google sign-in token is required.' });
    }

    let profile;
    try {
      profile = await verifyGoogleOrFirebaseToken(idToken);
    } catch (err) {
      if (err.message === 'GOOGLE_AUTH_NOT_CONFIGURED') {
        return res.status(503).json({
          success: false,
          message: 'Set FIREBASE_PROJECT_ID or GOOGLE_CLIENT_ID on the server to enable Google Sign-In.',
        });
      }
      return res.status(401).json({ success: false, message: 'Google sign-in could not be verified.' });
    }

    if (!profile.uid || !profile.email || !EMAIL_RE.test(profile.email) || !profile.emailVerified) {
      return res.status(401).json({
        success: false,
        message: 'Your Google account must have a verified email address.',
      });
    }

    let user = await User.findOne({ $or: [{ googleId: profile.uid }, { email: profile.email }] }).select(
      '+password +googleId'
    );
    let isNewUser = false;

    if (user) {
      user.googleId = profile.uid;
      user.isVerified = true;
      await user.save();
    } else {
      isNewUser = true;
      const fallbackName = profile.email.split('@')[0].replace(/[._-]+/g, ' ');
      const safeName = (profile.name.length >= 2 ? profile.name : fallbackName).slice(0, 50).padEnd(2, 'U');
      user = await User.create({
        name: safeName,
        email: profile.email,
        authProvider: 'google',
        googleId: profile.uid,
        isVerified: true,
      });
    }

    const token = generateToken(user._id);
    return res.status(isNewUser ? 201 : 200).json({
      success: true,
      isNewUser,
      message: isNewUser ? 'Account created with Google.' : 'Signed in with Google.',
      token,
      user: sanitizeUser(user, Boolean(user.password)),
    });
  } catch (error) {
    console.error('Google auth error:', error.message);
    return res.status(500).json({ success: false, message: 'Server error during Google sign in.' });
  }
};

// ── Forgot Password ──────────────────────────────────────────────────────────
// POST /api/auth/forgot-password
const forgotPassword = async (req, res) => {
  try {
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    if (!EMAIL_RE.test(email)) {
      return res.status(400).json({ success: false, message: 'Please provide a valid email address.' });
    }

    const emailConfigured = Boolean(process.env.RESEND_API_KEY && process.env.EMAIL_FROM);
    if (!emailConfigured) {
      return res.status(200).json({
        success: true,
        emailConfigured: false,
        message: 'Set RESEND_API_KEY and EMAIL_FROM on the server to send password reset emails.',
      });
    }

    const user = await User.findOne({ email }).select('+resetPasswordTokenHash +resetPasswordExpiresAt');
    if (user) {
      const rawToken = crypto.randomBytes(32).toString('base64url');
      user.resetPasswordTokenHash = sha256Hex(rawToken);
      user.resetPasswordExpiresAt = new Date(Date.now() + RESET_TOKEN_TTL_MS);
      await user.save();

      const resetUrl = `${resolveAppOrigin(req)}/?resetToken=${encodeURIComponent(rawToken)}`;
      await sendPasswordResetEmail(user.email, user.name, resetUrl);
    }

    return res.status(200).json({
      success: true,
      emailConfigured: true,
      message: 'If an account matches that email, a password reset link has been sent.',
    });
  } catch (error) {
    console.error('Forgot password error:', error.message);
    return res.status(500).json({ success: false, message: 'Could not process password reset request.' });
  }
};

// ── Verify Reset Token ───────────────────────────────────────────────────────
// GET /api/auth/reset-password/verify?token=...
const verifyResetToken = async (req, res) => {
  try {
    const token = typeof req.query?.token === 'string' ? req.query.token.trim() : '';
    if (!RESET_TOKEN_RE.test(token)) {
      return res.status(200).json({ success: false, valid: false, message: 'Invalid or expired reset link.' });
    }

    const tokenHash = sha256Hex(token);
    const user = await User.findOne({
      resetPasswordTokenHash: tokenHash,
      resetPasswordExpiresAt: { $gt: new Date() },
    }).select('_id');

    if (!user) {
      return res.status(200).json({
        success: false,
        valid: false,
        message: 'This reset link is invalid or has expired.',
      });
    }
    return res.status(200).json({ success: true, valid: true });
  } catch (error) {
    console.error('Verify reset token error:', error.message);
    return res.status(500).json({ success: false, valid: false, message: 'Server error.' });
  }
};

// ── Reset Password ───────────────────────────────────────────────────────────
// POST /api/auth/reset-password
const resetPassword = async (req, res) => {
  try {
    const token = typeof req.body?.token === 'string' ? req.body.token.trim() : '';
    const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';

    if (!RESET_TOKEN_RE.test(token)) {
      return res.status(400).json({ success: false, message: 'This reset link is invalid or has expired.' });
    }
    if (newPassword.length < 6 || newPassword.length > 128) {
      return res.status(400).json({ success: false, message: 'Password must be between 6 and 128 characters.' });
    }

    const tokenHash = sha256Hex(token);
    const user = await User.findOne({
      resetPasswordTokenHash: tokenHash,
      resetPasswordExpiresAt: { $gt: new Date() },
    }).select('+password +resetPasswordTokenHash +resetPasswordExpiresAt');

    if (!user) {
      return res.status(400).json({
        success: false,
        message: 'This reset link is invalid or has expired. Please request a new one.',
      });
    }

    user.password = newPassword;
    user.resetPasswordTokenHash = null;
    user.resetPasswordExpiresAt = null;
    await user.save();

    return res.status(200).json({
      success: true,
      message: 'Your password has been reset. You can now sign in.',
    });
  } catch (error) {
    console.error('Reset password error:', error.message);
    return res.status(500).json({ success: false, message: 'Failed to reset password.' });
  }
};

// ── Get Current User ─────────────────────────────────────────────────────────
// GET /api/auth/me  (protected — requires valid JWT)
const getMe = async (req, res) => {
  try {
    const fullUser = await User.findById(req.user._id).select('+password +googleId');
    res.status(200).json({
      success: true,
      user: sanitizeUser(fullUser || req.user, Boolean(fullUser?.password)),
    });
  } catch (error) {
    console.error('GetMe error:', error.message);
    res.status(500).json({ success: false, message: 'Server error.' });
  }
};

module.exports = {
  register,
  login,
  googleAuth,
  forgotPassword,
  verifyResetToken,
  resetPassword,
  getMe,
};
