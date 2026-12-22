/**
 * players collection - player profiles.
 * REFERENCES: user (1:1), sport (many players -> one sport).
 * EMBEDDED: stats - a cached summary updated inside the result transaction.
 */
const mongoose = require('mongoose');
const { GENDERS, PLAYER_STATUS } = require('../utils/constants');

const playerStatsSchema = new mongoose.Schema(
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

const playerSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    name: { type: String, required: [true, 'Player name is required'], trim: true, maxlength: 60 },
    email: {
      type: String,
      required: [true, 'Player email is required'],
      unique: true, // UNIQUE INDEX
      lowercase: true,
      trim: true,
      match: [/^\S+@\S+\.\S+$/, 'Please provide a valid email address'],
    },
    phone: { type: String, trim: true, match: [/^[0-9+\- ]{7,15}$/, 'Invalid phone number'] },
    age: {
      type: Number,
      required: [true, 'Age is required'],
      min: [8, 'Player must be at least 8 years old'],
      max: [70, 'Player age cannot exceed 70'],
    },
    gender: {
      type: String,
      required: [true, 'Gender is required'],
      enum: { values: GENDERS, message: 'Gender must be Male, Female or Other' },
    },
    city: { type: String, required: [true, 'City is required'], trim: true },
    profilePicture: { type: String, default: '/assets/images/avatars/default.svg' },
    sport: { type: mongoose.Schema.Types.ObjectId, ref: 'Sport', required: [true, 'Sport is required'] },
    registrationDate: { type: Date, default: Date.now },
    status: { type: String, enum: PLAYER_STATUS, default: 'active' },
    stats: { type: playerStatsSchema, default: () => ({}) },
  },
  { timestamps: true }
);

// UNIQUE PARTIAL INDEX: enforces the one-to-one link - a user owns at most one player
// profile, while many players may have no user account at all.
playerSchema.index(
  { user: 1 },
  { unique: true, partialFilterExpression: { user: { $type: 'objectId' } } }
);
// COMPOUND INDEX: "active players of sport X"
playerSchema.index({ sport: 1, status: 1 });
// TEXT INDEX: search box on the players page
playerSchema.index({ name: 'text', city: 'text' }, { weights: { name: 5, city: 1 }, name: 'player_text' });
// Ranking-cache sort
playerSchema.index({ 'stats.wins': -1 });

playerSchema.virtual('winPercentage').get(function winPct() {
  const s = this.stats || {};
  return s.matchesPlayed ? Math.round((s.wins / s.matchesPlayed) * 1000) / 10 : 0;
});
playerSchema.set('toJSON', { virtuals: true, versionKey: false });

module.exports = mongoose.model('Player', playerSchema);
