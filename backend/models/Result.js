/**
 * results collection - score details of a completed match.
 * ONE-TO-ONE with matches (unique index on `match`).
 * EMBEDDED: sets[] (badminton/tennis/volleyball), cricket innings, periods[]
 * (football halves, basketball quarters) - owned by the result, read together.
 */
const mongoose = require('mongoose');
const { PARTICIPANT_MODELS, RESULT_TYPES } = require('../utils/constants');

const setScoreSchema = new mongoose.Schema(
  {
    setNumber: { type: Number, required: true, min: 1 },
    a: { type: Number, required: true, min: 0 },
    b: { type: Number, required: true, min: 0 },
  },
  { _id: false }
);

const periodScoreSchema = new mongoose.Schema(
  {
    label: { type: String, required: true, trim: true }, // "1st Half", "Q3"
    a: { type: Number, required: true, min: 0 },
    b: { type: Number, required: true, min: 0 },
  },
  { _id: false }
);

const inningsSchema = new mongoose.Schema(
  {
    runs: { type: Number, min: 0, default: 0 },
    wickets: { type: Number, min: 0, max: [10, 'Wickets cannot exceed 10'], default: 0 },
    overs: { type: Number, min: 0, default: 0 }, // 19.4 = 19 overs 4 balls
  },
  { _id: false }
);

const resultSchema = new mongoose.Schema(
  {
    match: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Match',
      required: [true, 'Match is required'],
      unique: true, // UNIQUE INDEX: one result per match (1:1), prevents double scoring
    },
    tournament: { type: mongoose.Schema.Types.ObjectId, ref: 'Tournament', required: true },
    participantModel: { type: String, enum: PARTICIPANT_MODELS, required: true },
    participantA: { type: mongoose.Schema.Types.ObjectId, refPath: 'participantModel' },
    participantB: { type: mongoose.Schema.Types.ObjectId, refPath: 'participantModel' },
    scoreA: { type: Number, default: 0, min: [0, 'Score cannot be negative'] }, // sets won / goals / runs / points
    scoreB: { type: Number, default: 0, min: [0, 'Score cannot be negative'] },
    sets: { type: [setScoreSchema], default: undefined },
    periods: { type: [periodScoreSchema], default: undefined },
    cricket: {
      type: new mongoose.Schema({ a: inningsSchema, b: inningsSchema }, { _id: false }),
      default: undefined,
    },
    winner: { type: mongoose.Schema.Types.ObjectId, refPath: 'participantModel', default: null },
    loser: { type: mongoose.Schema.Types.ObjectId, refPath: 'participantModel', default: null },
    isDraw: { type: Boolean, default: false },
    resultType: { type: String, enum: { values: RESULT_TYPES, message: 'Invalid result type: {VALUE}' }, default: 'normal' },
    notes: { type: String, trim: true, maxlength: 300 },
    recordedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: true }
);

resultSchema.index({ tournament: 1 });          // standings aggregation per tournament
resultSchema.index({ winner: 1 });              // "most wins" rankings
resultSchema.index({ participantModel: 1, createdAt: -1 });

resultSchema.pre('validate', function checkOutcome() {
  const sides = [this.participantA, this.participantB].filter(Boolean).map(String);
  if (this.isDraw) {
    if (this.winner || this.loser) this.invalidate('winner', 'A drawn match cannot have a winner');
    return;
  }
  if (this.resultType === 'abandoned') return;
  if (!this.winner) {
    this.invalidate('winner', 'Winner is required unless the match is a draw or abandoned');
  } else if (!sides.includes(String(this.winner))) {
    this.invalidate('winner', 'Winner must be one of the two participants');
  }
});

resultSchema.set('toJSON', { versionKey: false });

module.exports = mongoose.model('Result', resultSchema);
