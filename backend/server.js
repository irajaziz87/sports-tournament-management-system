/**
 * Application entry point.
 *  - connects to MongoDB
 *  - registers middleware and API routes
 *  - serves the frontend (../frontend) and uploaded images (/uploads)
 */
const path = require('path');
const fs = require('fs');
const express = require('express');
const cors = require('cors');
const morgan = require('morgan');

const config = require('./config/env');
const { connectDB, getDbStatus } = require('./config/db');
const { notFound, errorHandler } = require('./middleware/errorHandler');

const app = express();

// ---------- Global middleware ----------
app.use(cors({ origin: config.clientOrigin }));
app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: true }));
if (config.nodeEnv === 'development') app.use(morgan('dev'));

// ---------- Static files ----------
const uploadsDir = path.join(__dirname, 'uploads');
fs.mkdirSync(uploadsDir, { recursive: true });
app.use('/uploads', express.static(uploadsDir));
app.use(express.static(path.join(__dirname, '..', 'frontend')));

// ---------- API routes ----------
app.get('/api/health', async (req, res) => {
  res.json({
    success: true,
    service: 'Sports Tournament Management API',
    time: new Date().toISOString(),
    database: await getDbStatus(),
  });
});

// Register all models (needed for populate / refPath) and mount feature routers
require('./models');
app.use('/api', require('./routes'));

// ---------- Errors ----------
app.use('/api', notFound);
app.use(errorHandler);

// ---------- Start ----------
async function start() {
  await connectDB();
  app.listen(config.port, () => {
    console.log(`Server running at http://localhost:${config.port}  (${config.nodeEnv})`);
  });
}

if (require.main === module) start();

module.exports = app;
