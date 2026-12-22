/**
 * 5 teams. Members are referenced by player email (replaced by ObjectIds in seed.js).
 *
 * MANY-TO-MANY demo: a player's `sport` is only their PRIMARY sport, and one player can be
 * in several teams - e.g. Hassan Ali plays for Lahore Lions (football) AND
 * Rawalpindi Rockets (basketball).
 */
module.exports = [
  {
    name: 'Lahore Lions',
    sport: 'Football',
    logo: '/assets/images/teams/lions.svg',
    coach: { name: 'Imran Nazir', phone: '0345-1000001', email: 'imran.coach@sports.com' },
    captain: 'hassan.ali@sports.com',
    members: [
      { player: 'hassan.ali@sports.com', position: 'Striker', jerseyNumber: 9 },
      { player: 'ali.khan@sports.com', position: 'Midfielder', jerseyNumber: 8 },
      { player: 'hamza.malik@sports.com', position: 'Defender', jerseyNumber: 4 },
      { player: 'omar.farooq@sports.com', position: 'Goalkeeper', jerseyNumber: 1 },
      { player: 'ahmed.shah@sports.com', position: 'Winger', jerseyNumber: 7 },
    ],
  },
  {
    name: 'Karachi Sharks',
    sport: 'Football',
    logo: '/assets/images/teams/sharks.svg',
    coach: { name: 'Shahid Afzal', phone: '0345-1000002', email: 'shahid.coach@sports.com' },
    captain: 'talha.anwar@sports.com',
    members: [
      { player: 'talha.anwar@sports.com', position: 'Striker', jerseyNumber: 10 },
      { player: 'usman.tariq@sports.com', position: 'Midfielder', jerseyNumber: 6 },
      { player: 'bilal.raza@sports.com', position: 'Defender', jerseyNumber: 5 },
      { player: 'saad.qureshi@sports.com', position: 'Goalkeeper', jerseyNumber: 1 },
      { player: 'daniyal.butt@sports.com', position: 'Winger', jerseyNumber: 11 },
    ],
  },
  {
    name: 'Islamabad Eagles',
    sport: 'Football',
    logo: '/assets/images/teams/eagles.svg',
    coach: { name: 'Nadia Karim', phone: '0345-1000003', email: 'nadia.coach@sports.com' },
    captain: 'junaid.akhtar@sports.com',
    members: [
      { player: 'junaid.akhtar@sports.com', position: 'Striker', jerseyNumber: 9 },
      { player: 'sara.ahmed@sports.com', position: 'Midfielder', jerseyNumber: 8 },
      { player: 'ayesha.siddiqui@sports.com', position: 'Defender', jerseyNumber: 3 },
      { player: 'hira.javed@sports.com', position: 'Goalkeeper', jerseyNumber: 1 },
      { player: 'iqra.aslam@sports.com', position: 'Winger', jerseyNumber: 7 },
    ],
  },
  {
    name: 'Multan Falcons',
    sport: 'Football',
    logo: '/assets/images/teams/falcons.svg',
    coach: { name: 'Kamran Akmal', phone: '0345-1000004', email: 'kamran.coach@sports.com' },
    captain: 'waqas.ahmed@sports.com',
    members: [
      { player: 'waqas.ahmed@sports.com', position: 'Striker', jerseyNumber: 10 },
      { player: 'fatima.noor@sports.com', position: 'Midfielder', jerseyNumber: 6 },
      { player: 'zainab.hussain@sports.com', position: 'Defender', jerseyNumber: 2 },
      { player: 'mahnoor.iqbal@sports.com', position: 'Goalkeeper', jerseyNumber: 1 },
      { player: 'maryam.khalid@sports.com', position: 'Winger', jerseyNumber: 11 },
    ],
  },
  {
    name: 'Rawalpindi Rockets',
    sport: 'Basketball',
    logo: '/assets/images/teams/rockets.svg',
    coach: { name: 'Faisal Mehmood', phone: '0345-1000005', email: 'faisal.coach@sports.com' },
    captain: 'junaid.akhtar@sports.com',
    members: [
      { player: 'junaid.akhtar@sports.com', position: 'Point Guard', jerseyNumber: 3 },
      { player: 'hassan.ali@sports.com', position: 'Shooting Guard', jerseyNumber: 23 },
      { player: 'talha.anwar@sports.com', position: 'Small Forward', jerseyNumber: 7 },
      { player: 'waqas.ahmed@sports.com', position: 'Power Forward', jerseyNumber: 32 },
      { player: 'omar.farooq@sports.com', position: 'Center', jerseyNumber: 50 },
    ],
  },
];
