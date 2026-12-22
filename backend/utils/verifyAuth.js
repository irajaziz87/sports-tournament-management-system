/**
 * Authentication & RBAC verification:  npm run verify:auth
 * Starts the real Express app on a random port against a TEST database
 * ("sports_tournament_test", dropped at the end) and calls the API over HTTP.
 */
process.env.NODE_ENV = 'test'; // silence request logging

const mongoose = require('mongoose');
const express = require('express');
const jwt = require('jsonwebtoken');
const { mongoUri } = require('../config/env');
const app = require('../server');
const { User, Player, Sport, Notification } = require('../models');
const { protect, authorize } = require('../middleware/auth');
const { errorHandler } = require('../middleware/errorHandler');

const TEST_DB = 'sports_tournament_test';
let passed = 0;
let failed = 0;
let base;

function check(label, condition, info = '') {
  if (condition) { passed += 1; console.log(`  PASS  ${label}`); }
  else { failed += 1; console.log(`  FAIL  ${label} ${info}`); }
}

async function call(method, path, { body, token, baseUrl = base } = {}) {
  const res = await fetch(baseUrl + path, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token && { Authorization: `Bearer ${token}` }) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  return { status: res.status, data: text ? JSON.parse(text) : {}, raw: text };
}

function listen(application) {
  return new Promise((resolve) => {
    const server = application.listen(0, () => resolve({ server, url: `http://127.0.0.1:${server.address().port}` }));
  });
}

(async () => {
  await mongoose.connect(mongoUri, { dbName: TEST_DB });
  await mongoose.connection.db.dropDatabase();
  for (const model of [User, Player, Sport, Notification]) await model.syncIndexes();

  const { server, url } = await listen(app);
  base = url;
  console.log(`Test API on ${url} using database "${TEST_DB}"\n`);

  const sport = await Sport.create({ name: 'Badminton', category: 'Racket', sportType: 'individual', scoringType: 'sets' });
  const admin = await User.create({ name: 'Admin', email: 'admin@test.com', password: 'Admin@123', role: 'admin' });

  console.log('1) Registration');
  let r = await call('POST', '/api/auth/register', { body: { name: 'Vera Viewer', email: 'viewer@test.com', password: 'viewer1' } });
  check('Viewer registers (201, gets token, default role viewer)', r.status === 201 && r.data.token && r.data.user.role === 'viewer', r.raw);
  const viewerToken = r.data.token;

  r = await call('POST', '/api/auth/register', { body: { name: 'Pat', email: 'pat@test.com', password: 'player1', role: 'player' } });
  check('Player without sport/age/gender/city rejected (400)', r.status === 400, r.raw);
  console.log(`        -> "${r.data.message}"`);

  r = await call('POST', '/api/auth/register', {
    body: { name: 'Ali Khan', email: 'Ali@Test.com', password: 'player1', role: 'player', sport: sport._id, age: 21, gender: 'Male', city: 'Lahore' },
  });
  check('Player registers (201)', r.status === 201 && r.data.user.role === 'player', r.raw);
  const playerToken = r.data.token;
  const player = await Player.findOne({ email: 'ali@test.com' });
  const playerUser = await User.findOne({ email: 'ali@test.com' });
  check('Transaction created player profile linked both ways (1:1)', player && String(player.user) === String(playerUser._id) && String(playerUser.player) === String(player._id));
  check('Admin received a notification (insertMany in same transaction)', (await Notification.countDocuments({ user: admin._id })) === 1);

  await Player.create({ name: 'Sara Ahmed', email: 'sara@test.com', age: 22, gender: 'Female', city: 'Karachi', sport: sport._id });
  r = await call('POST', '/api/auth/register', {
    body: { name: 'Sara Ahmed', email: 'sara@test.com', password: 'player1', role: 'player', sport: sport._id, age: 22, gender: 'Female', city: 'Karachi' },
  });
  check('Existing admin-created profile is LINKED, not duplicated', r.status === 201 && (await Player.countDocuments({ email: 'sara@test.com' })) === 1);

  r = await call('POST', '/api/auth/register', { body: { name: 'Copy', email: 'viewer@test.com', password: 'viewer1' } });
  check('Duplicate email rejected (409)', r.status === 409, r.raw);
  r = await call('POST', '/api/auth/register', { body: { name: 'Hacker', email: 'h@test.com', password: 'hacker1', role: 'admin' } });
  check('Self-registering as admin rejected (400)', r.status === 400, r.raw);
  r = await call('POST', '/api/auth/register', { body: { name: 'Short', email: 'bad-email', password: '123' } });
  check('Bad email + short password rejected with both messages', r.status === 400 && r.data.details?.length === 2, r.raw);

  console.log('\n2) Login');
  r = await call('POST', '/api/auth/login', { body: { email: 'admin@test.com', password: 'wrong' } });
  check('Wrong password -> 401 generic message', r.status === 401 && r.data.message === 'Invalid email or password');
  r = await call('POST', '/api/auth/login', { body: { email: 'nobody@test.com', password: 'whatever' } });
  check('Unknown email -> same 401 message (no account enumeration)', r.status === 401 && r.data.message === 'Invalid email or password');
  r = await call('POST', '/api/auth/login', { body: { email: 'ADMIN@test.com', password: 'Admin@123' } });
  check('Admin logs in (email case-insensitive)', r.status === 200 && r.data.user.role === 'admin', r.raw);
  const adminToken = r.data.token;
  check('lastLogin updated in MongoDB', Boolean((await User.findById(admin._id)).lastLogin));
  check('Password hash never appears in responses', !r.raw.includes('password') && !r.raw.includes('$2'));

  console.log('\n3) Protected routes');
  r = await call('GET', '/api/auth/me');
  check('/me without token -> 401', r.status === 401, r.raw);
  r = await call('GET', '/api/auth/me', { token: 'not.a.token' });
  check('/me with garbage token -> 401', r.status === 401, r.raw);
  const forged = jwt.sign({ id: String(playerUser._id), role: 'admin' }, 'wrong-secret');
  r = await call('GET', '/api/auth/me', { token: forged });
  check('Forged token (signed with another secret) -> 401', r.status === 401, r.raw);
  r = await call('GET', '/api/auth/me', { token: playerToken });
  check('/me returns user with populated player + sport', r.status === 200 && r.data.user.player?.sport?.name === 'Badminton', r.raw);

  console.log('\n4) Role-based access (authorize)');
  const rbac = express();
  rbac.get('/admin-only', protect, authorize('admin'), (req, res) => res.json({ ok: true }));
  rbac.get('/admin-or-player', protect, authorize('admin', 'player'), (req, res) => res.json({ ok: true }));
  rbac.use(errorHandler);
  const { server: rbacServer, url: rbacUrl } = await listen(rbac);
  const results = {};
  for (const [role, token] of [['admin', adminToken], ['player', playerToken], ['viewer', viewerToken]]) {
    results[role] = [
      (await call('GET', '/admin-only', { token, baseUrl: rbacUrl })).status,
      (await call('GET', '/admin-or-player', { token, baseUrl: rbacUrl })).status,
    ];
  }
  check(`admin  -> admin-only ${results.admin[0]}, admin-or-player ${results.admin[1]}`, results.admin.join() === '200,200');
  check(`player -> admin-only ${results.player[0]}, admin-or-player ${results.player[1]}`, results.player.join() === '403,200');
  check(`viewer -> admin-only ${results.viewer[0]}, admin-or-player ${results.viewer[1]}`, results.viewer.join() === '403,403');
  rbacServer.close();

  console.log('\n5) Profile & password');
  r = await call('PATCH', '/api/auth/me', { token: playerToken, body: { city: 'Islamabad' } });
  check('Player updates city -> player profile updated', r.status === 200 && (await Player.findById(player._id)).city === 'Islamabad', r.raw);
  r = await call('PATCH', '/api/auth/password', { token: playerToken, body: { currentPassword: 'wrong1', newPassword: 'newpass1' } });
  check('Change password with wrong current password -> 401', r.status === 401);
  r = await call('PATCH', '/api/auth/password', { token: playerToken, body: { currentPassword: 'player1', newPassword: 'newpass1' } });
  check('Change password -> 200', r.status === 200, r.raw);
  r = await call('POST', '/api/auth/login', { body: { email: 'ali@test.com', password: 'newpass1' } });
  check('Login with new password works', r.status === 200);

  await User.updateOne({ _id: playerUser._id }, { isActive: false });
  r = await call('GET', '/api/auth/me', { token: playerToken });
  check('Deactivated account blocked immediately, even with a valid token (403)', r.status === 403, r.raw);

  server.close();
  await mongoose.connection.db.dropDatabase();
  console.log(`\nTest database dropped. RESULT: ${passed} passed, ${failed} failed`);
  await mongoose.disconnect();
  process.exitCode = failed ? 1 : 0;
})().catch(async (err) => {
  console.error('Verification crashed:', err);
  await mongoose.disconnect();
  process.exit(1);
});
