/**
 * Middleware: restrict route to users with role === 'admin'.
 * Must be used AFTER the protect middleware (which sets req.user).
 */
const adminOnly = (req, res, next) => {
  if (req.user && req.user.role === 'admin') {
    return next();
  }
  return res.status(403).json({
    success: false,
    message: 'Forbidden. Admin access required.',
  });
};

module.exports = { adminOnly };
