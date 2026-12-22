# Sports Tournament Management System — Database Design

> Stage 0 deliverable: requirements analysis, MongoDB architecture, collection schemas,
> relationships, indexes, transactions, and development roadmap. No application code yet.

---

## 1. Requirements Analysis (summary)

| Area | What the database must support |
|---|---|
| Users & roles | Admin / Player / Viewer accounts, bcrypt passwords, JWT login, a user can be linked to one player profile |
| Sports | 6 sports, individual vs team, sport-specific scoring rules (sets, goals, runs/wickets, points) |
| Players & teams | Profiles, team rosters (a player can be in many teams, a team has many players), statistics |
| Tournaments | 4 formats (Knockout, Round Robin, League, Group Stage), 5 statuses, settings, deadlines, capacity |
| Registrations | Player→individual tournament, Team→team tournament, approval workflow, no duplicates, deadline + capacity rules |
| Fixtures | Auto-generation (knockout bracket with byes, round-robin circle method, double round-robin league, groups) |
| Results | Sport-specific scores, winner, standings update, knockout advancement — **atomically** |
| Analytics | Dashboard counts, rankings, points tables, reports — all via **aggregation pipelines** |
| Querying | Search, filter, sort, paginate at database level (`$match`, `$sort`, `$skip`, `$limit`, text index) |

---

## 2. Architecture Overview

```
 Browser (HTML + CSS + JavaScript, separate files; SVG charts)
        │  fetch() + JWT (Authorization: Bearer …)
        ▼
 Express.js  ──  routes → middleware (auth, role, validate) → controllers → services
        │                                                        │
        │                       fixtureService / resultService / statsService
        ▼                                                        ▼
 Mongoose ODM (schemas, validation, indexes, sessions/transactions)
        ▼
 MongoDB 9.0  (single-node replica set "rs0" locally  — or Atlas)
   database: sports_tournament_db
```

* **MVC**: `models/` (Mongoose schemas) · `controllers/` (HTTP handling) · views = static frontend pages.
* **services/** hold the business logic that touches several collections (fixtures, results, stats) so it
  can run inside one transaction.
* Only the JWT token is kept in the browser (`localStorage`); **all data lives in MongoDB**.

---

## 3. Collections

Ten collections: the nine required ones plus a bonus `activities` collection (capped) for the dashboard feed.

| # | Collection | Purpose | Approx. docs (seed) |
|---|---|---|---|
| 1 | `users` | Login accounts & roles | 23 |
| 2 | `sports` | Sport catalogue + scoring rules | 6 |
| 3 | `players` | Player profiles & cached stats | 20 |
| 4 | `teams` | Teams + embedded roster | 5 |
| 5 | `tournaments` | Tournament info, settings, embedded standings | 7 |
| 6 | `registrations` | Junction: participant ↔ tournament | 29 |
| 7 | `matches` | Fixtures / schedule / bracket links | 25 |
| 8 | `results` | Score details for completed matches (1:1 with match) | 15 |
| 9 | `notifications` | Per-user messages | 68 |
| 10 | `activities` *(bonus, capped)* | System-wide recent activity feed | 29 |

### 3.1 `users`

| Field | Type | Rules |
|---|---|---|
| `_id` | ObjectId | |
| `name` | String | required, trim, 2–60 chars |
| `email` | String | required, **unique**, lowercase, regex-validated |
| `password` | String | required, min 6, bcrypt hash, `select: false` (never returned) |
| `role` | String | enum `admin` \| `player` \| `viewer`, default `viewer` |
| `player` | ObjectId → `players` | optional — **one-to-one** link for role `player` |
| `avatar` | String | URL/path |
| `isActive` | Boolean | default `true` |
| `lastLogin` | Date | |
| `createdAt / updatedAt` | Date | `timestamps: true` |

### 3.2 `sports`

| Field | Type | Rules |
|---|---|---|
| `name` | String | required, **unique** (Badminton, Cricket, …) |
| `description` | String | max 500 |
| `category` | String | enum `Racket` \| `Field` \| `Court` \| `Bat & Ball` |
| `sportType` | String | enum `individual` \| `team` (decides who can register) |
| `scoringType` | String | enum `sets` \| `goals` \| `runs` \| `points` |
| `scoringConfig` | **Embedded** object | `{ setsToWin, pointsPerSet, maxOvers, periods, periodLabel, allowDraw }` |
| `teamSize` | Embedded `{ min, max }` | Number, min 1 |
| `image` | String | banner/icon path |
| `status` | String | enum `active` \| `inactive` |
| timestamps | | |

Example scoring configs: Badminton `{sets, setsToWin: 2, pointsPerSet: 21}`, Football `{goals, periods: 2, allowDraw: true}`,
Cricket `{runs, maxOvers: 20}`, Basketball `{points, periods: 4, periodLabel: "Quarter"}`.

### 3.3 `players`

| Field | Type | Rules |
|---|---|---|
| `user` | ObjectId → `users` | optional, unique (sparse) — other side of the 1:1 |
| `name` | String | required |
| `email` | String | required, **unique** |
| `phone` | String | regex `^[0-9+\- ]{7,15}$` |
| `age` | Number | required, **min 8, max 70** |
| `gender` | String | enum `Male` \| `Female` \| `Other` |
| `city` | String | required |
| `profilePicture` | String | path, default avatar |
| `sport` | ObjectId → `sports` | required (primary sport) — **one-to-many** |
| `registrationDate` | Date | default now |
| `status` | String | enum `active` \| `inactive` \| `suspended` |
| `stats` | **Embedded** | `{ matchesPlayed, wins, losses, draws, tournamentsPlayed, tournamentsWon }` (Number, min 0) |
| timestamps | | |

> `stats` is a **cached summary** updated inside the result transaction for fast profile pages.
> Rankings pages still compute from `results` with aggregation, so the cache can be verified/rebuilt.

### 3.4 `teams`

| Field | Type | Rules |
|---|---|---|
| `name` | String | required |
| `logo` | String | path |
| `sport` | ObjectId → `sports` | required |
| `coach` | **Embedded** `{ name, phone, email }` | coach has no account → embed, don't reference |
| `captain` | ObjectId → `players` | optional |
| `members` | **Array of embedded** `{ player: ObjectId → players, position, jerseyNumber, joinedAt }` | **many-to-many** players↔teams; validated against `sport.teamSize.max` |
| `status` | String | enum `active` \| `inactive` |
| `stats` | **Embedded** | `{ matchesPlayed, wins, losses, draws, tournamentsWon }` |
| timestamps (`createdAt` = creation date) | | |

### 3.5 `tournaments`

| Field | Type | Rules |
|---|---|---|
| `name` | String | required |
| `sport` | ObjectId → `sports` | required |
| `participantType` | String | enum `individual` \| `team` (copied from sport at creation, it never changes afterwards) |
| `description` | String | |
| `location` | **Embedded** `{ venue, city }` | required |
| `banner` | String | path |
| `startDate`, `endDate`, `registrationDeadline` | Date | required; validator: `deadline ≤ startDate ≤ endDate` |
| `maxParticipants` | Number | required, **min 2, max 64** |
| `format` | String | enum `knockout` \| `round_robin` \| `league` \| `group_stage` |
| `entryFee` | Number | min 0, default 0 |
| `status` | String | enum `upcoming` \| `registration_open` \| `ongoing` \| `completed` \| `cancelled` |
| `settings` | **Embedded** | `{ pointsForWin: 3, pointsForDraw: 1, pointsForLoss: 0, legs: 1\|2, groupCount, qualifiersPerGroup, thirdPlaceMatch }` |
| `standings` | **Array of embedded** | `{ participant: ObjectId, group, played, won, drawn, lost, scoreFor, scoreAgainst, scoreDiff, points }` |
| `fixturesGenerated` | Boolean | prevents double generation |
| `winner` | ObjectId (Player or Team) + `winnerModel` (`refPath`) | set when final completes |
| `createdBy` | ObjectId → `users` | |
| timestamps | | |

> **Why embed standings?** They are always read with the tournament, bounded (≤ 64 rows), and are
> updated in the same transaction as the result. An aggregation (`rebuildStandings`) can recompute them
> from `results` to prove correctness.

### 3.6 `registrations` (junction collection)

| Field | Type | Rules |
|---|---|---|
| `tournament` | ObjectId → `tournaments` | required |
| `participantType` | String | enum `individual` \| `team` |
| `player` | ObjectId → `players` | required if individual |
| `team` | ObjectId → `teams` | required if team |
| `registeredBy` | ObjectId → `users` | |
| `status` | String | enum `pending` \| `approved` \| `rejected` \| `withdrawn` |
| `paymentStatus` | String | enum `unpaid` \| `paid` \| `waived` |
| `seed` | Number | min 1, used for bracket seeding |
| `remarks` | String | admin's rejection reason |
| `reviewedBy` / `reviewedAt` | ObjectId → users / Date | |
| timestamps | | |

Duplicate prevention = **unique partial indexes** (see §5) + application checks.

### 3.7 `matches`

| Field | Type | Rules |
|---|---|---|
| `tournament` | ObjectId → `tournaments` | required |
| `sport` | ObjectId → `sports` | (lets us filter by sport without a `$lookup`) |
| `participantModel` | String | enum `Player` \| `Team` — Mongoose **`refPath`** (polymorphic reference) |
| `participantA`, `participantB` | ObjectId (refPath) | may be `null` until a knockout slot is filled ("TBD") |
| `round` | Number | min 1 |
| `roundName` | String | "Round 1", "Quarter-final", "Final", "Matchday 3" |
| `group` | String | "A", "B"… (group stage only) |
| `matchNumber` | Number | order within the tournament |
| `nextMatch` | ObjectId → `matches` | knockout: where the winner goes (self-reference) |
| `nextSlot` | String | enum `A` \| `B` |
| `isBye` | Boolean | auto-completed with walkover |
| `scheduledAt` | Date | |
| `venue` | String | |
| `status` | String | enum `scheduled` \| `live` \| `completed` \| `postponed` \| `cancelled` |
| `result` | ObjectId → `results` | 1:1 link once completed |
| timestamps | | |

### 3.8 `results`

| Field | Type | Rules |
|---|---|---|
| `match` | ObjectId → `matches` | required, **unique** (1:1) |
| `tournament` | ObjectId → `tournaments` | for fast per-tournament aggregation |
| `participantModel` | String | `Player` \| `Team` |
| `participantA`, `participantB` | ObjectId | copied from the match at completion (results never change after that) so ranking pipelines need no extra `$lookup` |
| `scoreA`, `scoreB` | Number | headline score: sets won / goals / runs / points |
| `sets` | **Array of embedded** `{ setNumber, a, b }` | badminton, tennis, volleyball |
| `cricket` | **Embedded** `{ a: {runs, wickets, overs}, b: {…} }` | cricket only |
| `periods` | **Array of embedded** `{ label, a, b }` | football halves, basketball quarters |
| `winner`, `loser` | ObjectId (refPath) | null on draw |
| `isDraw` | Boolean | |
| `resultType` | String | enum `normal` \| `walkover` \| `bye` \| `abandoned` |
| `notes` | String | "Won by 24 runs" |
| `recordedBy` | ObjectId → `users` | |
| timestamps | | |

> **Why separate from `matches`?** Fixture lists are read constantly and stay small; score detail is
> written once per match and only read on result/ranking views. It is a 1:1 reference with a unique index.

### 3.9 `notifications`

| Field | Type | Rules |
|---|---|---|
| `user` | ObjectId → `users` | required |
| `type` | String | enum `registration` \| `approval` \| `rejection` \| `match` \| `result` \| `system` |
| `title`, `message` | String | required |
| `link` | String | frontend route |
| `tournament` | ObjectId → `tournaments` | optional |
| `isRead` | Boolean | default false |
| timestamps | | **TTL index** removes after 90 days |

### 3.10 `activities` (bonus — capped collection)

Created with `db.createCollection("activities", { capped: true, size: 1048576, max: 1000 })`.
`{ actor: ObjectId → users, action, entityType, entityId, description, createdAt }`.
Capped = fixed size, insertion order is kept, oldest entries drop off automatically. A good fit for "Recent Activities".

---

## 4. Relationships

```
                    ┌──────────┐ 1      1 ┌──────────┐
                    │  users   │──────────│ players  │◄─────────┐
                    └────┬─────┘          └────┬─────┘          │ M
                         │1                    │ N              │
                         │                     │       ┌────────┴──┐
                     N   ▼                1    ▼       │  teams     │ members[] (embedded refs)
              ┌──────────────┐        ┌──────────┐ 1 N │            │  players ⇄ teams  = M:N
              │notifications │        │  sports  │─────►            │
              └──────────────┘        └────┬─────┘     └─────┬──────┘
                                           │1                │
                                           │N                │
                                     ┌─────▼──────┐   ┌──────▼────────┐
                                     │tournaments │1 N│ registrations │ (junction)
                                     │ standings[]│◄──┤ player | team │  tournaments ⇄ players/teams = M:N
                                     └─────┬──────┘   └───────────────┘
                                           │1
                                           │N
                                     ┌─────▼──────┐ 1      1 ┌──────────┐
                                     │  matches   │──────────│ results  │ sets[] / cricket / periods[] embedded
                                     │ nextMatch ─┼─┐        └──────────┘
                                     └────────────┘◄┘ self-reference (bracket)
```

| Type | Where | Technique |
|---|---|---|
| **One-to-One** | `users` ↔ `players` | reference on both sides, unique sparse index on `players.user` |
| **One-to-One** | `matches` ↔ `results` | `results.match` unique + `matches.result` back-reference |
| **One-to-Many** | sports → players / teams / tournaments | child holds `sport` ObjectId |
| **One-to-Many** | tournaments → matches, registrations | child holds `tournament` ObjectId |
| **One-to-Many** | users → notifications | child holds `user` ObjectId |
| **One-to-Few (embedded)** | team → coach, tournament → settings/location, result → sets | embedded subdocuments |
| **Many-to-Many** | players ⇄ teams | array of refs embedded in `teams.members` (bounded by team size) |
| **Many-to-Many** | players/teams ⇄ tournaments | **junction collection** `registrations` (carries its own data: status, seed, payment) |
| **Polymorphic** | match/result participants | Mongoose `refPath` → `Player` or `Team` |
| **Self-reference** | match → nextMatch | knockout tree |

**Embedding vs referencing rule used:** embed when the data is *owned*, *bounded* and *read together*
(coach, settings, sets, standings, roster); reference when the data is *shared*, *unbounded* or
*queried independently* (players, tournaments, matches, results, registrations).

---

## 5. Indexes

| Collection | Index | Type | Purpose |
|---|---|---|---|
| users | `{ email: 1 }` | unique | Login lookup; no duplicate accounts |
| users | `{ role: 1 }` | single | Filter users by role |
| sports | `{ name: 1 }` | unique | No duplicate sports |
| players | `{ email: 1 }` | unique | No duplicate player profiles |
| players | `{ user: 1 }` | unique, sparse | Enforces the 1:1 user link |
| players | `{ sport: 1, status: 1 }` | compound | "Active badminton players" filter |
| players | `{ name: "text", city: "text" }` | text | Search box |
| teams | `{ name: 1, sport: 1 }` | compound unique | Same team name allowed only in a different sport |
| teams | `{ "members.player": 1 }` | multikey | "Which teams is this player in?" |
| tournaments | `{ status: 1, startDate: 1 }` | compound | Dashboard: upcoming/ongoing lists sorted by date |
| tournaments | `{ sport: 1 }` | single | Filter by sport |
| tournaments | `{ name: "text", description: "text" }` | text | Search |
| registrations | `{ tournament: 1, player: 1 }` | compound **unique, partial** (`player` exists) | No duplicate individual registration |
| registrations | `{ tournament: 1, team: 1 }` | compound **unique, partial** (`team` exists) | No duplicate team registration |
| registrations | `{ tournament: 1, status: 1 }` | compound | Count approved/pending per tournament (capacity check) |
| matches | `{ tournament: 1, round: 1, matchNumber: 1 }` | compound | Bracket / fixture list order |
| matches | `{ status: 1, scheduledAt: 1 }` | compound | "Upcoming matches" widget |
| matches | `{ participantA: 1 }`, `{ participantB: 1 }` | single | Player/team match history |
| results | `{ match: 1 }` | unique | Enforces 1:1, prevents double scoring |
| results | `{ tournament: 1 }` | single | Standings aggregation |
| results | `{ winner: 1 }` | single | "Most wins" ranking |
| notifications | `{ user: 1, isRead: 1, createdAt: -1 }` | compound | Unread badge + latest first |
| notifications | `{ createdAt: 1 }` `expireAfterSeconds: 7776000` | **TTL** | Auto-delete after 90 days |

`explain("executionStats")` demos (IXSCAN vs COLLSCAN) will be included in `database/indexes.js`.

---

## 6. Transactions (multi-document ACID)

Requires a **replica set** (local single-node `rs0`, or Atlas). Each runs in `session.withTransaction()`.

| Operation | Documents touched atomically |
|---|---|
| **Register for tournament** | read tournament (status, deadline) → count active registrations (capacity) → insert `registrations` → insert `notifications` (admins) |
| **Approve / reject registration** | re-check capacity → update `registrations` → insert `notifications` (participant) |
| **Generate fixtures** | `insertMany` matches → link `nextMatch` (bulkWrite) → auto-complete byes (insert `results`) → set tournament `status: ongoing`, `fixturesGenerated`, initial `standings` |
| **Record match result** | insert `results` → update match (`completed`, `result`) → update tournament `standings` (RR/league/group) **or** write winner into `nextMatch` slot (knockout) → `updateMany` player/team `stats` → if final: set tournament `winner`, `status: completed` → `insertMany` notifications |
| **Delete tournament (cascade)** | `deleteMany` results, matches, registrations, notifications → `deleteOne` tournament |

If any step throws (e.g. capacity full, duplicate key), the whole transaction is rolled back.

> **Capped collections cannot be written inside a transaction** (MongoDB returns
> *"is a capped collection. Writes in transactions are not allowed"* — verified by `npm run verify:models`).
> So the `activities` entry is written immediately **after** the transaction commits (`utils/activity.js`).
> If the transaction aborts, no activity is logged, which is the correct behaviour.

---

## 7. Fixture-Generation Logic

| Format | Algorithm |
|---|---|
| **Knockout** | Sort approved participants by seed → pad to next power of 2 with byes (byes go to top seeds) → create every round upfront, linking each match to `nextMatch`/`nextSlot` → bye matches auto-complete and the player advances |
| **Round Robin** | **Circle method**: fix one participant, rotate the rest; *n−1* rounds (*n* if odd). Odd count → add a dummy "BYE"; pairings with BYE are skipped |
| **League** | Round robin × `settings.legs` (2 = home & away, second leg swaps sides) |
| **Group Stage** | Snake-seed into `groupCount` groups → round robin inside each group → when all group matches are done, admin generates the knockout stage from the top `qualifiersPerGroup` of each group's standings |

Standings sort order: points ↓, score difference ↓, score for ↓, name ↑.

---

## 8. Aggregation Pipelines (planned)

| # | Pipeline | Key stages |
|---|---|---|
| 1 | Top 10 players by wins | `$match` (Player results) → `$group` by winner → `$sort` → `$limit 10` → `$lookup` players → `$unwind` → `$project` |
| 2 | Total matches per player | `$project` [A,B] → `$unwind` → `$group` `$sum` → `$lookup` |
| 3 | Most successful teams | `$match` teams → `$group` wins → `$lookup` tournaments won |
| 4 | Team win percentage | `$group` played/wins → `$addFields` `winPct = wins/played*100` → `$sort` |
| 5 | Registrations per tournament | `$group` by tournament + status (`$cond`) → `$lookup` tournaments |
| 6 | Tournament standings | `$match` tournament → `$facet`/`$unwind` sides → `$group` W/D/L/points → `$sort` |
| 7 | Most popular sports | `$lookup` registrations through tournaments → `$group` by sport → `$count` |
| 8 | Player performance stats | `$lookup` results → `$addFields` win %, avg score → `$project` |
| + | Dashboard counters | `$facet` with `$count` per status in one round-trip |
| + | Paginated lists | `$match` → `$sort` → `$facet { data: [$skip, $limit], total: [$count] }` |

All CRUD methods (`insertOne`, `insertMany`, `find`, `findOne`, `updateOne`, `updateMany`,
`deleteOne`, `deleteMany`) will be used in the app and shown in `database/sample-queries.js`.

---

## 9. Folder Structure

```
sports database proj/              (project root)
├── backend/
│   ├── config/        db.js (connect + replica-set check), env.js
│   ├── models/        User, Sport, Player, Team, Tournament, Registration, Match, Result, Notification, Activity
│   ├── controllers/   auth, sport, player, team, tournament, registration, match, result, stats, report, notification
│   ├── routes/        one router per controller + index.js
│   ├── middleware/    auth (JWT), authorize (roles), validate, errorHandler, upload (multer)
│   ├── services/      fixtureService, resultService, statsService, registrationService
│   ├── utils/         ApiError, asyncHandler, apiFeatures (search/filter/sort/paginate), csv
│   ├── seed/          seed.js + data/*.js
│   ├── uploads/       profile pictures / logos / banners uploaded at runtime
│   ├── server.js
│   ├── .env.example
│   └── package.json
├── frontend/          plain HTML / CSS / JavaScript - every language in its own files (no inline CSS or JS)
│   ├── assets/images/ SVG artwork: sports, banners, team logos, default avatar, favicon
│   ├── css/           main.css (imports) -> variables, base, layout, components, pages
│   ├── js/            api, auth, layout, ui, list, charts, icons, components, tournament-form,
│   │                  registration-actions, theme  +  pages/<one script per page>.js
│   ├── pages/         login, register, tournaments, tournament, matches, rankings, notifications, profile
│   │                  admin/ dashboard, sports, players, teams, registrations, reports
│   │                  player/ dashboard, registrations      viewer/ dashboard
│   └── index.html     public landing page
├── database/
│   ├── collections.js     createCollection + $jsonSchema validators, capped collection
│   ├── indexes.js         all indexes + explain() demos
│   ├── aggregation.js     the 8+ pipelines
│   └── sample-queries.js  CRUD + relationship + transaction demos for mongosh
├── docs/                  academic documentation (18 sections) + diagrams + screenshots
├── .gitignore
└── README.md
```

---

## 10. Development Roadmap & Checklist

| Stage | Deliverable | Status |
|---|---|---|
| 0 | Requirements, DB design, roadmap (this document) | ✅ |
| 1 | Project setup, `package.json`, `.env`, MongoDB replica set, DB connection, `server.js`, error handling | ✅ |
| 2 | All 10 Mongoose models with validation, embedded schemas, indexes | ✅ |
| 3 | Auth: register, login, bcrypt, JWT, `protect` + `authorize(roles)` middleware | ✅ |
| 4 | Seed script (6 sports, 20 players, 5 teams, 7 tournaments, registrations, 15+ matches, results) | ✅ |
| 5 | CRUD APIs: sports, players, teams (search / filter / sort / paginate, uploads) | ✅ |
| 6 | Tournaments + registration workflow (transactions, deadline, capacity, duplicates) | ✅ |
| 7 | Fixture generation service + manual match CRUD / scheduling | ✅ |
| 8 | Result recording, sport-specific scoring, standings, knockout advancement (transactions) | ✅ |
| 9 | Stats, rankings, dashboard aggregations, reports + CSV export, notifications | ✅ |
| 10 | Frontend foundation: design system CSS, layout (sidebar/topbar), API client, login/register, landing | ✅ |
| 11 | Admin pages (dashboard, sports, players, teams, tournaments, registrations, fixtures, results, rankings, reports) | ✅ |
| 12 | Player & Viewer dashboards and pages | ✅ |
| 13 | `database/` mongosh scripts (validators, indexes + explain, pipelines, CRUD / relationships / transactions) | ✅ |
| 14 | Academic documentation, README, testing (API test checklist), screenshots | ⬜ |

> **Order change (2026-12-22):** the frontend (stages 10–12) was built before backend stages 5–9, at the user's request.
> It follows the API contract in [02-api-contract.md](02-api-contract.md). Backend stages 5–9 were then built to
> that contract, so every page now shows live MongoDB data.
>
> **Where each MongoDB feature lives in the code (stages 5–9):**
>
> | Feature | File |
> |---|---|
> | Transactions (register, approve, reject, withdraw, fixtures, results, cascade delete) | `backend/utils/transaction.js`, `controllers/registrationController.js`, `services/fixtureService.js`, `services/resultService.js`, `controllers/tournamentController.js` |
> | Aggregation: `$lookup` + `$facet` (sport counts), `$group`/`$cond` (registration counts), `$unwind` rankings, dashboard | `controllers/sportController.js`, `controllers/statsController.js`, `controllers/reportController.js` |
> | `$inc` with `arrayFilters` + `$push/$each/$sort` on embedded standings | `services/resultService.js` (`updateStandings`) |
> | Text index search with regex fallback | `utils/query.js` (`paginateWithSearch`) |
> | Multikey index (`members.player`) | `controllers/playerController.js` (teams of a player), `controllers/matchController.js` (`mine=true`) |
> | Self-reference bracket (`nextMatch` / `nextSlot`), byes, third place | `services/fixtureService.js`, `services/resultService.js` |
> | Unique partial indexes stop duplicate registrations | `models/Registration.js` + `registrationController.register` |
> | Cached stats kept consistent with `bulkWrite` `$inc` (and reversed on delete) | `services/statsService.js` |
> | Capped collection feed (`$natural` order), TTL notifications | `controllers/statsController.js`, `controllers/notificationController.js` |
