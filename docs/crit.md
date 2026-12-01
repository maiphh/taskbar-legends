# Crit chance, crit damage, and combat numbers

Config version 1.13.0 adds crit chance and crit damage to hero (and optional enemy) stats, a `critable` flag on skills, and a stronger floating number for crits. Crit rolls are display-and-damage only in the sense that they use the existing seeded RNG; they do change combat outcomes versus 1.12.0 seeds, but the same seed is reproducible after this change.

## Defaults Phu can change (`combat.crit` in `src/design-config.json`)

| Key | Default | Meaning |
| --- | --- | --- |
| `baseChance` | 0.05 | Hero crit chance before role and gear |
| `baseDamage` | 1.5 | Crit damage multiplier (150%) |
| `chanceCap` | 0.8 | Maximum chance |
| `damageCap` | 3.0 | Maximum multiplier |
| `roleChance` | ranger +0.02, warrior/mage +0.01, tank/support 0 | Added to base chance |
| `enemyBaseChance` / `bossChance` | 0 | Enemies and bosses do not crit unless these are raised |
| `enemyBaseDamage` / `bossDamage` | 1.5 | Used only if enemy/boss chance is raised |

Charms can also roll `critChance` in `[0.02, 0.05]` or `critDamage` in `[0.10, 0.25]` as a fifth/sixth option beside ATK%/HP%/SPD%. Each of the five charm affixes is equally likely (20%). Missing fields on old gear load as 0.

At 5% chance and 1.5× damage, expected damage is 1.025× before role or gear (a 2.5% lift). A warrior is 6% × 1.5 = 1.03× expected.

## Combat formula

1. Compute the existing base: `max(1, round(atk × coefficient × 100 / (100 + def) × (1 − damageReduction)))`.
2. If the damage instance is `critable` and `critChance > 0`, consume one `random(state)` roll, in the same source/projectile/target order as `applyDamageBatch`.
3. If `roll < critChance`, damage becomes `max(1, round(base × critDamage))`.
4. Then shield absorb, then HP. The `hit` event carries `crit: true` when a crit dealt HP damage.

DoT ticks, HoTs, heals, and shield application never roll. `selfSustain` can crit on the hit, never on the heal. `priest-heal-or-bolt` can crit on the bolt fallback, never on the heal. Multi-target skills roll independently per target.

Offline farm proofs now record `critChance` and `critDamage`. Old proofs without those fields still load (`missing = 0`).

## Power

```
offense = ATK × (refIntervalTicks / attackTicks) × atkWeight × (1 + critChance × (critDamage − 1))
Power   = round((offense + bulk) × roleWeight × skillMult)
```

Power is a pure display estimate and does not call RNG.

## Stats tab

CRIT chance and CRIT damage use the existing "hero + gear" format, e.g. `5% + 4%` and `150% + 20%`. Hero-only values include base, role, rarity, level, stars and Anoint; the `+ N` is from equipped items.

## Popups

Normal hits stay gold, 12px Galmuri11, 0.65s, 32px rise. Crits:

- Galmuri11 Bold, 15px, amber `#ffc14a` (incoming crits on heroes use `#ff785a`) — 1.25× the body size at rest, 1.44× at the punch peak
- `"!"` suffix and a 2px dark outline
- 1.5× hold, 1.25× rise, stacked above normal numbers
- Subtle scale punch 1.15→1.0 over 140ms, growing upward from the glyph foot, and a 2px shake for 200ms (disabled under reduced motion)
- Anchored just above the target's head / upper body with a slight horizontal offset so the sprite stays visible, including on scale-2 bosses
- Never coalesced with non-crits
- A short gold spark (`dungeon-effects` `crit` burst) on the target

Tunables live under `combat.crit.popup`.

## `critable` table

Default is `true` when the field is omitted. Current roster:

| Hero | Basic | Active | Passive |
| --- | --- | --- | --- |
| mw2 | guardian-strike yes | guardian-shield no (shield) | intercept no |
| hk1 | bruiser-strike yes | bruiser-heal no (heal) | bruiser-fourth-heal no |
| mw1 | melee-cleave-strike yes | cleave yes (splash rolls separately) | same-target-ramp yes (amps the hit) |
| hu1 | ranger-shot yes | ranged-burst yes | ranger-fourth-shot yes |
| priest | priest-heal-or-bolt yes (bolt only) | priest-burst-heal no | priest-heal-guard no |
| ew1 | hex-bolt yes | weaken no | first-weaken-shield no |
| mk1 | banner-bolt yes | banner-buff no | living-banner no |
| wiz | arcane-bolt yes | fireball yes (splash rolls separately) | third-shot-splash yes |
| mw3 | wide-cleave-strike yes | wide-cleave yes | same-target-ramp yes |
| mh1 | duelist-strike yes | focused-burst yes | same-target-ramp yes |
| mh2 | duelist-strike yes | quick-burst yes | same-target-ramp yes |
| hu2 | long-range-shot yes | long-range-burst yes | ranger-fourth-shot yes |
| hk2 | guardian-strike yes | wide-guardian-shield no | intercept no |
| fw | bruiser-strike yes | bruiser-burst-heal yes (hit only; heal no) | fourth-basic-guard no |
| ew2 | arcane-bolt yes | wide-fireball yes | third-shot-splash yes |
| mk2 | guardian-strike yes | heavy-guardian-shield no | intercept no |
| mh3 | duelist-strike yes | heavy-single-burst yes | same-target-ramp yes |
| ew3 | hex-bolt yes | defense-break no | first-weaken-shield no |

## Buff / debuff audit (1.13.0)

Live rules live in `src/core/turn/statuses.ts` (catalog + apply/tick/dispel), `src/core/status-effects.ts` (combat wiring), and `src/design-config.json` `statusEffects`. Config overlays the catalog (so `hot` is refresh / 1 stack as in config, not the add / 5 base default; `dot` maxStacks is 3).

Fixes in this change (see also `tests/status-effects.test.ts`):

- Sleep now breaks on a direct hit, not on DoT ticks, matching the catalog `breaksOnHit` flag.
- Sleep and petrification emit the same control skip / expire presentation events as stun (`SLEEP` / `PETRIFIED` labels).
- DoT damage that breaks a shield keeps `shieldProviderId` on the absorb event, like direct hits.
- `priest-burst-heal` cleanse honours the configured count (1) and order (stun → dot → spdDown → defDown → atkDown). Steadfast is not cleansable.
- Status icons/glyphs exist for all 15 catalog statuses; atkDown / defDown stay head-anchored arrows.
- Bruiser HoT stays `selfApplied` on the grant turn so it lasts its two full own-turns.
- Immunity still blocks new debuffs without stripping existing ones; buffBlock still blocks new buffs without stripping existing ones.

Already correct and left in place: strongest-wins on atk/def/spd and damage reduction with the documented caps; stun grants steadfast (3 turns on bosses) and steadfast resists the next stun; petrification locks gauge; duration unit is ownTurns.

Crit interaction: ATK up/down, DEF down and damage reduction apply to the pre-crit base (so they also scale the crit amount). A skipped stun/sleep/petrify turn deals no damage and does not roll a crit. DoTs never crit.
