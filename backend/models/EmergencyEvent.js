const mongoose = require('mongoose');

// ── Notification attempt sub-document ────────────────────────────────────────
const notificationAttemptSchema = new mongoose.Schema(
  {
    contactId: { type: mongoose.Schema.Types.ObjectId, ref: 'EmergencyContact' },
    contactName: String,           // denormalized for history display
    provider: { type: String, default: 'mock' }, // 'mock' | 'twilio' | 'firebase'
    status: {
      type: String,
      enum: ['queued', 'sent', 'delivered', 'failed'],
      default: 'queued',
    },
    errorDetail: String,           // safe error description (no keys/creds)
    attemptedAt: { type: Date, default: Date.now },
  },
  { _id: false }
);

// ── EmergencyEvent ────────────────────────────────────────────────────────────
const emergencyEventSchema = new mongoose.Schema(
  {
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    status: {
      type: String,
      enum: ['active', 'resolved', 'cancelled', 'false_alarm'],
      default: 'active',
    },
    location: {
      latitude: { type: Number, default: null },
      longitude: { type: Number, default: null },
      accuracy: { type: Number, default: null },   // metres
      available: { type: Boolean, default: false },
    },
    notificationAttempts: [notificationAttemptSchema],
    resolvedAt: { type: Date, default: null },
    notes: { type: String, default: '' },
  },
  { timestamps: true }
);

// Compound index for fast user history queries
emergencyEventSchema.index({ user: 1, createdAt: -1 });

module.exports = mongoose.model('EmergencyEvent', emergencyEventSchema);
