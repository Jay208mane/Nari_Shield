const express = require('express');
const router = express.Router();

const {
  register,
  login,
  googleAuth,
  forgotPassword,
  verifyResetToken,
  resetPassword,
  getMe,
} = require('../controllers/authController');
const { protect } = require('../middleware/authMiddleware');

// Public routes — no token required
router.post('/register', register);
router.post('/login', login);
router.post('/google', googleAuth);
router.post('/forgot-password', forgotPassword);
router.get('/reset-password/verify', verifyResetToken);
router.post('/reset-password', resetPassword);

// Protected route — valid JWT required in Authorization header
router.get('/me', protect, getMe);

module.exports = router;
