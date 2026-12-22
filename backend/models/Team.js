/**
 * teams collection.
 * EMBEDDED: coach (no account of its own), stats, members[] roster.
 * MANY-TO-MANY players <-> teams: members[] holds references to players,
 * and one player can appear in several teams. The array is bounded by sport team size.
 */
const mongoose = require('mongoose');
const { ACTIVE_STATUS } = require('../utils/constants');

const coachSchema = new mongoose.Schema(
  {
    name: { type: String, trim: true, maxlength: 60 },
    phone: { type: String, trim: true, match: [/^[0-9+\- ]{7,15}$/, 'Invalid coach phone'] },
    email: { type: String, trim: true, lowercase: true, match: [/^\S+@\S+\.\S+$/, 'Invalid coach email'] },
  },
  { _id: false }
);

const memberSchema = new mongoose.Schema(
  {
    player: { type: mongoose.Schema.Types.ObjectId, ref: 'Player', required: true },
    position: { type: String, trim: true, maxlength: 30 },
    jerseyNumber: { type: Number, min: 0, max: 99 },
    joinedAt: { type: Date, default: Date.now },
  },
  { _id: false }
);

const teamStatsSchema = new mongoose.Schema(
  {
    matchesPlayed: { type: Number, default: 0, min: 0 },
    wins: { type: Number, default: 0, min: 0 },
    losses: { type: Number, default: 0, min: 0 },
    draws: { type: Number, default: 0, min: 0 },
    tournamentsPlayed: { type: Number, default: 0, min: 0 },
    tournamentsWon: { type: Number, default: 0, min: 0 },
  },
  { _id: false }
);

const teamSchema = new mongoose.Schema(
  {
    name: { type: String, required: [true, 'Team name is required'], trim: true, maxlength: 60 },
    logo: { type: String, default: '/assets/images/teams/default.svg' },
    sport: { type: mongoose.Schema.Types.ObjectId, ref: 'Sport', required: [true, 'Sport is required'] },
    coach: { type: coachSchema, default: () => ({}) },
    captain: { type: mongoose.Schema.Types.ObjectId, ref: 'Player', default: null },
    members: { type: [memberSchema], default: [] },
    status: { type: String, enum: ACTIVE_STATUS, default: 'active' },
    stats: { type: teamStatsSchema, default: () => ({}) },
  },
  { timestamps: true } // createdAt = team creation date
);

// COMPOUND UNIQUE INDEX: the same team name may exist only once per sport
teamSchema.index({ name: 1, sport: 1 }, { unique: true });
// MULTIKEY INDEX (on an array field): "which teams is this player in?"
teamSchema.index({ 'members.player': 1 });
teamSchema.index({ name: 'text' }, { name: 'team_text' });

teamSchema.pre('validate', function checkMembers() {
  const ids = this.members.map((m) => String(m.player));
  if (new Set(ids).size !== ids.length) {
    this.invalidate('members', 'A player cannot be added to the same team twice');
  }
  const jerseys = this.members.filter((m) => m.jerseyNumber != null).map((m) => m.jerseyNumber);
  if (new Set(jerseys).size !== jerseys.length) {
    this.invalidate('members', 'Jersey numbers must be unique within a team');
  }
  if (this.captain && !ids.includes(String(this.captain))) {
    this.invalidate('captain', 'Captain must be a member of the team');
  }
});

teamSchema.virtual('memberCount').get(function memberCount() {
  return this.members ? this.members.length : 0;
});
teamSchema.set('toJSON', { virtuals: true, versionKey: false });

module.exports = mongoose.model('Team', teamSchema);
