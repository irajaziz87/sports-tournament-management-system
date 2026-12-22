/**
 * 7 tournaments - every status, all four formats. Only the finished Lahore Badminton Open is full;
 * the two newest ones (badminton + tennis) are open for registration with free places.
 *
 * Dates are OFFSETS IN DAYS from the day the seed runs, so the demo data always looks
 * current (an "open" tournament always has a deadline in the future).
 *
 * registrations: participant = player email (individual) or team name (team).
 * results: keyed by matchNumber, in the order seed.js generates fixtures:
 *   - knockout (8): standard seeding -> M1 1v8, M2 4v5, M3 2v7, M4 3v6, M5 W1vW2, M6 W3vW4, M7 final
 *   - round robin / league (circle method, 4 participants):
 *       round 1: M1 1v4, M2 2v3   round 2: M3 1v3, M4 4v2   round 3: M5 1v2, M6 3v4
 *       league leg 2 repeats rounds 1-3 as rounds 4-6 with home/away swapped (M7-M12)
 *   sets:    [[a, b], ...] games/sets won per set   (scoreA = sets won by side A)
 *   periods: [[a, b], ...] goals/points per period  (scoreA = total of side A)
 */
module.exports = [
  {
    name: 'Lahore Badminton Open 2026',
    sport: 'Badminton',
    description: 'Eight of the best badminton players from across Pakistan compete in a single-elimination bracket.',
    location: { venue: 'Punjab Sports Complex - Hall B', city: 'Lahore' },
    banner: '/assets/images/banners/badminton.svg',
    days: { deadline: -35, start: -30, end: -28 },
    roundEveryDays: 1,
    maxParticipants: 8,
    format: 'knockout',
    entryFee: 500,
    status: 'completed',
    settings: { thirdPlaceMatch: false },
    registrations: [
      { participant: 'ali.khan@sports.com', seed: 1, status: 'approved', paymentStatus: 'paid' },
      { participant: 'sara.ahmed@sports.com', seed: 2, status: 'approved', paymentStatus: 'paid' },
      { participant: 'hamza.malik@sports.com', seed: 3, status: 'approved', paymentStatus: 'paid' },
      { participant: 'ayesha.siddiqui@sports.com', seed: 4, status: 'approved', paymentStatus: 'paid' },
      { participant: 'usman.tariq@sports.com', seed: 5, status: 'approved', paymentStatus: 'paid' },
      { participant: 'fatima.noor@sports.com', seed: 6, status: 'approved', paymentStatus: 'waived' },
      { participant: 'bilal.raza@sports.com', seed: 7, status: 'approved', paymentStatus: 'paid' },
      { participant: 'zainab.hussain@sports.com', seed: 8, status: 'approved', paymentStatus: 'paid' },
    ],
    results: {
      1: { sets: [[21, 15], [21, 12]] },             // Ali beat Zainab
      2: { sets: [[18, 21], [21, 19], [17, 21]] },   // Usman (5) upset Ayesha (4)
      3: { sets: [[21, 14], [19, 21], [21, 16]] },   // Sara beat Bilal
      4: { sets: [[21, 17], [21, 19]] },             // Hamza beat Fatima
      5: { sets: [[21, 18], [21, 16]] },             // SF: Ali beat Usman
      6: { sets: [[21, 19], [17, 21], [21, 18]] },   // SF: Sara beat Hamza
      7: { sets: [[21, 19], [22, 20]] },             // Final: Ali beat Sara
    },
  },
  {
    name: 'Islamabad Tennis Masters',
    sport: 'Tennis',
    description: 'Round-robin event: every player meets every other player once. Top of the table wins.',
    location: { venue: 'Islamabad Club Courts', city: 'Islamabad' },
    banner: '/assets/images/banners/tennis.svg',
    days: { deadline: -7, start: -3, end: 1 },
    roundEveryDays: 2,
    maxParticipants: 6,
    format: 'round_robin',
    entryFee: 1000,
    status: 'ongoing',
    settings: { pointsForWin: 3, pointsForDraw: 0, pointsForLoss: 0 },
    registrations: [
      { participant: 'omar.farooq@sports.com', seed: 1, status: 'approved', paymentStatus: 'paid' },
      { participant: 'hira.javed@sports.com', seed: 2, status: 'approved', paymentStatus: 'paid' },
      { participant: 'saad.qureshi@sports.com', seed: 3, status: 'approved', paymentStatus: 'paid' },
      { participant: 'mahnoor.iqbal@sports.com', seed: 4, status: 'approved', paymentStatus: 'unpaid' },
    ],
    results: {
      1: { sets: [[6, 3], [6, 4]] },          // Omar beat Mahnoor
      2: { sets: [[4, 6], [6, 3], [7, 5]] },  // Hira beat Saad
      3: { sets: [[6, 7], [4, 6]] },          // Saad beat Omar
      4: { sets: [[2, 6], [1, 6]] },          // Hira beat Mahnoor
      // round 3 (M5, M6) still scheduled
    },
  },
  {
    name: 'Inter-City Football League 2026',
    sport: 'Football',
    description: 'Double round-robin league (home and away). 3 points for a win, 1 for a draw.',
    location: { venue: 'National Hockey Stadium Ground', city: 'Lahore' },
    banner: '/assets/images/banners/football.svg',
    days: { deadline: -16, start: -9, end: 17 },
    roundEveryDays: 5,
    maxParticipants: 6,
    format: 'league',
    entryFee: 5000,
    status: 'ongoing',
    settings: { pointsForWin: 3, pointsForDraw: 1, pointsForLoss: 0, legs: 2 },
    registrations: [
      { participant: 'Lahore Lions', seed: 1, status: 'approved', paymentStatus: 'paid' },
      { participant: 'Karachi Sharks', seed: 2, status: 'approved', paymentStatus: 'paid' },
      { participant: 'Islamabad Eagles', seed: 3, status: 'approved', paymentStatus: 'paid' },
      { participant: 'Multan Falcons', seed: 4, status: 'approved', paymentStatus: 'paid' },
    ],
    results: {
      1: { periods: [[2, 0], [1, 1]] },  // Lions 3-1 Falcons
      2: { periods: [[1, 1], [1, 1]] },  // Sharks 2-2 Eagles (draw)
      3: { periods: [[0, 1], [1, 1]] },  // Lions 1-2 Eagles
      4: { periods: [[0, 0], [0, 1]] },  // Falcons 0-1 Sharks
    },
  },
  {
    name: 'National Table Tennis Championship',
    sport: 'Table Tennis',
    description: 'Group stage followed by knockouts. Registration is open - admins review each entry.',
    location: { venue: 'Pakistan Sports Board Arena', city: 'Islamabad' },
    banner: '/assets/images/banners/table-tennis.svg',
    days: { deadline: 10, start: 14, end: 16 },
    maxParticipants: 16,
    format: 'group_stage',
    entryFee: 300,
    status: 'registration_open',
    settings: { groupCount: 2, qualifiersPerGroup: 2 },
    registrations: [
      { participant: 'ahmed.shah@sports.com', seed: 1, status: 'approved', paymentStatus: 'paid' },
      { participant: 'iqra.aslam@sports.com', seed: 2, status: 'approved', paymentStatus: 'paid' },
      { participant: 'daniyal.butt@sports.com', status: 'pending', paymentStatus: 'unpaid' },
      { participant: 'maryam.khalid@sports.com', status: 'rejected', paymentStatus: 'unpaid', remarks: 'Entry fee not received before review.' },
    ],
  },
  {
    name: 'Basketball Summer Slam',
    sport: 'Basketball',
    description: 'Knockout basketball cup for club teams. Registration opens soon.',
    location: { venue: 'Liaquat Gymnasium', city: 'Rawalpindi' },
    banner: '/assets/images/banners/basketball.svg',
    days: { deadline: 40, start: 45, end: 48 },
    maxParticipants: 8,
    format: 'knockout',
    entryFee: 3000,
    status: 'upcoming',
    settings: { thirdPlaceMatch: true },
    registrations: [],
  },
  {
    name: 'Punjab Badminton Championship 2027',
    sport: 'Badminton',
    description: 'Open knockout championship for badminton players. Registration is open - every entry is reviewed by an admin.',
    location: { venue: 'Punjab Sports Complex - Hall A', city: 'Lahore' },
    banner: '/assets/images/banners/badminton.svg',
    days: { deadline: 12, start: 15, end: 17 },
    maxParticipants: 16,
    format: 'knockout',
    entryFee: 400,
    status: 'registration_open',
    settings: { thirdPlaceMatch: true },
    registrations: [
      { participant: 'ali.khan@sports.com', seed: 1, status: 'approved', paymentStatus: 'paid' },
      { participant: 'sara.ahmed@sports.com', seed: 2, status: 'approved', paymentStatus: 'paid' },
      { participant: 'hamza.malik@sports.com', status: 'approved', paymentStatus: 'paid' },
      { participant: 'usman.tariq@sports.com', status: 'approved', paymentStatus: 'unpaid' },
      { participant: 'bilal.raza@sports.com', status: 'approved', paymentStatus: 'paid' },
      { participant: 'zainab.hussain@sports.com', status: 'pending', paymentStatus: 'unpaid' },
    ],
  },
  {
    name: 'Karachi Tennis Open 2027',
    sport: 'Tennis',
    description: 'Knockout tennis event on hard courts. Places are still available.',
    location: { venue: 'Karachi Gymkhana Courts', city: 'Karachi' },
    banner: '/assets/images/banners/tennis.svg',
    days: { deadline: 8, start: 11, end: 13 },
    maxParticipants: 8,
    format: 'knockout',
    entryFee: 800,
    status: 'registration_open',
    settings: { thirdPlaceMatch: false },
    registrations: [
      { participant: 'omar.farooq@sports.com', seed: 1, status: 'approved', paymentStatus: 'paid' },
      { participant: 'hira.javed@sports.com', seed: 2, status: 'approved', paymentStatus: 'paid' },
      { participant: 'saad.qureshi@sports.com', status: 'pending', paymentStatus: 'unpaid' },
    ],
  },
];
