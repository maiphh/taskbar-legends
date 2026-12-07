# First ten minutes

Three small additions help a new player learn the loop and always know what to do next, plus a live speed toggle.

## Guided start (walkthrough)

A new save starts an 8-step walkthrough. Each step has one instruction, an arrow to the control, and a reward you claim in Quests → Newbie.

| Step | Instruction | Done when | Reward |
| --- | --- | --- | --- |
| 1 | Clear your first battle | the first stage clear | 100 gold, 2 Basic Rations |
| 2 | Set your formation | Auto-party, a preset, or an assignment | 100 gold |
| 3 | Summon a hero in Recruit | one pull | 1 Normal ticket |
| 4 | Equip a piece of gear | one equip | 150 gold, 3 Basic Rations |
| 5 | Open the quest journal | the Quests tab opens | 100 gold |
| 6 | Claim a quest reward | any claim | 5 shards |
| 7 | Level Up a hero with Rations | one feed in Heroes → Level Up | 1 Normal ticket |
| 8 | Open Evolve | Heroes → Evolve opens, or an evolve | 300 gold |

Finishing or skipping all steps unlocks the "Complete the walkthrough" reward (10 Elite tickets). Rewards live in `src/design-config.json` under `quests.newbie`.

- The step-1 and step-4 rewards include Basic Rations, so step 7 can always be done. If the bag is empty at step 7, the banner points at a Ration reward to claim, or at farming.
- Gear enhance is no longer a walkthrough step. The "Upgrade gear" daily still counts it.
- Skip step and Skip tutorial work as before. Saves without a walkthrough (from before quests existed) count it as done. A 1.16 save that had finished the old 7-step walkthrough stays finished (Level Up and Evolve count as skipped, so graduation stays claimable). A 1.16 save in the middle of it resumes at the same lesson, or the next one if it was on the removed gear-upgrade step (`migrateGuide`).

## Next-goal banner

One goal is always shown: in the management header (a button between the title and the wallet) and as a chip in the bottom-right corner of the compact battle strip. It shows the goal, a progress bar, and the reward with its icon. Activating it opens the right screen (the tab, the hero's Level Up or Evolve page, or the quest group).

The goal comes from `nextGoal` in `src/core/goals.ts`. It picks the first source that has something, in the order of `goals.priority` in the config:

1. `guide`: the current walkthrough step ("Step 3/8").
2. `claim`: a quest reward ready to claim.
3. `evolve`: a hero (party first) who can evolve now (has their own Stone and the gold).
4. `levelUp`: the lowest-level party hero who can be fed Rations.
5. `stage`: the next campaign stage or boss, with chapter progress and the first-clear tickets.
6. `daily`, then `milestone`: the first quest still in progress.

On the desktop app the compact chip is display-only (the strip is click-through there). Open management to use the banner.

## Reward feedback

A toast lists what you gained, with icons, and the next goal underneath:

- claiming a quest reward in management, and a chest choice when the other item salvages for gold;
- finishing a walkthrough step (management and the compact strip);
- Rations found in battle (stage clears and chests), on the compact strip.

When the game is online, claiming a walkthrough or journal reward goes through the `claim_quest` server command, so the gold, tickets, shards, and Basic Rations stay in the server wallet after the next sync. Quest *progress* still comes from the device.

Duplicate summons already show "+1 &lt;Hero&gt; Stone" in the Recruit reveal and history. The welcome-back panel covers offline rewards. Toasts do not animate when reduced motion is on (the OS setting or the in-game Reduce visual motion setting).

## Speed toggle (1× / 2× / 3×)

The speed button sits next to Menu on the compact strip and in the management header. Each press cycles 1× → 2× → 3× → 1×. The choice is saved in the game save (`speed`, default 1).

**Working assumption (not yet decided by Phu): speed multiplies live earnings per real minute; offline rewards are unchanged.** At 2× the battle runs twice as many simulation ticks per real second, so gold, XP, and drops per real minute roughly double while the window is visible. Offline rewards use real elapsed time with the 8-hour cap, at every speed.

How time stays honest (`src/frame-budget.ts`):

- Each frame is capped at `maxFrameDeltaSeconds` of wall time as before. The sub-tick leftover stays in wall time too; the speed only applies when wall time becomes ticks, so changing speed mid-session does not reinterpret the leftover.
- Wall time beyond the cap still goes into `unsimulatedDebtMs`. That debt and the saved-at stamp (`now - debt`) stay in wall time, so speed cannot create or drop offline time, and a faster speed cannot claim extra offline time.
- Hidden tabs, autosave, and desktop quit use the same `payableSavedAt` stamp as before.
- The core stays deterministic: the same seed, actions, and number of ticks give the same state. Speed only changes how many ticks run per real second. The headless sim is tick-based and does not read `speed`.

## Tests and checks

- `tests/first-ten-minutes.test.ts`: walkthrough order and rewards, skip and migration, next-goal selection and priority, ticks per real second at each speed, identical saved-at stamps and debt at each speed, deterministic frames vs direct stepping, offline rewards independent of speed, and speed persisted in saves.
- `tests/quests.test.ts`: the full walkthrough from a new save to the graduate reward.
- Screenshots: `node scripts/first-ten-shots.mjs` writes `docs/screenshots/first-ten/` at 1280 and 960 and fails on clipped text, a missing Galmuri11 font, or a broken image.
