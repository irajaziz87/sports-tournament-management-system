# Sports Tournament Management System

ADBMS university project: a full-stack tournament manager built on **MongoDB** (Node.js, Express, Mongoose, vanilla HTML/CSS/JS, Chart.js).

Design document: [docs/01-database-design.md](docs/01-database-design.md)

## Requirements

| Tool | Version used |
|---|---|
| Node.js | 20+ (tested on 25) |
| MongoDB Server | 9.0 (Windows service `MongoDB`) |
| mongosh | 2.x |
| MongoDB Compass | any |

## 1. MongoDB setup (one time): replica set for transactions

Multi-document **transactions only work on a replica set**. The installed MongoDB service runs
standalone by default, so it is converted to a single-node replica set called `rs0`:

1. **Enable replication in the service config.** Run this in PowerShell **as Administrator**
   (or let it raise the UAC prompt):
   ```powershell
   powershell -ExecutionPolicy Bypass -File scripts\enable-replica-set.ps1
   ```
   It backs up `C:\Program Files\MongoDB\Server\9.0\bin\mongod.cfg` to `mongod.cfg.bak`, adds
   ```yaml
   replication:
     replSetName: rs0
   ```
   and restarts the `MongoDB` service.

2. **Initiate the replica set** (once):
   ```powershell
   mongosh --eval "rs.initiate({ _id: 'rs0', members: [{ _id: 0, host: '127.0.0.1:27017' }] })"
   ```

3. **Verify:**
   ```powershell
   mongosh --eval "rs.status().members[0].stateStr"     # -> PRIMARY
   ```

The service starts automatically with Windows, so this never has to be repeated.

**Compass connection string:** `mongodb://127.0.0.1:27017/?replicaSet=rs0`

## 2. Backend setup

```powershell
cd backend
npm install
copy .env.example .env      # then edit values (already done on the dev machine)
npm run check:db            # tests connection + a commit and a rollback transaction
npm run verify:models       # builds all collections + indexes in a TEST db and checks validation rules
npm run verify:auth         # tests register/login/JWT/roles over HTTP against a TEST db
npm run create:admin        # creates admin@sports.com / Admin@123 (or pass --email --password --name)
npm run seed                # WIPES sports_tournament_db and loads the sample data (see below)
npm run seed:destroy        # WIPES the database only (empty collections + indexes recreated)
npm run dev                 # starts http://localhost:5000 with auto-reload
```

Health check: <http://localhost:5000/api/health> reports DB state, replica set and transaction support.

### Sample data (`npm run seed`)

| Collection | Docs | Contents |
|---|---|---|
| users | 23 | 1 admin, 20 players (each linked 1:1 to a player profile), 2 viewers |
| sports | 6 | Badminton, Tennis, Table Tennis (individual) · Football, Cricket, Basketball (team) |
| players / teams | 20 / 5 | 4 football teams + 1 basketball team; 5 players belong to two teams (many-to-many) |
| tournaments | 7 | completed knockout (the only full one) · ongoing round robin · ongoing double league · 3 open for registration (table tennis group stage, badminton and tennis knockouts) · upcoming |
| registrations | 29 | approved, pending and rejected |
| matches / results | 25 / 15 | full badminton bracket (winners advanced via `nextMatch`), half-played tennis and football tables |
| notifications / activities | 59 / 23 | activities is the capped collection |

Standings, player/team `stats` and the champion are **calculated from the results**, so every page agrees.
Dates are relative to the day you run the seed. Re-run it before a demo, because the TTL index deletes
notifications 90 days after they were created.

| Role | Email | Password |
|---|---|---|
| Admin | admin@sports.com | Admin@123 |
| Player | ali.khan@sports.com (any player email, e.g. sara.ahmed@sports.com) | Player@123 |
| Viewer | viewer@sports.com | Viewer@123 |

## API: Authentication

| Method | Endpoint | Access | Body |
|---|---|---|---|
| POST | `/api/auth/register` | public | `name, email, password, role` (`player`/`viewer`); players also `sport, age, gender, city, phone?` |
| POST | `/api/auth/login` | public | `email, password` → returns `token` |
| GET | `/api/auth/me` | logged in | current user + player profile + unread notification count |
| PATCH | `/api/auth/me` | logged in | `name?, phone?, city?` |
| PATCH | `/api/auth/password` | logged in | `currentPassword, newPassword` |

Send the token on protected requests as header `Authorization: Bearer <token>`.

## API: everything else

All other endpoints are listed, with their access rules and business rules, in
[docs/02-api-contract.md](docs/02-api-contract.md). In short:

| Area | Endpoints |
|---|---|
| Sports, players, teams | `/api/sports`, `/api/players`, `/api/teams` (list with search / filter / sort / pages, CRUD, `PATCH /:id/image` upload) |
| Tournaments | `/api/tournaments`, `/:id/status`, `/:id/register`, `/:id/registrations`, `/:id/generate-fixtures`, `/:id/matches` |
| Registrations | `/api/registrations`, `/:id/approve`, `/:id/reject`, `/:id/withdraw` |
| Matches & results | `/api/matches`, `/:id`, `POST /:id/result` |
| Stats & reports | `/api/stats/public`, `/api/stats/dashboard`, `/api/stats/rankings/players`, `/api/stats/rankings/teams`, `/api/reports/:type?format=csv` |
| Notifications | `/api/notifications`, `/:id/read`, `/read-all`, `DELETE /:id` |

Uploaded images are saved in `backend/uploads/` (JPG / PNG / WebP, up to 2 MB); MongoDB stores only their URL.

## MongoDB shell scripts (`database/`)

Four mongosh scripts show the database work without Node.js: validators, indexes with `explain()`,
aggregation pipelines, CRUD, relationships and transactions. From `backend/`, run
`npm run db:collections`, `npm run db:indexes`, `npm run db:aggregation` or `npm run db:queries`.
They never change the app database. See [database/README.md](database/README.md).

## Frontend

Express serves the website from the same server. Open <http://localhost:5000> (you need no separate build step or tool).
It's plain **HTML, CSS and JavaScript**, and each language lives in its own files: pages in `frontend/**/*.html`,
styles in `frontend/css/`, and scripts in `frontend/js/`. None of the HTML contains inline `<style>`, `style=""`, `<script>` code or `onclick`.

| Role | Pages |
|---|---|
| Public | landing page, login, register |
| Admin | dashboard (charts), sports, players, teams, tournaments + details (status, fixtures, bracket, standings, registrations), registrations, matches & results (record results), rankings, reports (CSV) |
| Player | dashboard (own stats), tournaments + register / withdraw, my registrations, my matches, rankings |
| Viewer | dashboard, tournaments, matches & results, rankings |
| All | notifications, profile (change details / password / photo), light & dark theme |

The frontend calls the endpoints listed in [docs/02-api-contract.md](docs/02-api-contract.md); every page shows live
MongoDB data. Only the login token and the theme choice are stored in the browser; all data stays in MongoDB.

## Troubleshooting

| Problem | Fix |
|---|---|
| `MongoDB connection failed` | `Get-Service MongoDB`; if stopped: `Start-Service MongoDB` (Admin) |
| `not running with --replSet` | Step 1 was not applied; rerun `scripts\enable-replica-set.ps1` |
| `no replset config has been received` | Run step 2 (`rs.initiate`) |
| `Transaction numbers are only allowed on a replica set member` | Make sure `MONGODB_URI` ends with `?replicaSet=rs0` |
| Undo replica set | Copy `mongod.cfg.bak` back over `mongod.cfg` and restart the service |

## Project structure

```
backend/     Express API (config, models, controllers, routes, middleware, services, seed, utils)
frontend/    Static HTML/CSS/JS client served by Express
database/    mongosh scripts for demonstration (collections, indexes, aggregation, queries)
docs/        Academic documentation
scripts/     Environment setup helpers
```
