/**
 * Authentication controller: register, login, profile, password change.
 */
const mongoose = require('mongoose');
const { User, Player, Sport, Notification } = require('../models');
const ApiError = require('../utils/ApiError');
const { signToken } = require('../utils/jwt');
const { logActivity } = require('../utils/activity');

/** Shape returned to the client after login/register */
function authResponse(res, status, user, message) {
  res.status(status).json({
    success: true,
    message,
    token: signToken(user),
    user: { _id: user._id, name: user.name, email: user.email, role: user.role, player: user.player, avatar: user.avatar },
  });
}

/**
 * POST /api/auth/register
 * Self-registration is allowed for "player" and "viewer" only (admins are created by seed/admin).
 * For players, a TRANSACTION creates the user + player profile and notifies admins atomically:
 *   insertOne(users) -> insertOne/updateOne(players) -> updateOne(users) -> insertMany(notifications)
 */
async function register(req, res) {
  const { name, email, password, role = 'viewer', sport, age, gender, city, phone } = req.body;
  const normalizedEmail = email.toLowerCase();

  if (await User.exists({ email: normalizedEmail })) {
    throw new ApiError(409, 'An account with this email already exists');
  }

  let sportDoc = null;
  if (role === 'player') {
    sportDoc = await Sport.findOne({ _id: sport, status: 'active' });
    if (!sportDoc) throw new ApiError(400, 'Please choose a valid, active sport');
  }

  const session = await mongoose.startSession();
  let user;
  try {
    await session.withTransaction(async () => {
      [user] = await User.create([{ name, email: normalizedEmail, password, role }], { session });

      if (role === 'player') {
        // If an admin already created a player profile with this email, link it (no duplicate data)
        let player = await Player.findOne({ email: normalizedEmail }).session(session);
        if (player && player.user) throw new ApiError(409, 'This player profile is already linked to another account');

        if (player) {
          player.user = user._id;
          await player.save({ session });
        } else {
          [player] = await Player.create(
            [{ user: user._id, name, email: normalizedEmail, age, gender, city, phone, sport: sportDoc._id }],
            { session }
          );
        }
        user.player = player._id;
        await user.save({ session });

        const admins = await User.find({ role: 'admin', isActive: true }, '_id').session(session);
        if (admins.length) {
          await Notification.insertMany(
            admins.map((a) => ({
              user: a._id,
              type: 'system',
              title: 'New player signed up',
              message: `${name} registered as a ${sportDoc.name} player`,
              link: `/pages/admin/players.html?id=${player._id}`,
            })),
            { session }
          );
        }
      }
    });
  } finally {
    await session.endSession();
  }

  await logActivity({ actor: user, action: 'registered', entityType: 'User', entityId: user._id, description: `${user.name} created a ${role} account` });
  authResponse(res, 201, user, 'Account created successfully');
}

/** POST /api/auth/login */
async function login(req, res) {
  const { email, password } = req.body;
  const user = await User.findOne({ email: email.toLowerCase() }).select('+password');

  // Same message for wrong email and wrong password: do not reveal which accounts exist
  if (!user || !(await user.comparePassword(password))) {
    throw new ApiError(401, 'Invalid email or password');
  }
  if (!user.isActive) throw new ApiError(403, 'Your account has been deactivated. Contact the administrator.');

  await User.updateOne({ _id: user._id }, { $set: { lastLogin: new Date() } });
  await logActivity({ actor: user, action: 'login', entityType: 'User', entityId: user._id, description: `${user.name} logged in` });
  authResponse(res, 200, user, 'Logged in successfully');
}

/** GET /api/auth/me - current user with linked player profile ($lookup via populate) */
async function getMe(req, res) {
  const user = await User.findById(req.user._id).populate({
    path: 'player',
    populate: { path: 'sport', select: 'name sportType scoringType' },
  });
  const unread = await Notification.countDocuments({ user: req.user._id, isRead: false });
  res.json({ success: true, user, unreadNotifications: unread });
}

/** PATCH /api/auth/me - update own basic details (and own player profile contact info) */
async function updateMe(req, res) {
  const { name, phone, city } = req.body;
  const user = req.user;
  if (name) user.name = name;
  await user.save();

  if (user.player && (phone || city || name)) {
    const update = {};
    if (name) update.name = name;
    if (phone) update.phone = phone;
    if (city) update.city = city;
    await Player.updateOne({ _id: user.player }, { $set: update }, { runValidators: true });
  }
  res.json({ success: true, message: 'Profile updated', user });
}

/** PATCH /api/auth/password */
async function changePassword(req, res) {
  const { currentPassword, newPassword } = req.body;
  const user = await User.findById(req.user._id).select('+password');
  if (!(await user.comparePassword(currentPassword))) throw new ApiError(401, 'Current password is incorrect');
  if (currentPassword === newPassword) throw new ApiError(400, 'New password must be different from the current one');

  user.password = newPassword; // hashed by the pre('save') hook
  await user.save();
  authResponse(res, 200, user, 'Password changed successfully');
}

module.exports = { register, login, getMe, updateMe, changePassword };
