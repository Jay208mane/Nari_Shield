const EmergencyContact = require('../models/EmergencyContact');

// ── GET all contacts for the authenticated user ───────────────────────────────
// GET /api/contacts
const getContacts = async (req, res) => {
  try {
    const contacts = await EmergencyContact.find({ user: req.user._id }).sort({ createdAt: -1 });
    res.status(200).json({ success: true, count: contacts.length, contacts });
  } catch (error) {
    console.error('getContacts error:', error.message);
    res.status(500).json({ success: false, message: 'Failed to retrieve contacts.' });
  }
};

// ── ADD a new contact ─────────────────────────────────────────────────────────
// POST /api/contacts
const addContact = async (req, res) => {
  try {
    const { name, phone, relationship } = req.body;

    if (!name || !phone || !relationship) {
      return res.status(400).json({
        success: false,
        message: 'Name, phone, and relationship are required.',
      });
    }

    const contact = await EmergencyContact.create({
      user: req.user._id, // always taken from JWT — user cannot spoof this
      name,
      phone,
      relationship,
    });

    res.status(201).json({ success: true, message: 'Contact added.', contact });
  } catch (error) {
    if (error.name === 'ValidationError') {
      const messages = Object.values(error.errors).map((e) => e.message);
      return res.status(400).json({ success: false, message: messages.join(', ') });
    }
    console.error('addContact error:', error.message);
    res.status(500).json({ success: false, message: 'Failed to add contact.' });
  }
};

// ── UPDATE a contact ──────────────────────────────────────────────────────────
// PUT /api/contacts/:id
const updateContact = async (req, res) => {
  try {
    const { name, phone, relationship } = req.body;

    // Find contact belonging to THIS user only — prevents cross-user access
    const contact = await EmergencyContact.findOne({
      _id: req.params.id,
      user: req.user._id,
    });

    if (!contact) {
      return res.status(404).json({ success: false, message: 'Contact not found.' });
    }

    if (name) contact.name = name;
    if (phone) contact.phone = phone;
    if (relationship) contact.relationship = relationship;

    await contact.save();
    res.status(200).json({ success: true, message: 'Contact updated.', contact });
  } catch (error) {
    if (error.name === 'ValidationError') {
      const messages = Object.values(error.errors).map((e) => e.message);
      return res.status(400).json({ success: false, message: messages.join(', ') });
    }
    console.error('updateContact error:', error.message);
    res.status(500).json({ success: false, message: 'Failed to update contact.' });
  }
};

// ── DELETE a contact ──────────────────────────────────────────────────────────
// DELETE /api/contacts/:id
const deleteContact = async (req, res) => {
  try {
    // Scoped to req.user._id — users can only delete their own contacts
    const contact = await EmergencyContact.findOneAndDelete({
      _id: req.params.id,
      user: req.user._id,
    });

    if (!contact) {
      return res.status(404).json({ success: false, message: 'Contact not found.' });
    }

    res.status(200).json({ success: true, message: 'Contact deleted.' });
  } catch (error) {
    console.error('deleteContact error:', error.message);
    res.status(500).json({ success: false, message: 'Failed to delete contact.' });
  }
};

module.exports = { getContacts, addContact, updateContact, deleteContact };
