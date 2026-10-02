require('dotenv').config();

const express = require('express');
const cors = require('cors');
const connectDB = require('./config/db');

const app = express();

// ── Middleware ──────────────────────────────────────────────────────────────
app.use(express.json());         // Parse incoming JSON request bodies
app.use(express.urlencoded({ extended: true })); // Parse URL-encoded bodies
app.use(cors());                 // Allow cross-origin requests (mobile + admin)

// ── Database ────────────────────────────────────────────────────────────────
connectDB();

// ── Routes ──────────────────────────────────────────────────────────────────

// Root route — confirms the API is reachable
app.get('/', (req, res) => {
  res.json({
    success: true,
    message: 'NARI-SHIELD API is running',
  });
});

// Health check — used by uptime monitors and deployment checks
app.get('/api/health', (req, res) => {
  res.json({
    success: true,
    service: 'NARI-SHIELD Backend',
    status: 'healthy',
  });
});

// ── 404 Handler ─────────────────────────────────────────────────────────────
app.use((req, res) => {
  res.status(404).json({
    success: false,
    message: `Route ${req.originalUrl} not found`,
  });
});

// ── Global Error Handler ────────────────────────────────────────────────────
app.use((err, req, res, next) => {
  console.error(err.stack);
  res.status(500).json({
    success: false,
    message: 'Internal server error',
  });
});

// ── Start Server ────────────────────────────────────────────────────────────
const PORT = process.env.PORT || 5000;

app.listen(PORT, () => {
  console.log(`NARI-SHIELD server running on port ${PORT}`);
});
