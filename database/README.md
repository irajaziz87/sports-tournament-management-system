# database/ — MongoDB shell (mongosh) scripts

These four scripts show the database work of the project in plain MongoDB, without Node.js or Mongoose.
They are for the viva and for reading. The app itself does not need them.

## How to run

Run them from the `backend` folder with npm (MongoDB must be running):

```bash
npm run db:collections    # 1. collections + $jsonSchema validation
npm run db:indexes        # 2. indexes + explain() IXSCAN vs COLLSCAN
npm run db:aggregation    # 3. aggregation pipelines
npm run db:queries        # 4. CRUD, relationships, transactions
```

Or run one directly from the project folder:

```bash
mongosh "mongodb://127.0.0.1:27017/?replicaSet=rs0" --quiet database/indexes.js
```

## A copy of the data: `export/`

`npm run db:export` (from `backend/`) writes every collection of the real database to
`database/export/<collection>.json`. Each file is MongoDB Extended JSON, so ObjectIds and dates are kept.
Open the files in any editor, or import them with MongoDB Compass (*Add Data → Import JSON*).
Passwords appear only as bcrypt hashes. Run the export again after the data changes.

## Is it safe? Yes.

| Script | Writes to | Reads from |
|---|---|---|
| `collections.js` | `sports_tournament_lab` (practice database, deleted and rebuilt on every run) | — |
| `indexes.js` | `sports_tournament_lab` and a temporary `sports_tournament_lab_indexdemo` (deleted at the end) | `sports_tournament_db` (real data) |
| `aggregation.js` | nothing | `sports_tournament_db` (real data) |
| `sample-queries.js` | `sports_tournament_lab` | `sports_tournament_db` (real data) |

Your real app database, `sports_tournament_db`, is **never changed**. To remove the practice database, run:
`mongosh --eval 'db.getSiblingDB("sports_tournament_lab").dropDatabase()'`

`aggregation.js`, `indexes.js` (part 3) and `sample-queries.js` (part 2) need the sample data. If the app
database is empty, run `npm run seed` in `backend/` first.

## What each script shows

| Script | Topics |
|---|---|
| `collections.js` | `createCollection` with `$jsonSchema` validators (required fields, types, enums, min/max, regex), `$expr` cross-field rules (deadline ≤ start ≤ end, squad min ≤ max, no self-match), `oneOf` (a registration has a player **or** a team), capped collection. Then it tries 14 good and bad inserts/updates and shows which ones MongoDB rejects, and why. |
| `indexes.js` | All 29 indexes: single, compound, unique, compound unique, **partial unique**, **multikey**, **text** (with weights) and **TTL**. It shows duplicate keys rejected (E11000) and uses `explain("executionStats")` to compare index scans with collection scans on 5 real queries. |
| `aggregation.js` | 8 pipelines: top players, matches per player, best teams, team win %, registrations per tournament, standings rebuilt from results (it matches the embedded table), popular sports, player performance with a `$lookup` + `$expr` sub-pipeline. Also `$facet` dashboard counters and pagination. |
| `sample-queries.js` | CRUD (`insertOne/Many`, `find` with projection/sort/limit/`$or`, `findOne`, `countDocuments`, `distinct`, `updateOne/Many` with `$set` `$inc` `$push` `$addToSet`, upsert, `deleteOne/Many`). Every relationship type: one-to-one, one-to-many, many-to-many, junction collection, polymorphic reference, self-reference with `$graphLookup`, embedded. Transactions: commit, rollback, and why capped collections cannot be written inside one. |
