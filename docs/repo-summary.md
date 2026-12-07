# Repository Summary — starship-operations

### 1. Repository Overview

- Purpose: a browser dashboard game — keep a worn-out salvage ship and its crew alive (life support, power, water, food, repairs, trade, drones, a short hop to port).
- Architecture: client–server monolith. Vanilla-JS static client (global classes, no build, no modules) plus a small Node HTTP server for static files and a SQLite-backed save API.
- Runtime: browser (client); Node.js with built-in `node:sqlite` (server). Tests: Playwright.

---

### 2. Core Components

- **StarshipGame (UI + game loop)** — owns all live state, the 1 s tick, DOM rendering, overlays, menus, story pages, title card. Files: `main.js`, `index.html`, `css/*.css`, `styles.css`.
- **SystemUpdate (physics)** — per-tick simulation: power budget, O2, CO2, transceiver, food, water, power/fuel, then the other domains in order. File: `system_update.js`.
- **RepairManager** — module wear, staged repairs, efficiency curve, crew-limited work queue (repairs, fabrication, strip/break-down jobs). File: `repair_manager.js`.
- **CrewManager** — live roster (template + per-save state), health from environment/fatigue/hunger/sewage, availability and work multipliers. File: `crew_manager.js`.
- **Fabrication** — cargo boxes (parts, food, compost, machine boxes), supplies, food rations, recipes, module storage/sale/swap/break-down. File: `fabrication.js`.
- **Logistics** — berth (yard/port), flight, transfer drones and their plans, port hold, docks, drive stripping, trade mode. File: `logistics.js`.
- **CommsNav** — seeded sector generation, transceiver visibility, market listings, restock, purchase rules. File: `comms_nav.js`.
- **GameState** — snapshot/restore of the whole game; REST client for saves/checkpoints; file export/import. File: `game_state.js`.
- **Timeline** — rewind checkpoints (taking them, drawing the tree, going back). File: `timeline.js`.
- **Notifications** — event list from state diffs; "1× on notification". File: `notifications.js`.
- **Tour** — guided tutorial and contextual tips on one spotlight card. File: `tour.js`.
- **SoundManager / MusicPlayer** — synthesised effects and hum; background music per mood with a synthesised tension layer; Sounds panel. Files: `sound.js`, `music.js`, `audio/music/*`.
- **Anchor** — positions floating callouts next to their target each frame. File: `anchor.js`.
- **GameRng** — seeded, saveable PRNG (mulberry32) for every gameplay roll. File: `rng.js`.
- **Server + DB** — static files (with Range support), save/checkpoint REST API, schema-versioned SQLite. Files: `server.js`, `db.js`.

---

### 3. File Index

**API / backend**
- `server.js` — Node `http` server: static files (MIME map, single-range `Range` → 206/416), `/api/saves*` routes, path-traversal guard.
- `db.js` — SQLite via `node:sqlite`: ordered `MIGRATIONS` (22 steps), save CRUD, combined world+ship save in one transaction, checkpoint tree with pruning and restore.

**frontend / UI**
- `index.html` — all screens and overlays as static markup (title card, launch, seed, intro, dashboard, pause, load, crew, comms, cargo, drone run, timeline, sound, tour); script tags in load order.
- `main.js` — `Overlay` helper and `StarshipGame`: state, tick loop, lifecycle (new/load/quit), rendering of every card/screen, title card, story pages; sets `window.game`.
- `tour.js` — `Tour`: tutorial steps and contextual tips; holds the clock while shown.
- `timeline.js` — `Timeline`: hourly/start/save checkpoints, SVG tree with month/week/day roll-ups, "go back".
- `notifications.js` — `Notifications`: list behind the header pill, diffing snapshots, grouping, slow-on-news.
- `sound.js` — `SoundManager`: Web Audio effects, hum, channel mixer and Sounds panel; owns `MusicPlayer`; sets `window.sound`.
- `music.js` — `MusicPlayer`: mood → tracks (menu/yard/port/flight), crossfades and rotation, retry of refused `play()`, tension drone from crew health.
- `anchor.js` — `Anchor`: attach/detach floating callouts to targets.
- `styles.css` — entry stylesheet; `@import`s the four `css/` files.
- `css/base.css` — reset and base element styles.
- `css/backgrounds.css` — background themes switched by `body[data-bg]` (`space`/`city`/`port`/`flight`).
- `css/menu.css` — title card, launch screen, intro/seed modals, pause overlay.
- `css/dashboard.css` — dashboard cards and groups, overlays/screens, Sounds panel, credits.
- `assets/favicon.svg` — favicon.
- `assets/ships/vagrant-mk1.svg` — ship class illustration (referenced from `ship_classes.json`).

**data / database**
- `data/module_specs.json` — per-module, per-tier specs (power, output, mass, volume, wear, `repairStages`) for life support, generator, transceiver, water maker, drives, drone, dock.
- `data/crew_manifest.json` — read-only crew template (`id`, `name`, `classes`, `shifts`); currently one member.
- `data/ship_classes.json` — ship class reference (`vagrant-mk1`: name, maker, type, image, description).
- `data/story_messages.json` — story pages keyed `new-game`, `port-arrival`.
- `data/ship_instances.json` — legacy flat ship file; not referenced by any source file (dead).
- `savegame/.gitkeep` — keeps the save directory; `savegame/game.db` is git-ignored.

**infrastructure / config**
- `package.json` — `start` (`node --no-warnings server.js`), `test` (`playwright test`); devDependency `@playwright/test`.
- `package-lock.json` — lockfile.
- `playwright.config.js` — starts `server.js` on `TEST_PORT`/3001 with `GAME_DB_PATH` in `test-results/`; `reuseExistingServer` unless CI; not fully parallel.
- `node-env.sh` — puts a repo-local Node (`.node/bin`, git-ignored) first on `PATH`.
- `.gitignore` — node_modules, test output, `savegame/game.db`, `.node/`.

**core logic / domain**
- `system_update.js` — `SystemUpdate`: physics per tick (see §6), meals, water/black-water loop, statuses, game-over check.
- `repair_manager.js` — `RepairManager`: unit keys (fitted, `box:<id>`, `drone:<id>`), stages, decay, shifts, queue processing.
- `crew_manager.js` — `CrewManager`: roster merge, health drivers, fatigue, infection chance, status bands.
- `fabrication.js` — `Fabrication`: boxes and supplies, food, compost, recipes, module storage/sale/swap/break-down, capacity items.
- `logistics.js` — `Logistics`: berth/flight, drones (plans in/out, launch, delivery, charge), port hold, fuel, docks, stripping.
- `comms_nav.js` — `CommsNav`: sector generation, range/visibility, market, restock, purchase.
- `game_state.js` — `GameState`: snapshot/restore (with defaults for older payloads), REST calls, file export/import.

**utilities / shared**
- `rng.js` — `GameRng` (mulberry32), `fromSeed`, `next`.

**audio assets**
- `audio/music/menu.mp3`, `menu2.ogg` — menu tracks.
- `audio/music/yard.ogg`, `yard2.ogg` — salvage-yard tracks.
- `audio/music/port.ogg`, `port2.mp3` — Port Carrow tracks.
- `audio/music/flight.mp3`, `flight2.mp3` — in-flight tracks.
- `audio/music/background_space_track.ogg`, `rain_and_thunder.ogg` — not referenced in source (kept for later).

**docs**
- `README.md` — player-facing intro and status.
- `CLAUDE.md` — architecture and conventions for agents.
- `CREDITS.md` — music titles, authors, licences, sources.
- `docs/rewind-readiness.md` — how rewind works and the rules new state must follow.
- `docs/repo-analysis-prompt.md` — the process that produces this file.
- `docs/repo-summary.md` — this file.

**tests** (Playwright, `tests/`)
- `tests/helpers.js` — shared `test` fixture (save cleanup; tour/tips/stories/title card switched off), `startNewGame`, `bringCommsOnline`, `atPort`.
- `tests/*.spec.js` — suites: atmosphere, checkpoints, comms, dashboard, db, fabrication, food-and-machine-boxes, logistics, music, notifications, persistence, qol, repair, rng, saves, sound, systems, tour, `_manual_capacity_modal_check`.

---

### 4. Data Model / Schema

- `saves` — one row per named slot: world fields (`game_time`, `credits`, `game_speed`, `crew_count`, environment flags, `comms_seed`, `rng_state`, `head_checkpoint_id`).
- Ship-scoped, keyed `(save_id, ship_id, …)`: `ships`, `ship_atmosphere`, `ship_modules` (incl. `installed`), `ship_battery`, `ship_fuel`, `ship_water` (black water, residue, spill, exposure), `ship_food`, `ship_cargo_items`, `storage_boxes` (box kind, fill, compost, stored module, `contents` JSON), `repair_tasks` (`kind`, `recipe_key`, `target_pct`), `ship_logistics` (berth, flight, `flight_fuel_l`), `drones` (state, plan/plan_out JSON, `base`, `charge_from_battery`), `port_hold`.
- Save-scoped, keyed `(save_id, id)`: `crew_members`, `comms_locations`, `market_listings`, `market_resale`, `notifications`.
- `save_checkpoints` — tree per save (`parent_id`), `kind` ∈ `start`/`hourly`/`save`/`branch-end`, full JSON `payload`.
- `meta` — `schema_version`.
- Client payload: `{ world, shipInstances }` from `GameState.snapshot` / `shipInstanceSnapshot`.
- Static JSON (`data/*.json`) is read-only reference data, never written or checkpointed.

---

### 5. API / Interface Surface

- `GET /api/saves` → list `{ id, name, createdAt, updatedAt, day, credits }`.
- `POST /api/saves` `{ name }` → 201 `{ id }`; 400 missing name; 409 duplicate.
- `GET /api/saves/:id` → `{ world, shipInstances }`; 404.
- `PUT /api/saves/:id` `{ world, shipInstances }` → `{ ok: true }`; 500 on failure.
- `DELETE /api/saves/:id` → `{ ok: true }`.
- `GET /api/saves/:id/checkpoints` → `{ headId, checkpoints[] }` (no payloads).
- `POST /api/saves/:id/checkpoints` `{ kind, world, shipInstances }` → 201 `{ id }`; 400/404/500.
- `POST /api/saves/:id/checkpoints/:cpId/restore` `{ current }` → restored payload; 404/500.
- Static: any other path under the repo root; `Range: bytes=a-b` → 206, start past end → 416, start after end → ignored (200).
- `db.js` exports: `initDb`, `listSaves`, `createSave`, `deleteSave`, `getSave`, `saveSave`, `addCheckpoint`, `listCheckpoints`, `restoreCheckpoint`, `CHECKPOINT_KINDS`.
- Browser globals: `window.game` (StarshipGame), `window.sound` (SoundManager, with `.music`); used by tests.
- Env: `PORT`, `GAME_DB_PATH`, `TEST_PORT` (tests), `CI`.

---

### 6. Control Flow

- **Startup**: `index.html` loads scripts in order → `DOMContentLoaded` creates `StarshipGame` (fetches `data/*.json`) → `SoundManager` creates itself and its `MusicPlayer`. Title card waits for a click/key; that gesture creates the `AudioContext`.
- **Tick** (`_startTimer`, every real second unless paused / tour holding / story open): `gameTime += gameSpeed` → `SystemUpdate.update(gameSpeed)` → `updateDisplay()` (full DOM redraw, ends with `notifications.check()`) → `slowIfWanted` → `tour.checkTips()` → `timeline.maybeCheckpoint()`.
- **SystemUpdate.update(dt)**: power budget → O2 → CO2 → transceiver → food (meals at fixed hours) → water → power/fuel → crew health → repair decay → work queue → fabrication → logistics (flight, drones) → comms/market restock → statuses → game-over check.
- **Save**: `GameState.saveServer` → `PUT /api/saves/:id` → `db.saveSave` (one transaction). Autosave every 5 real minutes. Checkpoints posted separately.
- **Load**: `GET /api/saves/:id` → `GameState.restore` (defaults for missing fields) → timers restart.
- **Rewind**: Timeline → `POST …/restore` with current state → server stores it as `branch-end`, returns the checkpoint payload, moves head → `game.afterRewind()` (paused).
- **Observers**: `sound.js` polls every 400 ms (`_poll`: hum, chimes; `music.update()` picks mood, crossfades, retries refused playback, sets tension); `notifications.js` diffs on each redraw.

---

### 7. Dependencies

- External: `@playwright/test` (dev only). No runtime npm dependencies.
- Platform: Node `http`, `fs`, `path`, `node:sqlite`; browser Web Audio API, `fetch`, `localStorage`.
- Internal: `StarshipGame` constructs every domain class with itself (`new X(this)`); domains read/write each other's state through `game`. `SystemUpdate` calls `CrewManager`, `RepairManager`, `Fabrication`, `Logistics`, `CommsNav`. `GameState` reads/writes all domains. `SoundManager` → `MusicPlayer`; both only read `game`.

---

### 8. Important Notes

- Script order in `index.html` is load-bearing: bare global class names, no modules. `music.js` must load before `sound.js`.
- No encapsulation: all state is plain properties on `game`; any field may have several readers/writers across files.
- Large `dt` (up to 10000× speed) means per-tick logic must clamp rather than overshoot.
- Rewind rules: all state through `GameState`; `restore` must accept old payloads; gameplay randomness only via `game.rng` (`docs/rewind-readiness.md`).
- Migrations run once per process at startup; a long-running server can mask a schema change during tests.
- Server listens on all interfaces, plain HTTP, permissive CORS, no auth or rate limiting — local use only.
- Preferences (sound levels, tour/tips seen, dashboard layout, title card off) live in `localStorage`, not saves.
- Dead files: `data/ship_instances.json`; two unused music tracks.
