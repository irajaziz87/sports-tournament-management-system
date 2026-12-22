/**
 * Allowed values (enums) shared by models, controllers and services.
 * Keeping them in one place guarantees the same rules everywhere.
 */
module.exports = Object.freeze({
  ROLES: ['admin', 'player', 'viewer'],

  SPORT_CATEGORIES: ['Racket', 'Field', 'Court', 'Bat & Ball'],
  SPORT_TYPES: ['individual', 'team'],
  SCORING_TYPES: ['sets', 'goals', 'runs', 'points'],
  ACTIVE_STATUS: ['active', 'inactive'],

  GENDERS: ['Male', 'Female', 'Other'],
  PLAYER_STATUS: ['active', 'inactive', 'suspended'],

  TOURNAMENT_FORMATS: ['knockout', 'round_robin', 'league', 'group_stage'],
  TOURNAMENT_STATUS: ['upcoming', 'registration_open', 'ongoing', 'completed', 'cancelled'],

  REGISTRATION_STATUS: ['pending', 'approved', 'rejected', 'withdrawn'],
  PAYMENT_STATUS: ['unpaid', 'paid', 'waived'],

  PARTICIPANT_MODELS: ['Player', 'Team'],
  MATCH_STATUS: ['scheduled', 'live', 'completed', 'postponed', 'cancelled'],
  RESULT_TYPES: ['normal', 'walkover', 'bye', 'abandoned'],

  NOTIFICATION_TYPES: ['registration', 'approval', 'rejection', 'match', 'result', 'system'],
  ENTITY_TYPES: ['User', 'Sport', 'Player', 'Team', 'Tournament', 'Registration', 'Match', 'Result'],
});
