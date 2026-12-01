# Combat VFX (pVFX Foundry)

Presentation-only combat effects. Game logic still owns timing: damage, heals and statuses apply at the action's existing `impactTick`. Config `castTimeTicks` is an optional override for playback only; when omitted, playback uses the live action's start→impact so the same skill can stay in sync on heroes with different clip lengths. Offline simulation, fast-forward catch-up and headless sims never construct the renderer VFX layer, and `collectCombatVfx` is a pure read — calling it does not change results.

The per-use-case catalog — every hero skill, optional enemy special, and buff or debuff, with a key-frame strip composited on the unit — is in [vfx-catalog.md](vfx-catalog.md). Images live in [`vfx/`](vfx/).

Sheets are the Foundry 1.2.0 **lit** tier, drawn with nearest-neighbour scaling. Re-import with `python3 scripts/import-pvfx.py` (source unpack at `/workspace/vfx-research/pvfx-foundry/unpacked/`). Rebuild catalog previews with `python3 scripts/render-vfx-catalog.py`. Licence: CC0-1.0; credit appreciated: “VFX from PVFX Foundry by Pixel VFX Studio.” See `CREDITS.md` and `public/assets/vfx/PVFX-Foundry-LICENSE.txt`.

Playback: frames `0..impactFrame` occupy exactly `castTimeMs` (so `impactFrame` is on screen at `castTime`); remaining frames play at the sheet's native `frameMs` and fade over 120ms without delaying the next attack. Status auras loop at native speed for the logic duration and stop on expiry or cleanse. Concurrent oneshots are capped (default 16); the oldest are dropped first. Auras are not capped.

## Coverage

Every current hero basic and active has a usable Foundry match. Passives do not have their own VFX. Enemy specials are mapped when cheap. Hits, impacts and projectiles attach to the visible chest; wrap auras and ground rings sit at the feet; stun, sleep and the atk/def down icons sit above the head, using each sprite’s real ink bounds. `atkDown` and `defDown` use small looping down-arrows derived from Foundry `ui/debuff-arrow` (red/orange vs steel-blue/grey) so they do not cover the sprite. Catalog-only statuses reuse imported sheets rather than pulling another CC0 pack.

| Skill or status | Foundry effect | Notes |
|---|---|---|
| guardian-strike | melee/sword-combo | mw2, hk2, mk2 |
| bruiser-strike | melee/hammer-smash | hk1, fw |
| melee-cleave-strike | melee/spin-slash | mw1 |
| wide-cleave-strike | melee/greatsword-sweep | mw3 |
| duelist-strike | melee/sword-combo | mh1, mh2, mh3 |
| ranger-shot, long-range-shot | projectiles/arrow-impact | hu1, hu2 |
| priest-heal-or-bolt | holy/holy-heal when healing; impacts/magic-hit when bolting | priest |
| hex-bolt, banner-bolt, arcane-bolt | impacts/magic-hit | ew1, ew3, mk1, wiz, ew2 |
| guardian-shield, wide-guardian-shield, heavy-guardian-shield | holy/shield-bubble on caster | heavier scale on mk2 |
| bruiser-heal, bruiser-burst-heal | holy/holy-heal on caster | hot then uses regen-aura |
| cleave | melee/spin-slash | primary DoT uses poisoned aura |
| wide-cleave | melee/greatsword-sweep | stun uses stun-stars |
| ranged-burst, long-range-burst | projectiles/arrow-impact | spdDown uses slowed |
| priest-burst-heal | holy/holy-nova | dmgReduction uses blessed |
| weaken | shadow/hex-sigil | |
| defense-break | impacts/rock-shatter | |
| banner-buff | ui/buff-arrow | atkUp then power-up-aura |
| fireball, wide-fireball | fire/fireball-impact | |
| focused-burst, quick-burst, heavy-single-burst | impacts/crit-hit | |
| assassin-leap (enemy) | melee/sword-combo | optional special |
| bomber-blast (enemy) | fire/fireball-impact | optional special |
| boss-ch1-cleave, boss-ch2-cleave | melee/greatsword-sweep | optional special |
| boss-ch1-enrage, boss-ch2-enrage | impacts/crit-hit | optional special |
| shield | holy/shield-bubble (loop) | |
| atkUp, spdUp | status/power-up-aura (loop) | spdUp is catalog-only reuse |
| dmgReduction, steadfast, immunity | status/blessed (loop) | |
| hot | holy/regen-aura (loop) | |
| spdDown | status/slowed (loop) | |
| dot | status/poisoned (loop) | generic DoT |
| stun, sleep | status/stun-stars (loop, head) | sleep is catalog-only reuse |
| atkDown, defDown | ui/debuff-arrow cropped + recolored (loop, above head) | ATK red/orange, DEF steel-blue/grey; does not cover the sprite |
| petrification | impacts/rock-shatter reuse | catalog-only |
| buffBlock | shadow/hex-sigil reuse | catalog-only |
