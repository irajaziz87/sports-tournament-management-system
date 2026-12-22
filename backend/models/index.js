/**
 * Loads every model once so they are all registered with Mongoose
 * (needed for populate/refPath) and can be imported from one place:
 *   const { Player, Team } = require('../models');
 */
module.exports = {
  User: require('./User'),
  Sport: require('./Sport'),
  Player: require('./Player'),
  Team: require('./Team'),
  Tournament: require('./Tournament'),
  Registration: require('./Registration'),
  Match: require('./Match'),
  Result: require('./Result'),
  Notification: require('./Notification'),
  Activity: require('./Activity'),
};
