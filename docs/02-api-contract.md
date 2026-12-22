# API Contract (frontend ⇄ backend)

The frontend (plain HTML + CSS + JavaScript, `fetch()` calls) was built against this contract.
Backend stages 5–9 implement these endpoints (all done). If an endpoint is missing, the page section
that needs it shows "available after Stage N" (the API answers `404 Route not found`).

## Conventions

* Base URL: `/api`. JSON in, JSON out. Auth header: `Authorization: Bearer <jwt>`.
* Single item: `{ success: true, data: {...} }`
* List: `{ success: true, data: [...], pagination: { page, limit, total, pages } }`
* Mutation: `{ success: true, message: "…", data: {...} }`
* Error: `{ success: false, message: "…", details? }` with a proper HTTP status (400/401/403/404/409).
* List query params: `page` (1), `limit` (10, max 100), `sort` (`name`, `-createdAt`, …), `search` (text index), plus field filters.
* Images: `PATCH /api/<resource>/:id/image`, `multipart/form-data`, field `image` (jpg/png/webp, ≤ 2 MB). Returns the updated document.
* Populated references always include `_id` and `name` (+ `profilePicture` for players, `logo` for teams, `image` for sports).

## Auth (Stage 3 — done)

| Method | Path | Access | Notes |
|---|---|---|---|
| POST | `/auth/register` | public | `{ name, email, password, role: player\|viewer, sport, age, gender, city, phone }` → `{ token, user }` |
| POST | `/auth/login` | public | `{ email, password }` → `{ token, user }` |
| GET | `/auth/me` | logged in | `{ user (player + player.sport populated), unreadNotifications }` |
| PATCH | `/auth/me` | logged in | `{ name, phone, city }` |
| PATCH | `/auth/password` | logged in | `{ currentPassword, newPassword }` → new `{ token }` |

## Sports, players, teams (Stage 5 — done)

| Method | Path | Access | Notes |
|---|---|---|---|
| GET | `/sports` | public | filters `status`, `sportType`, `search`; `limit=100` returns all. Each item has `playerCount`, `tournamentCount` |
| GET / POST / PATCH / DELETE | `/sports[/:id]` | admin (GET public) | delete refused (409) when players/teams/tournaments use the sport |
| GET | `/players` | logged in | filters `search`, `sport`, `status`, `gender`, `city`; sort `name`, `-stats.wins`, `age`, `-createdAt`; `sport` populated |
| GET | `/players/:id` | logged in | `data` = player (sport populated) + `teams: [{_id,name,logo}]` |
| POST / PATCH / DELETE | `/players[/:id]` | admin | body = player fields |
| GET | `/teams` | logged in | filters `search`, `sport`, `status`, `captain` (player id - used by team registration); `sport`, `captain{name}` populated, `memberCount` |
| GET | `/teams/:id` | logged in | `sport`, `captain`, `members.player` (+ `members.player.sport{name}`) populated |
| POST / PATCH / DELETE | `/teams[/:id]` | admin | `{ name, sport, coach:{name,phone,email}, captain, members:[{player,position,jerseyNumber}], status }` |

## Tournaments & registrations (Stage 6 — done)

| Method | Path | Access | Notes |
|---|---|---|---|
| GET | `/tournaments` | public | filters `search`, `sport`, `status`, `format`; sort `startDate`, `-startDate`, `name`; each item: `sport` populated, `approvedCount` |
| GET | `/tournaments/:id` | public (optionalAuth) | `sport`, `winner`, `standings.participant` populated; `counts: {approved, pending}`; `myRegistration` (logged-in player, or one of their teams) or `null` |
| POST / PATCH / DELETE | `/tournaments[/:id]` | admin | delete cascades in a transaction |
| PATCH | `/tournaments/:id/status` | admin | `{ status }` |
| GET | `/tournaments/:id/registrations` | logged in | admin: all statuses; others: approved only; `player`/`team` populated |
| POST | `/tournaments/:id/register` | player | individual: `{}`; team: `{ team }` (player must be its captain) — transaction |
| GET | `/registrations` | logged in | admin: all; player: own + their teams' entries. Filters `status`, `tournament`; sort `-createdAt`; `tournament{name,status,startDate,entryFee,sport{name}}`, `player{name,email,profilePicture}`, `team{name,logo}` populated |
| PATCH | `/registrations/:id/approve` | admin | transaction (capacity re-check + notification) |
| PATCH | `/registrations/:id/reject` | admin | `{ remarks }` |
| PATCH | `/registrations/:id/withdraw` | owner | only while the tournament has not started |
| PATCH | `/registrations/:id` | admin | `{ seed, paymentStatus }` |
| GET | `/tournaments/:id/registrations` (params) | | accepts `status`, `sort=seed`, `limit`; player populated with `email`, `city` |

## Fixtures & matches (Stage 7 — done) · Results (Stage 8 — done)

| Method | Path | Access | Notes |
|---|---|---|---|
| POST | `/tournaments/:id/generate-fixtures` | admin | transaction; group stage: `{ stage: "knockout" }` creates the knockout round from group standings |
| GET | `/tournaments/:id/matches` | public | all matches sorted by round, matchNumber; participants + `result` populated |
| GET | `/matches` | logged in | filters `tournament`, `status`, `from`, `to`, `mine=true` (own player/teams); sort `scheduledAt` / `-scheduledAt`; `tournament{name}`, `sport{name,scoringType,scoringConfig}`, participants, `result` populated |
| GET | `/matches/:id` | logged in | same population |
| POST / PATCH / DELETE | `/matches[/:id]` | admin | manual match; PATCH `{ scheduledAt, venue, status }` |
| POST | `/matches/:id/result` | admin | `{ sets:[{a,b}] \| periods:[{label,a,b}] \| cricket:{a:{runs,wickets,overs},b:{…}}, resultType, winner (walkover only), notes }` — server computes scores/winner, updates standings, advances knockout, stats, notifications in ONE transaction |

## Stats, rankings, reports, notifications (Stage 9 — done)

| Method | Path | Access | Response `data` |
|---|---|---|---|
| GET | `/stats/public` | public | `{ sports, players, teams, tournaments, matchesPlayed }` |
| GET | `/stats/dashboard` | admin | `{ counts:{players,teams,tournaments,sports,matches,completedMatches,pendingRegistrations}, tournamentsByStatus:[{_id,count}], registrationsPerTournament:[{name,approved,pending}], popularSports:[{name,registrations}], upcomingMatches:[match], recentRegistrations:[registration], recentActivities:[activity] }` - activities should leave out `login` entries so the feed shows real changes |
| GET | `/stats/rankings/players` | public | `?sport=&limit=10` → `[{ player:{_id,name,profilePicture,city}, sport, played, wins, losses, draws, winPct }]` |
| GET | `/stats/rankings/teams` | public | same shape with `team:{_id,name,logo}` |
| GET | `/reports/:type` | admin | type = `players`, `teams`, `tournaments`, `registrations`, `results`; filters `tournament`, `sport`; `?format=csv` downloads CSV, otherwise `data` = array of flat rows |
| GET | `/notifications` | logged in | own, newest first; `unread=true` filter; response also has `unread` count |
| PATCH | `/notifications/:id/read` · `/notifications/read-all` | logged in | |
| DELETE | `/notifications/:id` | logged in | |

## Business rules the server enforces

* **Privacy:** only admins (and the player themself) see player `email` / `phone`.
* **Deletes:** a sport in use, a player with registrations/matches, or a team with active entries/matches is refused with 409 (set it to inactive instead). Deleting a tournament cascades (results, matches, registrations, notifications) in one transaction and subtracts its stats again.
* **Teams:** sport must be a team sport; squad ≤ `sport.teamSize.max` on save; the minimum is checked when the team registers. A player may not play for two teams in the same tournament.
* **Registration:** status `registration_open` and before the deadline; player's sport = tournament sport; capacity is checked on register and again on approve; a withdrawn entry is re-opened on re-registration; approvals/withdrawals stop once fixtures exist.
* **Status changes:** upcoming → registration_open / ongoing / cancelled; registration_open → upcoming / ongoing / cancelled; ongoing → completed / cancelled; completed → ongoing; cancelled → upcoming / registration_open. Generating fixtures sets `ongoing`.
* **Fixtures:** knockout fields that are not a power of 2 get byes (top seeds); third-place match needs 4+ entrants; group stage needs ≥ 2 per group; knockout stage only after every group match is done.
* **Results:** sets — no tied set, winner must reach `setsToWin`, no sets after the match is decided; goals/points — every period entered; cricket — wickets ≤ 10, overs ≤ `maxOvers` and ≤ .5 balls; draws only when `allowDraw` and never in knockout; abandoned not allowed in knockout. League/round-robin ends with the table leader as champion; knockout/group stage with the Final winner.

## Where the frontend uses each endpoint

Every page script is in `frontend/js/pages/<page>.js`, and the shared calls are in `frontend/js/components.js`. When a backend stage is finished, the pages that use it work with no frontend change. You can see which endpoint a page needs by searching its script for `api.get(`.
