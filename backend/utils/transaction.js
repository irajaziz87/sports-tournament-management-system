/**
 * Runs a function inside a MongoDB multi-document TRANSACTION.
 *
 *   const result = await runTransaction(async (session) => {
 *     await A.create([...], { session });
 *     await B.updateOne({...}, {...}, { session });
 *     return something;
 *   });
 *
 * Either every write inside commits, or (on any error) all of them are rolled back.
 * session.withTransaction() also retries automatically on transient errors
 * (e.g. a write conflict with another request), so the function may run more than once:
 * it must not have side effects outside the database.
 * Transactions need a replica set - this project runs a single-node replica set "rs0".
 */
const mongoose = require('mongoose');

async function runTransaction(work) {
  const session = await mongoose.startSession();
  try {
    let result;
    await session.withTransaction(async () => {
      result = await work(session);
    });
    return result;
  } finally {
    await session.endSession();
  }
}

module.exports = { runTransaction };
