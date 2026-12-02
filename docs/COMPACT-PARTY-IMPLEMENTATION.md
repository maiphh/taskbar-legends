# Compact party redesign implementation log

The combat timing in this historical document has been superseded by the [1.14.0 formation turn rules](turns.md).

Date: 2026-11-10. Current phase: 3 in progress; Phases 0–2 passed review. The proposal in `COMPACT-PARTY-REDESIGN-PLAN.md` remains the design authority; this log records implementation and validation evidence. Historical JSON artifacts remain unchanged.

## Baseline captured before implementation

- Source revision: `8f7c68965b69c0667759f58aa5daaae66008b23e`.
- `src/config.ts` SHA-256: `CC2177892F3A3D788221868A111459B2E2C6FA235E15791CC0D3CDDE24EBF9C0`.
- Design data SHA-256: `src/design-config.json` `B5BED5E17A2BE004A5AA30AA27D19B8498EBF50A500FBBDDEF1D057A3E3A428A`; `src/ui-tokens.json` `DEDC398E5049A6297534D3E8D8C4F6FEB775020E1AB390191C071AC2490C7741`.
- Existing save fixtures: `save-v1-fresh.json` SHA-256 `A17CF43FA5268BCF6729CB06DCC85D8E90C44B068674A22F455EAC5761612BF1`; `save-v1-geared.json` SHA-256 `CF5585247D4FC932964CB4FE51E04E786DC3AA84211B2109B93AB3456DFA306B`. These are checked-in v1 migration fixtures, not claims about a live user's local save.
- Historical simulation artifacts retained without edits: `sim-1h.json` and `sim-ref-7d.json` carry config SHA `6e9afc12efd1eeb1d7e11127e1899935cc637a8d84d096eb5395b68f7d284ef2` (recorded balance 1.2.0); `sim-ref-100seeds-966fd29d.json` carries `966fd29d803143b510e239ac783e6d2f6f93cd0853fd8ed7f526cd9ef1c812e7`; `sim-ref-v13-25seeds-9d.json` carries `9cbbace2040cbe8963f263547f72f991fb85c064acc96f478626bdbb6486c76c` and snapshot version 1.3.0. Do not compare these as if generated under one current ruleset.
- Baseline validation reported by the preceding review: 150 tests, lint, and build passed. The review also reported the current no-input seed-1 run reaches stage 1-7 after one simulated open hour. These are inherited baseline observations, not reruns for this phase.

### Existing desktop geometry evidence

Source policy, not a native runtime measurement: `src-tauri/tauri.conf.json` declares 1280x160, transparent, frameless, nonresizable, not visible at startup. Overlay startup docks the physical window to the full monitor work-area width and the bottom edge. `src/ui-tokens.json` supplies closed height 160 and expanded height 488 logical pixels; `src/platform/desktop/math.ts:dockRect` multiplies height by scale factor, caps it at work-area height, and always uses full work-area width. `src/platform/desktop/controller.ts` redocks when dirty and desktop hit routing toggles cursor ignoring from renderer hit regions. No native runtime geometry, OS version, WebView version, display work area, or DPI was recorded in this Phase 0 run; those remain required acceptance measurements.

## Phase 0 design and implementation

### Save migration policy

Continue accepting v1 saves through the existing deterministic v1-to-v2 migration and v2 saves through existing strict validation. A future combat rules migration must have an explicit version discriminator, convert an in-progress encounter only at a documented boundary, retain campaign/economy/roster/inventory/pity/reward state, and invalidate incompatible combat-rate samples. Preserve the source bytes before migration or overwrite. A decode/validation error is not an empty slot: copy raw bytes to `${saveKey}:failed`, retain the primary bytes, and block writes until the player exports or explicitly discards the failed save. If writing quarantine storage fails, retain the untouched primary and block writes in-session; a later load retries quarantine. Quarantine survives reload and is not cleared by routine autosave.

### User recovery flow

An incompatible or corrupt save displays a persistent accessible recovery panel. The player can download the raw save as JSON or explicitly discard it and start a new save. The normal restore catch does not replace the game state with a saveable fresh slot. The overlay native cursor hit-test includes the modal recovery surface so its controls remain clickable in click-through mode. Storage access errors are surfaced in the panel status notice.

## Phase tracking

Current user boundary: finish Phase 3, including its fresh Sol review and required fixes, then stop. Phases 4 and 5 remain planned and are not authorized to start in this run. Normal accounts remain on the legacy path; party-v2 stays an isolated preview until a later migration phase is explicitly resumed.

| Phase | Status | Review status |
|---|---|---|
| 0. Baseline and migration design | Implemented | GPT-6.1 Sol review: PASS |
| 1. Combat/visual slice | Implemented | GPT-6.1 Sol review: PASS |
| 2. Desktop and collapsed-menu slice | Implemented | GPT-6.1 Sol review: PASS after corrections; final independent 17 focused tests passed |
| 3. Roles and enemy counterplay | Implemented | Awaiting focused GPT-6.1 Sol re-review after four final-review corrections |
| 4. Progression, offline, and migration | Not started | Not reviewed |
| 5. Balance and native acceptance | Not started | Not reviewed |

## Workspace dependency recovery during Phase 3

During substep 3B, both agents observed a partially missing dependency tree: TypeScript/Vitest launchers were absent, while the running Vite process still held a native Rolldown module open. The cause of the earlier disappearance is unknown; the orchestrator had not requested a dependency removal. The saved Phase 0–2 source copies inside `node_modules/.codex-phase-baselines` had also lost most files before recovery. Remaining fragments were copied to `.codex-review-baselines/recovered-incomplete-copies` and explicitly marked **incomplete**, not represented as full approved source baselines. Existing review verdicts and recorded validation remain historical evidence.

The orchestrator stopped only the verified project Vite process, ran `npm.cmd ci --prefer-offline --no-audit --no-fund` successfully against the unchanged lockfile, verified TypeScript 6.0.3 and Vitest 5.1.0, and restarted Vite at `http://127.0.0.1:5173`. Source work remained present. Subsequent phase verification must be rerun against the restored dependencies. Future approved snapshots belong outside the dependency tree, with a recorded Git tree object as a durable source reference where available; no commit is required.

## Phase 0 validation record

Commands and results:

- `npm.cmd test -- tests/save-v2.test.ts` — passed, 14 tests.
- `npm.cmd test` — passed, 17 files / 154 tests.
- `npm.cmd run lint` — passed.
- `npm.cmd run build` — passed (TypeScript check and Vite production build).
- Browser lifecycle: `npm.cmd run dev -- --host 127.0.0.1` plus `node scripts/phase0-recovery-check.mjs` — passed in installed Chrome 144.0.7559.97. Each case uses an isolated browser context. The corrupt-save case seeds bytes once, waits past the 5-second autosave interval, reloads, sets `document.hidden` true then false and dispatches each visibility event, verifies primary/quarantine bytes, downloads and byte-compares the raw export, explicitly discards, and confirms a fresh v2 save. It also checks transient primary-read recovery with exact raw export; valid v1 retry restoring roster/progression and resuming autosave; permanent `localStorage` getter denial; and an audio preference `getItem` SecurityError before app startup. No uncaught page errors.
- Native runtime/Rust checks — not run. Rust toolchain unavailable; source geometry above is not runtime proof.

No historical design/config JSON was modified. Phase 0 review passed before Phase 1 began.

## Phase 1 implementation and validation

The temporary opt-in preview is `http://127.0.0.1:5173/?combat=party-v2`. It uses the isolated localStorage key `taskbar-legends:v1:party-v2`; legacy gameplay remains the default. Preview state stores `combatRules: "party-v2"`; normal and preview restore/debug-load paths reject cross-ruleset state. `createState()` and its legacy output remain unchanged. The preview keeps the original starter roster, adds `mw1` and `priest` when absent, and deploys `[mw2, mw1, priest]`.

Prototype values live in `src/core/party-combat.ts` only: radius normal/tank 10/12; basic melee/ranged/heal reach 12/260/260; tank/melee/support/ranged hero speed 65/90/65/80 px/s; enemy melee/ranged speed 70/55 px/s; windup 4 ticks, minimum recovery 2 ticks, animation recovery 8 ticks, attack/heal impact frame fraction 0.5. Existing formation anchors `[140,95,50]`, enemy spawn X 400, and enemy spacing are retained. Combat uses one symmetric edge-distance helper, action state and deadlines from `combatTime(state)`, serialized facing/target/movement/action state, and a common world-to-screen translation. The renderer retains the existing reserved left/right HUD field. Definitions and display additions are preview-only; `design-config.json` and historical simulation JSON are unchanged.

`tests/party-combat.test.ts` covers legacy field absence, preview validation and save round-trip, reach symmetry/boundaries, no damage before impact, actual enemy-to-tank hits, movement/archer hold, target cancellation and tank retarget, missed-swing full cadence, simultaneous lethal impacts, stable shield/overkill reporting, healing, dead/out-of-range targets and skipped heals, event eviction, snapshot continuation during approach/windup/recovery and accelerated farm time, native clock reset/event invalidation across an encounter restart, and a real encounter victory entering farm padding. The padding check confirms presentation time and hit age advance 30 wall ticks while native farm time, rewards, and clear count remain frozen; the padding presentation anchor survives save/load.

Validation:

- `npm.cmd test` — passed, 18 files / 169 tests; legacy v1.3 golden remains unchanged.
- `npm.cmd run lint` — passed.
- `npm.cmd run build` — passed (TypeScript and Vite production build).
- `node scripts/phase1-contact-check.mjs` — passed in installed Chrome. It checks the separate preview save, contact timing, screen/world projection, preview presentation independence after resize/panel changes, and page/asset errors. Evidence: start tick 19, impact tick 23, melee X 95→178, target X 210, center separation 32 world pixels and 32 screen pixels, edge distance 12 against reach 12. Captures: `shots/phase1-party-approach.png`, `shots/phase1-party-windup.png`, `shots/phase1-party-contact.png`. Farm padding presentation aging is covered by the deterministic real-encounter unit regression; no separate padding screenshot was captured.
- Native compile/installer/input-routing/DPI checks remain pending per the user's explicit deferral. This phase does not implement Phase 2 window/menu behavior or Phase 3 additional kits/effects/assassins.

## Phase 2 implementation and validation

The opt-in browser preview is `http://127.0.0.1:5173/?combat=party-v2&compact=1`; the native preview launch argument is `--party-preview`, mapped to `party-preview.html`, whose bootstrap adds both query flags before dynamically importing `main.ts`. Plain browser URLs and native launches remain on the legacy shell pending Phase 4. The compact browser viewport uses saved source dimensions and zoom; native geometry is isolated in `src/platform/desktop/compact-geometry.ts` and `compact-runtime.ts`. Compact placement uses physical bounds, saved normalized monitor anchors, free/bottom-snapped placement, settle generations, work-area clamping, a separate top-right controls surface, and explicit edit handles. Small work areas constrain actual size while retaining the preferred size where possible. The browser screenshots are presentation evidence only; native input routing and DPI are not inferred from them.

`src/management/authority.ts` is the single game-state owner for management actions. It validates and clone-commits accepted commands, uses a command revision independent of combat ticks, fingerprints/deduplicates request IDs in a bounded cache, returns structured snapshots with authoritative derived stats/recruit results, and serves a read-only real-state gear comparison. The browser management view and native bridge use that authority; the manager entry imports only the view and native RPC client, never the game loop or save/offline modules. Native commands are registered in `src-tauri/src/lib.rs` and `src-tauri/build.rs`; labels/capabilities are declared for `main`, `controls`, and `management`. State-backed commands are available before the webviews are built. Native manager close hides only that window; the same view and reply listener reopen from `management://open`, while close cancels pending RPCs and pagehide disposes listeners.

The compact HUD reserves a top status band and lower gold label, with Menu/Edit in the top-right corner in browser and native layouts. `shots/phase2-compact-{480,640,960}-closed.png` and matching `-management.png` files show those source widths at 1x; `shots/phase2-compact-480-zoom2.png` shows 2x while retaining the 480 source viewport. Preview isolation is described in Settings so it does not cover the compact controls.

`tests/compact-geometry.test.ts`, `tests/compact-runtime.test.ts`, `tests/compact-runtime-policy.test.ts`, `tests/management-authority.test.ts`, and `tests/native-rpc.test.ts` cover physical client/frame conversion, DPI and small-monitor preferred-size retention, actual native resize callback persistence across move/resize event order while ignoring programmatic/DPI size changes, settled resize limits and bottom-snap persistence, stale delayed control placement, runtime recovery cursor routing and stale monitor callbacks, command validation/dedupe/revision/live owner commits, and native RPC readiness deadlines, immediate close/dispose cancellation, late listener cleanup, invoke/timeout/close/reopen lifetimes, duplicate IDs, and listener failure. `scripts/phase2-management-check.mjs` exercises the actual browser lifecycle at `?combat=party-v2&compact=1`: pull and x10 result history, gear comparison/equip/upgrades, pause/audio/zoom, 5Hz focus retention, authority/game owner equality followed by real simulation steps, 100 menu open/close cycles with timer counts, deferred snapshot close/reopen/dispose behavior, stash owner filtering, isolated save key, 480/640/960 source widths, 2x source preservation, and paired-context combat determinism under menu/resize operations. It checks page and asset errors.

Validation:

- `npm.cmd test -- --run` — passed, 23 files / 205 tests.
- `npm.cmd run lint` — passed.
- `npm.cmd run build` — passed (TypeScript and Vite production build).
- `node scripts/phase2-management-check.mjs` against installed Chrome 144.0.7559.97 and the running Vite server — passed; 100 menu cycles, no leaked management polling timers, deferred-response close/reopen/dispose checks, one command revision per click, management owner and game state stayed synchronized, stash filter retained the chosen owner, no page/asset errors. Updated 480px screenshot confirms readable status backplate and non-overlapping controls; screenshots listed above.
- Phase 2 review corrections include preserving snapped placement across repeated settle events, applying native outer-frame insets around physical client bounds, clamping the manager window to a live work area, retaining preview launch arguments on relaunch, enabling resize only for party preview, and guarding asynchronous management/native geometry lifecycles. These native paths have source/unit coverage but no native runtime proof.
- Final focused-review corrections also retain native resize intent across resize/move callbacks in either order, reject stale control-placement and bounds completions by generation, filter programmatic bounds/DPI transitions, and start RPC deadlines before listener readiness so close/dispose can immediately cancel queued requests. Callback-level mocks cover both resize/move orders, both DPI event orders, size limits, small-monitor recovery, delayed control-size lookup, readiness timeout, late registration cleanup, and hung sends.
- Native Rust compilation/tests, packaged installer, true click-through to another app, native window drag/resize/tray behavior, and real monitor/DPI transfer — NOT RUN, per the user's explicit deferral of Rust/MSVC/toolchain installation and native runtime checks. The native entry/capability/command source has been statically reviewed, but this is not runtime acceptance.
- At the Phase 2 handoff, Phase 3 had not started. Historical `src/design-config.json`, `src/ui-tokens.json`, and simulation artifacts remain unmodified.

## Phase 3 implementation and validation

Party rules remain opt-in at `http://127.0.0.1:5173/?combat=party-v2` (compact UI: `&compact=1`) and use the isolated save key `taskbar-legends:v1:party-v2`. Normal browser/native accounts still use legacy rules. `createState`, legacy party selection/equipment behavior, legacy enemy IDs/lookups, and checked-in design/simulation JSON were not migrated or edited.

`src/core/party-definitions.ts` validates all 18 configured hero IDs and their basic/active/passive mappings. Seven IDs have the explicit initial kits; the other eleven inherit documented closest-kit templates and retain their rarity/stat modifiers. `heroStats` uses family profiles for party-v2 only; raw derived intervals keep the existing configured minimum of 8 ticks and all legacy values remain unchanged. Party throughput, preset DPS ranking, comparison, and auto-equip use `max(attackTicks, 6)` to reflect the 4-tick windup plus 2-tick minimum recovery.

`src/core/party-combat.ts`, `party-effects.ts`, and `party-enemies.ts` implement the shared impact batch, strongest/capped effects and shield-provider attribution, nonrecursive success counters, at-impact fourth-shot/ramp behavior, single-secondary deterministic cleave, fixed-center ground projectiles, and party-only assassin/bomber/boss patterns. Buff, weaken, and shield effects commit before that tick's damage batch regardless of attack/heal animation kind; healing remains after survival resolution. Basic-vs-active identity is serialized on launched projectiles, so enemy ranged basic hits advance boss patterns at actual contact. Marked area attacks remain interruptible caster windups and cancel at caster death; released ground projectiles remain independent. New encounter start clears old-clock effects/projectiles before resetting native time. The legacy enemy enum and CONFIG enemy lookup remain unchanged.

Party management adds Balanced/Fast farm/Boss sustain presets, `partyLocked` on deployed heroes, authority-validated lock toggles, role-aware selection from derived stats, and front-to-rear placement that preserves locked positions. Auto-equip evaluates cloned owned-hero equipment records, scores actual candidate stats using throughput/EHP/support weights `(1,.25,.1)`, `(.2,1,.7)`, and `(.25,.5,1.2)`, scores the same full owned roster before and after so bench donor baselines cancel while equipped donor loss remains, commits only positive gains with stable hero/item ties, and stops after 128 passes. The documented support output is healing coefficient per cooldown/realized basic cycle times ATK, ATK-scaled buff/debuff uptime, max-HP-scaled shields, and max-HP-scaled intercept coverage. Party and gear comparison DPS share the actual repeatable basic damage coefficient (including the Priest's 0.7 healthy-target fallback) and realized action cycle. Management displays preset coverage, lock controls, player-facing effect descriptions, cycle-aware basic rate, correctly formatted percentage gear values, and party utility gain. Gear comparisons and scoring do not mutate live units or consume RNG.

`tests/party-encounter-matrix.test.ts` reproducibly generates `docs/COMPACT-PARTY-PHASE-3-MATRIX.json`. It runs 105 deterministic cases across stages 1/11/19 and levels/stars 1/1, 10/2, and 20/4, with the same three common gear slots per deployed hero and inherent rarity/modifiers retained. It compares seven compositions against grunt, archer, bomber, assassin, and chapter-one boss pressure. Enemy HP and ATK are doubled after stage scaling for this explicit stress matrix; this is not a live wave balance estimate. Results after the final review corrections: 91 clears, 9 party deaths, and 5 runs censored at the 1,200-tick/60-second harness cap. Balanced and Fast farm cleared 15/15 each; Defensive and Triple DPS cleared 12/15 each; Support stack cleared 12/15; Debuffer/bruiser cleared 13/15; Healing/bruiser cleared 12/15. A separate clustered three-grunt case cleared in 105 ticks for Fast farm versus 127 ticks Balanced. Against a fixed-center high-DEF boss for 400 ticks, Debuffer/bruiser dealt 740 actual HP damage versus 632 for Healing/bruiser. The JSON records each row's team IDs, initial unit HP/ATK/DEF/interval/movement speed/range/position, stage, outcome, and elapsed ticks.

The five harness-capped runs are reported as censored stress cases, not engine timeouts. Two additional `game.step()` tests run the Support stack and two-tanks-plus-healer into the configured Stage 1 timeout (1,800 ticks): each produces exactly one loss, zero clears, and all three heroes alive. The high-HP/low-ATK boss fixture verifies the game timeout transition rather than an arbitrary helper loop limit. A further 10x-boss-HP helper stress run is also labeled as censored, not a timeout.

Validation:

- `npm.cmd test` — passed, 28 files / 246 tests after the final review corrections.
- `npm.cmd run lint` — passed.
- `npm.cmd run build` — passed, including TypeScript and Vite production build.
- `node scripts/phase0-recovery-check.mjs` — passed in installed Chrome. It checks corrupted/transient/denied storage recovery, autosave blocking, exact export, explicit discard, restore retry, audio getter failure, and real hide/show branches.
- `node scripts/phase1-contact-check.mjs` — passed in installed Chrome with active cooldowns explicitly unavailable for the legacy contact fixture: melee start tick 19, impact tick 23, centers 32 world/screen px apart, edge reach 12/12, and separate save keys.
- `node scripts/phase2-management-check.mjs` — passed in installed Chrome, including management commands, stats/equipment comparisons, both presets and lock retention, Priest fallback DPS, readable healer/bruiser/buffer/debuffer descriptions, asset-note cleanup, fractional gear-percent formatting, actionable recovery guidance, comparison-DPS consistency, 100 open/close cycles, no leaked poll timers, source widths/zoom, and page/asset errors.
- `node scripts/phase3-combat-check.mjs` — passed in installed Chrome at a 480×160 source viewport; asserts layout/backing/CSS widths at DPR 1, captures both canonical threat markers at screen x=464 inside the visible field, verifies assassin mark/dash/landing and automatic guardian interception (priest HP 173), local bomber impact targets mw1/mw2 while excluding priest, and a real idle hu1 basic release followed by projectile contact. A canvas-pixel assertion confirms the arrow at screen x=248 between source x=140 and target x=400. Active ATK-up status and a recent real guard event render readable status and guard/link/bubble cues. Captures: `shots/phase3-480-assassin-mark.png`, `phase3-480-assassin-dash.png`, `phase3-480-threat-edge-markers.png`, `phase3-480-bomber-area-mark.png`, `phase3-480-bomber-area-impact.png`, `phase3-480-projectile-flight.png`, and `phase3-480-guard-status.png`.
- A separate Stage 11 full-wave equal-progression unit fixture proves an unguarded first assassin hit is below healthy starter priest HP and the regular automated defense/assassin response resolves before the priest dies. This complements the browser visual component fixture.
- A read-only GPT-6.1 Sol core precheck independently passed the three corrective areas (natural boss projectile proc, one-target cleave, and new-encounter old-clock cleanup) plus marked-caster cancellation. The full Phase 3 reviewer requested four additional corrections: natural mk1 status activation, stable bench donor utility baseline, accurate player-facing descriptions/DPS, and visible projectile/effect/guard rendering. Those corrections now have focused tests and browser evidence; focused Sol re-review is pending.
- This 105-case mechanic matrix is an implementation acceptance sample, not a 100-seed cohort, population progression study, or certified balance result. Phase 4 account migration/default activation and Phase 5 population/native acceptance have not started. Native Rust compilation, installer, real click routing, drag/resize, and DPI transfer remain pending under the user's explicit toolchain/runtime deferral.
