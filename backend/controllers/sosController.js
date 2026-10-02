const EmergencyEvent = require('../models/EmergencyEvent');
const EmergencyContact = require('../models/EmergencyContact');
const { notifyContacts } = require('../services/notificationService');

// ── Rate limit: one active SOS per user at a time ────────────────────────────
const SOS_COOLDOWN_MINUTES = 2;

// ── POST /api/sos  (create emergency event) ───────────────────────────────────
const createSOS = async (req, res) => {
  try {
    const userId = req.user._id; // always from JWT — never from body

    // Duplicate-submission guard: reject if user has an active event < 2 min old
    const recent = await EmergencyEvent.findOne({
      user: userId,
      status: 'active',
      createdAt: { $gte: new Date(Date.now() - SOS_COOLDOWN_MINUTES * 60 * 1000) },
    });

    if (recent) {
      return res.status(429).json({
        success: false,
        message: `An active SOS was already submitted ${SOS_COOLDOWN_MINUTES} minutes ago. Please wait before sending another.`,
        existingEventId: recent._id,
      });
    }

    // Parse and validate coordinates from body
    const { latitude, longitude, accuracy } = req.body;
    const hasCoords =
      latitude != null &&
      longitude != null &&
      !isNaN(parseFloat(latitude)) &&
      !isNaN(parseFloat(longitude)) &&
      Math.abs(parseFloat(latitude)) <= 90 &&
      Math.abs(parseFloat(longitude)) <= 180;

    // Create the event
    const event = await EmergencyEvent.create({
      user: userId,
      status: 'active',
      location: {
        latitude: hasCoords ? parseFloat(latitude) : null,
        longitude: hasCoords ? parseFloat(longitude) : null,
        accuracy: accuracy != null ? parseFloat(accuracy) : null,
        available: hasCoords,
      },
    });

    // Notify emergency contacts (mock in dev)
    const contacts = await EmergencyContact.find({ user: userId });
    const attempts = await notifyContacts(contacts, event._id.toString());

    if (attempts.length > 0) {
      event.notificationAttempts = attempts;
      await event.save();
    }

    console.log(`[SOS] User ${userId} — event ${event._id} — ${contacts.length} contacts notified`);

    res.status(201).json({
      success: true,
      message: 'SOS event recorded.',
      event: {
        id: event._id,
        status: event.status,
        locationAvailable: event.location.available,
        contactsNotified: attempts.length,
        notificationStatus: attempts.map((a) => ({
          name: a.contactName,
          status: a.status,
          provider: a.provider,
        })),
        createdAt: event.createdAt,
      },
    });
  } catch (error) {
    console.error('createSOS error:', error.message);
    res.status(500).json({ success: false, message: 'Failed to create SOS event.' });
  }
};

// ── GET /api/sos/history  (user's own events) ─────────────────────────────────
const getSOSHistory = async (req, res) => {
  try {
    const events = await EmergencyEvent.find({ user: req.user._id })
      .sort({ createdAt: -1 })
      .limit(50)
      .select('-notificationAttempts.contactId'); // don't expose contact IDs to client

    res.status(200).json({ success: true, count: events.length, events });
  } catch (error) {
    console.error('getSOSHistory error:', error.message);
    res.status(500).json({ success: false, message: 'Failed to retrieve SOS history.' });
  }
};

// ── GET /api/sos/admin  (admin only — all events) ─────────────────────────────
const adminGetAllSOS = async (req, res) => {
  try {
    // Role check is also in the route middleware, but double-check here
    if (req.user.role !== 'admin') {
      return res.status(403).json({ success: false, message: 'Forbidden.' });
    }

    const page = parseInt(req.query.page) || 1;
    const limit = Math.min(parseInt(req.query.limit) || 20, 100);
    const skip = (page - 1) * limit;

    const [events, total] = await Promise.all([
      EmergencyEvent.find()
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .populate('user', 'name email role') // safe fields only
        .select('-notificationAttempts.contactId'),
      EmergencyEvent.countDocuments(),
    ]);

    res.status(200).json({
      success: true,
      total,
      page,
      pages: Math.ceil(total / limit),
      events,
    });
  } catch (error) {
    console.error('adminGetAllSOS error:', error.message);
    res.status(500).json({ success: false, message: 'Failed to retrieve events.' });
  }
};

// ── PATCH /api/sos/:id/resolve  (user resolves their own event) ───────────────
const resolveSOSEvent = async (req, res) => {
  try {
    const event = await EmergencyEvent.findOne({
      _id: req.params.id,
      user: req.user._id,
    });

    if (!event) {
      return res.status(404).json({ success: false, message: 'Event not found.' });
    }

    event.status = req.body.status === 'false_alarm' ? 'false_alarm' : 'resolved';
    event.resolvedAt = new Date();
    await event.save();

    res.status(200).json({ success: true, message: 'Event updated.', status: event.status });
  } catch (error) {
    console.error('resolveSOSEvent error:', error.message);
    res.status(500).json({ success: false, message: 'Failed to update event.' });
  }
};

module.exports = { createSOS, getSOSHistory, adminGetAllSOS, resolveSOSEvent };
