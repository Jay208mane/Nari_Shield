const express = require('express');
const router = express.Router();
const { getNearbyPolice } = require('../controllers/policeController');
const { protect } = require('../middleware/authMiddleware');

router.get('/nearby', protect, getNearbyPolice); // GET /api/police/nearby?lat=X&lng=Y

module.exports = router;
