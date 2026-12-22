/**
 * tournaments collection.
 * REFERENCES: sport, createdBy (user), winner (Player or Team via refPath).
 * EMBEDDED: location, settings, standings[] (bounded by maxParticipants <= 64,
 * always shown with the tournament, updated in the same transaction as results).
 */
const mongoose = require('mongoose');
const {
  SPORT_TYPES, TOURNAMENT_FORMATS, TOURNAMENT_STATUS, PARTICIPANT_MODELS,
} = require('../utils/constants');

const settingsSchema = new mongoose.Schema(
  {
    pointsForWin: { type: Number, default: 3, min: 0 },
    pointsForDraw: { type: Number, default: 1, min: 0 },
    pointsForLoss: { type: Number, default: 0, min: 0 },
    legs: { type: Number, default: 1, enum: [1, 2] },               // league: 2 = home & away
    groupCount: { type: Number, default: 2, min: 1, max: 8 },       // group stage
    qualifiersPerGroup: { type: Number, default: 2, min: 1, max: 4 },
    thirdPlaceMatch: { type: Boolean, default: false },
  },
  { _id: false }
);

const standingSchema = new mongoose.Schema(
  {
    participantModel: { type: String, enum: PARTICIPANT_MODELS, required: true },
    participant: { type: mongoose.Schema.Types.ObjectId, refPath: 'standings.participantModel', required: true },
    group: { type: String, default: null },
    played: { type: Number, default: 0, min: 0 },
    won: { type: Number, default: 0, min: 0 },
    drawn: { type: Number, default: 0, min: 0 },
    lost: { type: Number, default: 0, min: 0 },
    scoreFor: { type: Number, default: 0, min: 0 },
    scoreAgainst: { type: Number, default: 0, min: 0 },
    scoreDiff: { type: Number, default: 0 },
    points: { type: Number, default: 0 },
  },
  { _id: false }
);

const tournamentSchema = new mongoose.Schema(
  {
    name: { type: String, required: [true, 'Tournament name is required'], trim: true, maxlength: 100 },
    sport: { type: mongoose.Schema.Types.ObjectId, ref: 'Sport', required: [true, 'Sport is required'] },
    participantType: {
      type: String,
      required: true,
      enum: { values: SPORT_TYPES, message: 'Participant type must be individual or team' },
    },
    description: { type: String, trim: true, maxlength: 1000 },
    location: {
      venue: { type: String, required: [true, 'Venue is required'], trim: true },
      city: { type: String, required: [true, 'City is required'], trim: true },
    },
    banner: { type: String, default: '/assets/images/banners/default.svg' },
    startDate: { type: Date, required: [true, 'Start date is required'] },
    endDate: { type: Date, required: [true, 'End date is required'] },
    registrationDeadline: { type: Date, required: [true, 'Registration deadline is required'] },
    maxParticipants: {
      type: Number,
      required: [true, 'Maximum participants is required'],
      min: [2, 'A tournament needs at least 2 participants'],
      max: [64, 'Maximum 64 participants allowed'],
    },
    format: {
      type: String,
      required: [true, 'Format is required'],
      enum: { values: TOURNAMENT_FORMATS, message: 'Invalid format: {VALUE}' },
    },
    entryFee: { type: Number, default: 0, min: [0, 'Entry fee cannot be negative'] },
    status: {
      type: String,
      enum: { values: TOURNAMENT_STATUS, message: 'Invalid status: {VALUE}' },
      default: 'upcoming',
    },
    settings: { type: settingsSchema, default: () => ({}) },
    standings: { type: [standingSchema], default: [] },
    fixturesGenerated: { type: Boolean, default: false },
    currentRound: { type: Number, default: 0, min: 0 },
    winnerModel: { type: String, enum: PARTICIPANT_MODELS },
    winner: { type: mongoose.Schema.Types.ObjectId, refPath: 'winnerModel', default: null },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: true }
);

// COMPOUND INDEX: dashboard lists ("upcoming tournaments ordered by date")
tournamentSchema.index({ status: 1, startDate: 1 });
tournamentSchema.index({ sport: 1 });
// TEXT INDEX: tournament search
tournamentSchema.index({ name: 'text', description: 'text' }, { weights: { name: 5, description: 1 }, name: 'tournament_text' });

// Cross-field date validation:  registrationDeadline <= startDate <= endDate
tournamentSchema.pre('validate', function checkDates() {
  if (this.startDate && this.endDate && this.endDate < this.startDate) {
    this.invalidate('endDate', 'End date must be on or after the start date');
  }
  if (this.registrationDeadline && this.startDate && this.registrationDeadline > this.startDate) {
    this.invalidate('registrationDeadline', 'Registration deadline must be on or before the start date');
  }
});

// 'Player' or 'Team' - used for matches/results refPath
tournamentSchema.virtual('participantModel').get(function participantModel() {
  return this.participantType === 'team' ? 'Team' : 'Player';
});
tournamentSchema.virtual('isRegistrationOpen').get(function isOpen() {
  return this.status === 'registration_open' && new Date() <= this.registrationDeadline;
});
tournamentSchema.set('toJSON', { virtuals: true, versionKey: false });

module.exports = mongoose.model('Tournament', tournamentSchema);
