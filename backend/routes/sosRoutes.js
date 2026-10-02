const express = require('express');
const router = express.Router();

const { createSOS, getSOSHistory, adminGetAllSOS, resolveSOSEvent } = require('../controllers/sosController');
const { protect } = require('../middleware/authMiddleware');
const { adminOnly } = require('../middleware/adminMiddleware');

// All routes require valid JWT
router.use(protect);

router.post('/', createSOS);                          // POST   /api/sos
router.get('/history', getSOSHistory);                // GET    /api/sos/history
router.patch('/:id/resolve', resolveSOSEvent);        // PATCH  /api/sos/:id/resolve
router.get('/admin', adminOnly, adminGetAllSOS);      // GET    /api/sos/admin  (admin only)

module.exports = router;
