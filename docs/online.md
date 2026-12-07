# Online play

Taskbar Legends can run against a Cloudflare Worker and a Neon Postgres branch. With no API URL the game stays local: the same save key, the same `TextSaveStore`, and a Settings note that the server is not configured. Online mode turns on only when a URL resolves.

The browser build reads `VITE_API_URL`. Settings > Account > Advanced stores a dev override at `taskbar-legends:api-url`. A stored string replaces the build URL. Saving a blank field removes the key so the build URL is used again. A stored empty string means unconfigured even when the build URL is set. The online cache is a separate envelope (`taskbar-legends-online-v1`) at `${saveKey}:party-v2:online`. The old local save is left in place. There is no migration.

## Architecture

The Worker imports the shared game core (`src/core`, `src/config.ts`, `src/online/state.ts`, `src/online/protocol.ts`) so pulls, enhancement, rune rolls, and offline rewards use `design-config.json`. It rebuilds a `GameState` from the snapshot blob plus the authoritative tables, runs the existing core functions with the server-held RNG streams, then writes wallet deltas and item rows. It does not replay combat.

```mermaid
flowchart LR
  subgraph client [Browser or Tauri]
    UI[Management UI]
    Engine[Sync engine]
    Cache[Online cache]
    AuthUI[Neon Auth client]
  end
  subgraph edge [Cloudflare Worker]
    API[Guest token and /sync]
  end
  subgraph neon [Neon]
    DB[(Postgres dev or prod)]
    NA[Neon Auth]
  end
  UI --> Engine
  Engine --> Cache
  Engine -->|Bearer guest token| API
  AuthUI -->|email or Google JWT| NA
  AuthUI -->|POST /auth/link| API
  API -->|Pool WebSocket transaction| DB
  API -->|JWKS| NA
```

A logical save is one `POST /sync`:

```mermaid
sequenceDiagram
  participant C as Client
  participant W as Worker
  participant N as Neon
  C->>W: POST /sync base_revision, Idempotency-Key, snapshot, commands
  W->>N: BEGIN, lock player, read idempotency
  alt same key and same body
    W-->>C: stored response, no new grant
  else revision mismatch
    W-->>C: 409 stale_revision plus public save
  else applied
    W->>N: merge snapshot, run commands, ledger, items, revision+1, COMMIT
    W-->>C: new revision, redacted state, results
  end
```

The client flushes every 45 seconds, on `pagehide` / hidden, when Heroes items or runes, Recruit, or enhance opens, and from Sync now. Pulls, gear or rune enhancement, Level Up (feed Rations), Evolve, Skill Tome ranks, and Shard Altar actions require a live connection. Other commands queue and replay. Predicted values stay local until the response.

## Snapshot vs server-authoritative

`mergeClientSnapshot` keeps a valid client snapshot for fields the player edits locally, then overwrites everything the server owns.

Server-owned, and ignored if the client sends new values: `seed` and the RNG streams (`rng`, `enhanceRng`, `runeRng`, `runeEnhanceRng`, `elite.rng`), wallet (`gold`, `tickets`, `eliteTickets`, `shards`), materials (skill tomes and Basic / Fine / Rich Rations), each hero's Evolve rank (`evolve`), own Stones (`stones`), and skill rank (`skillRank`), the Shard Altar shelf (`altar`), gear and rune items and their serials (`inventory`, `runes`, `nextGearId`, `nextRuneId`), gacha pity (`pity`, `pityLegendary`, `pityNewHero`, `elite`), stage position (`highestCleared`, `progress`), gear fortune and farm-chest dry streak, offline accrual, pending chest choice, economy revision, and hall records. A snapshot cannot mint heroes, items, Stones, or evolve ranks. Stage advancement happens only through `stage_claim`. Stones are granted only by a server-side duplicate pull (one Stone of that exact hero, or that rarity's shards after E6) and by the one-time upgrade of a pre-1.17 save blob; they are spent only by `evolve_hero`.

Client-owned, kept when the payload is valid: hero level, XP, party lock, equipment, and rune loadout for heroes the server already owns. Stars, banked stars, Anoint, Merge Acolytes, and Essence no longer exist (balance 1.17.0). Party ids are kept only when every id is on that roster. Quests, settings, formation choices, and the other non-server fields travel in the snapshot. Quest claims go through `claim_quest`, so walkthrough and journal rewards (gold, tickets, shards, and Basic Rations) credit the server wallet and stay after the next sync. Quest *progress* still arrives in the snapshot (the same trust model as before). Known gap: live Hall clears (Ration and Tome drops) still run locally, so those drops are overwritten by the server on the next sync; offline Hall farming is credited server-side through `offline_claim`.

Public responses redact the RNG streams (`rng`, `enhanceRng`, `runeRng`, `runeEnhanceRng`, `elite.rng` are zeroed). Do not use those fields to decide a confirmed roll. After every successful sync, treat the returned `state` as the cache.

## Save blobs from before 1.17.0

Per-hero `evolve` and `stones` live in the `saves.blob` roster. When the Worker loads a blob that still has stars, banked stars, Anoint, Acolytes, or Essence, it runs the same `migrateProgression` as a local save (6★ → E5, Anoint III → E6, banked stars → Stones, Essence → shards). The upgraded blob is written back on the next sync.

## Schema

Migrations live in `worker/migrations/NNNN_*.sql`. `npm --prefix worker run migrate` applies them in order using `DATABASE_URL` from the environment or `worker/.dev.vars`.

| Table | Key constraints |
| --- | --- |
| `players` | `id` uuid primary key. `auth_user_id` text unique. `banned` boolean. |
| `saves` | `player_id` primary key, references `players` on delete cascade. `revision` bigint `>= 0`. `blob` jsonb. `format` text. `last_server_ts`, `updated_at`. |
| `wallets` | Primary key `(player_id, currency)`. `currency` is `gold`, `tickets`, `eliteTickets`, `shards`, `tomes`, `ration_basic`, `ration_fine`, or `ration_rich` (migration `0004_rations_stones.sql` converted `acolyte1`–`acolyte6`: each 1–2★ → 2 Basic, 3–4★ → 1 Fine, 5–6★ → 1 Rich, with `migration-0004` ledger rows). `balance` bigint `>= 0`. |
| `wallet_ledger` | `id` bigserial primary key. Unique `(player_id, idem_key, currency)`. `balance_after` `>= 0`. Index `(player_id, created_at desc)`. |
| `items` | Primary key `(player_id, id)` so item serials can repeat across players. `kind` is `gear` or `rune`. `data` jsonb. `created_by_txn`. Index `(player_id, kind)`. |
| `rng_state` | `player_id` primary key. `seed` bigint. `state` jsonb (server RNG streams and pity counters). |
| `gacha_state` | `player_id` primary key. `pity`, `elite` jsonb, `pulls`. |
| `stage_progress` | `player_id` primary key. `best_stage`, `hall_best` jsonb, `updated_at`. |
| `idempotency` | Primary key `(player_id, key)`. `request_hash`, `response` jsonb, `created_at`. |
| `sync_log` | `id` bigserial primary key. Commands, result, `client_id`, `revision`, `flagged`. Index `(player_id, created_at desc)`. |

Wallet changes are ledger rows. A balance cannot go below zero. The same idempotency key cannot insert a second ledger row for the same currency.

## Endpoints

CORS allows `http://localhost:*`, `http://127.0.0.1:*`, and the exact origins in `ALLOWED_ORIGINS` (GitHub Pages and the Tauri origins are in `worker/wrangler.toml`). Authenticated routes take `Authorization: Bearer <guest token>`. Errors are `{ "error", "message", "server"? }`.

`POST /auth/guest` with `{}` creates a player and returns 201. No bearer token.

```json
{ "player_id": "6b1c2a90-1111-4222-8333-444455556666", "token": "<hmac guest token>", "revision": 0, "state": {}, "wallet": { "gold": 0, "tickets": 5, "eliteTickets": 1, "shards": 0, "materials": { "tomes": 0, "rations": { "basic": 0, "fine": 0, "rich": 0 } } }, "items": { "gear": [], "runes": [] }, "server_time_ms": 1733184000000 }
```

`state` is a full public `GameState`. The snippet above omits it.

`POST /auth/link` body `{ "jwt": "<Neon Auth JWT>" }`. Optional guest bearer token. A new subject links that guest. A subject that is already linked returns the existing player, including from another device. The response matches `/auth/guest` (200).

`GET /me` returns `{ "player_id", "auth_user_id", "created_at" }`.

`GET /time` needs no auth: `{ "server_time_ms": 1733184000000 }`.

`GET /save` returns `SaveResponse`: `{ revision, state, wallet, items, server_time_ms }`. `state` already contains the authoritative wallet and items.

`POST /sync` body:

```json
{
  "base_revision": 3,
  "idempotency_key": "8f1e2c4a-9b00-4d11-a222-333344445555",
  "client_id": "device-a",
  "snapshot": {},
  "commands": [{ "type": "pull", "ticket": "normal" }]
}
```

`Idempotency-Key` may be sent as a header and overrides the body key. A header-only key uses the `*TransportRequest` types. `SyncRequest` is the resolved shape with a required key. Success:

```json
{
  "revision": 4,
  "state": {},
  "wallet": {},
  "items": { "gear": [], "runes": [] },
  "server_time_ms": 1733184001000,
  "results": [{ "type": "pull", "result": { "event": { "type": "pull" } } }]
}
```

Command results:

| Command | Result |
| --- | --- |
| `pull` | `{ event }` |
| `gear_enhance` single | `{ success, cost, from, to }` |
| `gear_enhance` auto | `{ from, to, attempts, successes, failures, goldSpent, stop, gearId, target }` |
| `rune_enhance` single | `{ success, cost, from, to }` |
| `rune_enhance` auto | `{ from, to, attempts, successes, failures, goldSpent, stop }` |
| `stage_claim` | `{ stage, clears, first, gold, xp }` using the server's own reward, not the client's numbers |
| `offline_claim` | the core `applyOffline` result |
| `evolve_hero` `{ hero_id, rank }` | `{ hero_id, rank, gold, stones_left }`. Spends 1 of that hero's own Stones plus the rank's gold. `rank` must be the next rank. No Stone or gold → `insufficient_funds` with no writes. |
| `feed_rations` `{ hero_id, mode: one\|next\|cap, size? }` | `{ hero_id, level, xp, spent: { basic, fine, rich } }`. Same plan as the local Level Up panel. |
| `altar_buy` `{ day, refresh, offer }` | `{ offer }`. Ration packs credit `ration_basic` / `ration_fine`. `day` must be within one UTC day of server time. |
| `altar_refresh` `{ day, refresh }` | `{ refresh }` |
| `hero_release` `{ hero_id }` | `{ hero_id, shards, tomes }` |
| `skill_rank` `{ hero_id, rank }` | `{ hero_id, rank }`. Spends a Skill Tome plus gold; skill rank is server-owned. |
| `claim_quest` `{ id, day }` | `{ id, gold, tickets, elite, shards, basic }`. Credits the quest reward to the server wallet. Already claimed or not ready → `invalid_command`. |

A snapshot sync with `commands: []` is valid and still increments the revision.

Shortcuts take `{ base_revision, idempotency_key, client_id, ...command fields except type }` and return the same `SyncResponse`:

- `POST /gacha/pull` with `ticket`: `normal` or `elite`
- `POST /gear/enhance` with `gear_id` and optional `target` `3|6|9|12|15` (omit `target` for one attempt)
- `POST /rune/enhance` with `rune_id` and optional `target`
- `POST /stage/claim` with `stage`, `clears` (max 100), `gold`, `xp`
- `POST /offline/claim` with no time field

Level Up, Evolve, Skill Tome rank, Shard Altar, and quest-claim commands go through `POST /sync` only. A stage claim also rolls the live per-clear Basic Ration chance on the server.

Example shortcut:

```json
{ "base_revision": 4, "idempotency_key": "pull-retry-0001", "client_id": "device-a", "ticket": "normal" }
```

Error codes: `invalid_request` (400), `unauthorized` (401), `forbidden` (403), `not_found` (404), `insufficient_funds` (402), `stale_revision` (409), `idempotency_mismatch` (422), `offline_required` (422), `invalid_claim` (422), `invalid_command` (422), `rate_limited` (429), `internal_error` (500).

## Idempotency, revision, and conflicts

Use one UUID per logical mutation. Retries must send the same body, the same `base_revision`, and the same key. The stored response is returned and nothing is granted twice. The same key with a different body hash is `422 idempotency_mismatch`.

The worker bumps `saves.revision` only when `revision` still equals `base_revision`. Otherwise it responds `409` with `error: "stale_revision"` and a complete public `SaveResponse` under `server`. The client drops the in-flight key and opens Progress conflict. **Keep cloud** replaces local state with `server` and does not POST. **Keep this device** force-writes with the cloud revision as `base_revision`. Escape closes the sign-in dialog and hides the conflict modal without clearing the conflict.

Guest creation and `/auth/link` are not retried. Other mutating calls retry network failures, timeouts, and HTTP 408, 429, 500, 502, 503, and 504 with the same key and body.

## Cheat checks

These are bounds, not a combat replay.

- Pulls and enhancements spend the server wallet. A short balance rolls the transaction back and writes no ledger row.
- Gear and runes are created only by server rolls (`pull`, stage chests, rune drops). Snapshot edits to Stones, evolve rank, skill rank, wallet balances, materials, or new item ids are discarded. Snapshot hero level and XP are kept (see Client-owned above).
- Enhancement uses the server `enhanceRng` / `runeEnhanceRng` streams and the shared cost and success tables.
- Pulls use the server gacha stream and pity counters.
- Per player, per minute, counted from `sync_log`: 30 pulls and 60 enhancement attempts. Auto-enhance counts each attempt and stops at the remaining budget.
- `stage_claim` must be the next stage (one clear) or a repeat of an already cleared stage, at most 100 clears. Elapsed server time since the last stage update must cover `minimumClearSeconds(stage) * clears` (wave gap plus a few seconds, clamped between 3 and 20 seconds per clear). Client `gold` and `xp` are evidence only. The server grants `expectedFarmRewards`. A claim above that times 1.25 is `invalid_claim` and is flagged in `sync_log`.
- `offline_claim` uses server time since `last_server_ts`, refuses gaps under one second (`offline_required`), and `applyOffline` caps rewards at eight hours. Farm-proof seconds are clamped up to the same stage floor before that math runs, so a tiny client proof cannot inflate clears.
- At most 32 commands per sync. Banned players are forbidden.

Party power is not attested. Evolve, Level Up (`feed_rations`), Skill Tome ranks, and Shard Altar actions are server commands, but hero level and XP from snapshots, party lock, equipment and rune loadout, and live Hall drops stay client-claimed. Quest progress still travels in the snapshot; only the claim itself is a server command. That is the known limit of the free-tier CPU budget.

## Free-tier fit

The Worker is sized for the Cloudflare Workers free tier (about 10 ms of CPU per request and 100,000 requests per day) and a Neon dev branch. Each request opens a Neon serverless `Pool` over WebSocket, runs one interactive transaction, and closes the pool. There is no combat simulation on the server. Rate limits and the command cap keep a single player from turning a flush into a long loop. The guest token is an HMAC, so there is no session table. Production secrets and a paid Neon or Workers plan are a deploy choice, not a requirement of this schema.

## Local development

Use the Neon **dev** branch only. `worker/.dev.vars` is gitignored and already holds `DATABASE_URL`, `GUEST_TOKEN_SECRET`, `NEON_AUTH_JWKS_URL`, and `NEON_AUTH_BASE_URL` on a machine that has the branch. Do not print it or commit it. On a new machine, copy the placeholders:

```bash
cp worker/.dev.vars.example worker/.dev.vars
```

Then fill the dev-branch URL and a long random `GUEST_TOKEN_SECRET`. From the repo root:

```bash
npm ci
npm --prefix worker ci
npm --prefix worker run migrate
WRANGLER_SEND_METRICS=false npm --prefix worker run dev
```

The dev server listens on `http://127.0.0.1:8787`. In another shell:

```bash
VITE_API_URL=http://127.0.0.1:8787 npm run dev
```

Set `VITE_NEON_AUTH_URL` to the dev Neon Auth base URL when you want email or Google sign-in against that project. If it is unset, the client uses `https://auth.example.invalid` and sign-in cannot complete.

`npm --prefix worker test` does not need a database. `npm --prefix worker run test:integration` starts its own Worker on port 8788 against the dev branch, uses a locally generated JWKS (it does not create a Neon Auth user), and deletes its test player.

Screenshots: with the Worker on 8787, `VITE_API_URL=http://127.0.0.1:8787 npx vite --port 5176 --strictPort`, and a second Vite on 5177 with no `VITE_API_URL`, run `node scripts/online-shots.mjs`. `CHROMIUM_EXECUTABLE_PATH` must point at Chrome. Output is `docs/screenshots/online/`.

## Tests

Root: `npm run typecheck`, `npm run lint`, `npm test`, `npm run build`.

Worker: `npm --prefix worker run typecheck`, `npm --prefix worker test`, `npm --prefix worker run test:integration`.

CI runs the worker typecheck and unit tests in a `worker` job with no database secret. The `verify` job runs the game typecheck, lint, unit tests, production build, and the headless sim smokes. The sim CLI (`npm run sim`) stays local and does not call the API. The integration test is local only.

## Deploy later (Phu)

Do not run these from a feature task. They publish the Worker and point the clients at it.

1. `npx wrangler login` from `worker/` (Wrangler 4 uses this account for the `taskbar-legends-api` Worker).
2. `npx wrangler secret put DATABASE_URL` with the production Neon connection string, and `npx wrangler secret put GUEST_TOKEN_SECRET` with a new long random secret. Do not reuse the dev secret.
3. Set Worker vars for the production Neon Auth project and origins: `NEON_AUTH_JWKS_URL`, `NEON_AUTH_BASE_URL`, and `ALLOWED_ORIGINS`. Include `https://maiphh.github.io`, `tauri://localhost`, `http://tauri.localhost`, and the deployed origin (the `workers.dev` host or the custom domain).
4. Run `npm --prefix worker run migrate` against the production database first (with the production `DATABASE_URL` in the environment). This Worker expects migration `0004_rations_stones.sql`: a database that still has `acolyte1`–`acolyte6` wallet rows fails to load those players. Then `npx wrangler deploy` from `worker/`.
5. Add that `workers.dev` host or custom domain to `ALLOWED_ORIGINS` if it was not known before the first deploy, then deploy again so browsers can call it.
6. In the Neon Auth project, add `https://maiphh.github.io` (and the desktop redirect origin, if Google sign-in should finish there) to the trusted domains.
7. Pages: add repository variables `VITE_API_URL` (the Worker origin) and `VITE_NEON_AUTH_URL` (the Neon Auth base URL). Pass both into the build step of `.github/workflows/pages.yml` (`npm run build`). Until those are set, the GitHub Pages build stays offline and Settings shows "Server not configured".
8. Desktop: set the same two variables in the environment that runs `npm run build` inside `.github/workflows/desktop.yml` (Linux check, Windows, and macOS). The Tauri `connect-src` already allows `https:` and localhost HTTP. A build without the variables stays local-only.

Google sign-in opens the Neon URL. The Tauri webview may not complete the redirect. "Finish Google sign-in" reads the JWT from Neon Auth and then calls `/auth/link`.
