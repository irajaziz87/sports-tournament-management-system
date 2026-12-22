/**
 * registrations collection - JUNCTION collection for the MANY-TO-MANY
 * relationship between tournaments and participants (players or teams).
 * It carries its own data (status, seed, payment), so it is a separate
 * collection rather than an embedded array.
 */
const mongoose = require('mongoose');
const { SPORT_TYPES, REGISTRATION_STATUS, PAYMENT_STATUS } = require('../utils/constants');

const registrationSchema = new mongoose.Schema(
  {
    tournament: { type: mongoose.Schema.Types.ObjectId, ref: 'Tournament', required: [true, 'Tournament is required'] },
    participantType: {
      type: String,
      required: true,
      enum: { values: SPORT_TYPES, message: 'Participant type must be individual or team' },
    },
    player: { type: mongoose.Schema.Types.ObjectId, ref: 'Player' },
    team: { type: mongoose.Schema.Types.ObjectId, ref: 'Team' },
    registeredBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    status: {
      type: String,
      enum: { values: REGISTRATION_STATUS, message: 'Invalid registration status: {VALUE}' },
      default: 'pending',
    },
    paymentStatus: { type: String, enum: PAYMENT_STATUS, default: 'unpaid' },
    seed: { type: Number, min: [1, 'Seed must be 1 or higher'] },
    remarks: { type: String, trim: true, maxlength: 300 },
    reviewedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    reviewedAt: Date,
  },
  { timestamps: true }
);

// UNIQUE PARTIAL INDEXES - duplicate registration prevention at database level.
// A player can register for a tournament only once; same for a team.
// The partial filter ignores documents where the field is absent.
registrationSchema.index(
  { tournament: 1, player: 1 },
  { unique: true, partialFilterExpression: { player: { $type: 'objectId' } }, name: 'uniq_tournament_player' }
);
registrationSchema.index(
  { tournament: 1, team: 1 },
  { unique: true, partialFilterExpression: { team: { $type: 'objectId' } }, name: 'uniq_tournament_team' }
);
// COMPOUND INDEX: capacity checks and "pending registrations" lists
registrationSchema.index({ tournament: 1, status: 1 });
registrationSchema.index({ status: 1, createdAt: -1 }); // recent registrations on dashboard

// Individual tournaments need a player; team tournaments need a team - never both
registrationSchema.pre('validate', function checkParticipant() {
  if (this.participantType === 'individual') {
    if (!this.player) this.invalidate('player', 'Player is required for an individual tournament');
    if (this.team) this.invalidate('team', 'A team cannot register for an individual tournament');
  }
  if (this.participantType === 'team') {
    if (!this.team) this.invalidate('team', 'Team is required for a team tournament');
    if (this.player) this.invalidate('player', 'A player cannot register alone for a team tournament');
  }
});

registrationSchema.set('toJSON', { versionKey: false });

module.exports = mongoose.model('Registration', registrationSchema);
