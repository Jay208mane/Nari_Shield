const express = require('express');
const router = express.Router();

const { register, login, getMe } = require('../controllers/authController');
const { protect } = require('../middleware/authMiddleware');

// Public routes — no token required
router.post('/register', register);
router.post('/login', login);

// Protected route — valid JWT required in Authorization header
router.get('/me', protect, getMe);

module.exports = router;
