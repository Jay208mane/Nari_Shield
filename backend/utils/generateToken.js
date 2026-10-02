const jwt = require('jsonwebtoken');

/**
 * Generate a signed JWT token for a given user ID.
 * Token expires in 7 days by default.
 */
const generateToken = (userId) => {
  return jwt.sign({ id: userId }, process.env.JWT_SECRET, {
    expiresIn: '7d',
  });
};

module.exports = { generateToken };
