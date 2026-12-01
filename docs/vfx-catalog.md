# Combat VFX catalog

Per-use-case map of every current hero skill, optional enemy special, and buff or debuff status to a [pVFX Foundry](https://nerijs.itch.io/pvfx-foundry) 1.2.0 lit/grid sheet. This expands the coverage table in [`vfx.md`](vfx.md).

Each image is a nearest-neighbour 2× strip of key frames composited on the unit the effect is anchored to. Placement uses the sprite’s visible ink bounds, not the raw frame box: hits, impacts and projectiles sit on the chest; wrap auras and ground rings sit on the feet; stun, sleep and the atk/def down icons sit above the head. The gold outline, when present, marks the configured `impactFrame`. Looping auras show four frames through the cycle instead. Game logic still applies damage, heals and statuses at the action’s existing `impactTick`; these images are documentation only.

Sheets are CC0-1.0 (credit appreciated: “VFX from PVFX Foundry by Pixel VFX Studio.”). Character sprites are the game’s LuizMelo packs, also CC0. See `CREDITS.md`.

`atkDown` and `defDown` use small looping down-arrows derived from Foundry `ui/debuff-arrow`, recolored so ATK is red/orange and DEF is steel-blue/grey, and placed above the head so they never cover the sprite.

Passives do not have their own VFX. Catalog-only statuses (no current skill applies them) reuse an already-imported sheet rather than pulling another CC0 pack.

## Contents

- [Hero basics](#hero-basics)
- [Hero actives](#hero-actives)
- [Enemy specials](#enemy-specials)
- [Status effects](#status-effects)

## Hero basics

### guardian-strike

- **Foundry effect:** `melee/sword-combo` (`pvfx-sword-combo`)
- **Playback:** oneshot · anchor `target` · slot `chest` · impactFrame 8 · scale 1
- **Used by:** Medieval Warrior 2 (`mw2`), Hero Knight 2 (`hk2`), Medieval King 2 (`mk2`)
- **Notes:** Melee basic for the guardian family.

![guardian-strike](vfx/guardian-strike.png)

### bruiser-strike

- **Foundry effect:** `melee/hammer-smash` (`pvfx-hammer-smash`)
- **Playback:** oneshot · anchor `target` · slot `chest` · impactFrame 7 · scale 1
- **Used by:** Hero Knight 1 (`hk1`), Fantasy Warrior (`fw`)

![bruiser-strike](vfx/bruiser-strike.png)

### melee-cleave-strike

- **Foundry effect:** `melee/spin-slash` (`pvfx-spin-slash`)
- **Playback:** oneshot · anchor `target` · slot `chest` · impactFrame 7 · scale 1
- **Used by:** Medieval Warrior 1 (`mw1`)

![melee-cleave-strike](vfx/melee-cleave-strike.png)

### wide-cleave-strike

- **Foundry effect:** `melee/greatsword-sweep` (`pvfx-greatsword-sweep`)
- **Playback:** oneshot · anchor `target` · slot `chest` · impactFrame 7 · scale 1
- **Used by:** Medieval Warrior 3 (`mw3`)

![wide-cleave-strike](vfx/wide-cleave-strike.png)

### duelist-strike

- **Foundry effect:** `melee/sword-combo` (`pvfx-sword-combo`)
- **Playback:** oneshot · anchor `target` · slot `chest` · impactFrame 8 · scale 1
- **Used by:** Martial Hero 1 (`mh1`), Martial Hero 2 (`mh2`), Martial Hero 3 (`mh3`)

![duelist-strike](vfx/duelist-strike.png)

### ranger-shot

- **Foundry effect:** `projectiles/arrow-impact` (`pvfx-arrow-impact`)
- **Playback:** oneshot · anchor `target` · slot `chest` · impactFrame 8 · scale 2
- **Used by:** Huntress 1 (`hu1`)

![ranger-shot](vfx/ranger-shot.png)

### long-range-shot

- **Foundry effect:** `projectiles/arrow-impact` (`pvfx-arrow-impact`)
- **Playback:** oneshot · anchor `target` · slot `chest` · impactFrame 8 · scale 2
- **Used by:** Huntress 2 (`hu2`)

![long-range-shot](vfx/long-range-shot.png)

### priest-heal-or-bolt (bolt)

- **Foundry effect:** `impacts/magic-hit` (`pvfx-magic-hit`)
- **Playback:** oneshot · anchor `target` · slot `chest` · impactFrame 7 · scale 2
- **Used by:** Priest (`priest`)
- **Notes:** Used when the priest falls back to a damage bolt because no ally needs a heal.

![priest-heal-or-bolt (bolt)](vfx/priest-heal-or-bolt-bolt.png)

### priest-heal-or-bolt (heal)

- **Foundry effect:** `holy/holy-heal` (`pvfx-holy-heal`)
- **Playback:** oneshot · anchor `target` · slot `feet` · impactFrame 9 · scale 1
- **Used by:** Priest (`priest`)
- **Notes:** Used when the basic heals a hurt ally. Anchored on the healed unit.

![priest-heal-or-bolt (heal)](vfx/priest-heal-or-bolt-heal.png)

### hex-bolt

- **Foundry effect:** `impacts/magic-hit` (`pvfx-magic-hit`)
- **Playback:** oneshot · anchor `target` · slot `chest` · impactFrame 7 · scale 2
- **Used by:** Evil Wizard 1 (`ew1`), Evil Wizard 3 (`ew3`)

![hex-bolt](vfx/hex-bolt.png)

### banner-bolt

- **Foundry effect:** `impacts/magic-hit` (`pvfx-magic-hit`)
- **Playback:** oneshot · anchor `target` · slot `chest` · impactFrame 7 · scale 2
- **Used by:** Medieval King 1 (`mk1`)

![banner-bolt](vfx/banner-bolt.png)

### arcane-bolt

- **Foundry effect:** `impacts/magic-hit` (`pvfx-magic-hit`)
- **Playback:** oneshot · anchor `target` · slot `chest` · impactFrame 7 · scale 2
- **Used by:** Wizard (`wiz`), Evil Wizard 2 (`ew2`)

![arcane-bolt](vfx/arcane-bolt.png)

## Hero actives

### guardian-shield

- **Foundry effect:** `holy/shield-bubble` (`pvfx-shield-bubble`)
- **Playback:** oneshot · anchor `caster` · slot `feet` · impactFrame 8 · scale 1
- **Used by:** Medieval Warrior 2 (`mw2`)
- **Notes:** Oneshot on the caster; the shield status then loops `holy/shield-bubble` for the logic duration.

![guardian-shield](vfx/guardian-shield.png)

### wide-guardian-shield

- **Foundry effect:** `holy/shield-bubble` (`pvfx-shield-bubble`)
- **Playback:** oneshot · anchor `caster` · slot `feet` · impactFrame 8 · scale 1
- **Used by:** Hero Knight 2 (`hk2`)
- **Notes:** Same sheet as guardian-shield, shown on Hero Knight 2.

![wide-guardian-shield](vfx/wide-guardian-shield.png)

### heavy-guardian-shield

- **Foundry effect:** `holy/shield-bubble` (`pvfx-shield-bubble`)
- **Playback:** oneshot · anchor `caster` · slot `feet` · impactFrame 8 · scale 1.25
- **Used by:** Medieval King 2 (`mk2`)
- **Notes:** Same sheet as guardian-shield, drawn at scale 1.25 on Medieval King 2.

![heavy-guardian-shield](vfx/heavy-guardian-shield.png)

### bruiser-heal

- **Foundry effect:** `holy/holy-heal` (`pvfx-holy-heal`)
- **Playback:** oneshot · anchor `caster` · slot `feet` · impactFrame 9 · scale 1
- **Used by:** Hero Knight 1 (`hk1`)
- **Notes:** Self-heal oneshot. A following HoT uses the `hot` regen-aura.

![bruiser-heal](vfx/bruiser-heal.png)

### bruiser-burst-heal

- **Foundry effect:** `holy/holy-heal` (`pvfx-holy-heal`)
- **Playback:** oneshot · anchor `caster` · slot `feet` · impactFrame 9 · scale 1
- **Used by:** Fantasy Warrior (`fw`)
- **Notes:** Self-sustain heal oneshot on Fantasy Warrior.

![bruiser-burst-heal](vfx/bruiser-burst-heal.png)

### cleave

- **Foundry effect:** `melee/spin-slash` (`pvfx-spin-slash`)
- **Playback:** oneshot · anchor `target` · slot `chest` · impactFrame 7 · scale 1
- **Used by:** Medieval Warrior 1 (`mw1`)
- **Notes:** Primary DoT is the looping `dot` / poisoned aura.

![cleave](vfx/cleave.png)

### wide-cleave

- **Foundry effect:** `melee/greatsword-sweep` (`pvfx-greatsword-sweep`)
- **Playback:** oneshot · anchor `target` · slot `chest` · impactFrame 7 · scale 1
- **Used by:** Medieval Warrior 3 (`mw3`)
- **Notes:** Stun on the target then uses the `stun` / stun-stars aura.

![wide-cleave](vfx/wide-cleave.png)

### ranged-burst

- **Foundry effect:** `projectiles/arrow-impact` (`pvfx-arrow-impact`)
- **Playback:** oneshot · anchor `target` · slot `chest` · impactFrame 8 · scale 2
- **Used by:** Huntress 1 (`hu1`)
- **Notes:** spdDown on the target then uses the `slowed` aura.

![ranged-burst](vfx/ranged-burst.png)

### long-range-burst

- **Foundry effect:** `projectiles/arrow-impact` (`pvfx-arrow-impact`)
- **Playback:** oneshot · anchor `target` · slot `chest` · impactFrame 8 · scale 2
- **Used by:** Huntress 2 (`hu2`)
- **Notes:** Same sheet as ranged-burst, used by Huntress 2. spdDown uses `slowed`.

![long-range-burst](vfx/long-range-burst.png)

### priest-burst-heal

- **Foundry effect:** `holy/holy-nova` (`pvfx-holy-nova`)
- **Playback:** oneshot · anchor `target` · slot `chest` · impactFrame 12 · scale 1
- **Used by:** Priest (`priest`)
- **Notes:** Anchored on the healed ally. dmgReduction then uses the `blessed` aura.

![priest-burst-heal](vfx/priest-burst-heal.png)

### weaken

- **Foundry effect:** `shadow/hex-sigil` (`pvfx-hex-sigil`)
- **Playback:** oneshot · anchor `target` · slot `chest` · impactFrame 11 · scale 1
- **Used by:** Evil Wizard 1 (`ew1`)
- **Notes:** Applies atkDown / defDown, shown as colour-coded down-arrows above the target’s head.

![weaken](vfx/weaken.png)

### defense-break

- **Foundry effect:** `impacts/rock-shatter` (`pvfx-rock-shatter`)
- **Playback:** oneshot · anchor `target` · slot `chest` · impactFrame 9 · scale 1
- **Used by:** Evil Wizard 3 (`ew3`)
- **Notes:** Applies atkDown / defDown, shown as colour-coded down-arrows above the target’s head.

![defense-break](vfx/defense-break.png)

### banner-buff

- **Foundry effect:** `ui/buff-arrow` (`pvfx-buff-arrow`)
- **Playback:** oneshot · anchor `target` · slot `feet` · impactFrame 6 · scale 2
- **Used by:** Medieval King 1 (`mk1`)
- **Notes:** Oneshot on the buffed ally. atkUp then loops `power-up-aura`.

![banner-buff](vfx/banner-buff.png)

### fireball

- **Foundry effect:** `fire/fireball-impact` (`pvfx-fireball-impact`)
- **Playback:** oneshot · anchor `target` · slot `chest` · impactFrame 7 · scale 1
- **Used by:** Wizard (`wiz`)

![fireball](vfx/fireball.png)

### wide-fireball

- **Foundry effect:** `fire/fireball-impact` (`pvfx-fireball-impact`)
- **Playback:** oneshot · anchor `target` · slot `chest` · impactFrame 7 · scale 1
- **Used by:** Evil Wizard 2 (`ew2`)
- **Notes:** Same sheet as fireball, used by Evil Wizard 2.

![wide-fireball](vfx/wide-fireball.png)

### focused-burst

- **Foundry effect:** `impacts/crit-hit` (`pvfx-crit-hit`)
- **Playback:** oneshot · anchor `target` · slot `chest` · impactFrame 5 · scale 1
- **Used by:** Martial Hero 1 (`mh1`)

![focused-burst](vfx/focused-burst.png)

### quick-burst

- **Foundry effect:** `impacts/crit-hit` (`pvfx-crit-hit`)
- **Playback:** oneshot · anchor `target` · slot `chest` · impactFrame 5 · scale 1
- **Used by:** Martial Hero 2 (`mh2`)
- **Notes:** Same sheet as focused-burst, used by Martial Hero 2.

![quick-burst](vfx/quick-burst.png)

### heavy-single-burst

- **Foundry effect:** `impacts/crit-hit` (`pvfx-crit-hit`)
- **Playback:** oneshot · anchor `target` · slot `chest` · impactFrame 5 · scale 1
- **Used by:** Martial Hero 3 (`mh3`)
- **Notes:** Same sheet as focused-burst, used by Martial Hero 3.

![heavy-single-burst](vfx/heavy-single-burst.png)

## Enemy specials

These optional specials reuse hero sheets already imported for the party.

### assassin-leap

- **Foundry effect:** `melee/sword-combo` (`pvfx-sword-combo`)
- **Playback:** oneshot · anchor `target` · slot `chest` · impactFrame 8 · scale 1
- **Used by:** Assassin (grunt / goblin visual)
- **Notes:** Optional enemy special. The leap lands this slash on the marked hero.

![assassin-leap](vfx/assassin-leap.png)

### bomber-blast

- **Foundry effect:** `fire/fireball-impact` (`pvfx-fireball-impact`)
- **Playback:** oneshot · anchor `target` · slot `chest` · impactFrame 7 · scale 1
- **Used by:** Bomber (brute / mushroom visual)
- **Notes:** Optional area special, shown on a hero in the blast.

![bomber-blast](vfx/bomber-blast.png)

### boss-ch1-cleave

- **Foundry effect:** `melee/greatsword-sweep` (`pvfx-greatsword-sweep`)
- **Playback:** oneshot · anchor `target` · slot `chest` · impactFrame 7 · scale 1
- **Used by:** Gorm, the Ashen Brute (`boss_ch1`)
- **Notes:** Optional boss special. defDown on hit uses the steel-blue down-arrow (display: crushed).

![boss-ch1-cleave](vfx/boss-ch1-cleave.png)

### boss-ch2-cleave

- **Foundry effect:** `melee/greatsword-sweep` (`pvfx-greatsword-sweep`)
- **Playback:** oneshot · anchor `target` · slot `chest` · impactFrame 7 · scale 1
- **Used by:** Nyx, the Hex Sovereign (`boss_ch2`)
- **Notes:** Same sheet as Gorm's cleave, used by the chapter 2 boss.

![boss-ch2-cleave](vfx/boss-ch2-cleave.png)

### boss-ch1-enrage

- **Foundry effect:** `impacts/crit-hit` (`pvfx-crit-hit`)
- **Playback:** oneshot · anchor `target` · slot `chest` · impactFrame 5 · scale 1
- **Used by:** Gorm, the Ashen Brute (`boss_ch1`)
- **Notes:** Optional enrage burst, shown on a hero in the burst.

![boss-ch1-enrage](vfx/boss-ch1-enrage.png)

### boss-ch2-enrage

- **Foundry effect:** `impacts/crit-hit` (`pvfx-crit-hit`)
- **Playback:** oneshot · anchor `target` · slot `chest` · impactFrame 5 · scale 1
- **Used by:** Nyx, the Hex Sovereign (`boss_ch2`)
- **Notes:** Same sheet as Gorm's enrage, used by the chapter 2 boss.

![boss-ch2-enrage](vfx/boss-ch2-enrage.png)

## Status effects

Auras loop on the unit for the logic duration and stop on expiry or cleanse. Wrap auras sit on the feet; stun, sleep and the atk/def down icons sit above the head.

### shield

- **Foundry effect:** `holy/shield-bubble` (`pvfx-shield-bubble`)
- **Playback:** loop · anchor `caster` · slot `feet` · scale 1
- **Applied by / used on:** Applied by guardian shields (mw2, hk2, mk2) and some passives.
- **Notes:** Loops for the shield's logic duration and stops on expiry.

![shield](vfx/status-shield.png)

### atkUp

- **Foundry effect:** `status/power-up-aura` (`pvfx-power-up-aura`)
- **Playback:** loop · anchor `caster` · slot `feet` · scale 2
- **Applied by / used on:** Applied by banner-buff (mk1) and similar ally attack buffs.
- **Notes:** Loops on the buffed unit.

![atkUp](vfx/status-atkUp.png)

### dmgReduction

- **Foundry effect:** `status/blessed` (`pvfx-blessed`)
- **Playback:** loop · anchor `caster` · slot `feet` · scale 2
- **Applied by / used on:** Applied by priest-burst-heal and similar mitigation.
- **Notes:** Loops on the protected unit.

![dmgReduction](vfx/status-dmgReduction.png)

### hot

- **Foundry effect:** `holy/regen-aura` (`pvfx-regen-aura`)
- **Playback:** loop · anchor `caster` · slot `feet` · scale 2
- **Applied by / used on:** Applied by bruiser-heal (hk1) as a follow-up heal-over-time.
- **Notes:** Loops for the HoT duration.

![hot](vfx/status-hot.png)

### steadfast

- **Foundry effect:** `status/blessed` (`pvfx-blessed`)
- **Playback:** loop · anchor `caster` · slot `feet` · scale 2
- **Applied by / used on:** Stun-end grant / control follow-up on heroes.
- **Notes:** Reuses the blessed loop.

![steadfast](vfx/status-steadfast.png)

### spdDown

- **Foundry effect:** `status/slowed` (`pvfx-slowed`)
- **Playback:** loop · anchor `caster` · slot `feet` · scale 2
- **Applied by / used on:** Applied by ranged-burst and long-range-burst (hu1, hu2).
- **Notes:** Loops on the slowed unit.

![spdDown](vfx/status-spdDown.png)

### dot

- **Foundry effect:** `status/poisoned` (`pvfx-poisoned`)
- **Playback:** loop · anchor `caster` · slot `feet` · scale 2
- **Applied by / used on:** Applied by cleave (mw1) as a generic DoT.
- **Notes:** Loops while the DoT stacks last.

![dot](vfx/status-dot.png)

### stun

- **Foundry effect:** `status/stun-stars` (`pvfx-stun-stars`)
- **Playback:** loop · anchor `caster` · slot `head` · scale 2
- **Applied by / used on:** Applied by wide-cleave (mw3).
- **Notes:** Head-anchored loop; stops when the stun expires or is cleansed.

![stun](vfx/status-stun.png)

### atkDown

- **Foundry effect:** `ui/debuff-arrow` (`pvfx-atk-down`)
- **Playback:** loop · anchor `caster` · slot `head` · scale 1
- **Applied by / used on:** Applied by weaken (ew1), defense-break (ew3), and similar.
- **Notes:** Small looping down-arrow above the head, recolored red/orange from Foundry `ui/debuff-arrow` so it does not cover the sprite. Offset slightly left of centre so it sits beside defDown when both apply.

![atkDown](vfx/status-atkDown.png)

### defDown

- **Foundry effect:** `ui/debuff-arrow` (`pvfx-def-down`)
- **Playback:** loop · anchor `caster` · slot `head` · scale 1
- **Applied by / used on:** Applied by weaken (ew1), defense-break (ew3), and Gorm's crush (boss-ch1-cleave).
- **Notes:** Small looping down-arrow above the head, recolored steel-blue/grey from Foundry `ui/debuff-arrow`, offset slightly right of centre. Boss crush uses the display name “crushed”.

![defDown](vfx/status-defDown.png)

### spdUp

- **Foundry effect:** `status/power-up-aura` (`pvfx-power-up-aura`)
- **Playback:** loop · anchor `caster` · slot `feet` · scale 2
- **Applied by / used on:** No current hero skill applies this; sheet is a reuse of `power-up-aura`.
- **Notes:** Catalog-only: defined in the status catalog, not applied by a current config skill. Reuses an imported sheet.

![spdUp](vfx/status-spdUp.png)

### sleep

- **Foundry effect:** `status/stun-stars` (`pvfx-stun-stars`)
- **Playback:** loop · anchor `caster` · slot `head` · scale 2
- **Applied by / used on:** No current hero skill applies this; sheet is a reuse of `stun-stars`.
- **Notes:** Catalog-only: defined in the status catalog, not applied by a current config skill. Reuses an imported sheet.

![sleep](vfx/status-sleep.png)

### petrification

- **Foundry effect:** `impacts/rock-shatter` (`pvfx-rock-shatter`)
- **Playback:** loop · anchor `caster` · slot `chest` · scale 1; impactFrame 9 is unused because the aura loops at native speed
- **Applied by / used on:** No current hero skill applies this; sheet is a reuse of `rock-shatter`.
- **Notes:** Catalog-only: defined in the status catalog, not applied by a current config skill. Reuses an imported sheet.

![petrification](vfx/status-petrification.png)

### immunity

- **Foundry effect:** `status/blessed` (`pvfx-blessed`)
- **Playback:** loop · anchor `caster` · slot `feet` · scale 2
- **Applied by / used on:** No current hero skill applies this; sheet is a reuse of `blessed`.
- **Notes:** Catalog-only: defined in the status catalog, not applied by a current config skill. Reuses an imported sheet.

![immunity](vfx/status-immunity.png)

### buffBlock

- **Foundry effect:** `shadow/hex-sigil` (`pvfx-hex-sigil`)
- **Playback:** loop · anchor `caster` · slot `chest` · scale 1; impactFrame 11 is unused because the aura loops at native speed
- **Applied by / used on:** No current hero skill applies this; sheet is a reuse of `hex-sigil`.
- **Notes:** Catalog-only: defined in the status catalog, not applied by a current config skill. Reuses an imported sheet.

![buffBlock](vfx/status-buffBlock.png)

