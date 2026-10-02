/**
 * NARI-SHIELD Notification Service
 *
 * Currently uses a MOCK adapter — no real messages are sent.
 * To integrate a real provider (Twilio, Firebase FCM, etc.) in a future day,
 * replace the mockAdapter implementation and update the PROVIDER constant.
 *
 * NEVER log full contact phone numbers or API keys here.
 */

const PROVIDER = 'mock';

/**
 * Mock adapter — simulates a notification attempt.
 * Always resolves to 'sent' status (not 'delivered' — delivery requires webhook confirmation).
 */
const mockAdapter = async (contact, eventId) => {
  // Simulate network latency in dev
  await new Promise((r) => setTimeout(r, 50));

  // In a real adapter this would call Twilio/FCM and return the provider's response.
  console.log(
    `[MOCK NOTIFY] Event ${eventId} — contact "${contact.name}" (${contact.relationship})`
  );

  return {
    status: 'sent',        // sent ≠ delivered; delivery needs webhook confirmation
    provider: PROVIDER,
    errorDetail: null,
  };
};

/**
 * Notify all emergency contacts for an event.
 * Returns an array of notification attempt records to store on the event.
 *
 * @param {Array}  contacts  - EmergencyContact documents belonging to the user
 * @param {string} eventId   - EmergencyEvent _id (for logging only)
 */
const notifyContacts = async (contacts, eventId) => {
  if (!contacts || contacts.length === 0) return [];

  const attempts = await Promise.allSettled(
    contacts.map((contact) => mockAdapter(contact, eventId))
  );

  return contacts.map((contact, i) => {
    const result = attempts[i];
    if (result.status === 'fulfilled') {
      return {
        contactId: contact._id,
        contactName: contact.name,
        provider: result.value.provider,
        status: result.value.status,
        errorDetail: result.value.errorDetail,
      };
    } else {
      return {
        contactId: contact._id,
        contactName: contact.name,
        provider: PROVIDER,
        status: 'failed',
        errorDetail: 'Notification dispatch threw an unexpected error.',
      };
    }
  });
};

module.exports = { notifyContacts };
