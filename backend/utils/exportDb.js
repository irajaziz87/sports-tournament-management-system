/**
 * Exports every collection of the app database to JSON files:
 *   database/export/<collection>.json   (MongoDB Extended JSON, one array per file)
 *
 *   npm run db:export
 *
 * The files can be opened in any editor, or loaded back with mongoimport / MongoDB Compass
 * (Collection -> Add Data -> Import JSON). ObjectIds and dates are kept ({"$oid": ...}, {"$date": ...}).
 * Password fields are bcrypt HASHES, never plain passwords.
 */
const fs = require('fs');
const path = require('path');
const mongoose = require('mongoose');
const { EJSON } = require('bson');
const { connectDB } = require('../config/db');

const OUT = path.join(__dirname, '..', '..', 'database', 'export');

(async () => {
  await connectDB();
  fs.mkdirSync(OUT, { recursive: true });
  const database = mongoose.connection.db;
  const collections = (await database.listCollections().toArray()).map((c) => c.name).sort();
  console.log(`Exporting "${database.databaseName}" to ${OUT}`);
  for (const name of collections) {
    const docs = await database.collection(name).find().sort({ _id: 1 }).toArray();
    fs.writeFileSync(path.join(OUT, `${name}.json`), EJSON.stringify(docs, null, 2, { relaxed: true }));
    console.log(`  ${name.padEnd(14)} ${docs.length} documents`);
  }
  await mongoose.disconnect();
})().catch(async (err) => {
  console.error('Export failed:', err.message);
  await mongoose.disconnect();
  process.exitCode = 1;
});
