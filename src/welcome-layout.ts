import { CONFIG } from './config';
export interface Rect { x: number; y: number; width: number; height: number }

export interface WelcomeLayout {
  panel: Rect;
  compact: boolean;
  close: Rect;
  title: { x: number; y: number; width: number };
  away: { x: number; y: number; width: number };
  capLabel: { x: number; y: number; width: number };
  capBar: Rect;
  rewards: Rect[];
  extras: Rect | null;
  party: Rect;
  partyTitle: { x: number; y: number; width: number };
  /** Full stand boxes for uncropped sprites; the level badge sits in the bottom badgeHeight of each. */
  heroes: Rect[];
  badgeHeight: number;
  collect: Rect;
}

const rect = (x: number, y: number, width: number, height: number): Rect => ({ x, y, width, height });

/** Resolve welcome content once from source pixels; callers use these same rects for paint and hit testing.
 *  Coordinates are panel-local. `rewardCount` is 3 (gold, XP, gear) or 4 when tickets were earned.
 *  `controlInset` keeps the close button clear of the compact Menu control.
 *  `hasExtras` adds a 28 px materials/runes strip below the reward tiles without cropping hero stands. */
export function welcomeLayout(sourceWidth: number, rewardCount = 3, controlInset = 0, hasExtras = false): WelcomeLayout {
  const width = Math.max(1, Math.floor(sourceWidth));
  const frameHeight = CONFIG.ui.expanded.height;
  const compact = width < CONFIG.ui.expanded.panelWidth + CONFIG.ui.expanded.panelRightInset + 16;
  const count = Math.max(1, Math.min(4, Math.floor(rewardCount)));
  const margin = width >= 480 ? 16 : 8;
  const panelWidth = Math.min(CONFIG.ui.expanded.panelWidth, Math.max(1, width - (compact ? margin : 32)));
  const pad = 16, inner = Math.max(1, panelWidth - pad * 2), gap = 8;
  const tileHeight = compact ? 58 : 68;
  const badgeHeight = 20;
  // 168 px fits zoom-2 for typical idle poses (~80 px) and still fits the tallest idle frame uncropped at zoom 1 (148 px).
  const standBody = compact ? 156 : 168;
  const collectHeight = 28, collectWidth = compact ? 136 : 168;
  const header = 80, farmed = 20, afterTiles = 10, afterParty = 12;
  const extrasGapBefore = 6, extrasHeight = 28, extrasGapAfter = 8;
  const extraBlock = hasExtras ? extrasGapBefore + extrasHeight + extrasGapAfter - afterTiles : 0;
  const panelHeight = pad + header + tileHeight + afterTiles + extraBlock + farmed + standBody + badgeHeight + afterParty + collectHeight + pad;
  const panelX = Math.max(0, Math.floor((width - panelWidth) / 2));
  const panelY = Math.max(0, Math.floor((frameHeight - panelHeight) / 2));
  const panel = rect(panelX, panelY, panelWidth, panelHeight);
  const closeWidth = 28, closeGap = 8;
  const menuReserve = Math.max(0, controlInset - (width - panelX - panelWidth));
  const close = rect(Math.max(pad, panelWidth - pad - closeWidth - menuReserve), 8, closeWidth, 24);
  const title = { x: pad, y: 10, width: Math.max(80, close.x - closeGap - pad) };
  const away = { x: pad, y: 42, width: Math.floor(inner * 0.62) };
  const capLabel = { x: pad + Math.floor(inner * 0.62), y: 42, width: Math.ceil(inner * 0.38) };
  const capBar = rect(pad, 64, inner, 6);
  const tileY = header, tileWidth = Math.floor((inner - gap * (count - 1)) / count);
  const rewards = Array.from({ length: count }, (_, index) => rect(pad + index * (tileWidth + gap), tileY, index === count - 1 ? inner - index * (tileWidth + gap) : tileWidth, tileHeight));
  const extras = hasExtras ? rect(pad, tileY + tileHeight + extrasGapBefore, inner, extrasHeight) : null;
  const partyTop = extras ? extras.y + extras.height + extrasGapAfter : tileY + tileHeight + afterTiles;
  const party = rect(pad, partyTop, inner, farmed + standBody + badgeHeight);
  const partyTitle = { x: pad, y: partyTop, width: inner };
  const standTop = partyTop + farmed, heroGap = compact ? 6 : 12, heroWidth = Math.floor((inner - heroGap * 2) / 3);
  const heroes = [0, 1, 2].map(index => rect(pad + index * (heroWidth + heroGap), standTop, index === 2 ? inner - 2 * (heroWidth + heroGap) : heroWidth, standBody + badgeHeight));
  const collect = rect(Math.floor((panelWidth - collectWidth) / 2), party.y + party.height + afterParty, collectWidth, collectHeight);
  return { panel, compact, close, title, away, capLabel, capBar, rewards, extras, party, partyTitle, heroes, badgeHeight, collect };
}
