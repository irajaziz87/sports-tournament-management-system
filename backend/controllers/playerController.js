/**
 * Players - /api/players
 * Shows: text-index search, populate (sport), multikey index lookup (teams of a player),
 * and transactions that keep the ONE-TO-ONE users <-> players link consistent.
 */
const { Player, User, Sport, Team, Registration, Match } = require('../models');
const ApiError = require('../utils/ApiError');
const { logActivity } = require('../utils/activity');
const { runTransaction } = require('../utils/transaction');
const { removeUpload } = require('../middleware/upload');
const { imageHandler } = require('../utils/images');
const { paging, sorting, pickFilters, paginateWithSearch, pick } = require('../utils/query');
const { PLAYER_STATUS, GENDERS } = require('../utils/constants');

const FIELDS = ['name', 'email', 'phone', 'age', 'gender', 'city', 'sport', 'status'];
const SORTS = ['name', 'age', 'city', 'createdAt', 'stats.wins', 'stats.matchesPlayed'];
const SPORT_POPULATE = { path: 'sport', select: 'name image sportType' };

/** GET /api/players  (logged in) - filters: search, sport, status, gender, city */
async function listPlayers(req, res) {
  const opts = paging(req.query);
  const filter = pickFilters(req.query, {
    sport: { objectId: true },
    status: { enum: PLAYER_STATUS },
    gender: { enum: GENDERS },
    city: { regex: true },
  });
  const result = await paginateWithSearch(Player, filter, req.query.search, ['name', 'city', 'email'], {
    ...opts,
    sort: sorting(req.query.sort, SORTS, 'name'),
    populate: SPORT_POPULATE,
    // contact details are only for admins
    select: req.user.role === 'admin' ? undefined : '-email -phone',
  });
  res.json({ success: true, ...result });
}

/** GET /api/players/:id  (logged in) - player + the teams they belong to */
async function getPlayer(req, res) {
  const player = await Player.findById(req.params.id).populate(SPORT_POPULATE);
  if (!player) throw new ApiError(404, 'Player not found');

  // MULTIKEY INDEX on members.player: "which teams is this player in?"
  const teams = await Team.find({ 'members.player': player._id }, 'name logo sport').populate('sport', 'name').lean();

  const data = { ...player.toJSON(), teams };
  const isSelf = String(req.user.player) === String(player._id);
  if (req.user.role !== 'admin' && !isSelf) { delete data.email; delete data.phone; }
  res.json({ success: true, data });
}

async function requireSport(id) {
  const sport = await Sport.findById(id);
  if (!sport) throw new ApiError(400, 'Selected sport does not exist');
  return sport;
}

/**
 * POST /api/players  (admin)
 * If someone already signed up with this email as a player (but has no profile yet),
 * the new profile is linked to that account - both sides of the 1:1 link in one transaction.
 */
async function createPlayer(req, res) {
  const body = pick(req.body, FIELDS);
  body.email = body.email.toLowerCase();
  await requireSport(body.sport);
  if (await Player.exists({ email: body.email })) throw new ApiError(409, 'A player with this email already exists');

  const player = await runTransaction(async (session) => {
    const [created] = await Player.create([body], { session });
    const account = await User.findOne({ email: body.email, role: 'player', player: null }).session(session);
    if (account) {
      created.user = account._id;
      await created.save({ session });
      account.player = created._id;
      await account.save({ session });
    }
    return created;
  });

  await logActivity({ actor: req.user, action: 'created', entityType: 'Player', entityId: player._id, description: `Added player "${player.name}"` });
  await player.populate(SPORT_POPULATE);
  res.status(201).json({ success: true, message: player.user ? 'Player created and linked to an existing account' : 'Player created', data: player });
}

/** PATCH /api/players/:id  (admin) - name/email changes are copied to the linked user account */
async function updatePlayer(req, res) {
  const player = await Player.findById(req.params.id);
  if (!player) throw new ApiError(404, 'Player not found');
  const body = pick(req.body, FIELDS);
  if (body.email) body.email = body.email.toLowerCase();
  if (body.sport && String(body.sport) !== String(player.sport)) await requireSport(body.sport);

  await runTransaction(async (session) => {
    player.set(body);
    await player.save({ session });
    if (player.user && (body.name || body.email)) {
      await User.updateOne(
        { _id: player.user },
        { $set: pick({ name: body.name, email: body.email }, ['name', 'email']) },
        { session, runValidators: true }
      );
    }
  });

  await logActivity({ actor: req.user, action: 'updated', entityType: 'Player', entityId: player._id, description: `Updated player "${player.name}"` });
  await player.populate(SPORT_POPULATE);
  res.json({ success: true, message: 'Player updated', data: player });
}

/**
 * DELETE /api/players/:id  (admin)
 * Refused while the player has tournament registrations or matches (history must stay valid).
 * Otherwise ONE transaction: remove from team rosters, unlink the user account, delete the profile.
 */
async function deletePlayer(req, res) {
  const player = await Player.findById(req.params.id);
  if (!player) throw new ApiError(404, 'Player not found');

  const [registrations, matches] = await Promise.all([
    Registration.countDocuments({ player: player._id }),
    Match.countDocuments({ participantModel: 'Player', $or: [{ participantA: player._id }, { participantB: player._id }] }),
  ]);
  if (registrations || matches) {
    throw new ApiError(409, `Cannot delete ${player.name}: they have ${registrations} registration(s) and ${matches} match(es). Set the status to inactive instead.`);
  }

  await runTransaction(async (session) => {
    await Team.updateMany({ captain: player._id }, { $set: { captain: null } }, { session });
    await Team.updateMany({ 'members.player': player._id }, { $pull: { members: { player: player._id } } }, { session });
    // the account stays (it is a login), but it is no longer a player account
    await User.updateOne({ player: player._id }, { $set: { player: null, role: 'viewer' } }, { session });
    await Player.deleteOne({ _id: player._id }, { session });
  });

  removeUpload(player.profilePicture);
  await logActivity({ actor: req.user, action: 'deleted', entityType: 'Player', entityId: player._id, description: `Deleted player "${player.name}"` });
  res.json({ success: true, message: 'Player deleted', data: { _id: player._id } });
}

/** PATCH /api/players/:id/image  (admin, or the player themself) - also updates the account avatar */
const uploadImage = imageHandler(Player, 'profilePicture', 'Player', {
  after: (player) => (player.user ? User.updateOne({ _id: player.user }, { $set: { avatar: player.profilePicture } }) : null),
});

module.exports = { listPlayers, getPlayer, createPlayer, updatePlayer, deletePlayer, uploadImage };
