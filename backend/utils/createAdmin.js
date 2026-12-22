/**
 * Creates (or promotes) an admin account. Admins cannot self-register through the API.
 *
 *   npm run create:admin -- --email admin@sports.com --password Admin@123 --name "System Admin"
 */
const mongoose = require('mongoose');
const { connectDB } = require('../config/db');
const User = require('../models/User');

function arg(name, fallback) {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
}

(async () => {
  const email = arg('email', 'admin@sports.com').toLowerCase();
  const password = arg('password', 'Admin@123');
  const name = arg('name', 'System Admin');

  await connectDB();
  let user = await User.findOne({ email });
  if (user) {
    user.role = 'admin';
    user.isActive = true;
    await user.save();
    console.log(`Existing user ${email} promoted to admin (password unchanged).`);
  } else {
    user = await User.create({ name, email, password, role: 'admin' });
    console.log(`Admin created: ${email} / ${password}`);
  }
  await mongoose.disconnect();
})().catch(async (err) => {
  console.error('Failed:', err.message);
  await mongoose.disconnect();
  process.exitCode = 1;
});
