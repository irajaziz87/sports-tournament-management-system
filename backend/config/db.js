/**
 * MongoDB connection using Mongoose.
 * Also verifies that the server is a replica set member, because
 * multi-document transactions are only available on replica sets / Atlas.
 */
const mongoose = require('mongoose');
const { mongoUri } = require('./env');

// Only fields defined in a schema can be used in query filters.
mongoose.set('strictQuery', true);

async function connectDB() {
  try {
    const conn = await mongoose.connect(mongoUri, { serverSelectionTimeoutMS: 8000 });
    const hello = await conn.connection.db.admin().command({ hello: 1 });

    console.log(`MongoDB connected: ${conn.connection.host}:${conn.connection.port}/${conn.connection.name}`);
    if (hello.setName) {
      console.log(`Replica set "${hello.setName}" detected - transactions are enabled`);
    } else {
      console.warn('WARNING: MongoDB is running standalone - transactions will FAIL.');
      console.warn('Run scripts/enable-replica-set.ps1 as Administrator (see README).');
    }
    return conn;
  } catch (err) {
    console.error(`MongoDB connection failed: ${err.message}`);
    console.error('Is the "MongoDB" Windows service running?  ->  Get-Service MongoDB');
    process.exit(1);
  }
}

/** Returns connection + replica set info, used by GET /api/health */
async function getDbStatus() {
  const state = ['disconnected', 'connected', 'connecting', 'disconnecting'][mongoose.connection.readyState];
  if (state !== 'connected') return { state };
  const hello = await mongoose.connection.db.admin().command({ hello: 1 });
  return {
    state,
    database: mongoose.connection.name,
    replicaSet: hello.setName || null,
    isPrimary: Boolean(hello.isWritablePrimary),
    transactionsSupported: Boolean(hello.setName),
  };
}

module.exports = { connectDB, getDbStatus };
