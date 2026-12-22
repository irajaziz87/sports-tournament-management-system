/**
 * 20 players. Each one also gets a login account (role "player", password Player@123)
 * linked ONE-TO-ONE through users.player <-> players.user.
 * `sport` is the player's primary sport (name here, replaced by the ObjectId in seed.js).
 */
module.exports = [
  // Badminton (8) - Lahore Badminton Open, knockout
  { name: 'Ali Khan', email: 'ali.khan@sports.com', phone: '0300-1112233', age: 22, gender: 'Male', city: 'Lahore', sport: 'Badminton' },
  { name: 'Sara Ahmed', email: 'sara.ahmed@sports.com', phone: '0301-2223344', age: 21, gender: 'Female', city: 'Karachi', sport: 'Badminton' },
  { name: 'Hamza Malik', email: 'hamza.malik@sports.com', phone: '0302-3334455', age: 24, gender: 'Male', city: 'Islamabad', sport: 'Badminton' },
  { name: 'Ayesha Siddiqui', email: 'ayesha.siddiqui@sports.com', phone: '0303-4445566', age: 20, gender: 'Female', city: 'Lahore', sport: 'Badminton' },
  { name: 'Usman Tariq', email: 'usman.tariq@sports.com', phone: '0304-5556677', age: 26, gender: 'Male', city: 'Faisalabad', sport: 'Badminton' },
  { name: 'Fatima Noor', email: 'fatima.noor@sports.com', phone: '0305-6667788', age: 19, gender: 'Female', city: 'Multan', sport: 'Badminton' },
  { name: 'Bilal Raza', email: 'bilal.raza@sports.com', phone: '0306-7778899', age: 23, gender: 'Male', city: 'Rawalpindi', sport: 'Badminton' },
  { name: 'Zainab Hussain', email: 'zainab.hussain@sports.com', phone: '0307-8889900', age: 18, gender: 'Female', city: 'Peshawar', sport: 'Badminton' },

  // Tennis (4) - Islamabad Tennis Masters, round robin
  { name: 'Omar Farooq', email: 'omar.farooq@sports.com', phone: '0311-1234567', age: 27, gender: 'Male', city: 'Islamabad', sport: 'Tennis' },
  { name: 'Hira Javed', email: 'hira.javed@sports.com', phone: '0312-2345678', age: 22, gender: 'Female', city: 'Lahore', sport: 'Tennis' },
  { name: 'Saad Qureshi', email: 'saad.qureshi@sports.com', phone: '0313-3456789', age: 25, gender: 'Male', city: 'Karachi', sport: 'Tennis' },
  { name: 'Mahnoor Iqbal', email: 'mahnoor.iqbal@sports.com', phone: '0314-4567890', age: 20, gender: 'Female', city: 'Islamabad', sport: 'Tennis' },

  // Table Tennis (4) - National Table Tennis Championship, registration open
  { name: 'Ahmed Shah', email: 'ahmed.shah@sports.com', phone: '0321-1122334', age: 29, gender: 'Male', city: 'Peshawar', sport: 'Table Tennis' },
  { name: 'Iqra Aslam', email: 'iqra.aslam@sports.com', phone: '0322-2233445', age: 21, gender: 'Female', city: 'Faisalabad', sport: 'Table Tennis' },
  { name: 'Daniyal Butt', email: 'daniyal.butt@sports.com', phone: '0323-3344556', age: 17, gender: 'Male', city: 'Lahore', sport: 'Table Tennis' },
  { name: 'Maryam Khalid', email: 'maryam.khalid@sports.com', phone: '0324-4455667', age: 23, gender: 'Female', city: 'Multan', sport: 'Table Tennis' },

  // Football (4) - team captains
  { name: 'Hassan Ali', email: 'hassan.ali@sports.com', phone: '0331-5566778', age: 24, gender: 'Male', city: 'Lahore', sport: 'Football' },
  { name: 'Talha Anwar', email: 'talha.anwar@sports.com', phone: '0332-6677889', age: 22, gender: 'Male', city: 'Karachi', sport: 'Football' },
  { name: 'Junaid Akhtar', email: 'junaid.akhtar@sports.com', phone: '0333-7788990', age: 26, gender: 'Male', city: 'Islamabad', sport: 'Football' },
  { name: 'Waqas Ahmed', email: 'waqas.ahmed@sports.com', phone: '0334-8899001', age: 28, gender: 'Male', city: 'Multan', sport: 'Football' },
];
