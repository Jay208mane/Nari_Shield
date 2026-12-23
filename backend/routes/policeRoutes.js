const express = require('express');
const router = express.Router();
const { getNearbyPolice, VERIFIED_INDIAN_HELPLINES } = require('../controllers/policeController');
const { protect } = require('../middleware/authMiddleware');

// GET /api/police/helplines — returns verified official emergency helplines
router.get('/helplines', (req, res) => {
  res.status(200).json({
    success: true,
    helplines: VERIFIED_INDIAN_HELPLINES,
  });
});

// GET /api/police/nearby?lat=X&lng=Y&radius=Z — nearby police station discovery
router.get('/nearby', protect, getNearbyPolice);

module.exports = router;
