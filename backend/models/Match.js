/**
 * matches collection - fixtures and schedule.
 * POLYMORPHIC REFERENCE: participantA/B point to Player OR Team (refPath).
 * SELF-REFERENCE: nextMatch links knockout matches into a bracket tree.
 * ONE-TO-ONE: result <-> results.match
 */
const mongoose = require('mongoose');
const { PARTICIPANT_MODELS, MATCH_STATUS } = require('../utils/constants');

const matchSchema = new mongoose.Schema(
  {
    tournament: { type: mongoose.Schema.Types.ObjectId, ref: 'Tournament', required: [true, 'Tournament is required'] },
    sport: { type: mongoose.Schema.Types.ObjectId, ref: 'Sport', required: [true, 'Sport is required'] },
    participantModel: {
      type: String,
      required: true,
      enum: { values: PARTICIPANT_MODELS, message: 'participantModel must be Player or Team' },
    },
    // null = "TBD" (knockout slot waiting for the winner of a previous match)
    participantA: { type: mongoose.Schema.Types.ObjectId, refPath: 'participantModel', default: null },
    participantB: { type: mongoose.Schema.Types.ObjectId, refPath: 'participantModel', default: null },
    round: { type: Number, required: true, min: [1, 'Round must be 1 or higher'] },
    roundName: { type: String, trim: true },
    group: { type: String, default: null },
    stage: { type: String, enum: ['league', 'group', 'knockout'], default: 'league' },
    leg: { type: Number, enum: [1, 2], default: 1 },
    matchNumber: { type: Number, required: true, min: 1 },
    nextMatch: { type: mongoose.Schema.Types.ObjectId, ref: 'Match', default: null },
    nextSlot: { type: String, enum: ['A', 'B', null], default: null },
    isBye: { type: Boolean, default: false },
    scheduledAt: Date,
    venue: { type: String, trim: true },
    status: {
      type: String,
      enum: { values: MATCH_STATUS, message: 'Invalid match status: {VALUE}' },
      default: 'scheduled',
    },
    result: { type: mongoose.Schema.Types.ObjectId, ref: 'Result', default: null },
  },
  { timestamps: true }
);

// COMPOUND INDEX: fixture list / bracket in order
matchSchema.index({ tournament: 1, round: 1, matchNumber: 1 });
// COMPOUND INDEX: "upcoming matches" (status = scheduled, sorted by date)
matchSchema.index({ status: 1, scheduledAt: 1 });
// SINGLE-FIELD INDEXES: match history of a player/team (either side)
matchSchema.index({ participantA: 1 });
matchSchema.index({ participantB: 1 });

matchSchema.pre('validate', function checkSides() {
  if (this.participantA && this.participantB && String(this.participantA) === String(this.participantB)) {
    this.invalidate('participantB', 'A participant cannot play against itself');
  }
});

matchSchema.set('toJSON', { versionKey: false });

module.exports = mongoose.model('Match', matchSchema);
