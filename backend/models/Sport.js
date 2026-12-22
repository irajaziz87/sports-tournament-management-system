/**
 * sports collection - sport catalogue and sport-specific scoring rules.
 * EMBEDDED: scoringConfig and teamSize (owned, small, always read with the sport).
 * Relationship: ONE-TO-MANY to players, teams and tournaments.
 */
const mongoose = require('mongoose');
const { SPORT_CATEGORIES, SPORT_TYPES, SCORING_TYPES, ACTIVE_STATUS } = require('../utils/constants');

const scoringConfigSchema = new mongoose.Schema(
  {
    setsToWin: { type: Number, min: 1, max: 5 },        // sets-based: badminton 2, tennis 2, volleyball 3
    pointsPerSet: { type: Number, min: 1, max: 100 },   // badminton 21, volleyball 25
    maxOvers: { type: Number, min: 1, max: 50 },        // cricket
    periods: { type: Number, min: 1, max: 8 },          // football 2 halves, basketball 4 quarters
    periodLabel: { type: String, trim: true },          // "Half", "Quarter", "Set"
    allowDraw: { type: Boolean, default: false },       // football / cricket can draw
  },
  { _id: false }
);

const sportSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: [true, 'Sport name is required'],
      unique: true, // UNIQUE INDEX: no duplicate sports
      trim: true,
      maxlength: 40,
    },
    description: { type: String, trim: true, maxlength: 500 },
    category: {
      type: String,
      required: [true, 'Category is required'],
      enum: { values: SPORT_CATEGORIES, message: 'Invalid category: {VALUE}' },
    },
    sportType: {
      type: String,
      required: [true, 'Sport type is required'],
      enum: { values: SPORT_TYPES, message: 'Sport type must be individual or team' },
    },
    scoringType: {
      type: String,
      required: [true, 'Scoring type is required'],
      enum: { values: SCORING_TYPES, message: 'Invalid scoring type: {VALUE}' },
    },
    scoringConfig: { type: scoringConfigSchema, default: () => ({}) },
    teamSize: {
      min: { type: Number, min: 1, default: 1 },
      max: { type: Number, min: 1, default: 1 },
    },
    image: { type: String, default: '/assets/images/sports/default.svg' },
    status: { type: String, enum: ACTIVE_STATUS, default: 'active' },
  },
  { timestamps: true }
);

sportSchema.index({ status: 1 });

sportSchema.pre('validate', function checkTeamSize() {
  if (this.teamSize && this.teamSize.min > this.teamSize.max) {
    this.invalidate('teamSize.min', 'Minimum team size cannot be greater than maximum');
  }
});

module.exports = mongoose.model('Sport', sportSchema);
