/**
 * collections.js - creates all 10 collections with DATABASE-LEVEL validation ($jsonSchema).
 *
 * Run (from the project folder):
 *   mongosh "mongodb://127.0.0.1:27017/?replicaSet=rs0" --quiet database/collections.js
 *
 * SAFE: everything is created in a separate practice database "sports_tournament_lab".
 * The real app database (sports_tournament_db) is NOT touched - the app creates its own
 * collections through Mongoose (`npm run seed`) and validates in the Mongoose schemas.
 *
 * Two layers of validation in this project:
 *   1. Mongoose schemas (backend/models)      - checked by the Node.js app before writing
 *   2. MongoDB $jsonSchema validators (here)  - checked by the database server itself,
 *      so even a script or mongosh user cannot insert bad data
 */
const LAB = 'sports_tournament_lab';
const lab = db.getSiblingDB(LAB);

print(`\n=== collections.js  (database: ${LAB}) ===`);
lab.dropDatabase();
print('Dropped old practice database.\n');

// ---------- small building blocks for the schemas ----------
const id = { bsonType: 'objectId' };
const idOrNull = { bsonType: ['objectId', 'null'] };
const date = { bsonType: 'date' };
const bool = { bsonType: 'bool' };
const text = (min, max) => ({ bsonType: 'string', ...(min !== undefined && { minLength: min }), ...(max !== undefined && { maxLength: max }) });
const num = (min, max) => ({ bsonType: 'number', ...(min !== undefined && { minimum: min }), ...(max !== undefined && { maximum: max }) });
const oneOf = (...values) => ({ enum: values });
const EMAIL = { bsonType: 'string', pattern: '^\\S+@\\S+\\.\\S+$' };
const stats = {
  bsonType: 'object',
  properties: {
    matchesPlayed: num(0), wins: num(0), losses: num(0), draws: num(0), tournamentsPlayed: num(0), tournamentsWon: num(0),
  },
};

function create(name, schema, options = {}) {
  lab.createCollection(name, {
    validator: { $jsonSchema: schema, ...(options.expr && { $expr: options.expr }) },
    validationLevel: 'strict', // check every insert and update
    validationAction: 'error', // reject invalid documents (instead of only warning)
    ...(options.capped && { capped: true, size: options.capped.size, max: options.capped.max }),
  });
  print(`  created ${name.padEnd(14)} ${options.capped ? '(CAPPED) ' : ''}${options.expr ? '(+ $expr rule) ' : ''}required: ${schema.required.join(', ')}`);
}

// ---------- the 10 collections ----------
create('users', {
  bsonType: 'object',
  required: ['name', 'email', 'password', 'role'],
  properties: {
    name: text(2, 60), email: EMAIL, password: text(6),
    role: oneOf('admin', 'player', 'viewer'),
    player: idOrNull, // ONE-TO-ONE link to players
    avatar: text(), isActive: bool, lastLogin: date,
  },
});

create('sports', {
  bsonType: 'object',
  required: ['name', 'category', 'sportType', 'scoringType'],
  properties: {
    name: text(1, 40), description: text(0, 500),
    category: oneOf('Racket', 'Field', 'Court', 'Bat & Ball'),
    sportType: oneOf('individual', 'team'),
    scoringType: oneOf('sets', 'goals', 'runs', 'points'),
    scoringConfig: { // EMBEDDED document
      bsonType: 'object',
      properties: { setsToWin: num(1, 5), pointsPerSet: num(1, 100), maxOvers: num(1, 50), periods: num(1, 8), periodLabel: text(), allowDraw: bool },
    },
    teamSize: { bsonType: 'object', properties: { min: num(1), max: num(1) } },
    image: text(), status: oneOf('active', 'inactive'),
  },
}, { expr: { $lte: [{ $ifNull: ['$teamSize.min', 1] }, { $ifNull: ['$teamSize.max', 1] }] } }); // min squad <= max squad

create('players', {
  bsonType: 'object',
  required: ['name', 'email', 'age', 'gender', 'city', 'sport'],
  properties: {
    user: idOrNull, name: text(1, 60), email: EMAIL,
    phone: { bsonType: 'string', pattern: '^[0-9+\\- ]{7,15}$' },
    age: num(8, 70), gender: oneOf('Male', 'Female', 'Other'), city: text(1),
    sport: id, // ONE-TO-MANY: many players -> one sport
    profilePicture: text(), registrationDate: date,
    status: oneOf('active', 'inactive', 'suspended'), stats,
  },
});

create('teams', {
  bsonType: 'object',
  required: ['name', 'sport', 'members'],
  properties: {
    name: text(1, 60), logo: text(), sport: id,
    coach: { bsonType: 'object', properties: { name: text(0, 60), phone: text(), email: text() } },
    captain: idOrNull,
    members: { // MANY-TO-MANY: array of player references
      bsonType: 'array',
      items: {
        bsonType: 'object',
        required: ['player'],
        properties: { player: id, position: text(0, 30), jerseyNumber: num(0, 99), joinedAt: date },
      },
    },
    status: oneOf('active', 'inactive'), stats,
  },
});

create('tournaments', {
  bsonType: 'object',
  required: ['name', 'sport', 'participantType', 'location', 'startDate', 'endDate', 'registrationDeadline', 'maxParticipants', 'format', 'status'],
  properties: {
    name: text(1, 100), sport: id, participantType: oneOf('individual', 'team'), description: text(0, 1000),
    location: { bsonType: 'object', required: ['venue', 'city'], properties: { venue: text(1), city: text(1) } },
    banner: text(), startDate: date, endDate: date, registrationDeadline: date,
    maxParticipants: num(2, 64), entryFee: num(0),
    format: oneOf('knockout', 'round_robin', 'league', 'group_stage'),
    status: oneOf('upcoming', 'registration_open', 'ongoing', 'completed', 'cancelled'),
    settings: { bsonType: 'object', properties: { legs: oneOf(1, 2), groupCount: num(1, 8), qualifiersPerGroup: num(1, 4) } },
    standings: { // EMBEDDED points table
      bsonType: 'array',
      items: {
        bsonType: 'object',
        required: ['participantModel', 'participant'],
        properties: { participantModel: oneOf('Player', 'Team'), participant: id, played: num(0), won: num(0), drawn: num(0), lost: num(0), points: num() },
      },
    },
    fixturesGenerated: bool, currentRound: num(0),
    winnerModel: oneOf('Player', 'Team'), winner: idOrNull, createdBy: id,
  },
}, {
  // cross-field rule that $jsonSchema alone cannot express: deadline <= start <= end
  expr: { $and: [{ $lte: ['$registrationDeadline', '$startDate'] }, { $lte: ['$startDate', '$endDate'] }] },
});

create('registrations', {
  bsonType: 'object',
  required: ['tournament', 'participantType', 'status'],
  properties: {
    tournament: id, participantType: oneOf('individual', 'team'),
    player: id, team: id, registeredBy: id,
    status: oneOf('pending', 'approved', 'rejected', 'withdrawn'),
    paymentStatus: oneOf('unpaid', 'paid', 'waived'),
    seed: num(1), remarks: text(0, 300), reviewedBy: id, reviewedAt: date,
  },
  // JUNCTION rule: exactly one of player / team
  oneOf: [
    { required: ['player'], not: { required: ['team'] } },
    { required: ['team'], not: { required: ['player'] } },
  ],
});

create('matches', {
  bsonType: 'object',
  required: ['tournament', 'sport', 'participantModel', 'round', 'matchNumber', 'status'],
  properties: {
    tournament: id, sport: id,
    participantModel: oneOf('Player', 'Team'), // POLYMORPHIC reference
    participantA: idOrNull, participantB: idOrNull,
    round: num(1), roundName: text(), group: { bsonType: ['string', 'null'] },
    stage: oneOf('league', 'group', 'knockout'), leg: oneOf(1, 2), matchNumber: num(1),
    nextMatch: idOrNull, nextSlot: oneOf('A', 'B', null), // SELF-REFERENCE (bracket)
    isBye: bool, scheduledAt: date, venue: text(),
    status: oneOf('scheduled', 'live', 'completed', 'postponed', 'cancelled'),
    result: idOrNull,
  },
}, { expr: { $or: [{ $eq: ['$participantA', null] }, { $ne: ['$participantA', '$participantB'] }] } }); // nobody plays themself

const setScore = { bsonType: 'object', required: ['a', 'b'], properties: { setNumber: num(1), a: num(0), b: num(0) } };
const innings = { bsonType: 'object', properties: { runs: num(0), wickets: num(0, 10), overs: num(0) } };
create('results', {
  bsonType: 'object',
  required: ['match', 'tournament', 'participantModel', 'scoreA', 'scoreB', 'resultType'],
  properties: {
    match: id, tournament: id, participantModel: oneOf('Player', 'Team'),
    participantA: id, participantB: id, scoreA: num(0), scoreB: num(0),
    sets: { bsonType: 'array', items: setScore },
    periods: { bsonType: 'array', items: { bsonType: 'object', required: ['label', 'a', 'b'], properties: { label: text(1), a: num(0), b: num(0) } } },
    cricket: { bsonType: 'object', properties: { a: innings, b: innings } },
    winner: idOrNull, loser: idOrNull, isDraw: bool,
    resultType: oneOf('normal', 'walkover', 'bye', 'abandoned'),
    notes: text(0, 300), recordedBy: id,
  },
});

create('notifications', {
  bsonType: 'object',
  required: ['user', 'type', 'title', 'message', 'isRead'],
  properties: {
    user: id, type: oneOf('registration', 'approval', 'rejection', 'match', 'result', 'system'),
    title: text(1, 100), message: text(1, 500), link: text(), tournament: id, isRead: bool, createdAt: date,
  },
});

create('activities', {
  bsonType: 'object',
  required: ['action', 'entityType', 'description'],
  properties: {
    actor: id, actorName: text(),
    action: oneOf('created', 'updated', 'deleted', 'registered', 'approved', 'rejected', 'generated', 'completed', 'login'),
    entityType: oneOf('User', 'Sport', 'Player', 'Team', 'Tournament', 'Registration', 'Match', 'Result'),
    entityId: id, description: text(1, 300), createdAt: date,
  },
}, { capped: { size: 1024 * 1024, max: 1000 } }); // CAPPED: fixed size, oldest entries overwritten

// ---------- prove that the validators work ----------
print('\n--- Validation demo ---');
function attempt(label, fn) {
  try {
    fn();
    print(`  ACCEPTED  ${label}`);
  } catch (e) {
    print(`  REJECTED  ${label}  ->  ${e.code === 121 ? 'DocumentValidationFailure' : e.code} (${explain(e.errInfo?.details) || e.message})`);
  }
}

/** Pulls the failing field names / rule names out of MongoDB's error details */
function explain(details) {
  const found = [];
  (function walk(node) {
    if (Array.isArray(node)) { node.forEach(walk); return; }
    if (!node || typeof node !== 'object') return;
    if (node.propertyName) found.push(node.propertyName);
    if (node.missingProperties) found.push(`missing ${[].concat(node.missingProperties).join('/')}`);
    if (node.operatorName && !['$jsonSchema', 'properties', 'required', '$and', 'items', 'not'].includes(node.operatorName)) found.push(node.operatorName);
    Object.values(node).forEach(walk);
  }(details));
  return [...new Set(found)].join(', ');
}

const sportId = ObjectId();
attempt('valid sport "Badminton"', () => lab.sports.insertOne({ _id: sportId, name: 'Badminton', category: 'Racket', sportType: 'individual', scoringType: 'sets', scoringConfig: { setsToWin: 2, pointsPerSet: 21 }, teamSize: { min: 1, max: 1 }, status: 'active' }));
attempt('sport with category "Water" (not in enum)', () => lab.sports.insertOne({ name: 'Swimming', category: 'Water', sportType: 'individual', scoringType: 'points' }));
attempt('sport with squad min 11 > max 5 ($expr rule)', () => lab.sports.insertOne({ name: 'Cricket', category: 'Bat & Ball', sportType: 'team', scoringType: 'runs', teamSize: { min: 11, max: 5 } }));
attempt('valid player, age 22', () => lab.players.insertOne({ name: 'Ali Khan', email: 'ali@example.com', age: 22, gender: 'Male', city: 'Lahore', sport: sportId, status: 'active' }));
attempt('player aged 5 (minimum is 8)', () => lab.players.insertOne({ name: 'Kid', email: 'kid@example.com', age: 5, gender: 'Male', city: 'Lahore', sport: sportId }));
attempt('player without city (required)', () => lab.players.insertOne({ name: 'No City', email: 'nc@example.com', age: 30, gender: 'Female', sport: sportId }));
attempt('player with bad email', () => lab.players.insertOne({ name: 'Bad Mail', email: 'not-an-email', age: 30, gender: 'Female', city: 'Multan', sport: sportId }));
const day = (n) => new Date(Date.now() + n * 864e5);
const tour = { name: 'Lab Cup', sport: sportId, participantType: 'individual', location: { venue: 'Hall', city: 'Lahore' }, maxParticipants: 8, format: 'knockout', status: 'upcoming' };
attempt('tournament with deadline < start < end', () => lab.tournaments.insertOne({ ...tour, registrationDeadline: day(1), startDate: day(3), endDate: day(5) }));
attempt('tournament ending before it starts ($expr rule)', () => lab.tournaments.insertOne({ ...tour, name: 'Backwards Cup', registrationDeadline: day(1), startDate: day(5), endDate: day(3) }));
attempt('tournament for 100 participants (max 64)', () => lab.tournaments.insertOne({ ...tour, name: 'Huge Cup', maxParticipants: 100, registrationDeadline: day(1), startDate: day(3), endDate: day(5) }));
attempt('registration with player only', () => lab.registrations.insertOne({ tournament: ObjectId(), participantType: 'individual', player: ObjectId(), status: 'pending' }));
attempt('registration with BOTH player and team (oneOf)', () => lab.registrations.insertOne({ tournament: ObjectId(), participantType: 'team', player: ObjectId(), team: ObjectId(), status: 'pending' }));
const p = ObjectId();
attempt('match where a player plays themself ($expr rule)', () => lab.matches.insertOne({ tournament: ObjectId(), sport: sportId, participantModel: 'Player', participantA: p, participantB: p, round: 1, matchNumber: 1, status: 'scheduled' }));
attempt('result with 11 wickets', () => lab.results.insertOne({ match: ObjectId(), tournament: ObjectId(), participantModel: 'Team', scoreA: 150, scoreB: 120, resultType: 'normal', cricket: { a: { runs: 150, wickets: 11, overs: 20 } } }));
attempt('update: set a player age to 99', () => lab.players.updateOne({ email: 'ali@example.com' }, { $set: { age: 99 } }));

print('\n--- Collection options (getCollectionInfos) ---');
lab.getCollectionInfos().sort((a, b) => a.name.localeCompare(b.name)).forEach((c) => {
  const o = c.options;
  print(`  ${c.name.padEnd(14)} validator: ${o.validator ? 'yes' : 'no '}  level: ${o.validationLevel}  ${o.capped ? `capped: ${o.size} bytes / max ${o.max} docs` : ''}`);
});
print('\nDone. Next: mongosh ... database/indexes.js\n');
