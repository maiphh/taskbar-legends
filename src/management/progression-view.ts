import { CONFIG, heroConfig, type Rarity } from '../config';
import { heroStats } from '../core/economy';
import { evolveCost, evolveReason, feedReason, rationPlan, xpToNext } from '../core/hero-progression';
import type { GameState, OwnedHero } from '../core/model';
import { shortHeroName } from '../pixel-ui';

/** Snapshot fields the hero screens read. Management snapshots satisfy this. */
export type ProgressionState = Pick<GameState, 'gold' | 'materials' | 'roster' | 'inventory'> & Partial<Pick<GameState, 'runes'>>;

export interface ProgressionIcons {
  basic: string;
  fine: string;
  rich: string;
  stone: string;
  gold: string;
  /** Roster portrait markup layered on the stone. Empty until the atlas is ready. */
  face?: (heroId: string) => string;
}

const sizes = ['basic', 'fine', 'rich'] as const;
type RationSize = typeof sizes[number];

const esc = (value: string): string => value.replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch] ?? ch);
const fmt = (value: number): string => Math.round(value).toLocaleString('en-US');
const title = (name: string): string => name.charAt(0).toUpperCase() + name.slice(1);

/** Roster, formation, and profile label. Replaces the retired star row. */
export function heroRankLabel(level: number, evolve: number): string {
  return `Lv ${level} · E${evolve}`;
}

export function signatureSkillName(id: string): string {
  const names: Record<string, string> = {
    mw2: 'Guardian Shield', hk1: 'Second Wind', mw1: 'Cleave', hu1: 'Piercing Shot', priest: 'Restoration',
    ew1: 'Withering Hex', mk1: 'Rally', wiz: 'Fireball', mw3: 'Wide Cleave', mh1: 'Focused Burst', mh2: 'Quick Burst',
    hu2: 'Long Shot', hk2: 'Bulwark', fw: 'Blood Strike', ew2: 'Inferno', mk2: 'Iron Wall', mh3: 'Execution', ew3: 'Armor Break',
  };
  return names[id] ?? 'Signature';
}

/** E2 anchor shown on the track and in the confirm sheet. Multiplies Tome potency (see progression.md). */
export function e2AnchorText(heroId: string): string {
  const percent = Math.round((CONFIG.heroProgression.e2Potency - 1) * 100);
  return `+${percent}% ${signatureSkillName(heroId)} potency`;
}

export function statPercent(rank: number): number {
  return Math.round(((CONFIG.heroProgression.evolveMult[rank] ?? 1) - 1) * 100);
}

/** Counted stone label. "1 Priest Stone", "2 Priest Stones". */
export function heroStoneCount(heroId: string, count: number): string {
  return `${fmt(count)} ${shortHeroName(heroId)} Stone${count === 1 ? '' : 's'}`;
}

/**
 * Stone gem with a small face badge from the same portrait the roster card uses.
 * The image alt is the hero's stone name ("Priest Stone").
 */
export function heroStoneIcon(heroId: string, stoneSrc: string, faceHtml = ''): string {
  const name = `${shortHeroName(heroId)} Stone`;
  const face = faceHtml ? `<span class="hero-stone-face">${faceHtml}</span>` : '';
  return `<span class="hero-stone"><img class="hero-stone-gem" src="${esc(stoneSrc)}" alt="${esc(name)}" width="16" height="16">${face}</span>`;
}

/** Pull-result phrase for a duplicate. Stone, copy, and unknown rewards read as one of that hero's Stones. */
export function pullRewardText(reward: string | undefined, rarity: Rarity, heroId: string): string {
  if (reward === 'shards') return `+${CONFIG.shardAltar.releaseShards[rarity]} shards`;
  if (reward === 'tome') return `+${CONFIG.skillTomes.overflowTomes} Skill Tome`;
  if (reward === 'gold') return 'gold';
  return `+${heroStoneCount(heroId, 1)}`;
}

function pxButton(id: string, label: string, attrs: string, options: { disabled?: boolean; primary?: boolean } = {}): string {
  const classes = options.primary ? 'px-btn px-primary' : 'px-btn';
  return `<button type="button" class="${classes}" data-control="${esc(id)}" ${attrs}${options.disabled ? ' disabled' : ''}><span class="px-btn-label">${esc(label)}</span></button>`;
}

function planLine(plan: Record<RationSize, number>): string {
  const parts = sizes.filter(size => plan[size] > 0).map(size => `${plan[size]} ${title(size)}`);
  return parts.length ? `Uses ${parts.join(', ')}.` : '';
}

export function renderLevelUp(state: ProgressionState, hero: OwnedHero, icons: ProgressionIcons): string {
  const cap = CONFIG.growth.levelCap;
  const capped = hero.level >= cap;
  const need = xpToNext(capped ? cap - 1 : hero.level);
  const current = capped ? need : Math.min(hero.xp, need);
  const width = need > 0 ? Math.min(100, Math.round(current / need * 100)) : 100;
  const nextPlan = rationPlan(hero, state.materials.rations, 'next');
  const nextReason = feedReason(state, { type: 'feedRations', heroId: hero.id, mode: 'next' });
  const capReason = feedReason(state, { type: 'feedRations', heroId: hero.id, mode: 'cap' });
  const pills = sizes.map(size => {
    const owned = state.materials.rations[size];
    const reason = capped ? 'Level cap reached.' : owned <= 0 ? 'None owned.' : feedReason(state, { type: 'feedRations', heroId: hero.id, mode: 'one', size });
    return `<article class="ration-pill"><img class="px-icon" src="${esc(icons[size])}" alt="" width="32" height="32"><b>${title(size)}</b><small>${fmt(owned)} owned · +${fmt(CONFIG.heroProgression.rations[size])} XP</small>${pxButton(`feed-${size}`, 'Feed', `data-progression-control="feed" data-value="${size}"`, { disabled: !!reason })}${reason && !capped ? `<small class="ration-reason">${esc(reason)}</small>` : ''}</article>`;
  }).join('');
  const nextText = !capped && !nextReason ? planLine(nextPlan) : '';
  const reasonLine = !capped && nextReason && nextReason === capReason ? nextReason : '';
  const splitReasons = !capped && nextReason !== capReason
    ? [nextReason ? `To next level: ${nextReason}` : '', capReason ? `To cap: ${capReason}` : ''].filter(Boolean) : [];
  return `<section class="level-up${capped ? ' is-capped' : ''}" aria-label="Level up"><div class="level-head"><p class="level-figure"><span>Lv</span><b>${hero.level}</b><small>/ ${cap}</small></p><div class="xp-meter"><div class="xp-bar" role="progressbar" aria-valuemin="0" aria-valuemax="${need}" aria-valuenow="${current}" aria-valuetext="${capped ? 'Level cap' : `${fmt(hero.xp)} of ${fmt(need)} XP`}"><i style="width:${width}%"></i></div><p>${capped ? 'Max level' : `${fmt(hero.xp)} / ${fmt(need)} XP`}</p></div></div>${capped ? '<p class="level-cap">Level cap reached. Rations are not spent.</p>' : ''}<div class="ration-pills">${pills}</div><div class="level-actions">${pxButton('feed-next', 'To next level', 'data-progression-control="next"', { disabled: !!nextReason, primary: !nextReason })}${pxButton('feed-cap', 'To cap', 'data-progression-control="cap"', { disabled: !!capReason })}</div>${reasonLine ? `<p class="level-reason">${esc(reasonLine)}</p>` : ''}${splitReasons.map(line => `<p class="level-reason">${esc(line)}</p>`).join('')}${nextText ? `<p class="level-plan">${esc(nextText)}</p>` : ''}<p class="level-note">Battle XP still applies.</p></section>`;
}

function anchorText(heroId: string, rank: number): string {
  if (rank === 2) return e2AnchorText(heroId);
  if (rank === 4) return heroConfig(heroId).evolveE4.text;
  return '';
}

export function renderEvolve(state: ProgressionState, hero: OwnedHero, icons: ProgressionIcons): string {
  const nodes = Array.from({ length: 7 }, (_, rank) => {
    const anchor = rank === 2 || rank === 4;
    const text = anchor ? anchorText(hero.id, rank) : rank === 0 ? 'Base' : `+${statPercent(rank)}% stats`;
    const classes = ['evolve-node', anchor ? 'is-anchor' : '', rank === hero.evolve ? 'is-current' : '', rank < hero.evolve ? 'is-done' : ''].filter(Boolean).join(' ');
    return `<li class="${classes}"${rank === hero.evolve ? ' aria-current="step"' : ''}><b>E${rank}</b><span>${esc(text)}</span></li>`;
  }).join('');
  const cost = evolveCost(hero.evolve + 1);
  const reason = cost ? evolveReason(state, { type: 'evolveHero', heroId: hero.id, rank: hero.evolve + 1 }) : undefined;
  const stone = heroStoneIcon(hero.id, icons.stone, icons.face?.(hero.id) ?? '');
  const wallet = `<div class="evolve-wallet"><span>${stone}${heroStoneCount(hero.id, hero.stones)}</span>${cost ? `<span><img src="${esc(icons.gold)}" alt="" width="16" height="16">${fmt(cost.gold)} gold</span>` : ''}</div>`;
  const pay = cost ? `<p class="evolve-pay">Next rank pays ${heroStoneCount(hero.id, 1)}.</p>` : '';
  const actions = cost
    ? `<div class="evolve-actions">${pxButton('evolve-stone', 'Evolve', 'data-progression-control="review"', { disabled: !!reason, primary: !reason })}</div>${reason ? `<p class="evolve-reason">${esc(reason)}</p>` : ''}`
    : '';
  const note = hero.evolve >= 6 ? `<p class="evolve-note">${esc(extraCopyNote(hero.id))}</p>` : '';
  return `<section class="evolve-screen" aria-label="Evolve"><ol class="evolve-track" aria-label="Evolution ranks">${nodes}</ol>${wallet}${pay}${actions}${note}</section>`;
}

function extraCopyNote(heroId: string): string {
  const rarity = heroConfig(heroId).rarity;
  return `Extra copies become ${CONFIG.shardAltar.releaseShards[rarity]} ${rarity} shards.`;
}

export function renderEvolveConfirm(state: ProgressionState, hero: OwnedHero, icons: ProgressionIcons): string {
  const rank = hero.evolve + 1;
  const cost = evolveCost(rank);
  const reason = evolveReason(state, { type: 'evolveHero', heroId: hero.id, rank });
  const before = heroStats(state, hero);
  const after = heroStats(state, { ...hero, evolve: rank });
  const anchor = anchorText(hero.id, rank);
  const price = cost ? `${fmt(cost.gold)} gold + ${heroStoneCount(hero.id, 1)}` : '';
  const stone = heroStoneIcon(hero.id, icons.stone, icons.face?.(hero.id) ?? '');
  const row = (label: string, from: number, to: number) => `<div><dt>${label}</dt><dd>${fmt(from)} → ${fmt(to)}</dd></div>`;
  return `<div class="star-overlay"><section class="gear-panel star-confirm evolve-confirm" role="dialog" aria-modal="true" aria-label="Confirm evolve"><h3>E${hero.evolve} → E${rank}</h3><p class="star-price"><img src="${esc(icons.gold)}" alt="" width="16" height="16">${stone} ${esc(price)}</p><dl class="evolve-deltas">${row('HP', before.maxHp, after.maxHp)}${row('ATK', before.atk, after.atk)}${row('DEF', before.def, after.def)}</dl>${anchor ? `<p class="evolve-anchor">${esc(anchor)}</p>` : ''}<div class="evolve-actions">${pxButton('evolve-cancel', 'Cancel', 'data-progression-control="cancel"')}${pxButton('evolve-pay', 'Confirm', 'data-progression-control="pay"', { primary: true, disabled: !!reason })}</div>${reason ? `<p class="star-reason">${esc(reason)}</p>` : ''}</section></div>`;
}
