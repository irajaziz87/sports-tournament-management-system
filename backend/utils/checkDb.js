/**
 * Diagnostic script:  npm run check:db
 * 1. Connects to MongoDB using MONGODB_URI from .env
 * 2. Confirms the server is a replica set (needed for transactions)
 * 3. Runs one transaction that COMMITS and one that ABORTS (rollback)
 *    on a temporary collection, then removes it.
 */
const mongoose = require('mongoose');
const { connectDB } = require('../config/db');

(async () => {
  const conn = await connectDB();
  const db = conn.connection.db;
  const coll = db.collection('_txn_check');
  await coll.drop().catch(() => {});
  await db.createCollection('_txn_check');

  const session = await mongoose.startSession();
  try {
    // Transaction 1: two inserts that commit together
    await session.withTransaction(async () => {
      await coll.insertOne({ step: 'commit-1' }, { session });
      await coll.insertOne({ step: 'commit-2' }, { session });
    });

    // Transaction 2: an insert followed by an error -> everything is rolled back
    try {
      await session.withTransaction(async () => {
        await coll.insertOne({ step: 'rollback' }, { session });
        throw new Error('simulated failure');
      });
    } catch (e) {
      if (e.message !== 'simulated failure') throw e;
    }

    const count = await coll.countDocuments();
    const ok = count === 2;
    console.log(`Documents after commit + rollback: ${count} (expected 2)`);
    console.log(ok ? 'TRANSACTIONS WORK' : 'TRANSACTION TEST FAILED');
    process.exitCode = ok ? 0 : 1;
  } catch (err) {
    console.error('Transaction test failed:', err.message);
    process.exitCode = 1;
  } finally {
    await session.endSession();
    await coll.drop().catch(() => {});
    await mongoose.disconnect();
  }
})();
