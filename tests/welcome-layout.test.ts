import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ellipsize } from '../src/text-fit';
import { welcomeLayout, type Rect } from '../src/welcome-layout';

const inside = (outer: Rect, child: Rect): boolean => child.x >= outer.x && child.y >= outer.y && child.x + child.width <= outer.x + outer.width && child.y + child.height <= outer.y + outer.height;
const overlaps = (a: Rect, b: Rect): boolean => a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;
const measure = (text: string): number => Array.from(text).reduce((sum, char) => sum + (char.codePointAt(0)! > 0xffff ? 18 : 8), 0);
// Tallest idle frame in the shipped atlases (evil-wizard-2: 129 above the feet, 14 below) once fitted.
const TALLEST_HERO_PX = 148;

describe('welcome return layout', () => {
  it.each([480, 640, 960, 1280])('keeps every block inside the %i source-pixel frame without overlaps', width => {
    for (const rewards of [3, 4]) {
      const layout = welcomeLayout(width, rewards);
      expect(layout.extras).toBeNull();
      expect(inside({ x: 0, y: 0, width, height: 488 }, layout.panel)).toBe(true);
      const local = { x: 0, y: 0, width: layout.panel.width, height: layout.panel.height };
      for (const item of [layout.close, layout.capBar, layout.party, layout.collect, ...layout.rewards, ...layout.heroes]) expect(inside(local, item)).toBe(true);
      expect(layout.rewards).toHaveLength(rewards);
      for (let i = 1; i < layout.rewards.length; i += 1) expect(overlaps(layout.rewards[i - 1]!, layout.rewards[i]!)).toBe(false);
      expect(layout.heroes).toHaveLength(3);
      for (let i = 1; i < layout.heroes.length; i += 1) expect(overlaps(layout.heroes[i - 1]!, layout.heroes[i]!)).toBe(false);
      for (const tile of layout.rewards) { expect(overlaps(tile, layout.party)).toBe(false); expect(overlaps(tile, layout.collect)).toBe(false); }
      for (const hero of layout.heroes) expect(overlaps(hero, layout.collect)).toBe(false);
    }
  });

  it.each([480, 640, 960, 1280])('places the extras strip cleanly inside the %i frame without overlaps or cropped stands', width => {
    for (const rewards of [3, 4]) {
      const layout = welcomeLayout(width, rewards, 0, true);
      expect(inside({ x: 0, y: 0, width, height: 488 }, layout.panel)).toBe(true);
      expect(layout.extras).not.toBeNull();
      const extras = layout.extras!;
      const local = { x: 0, y: 0, width: layout.panel.width, height: layout.panel.height };
      for (const item of [layout.close, layout.capBar, extras, layout.party, layout.collect, ...layout.rewards, ...layout.heroes]) {
        expect(inside(local, item)).toBe(true);
      }
      for (const tile of layout.rewards) expect(overlaps(extras, tile)).toBe(false);
      expect(overlaps(extras, layout.party)).toBe(false);
      expect(overlaps(extras, layout.collect)).toBe(false);
      for (const hero of layout.heroes) {
        expect(overlaps(extras, hero)).toBe(false);
        expect(hero.height - layout.badgeHeight).toBeGreaterThanOrEqual(TALLEST_HERO_PX);
      }
    }
  });

  it.each([640, 960, 1280])('gives each hero a stand tall enough for a full, uncropped sprite at %i', width => {
    const layout = welcomeLayout(width, 3);
    for (const hero of layout.heroes) {
      expect(hero.height - layout.badgeHeight).toBeGreaterThanOrEqual(TALLEST_HERO_PX);
      expect(hero.width).toBeGreaterThanOrEqual(120);
    }
  });

  it('centres the panel and the single Collect button', () => {
    for (const width of [640, 960, 1280]) {
      const layout = welcomeLayout(width, 3);
      expect(Math.abs(layout.panel.x * 2 + layout.panel.width - width)).toBeLessThanOrEqual(1);
      expect(Math.abs(layout.collect.x * 2 + layout.collect.width - layout.panel.width)).toBeLessThanOrEqual(1);
    }
    expect(welcomeLayout(640).compact).toBe(true);
    expect(welcomeLayout(960).compact).toBe(false);
  });

  it('keeps the close button clear of the compact Menu inset', () => {
    const inset = 52, width = 640, layout = welcomeLayout(width, 3, inset);
    expect(layout.panel.x + layout.close.x + layout.close.width).toBeLessThanOrEqual(width - inset);
    expect(layout.close.x).toBeGreaterThanOrEqual(16);
  });
});

describe('welcome text fit', () => {
  it('bounds Unicode ellipsizing for long names and narrow or empty widths', () => {
    for (const source of ['A'.repeat(100_000), '長い名前🐉'.repeat(500), '🧝🏽‍♀️'.repeat(100)]) {
      const fitted = ellipsize(source, 96, measure);
      expect(fitted.endsWith('…')).toBe(true);
      expect(measure(fitted)).toBeLessThanOrEqual(96);
      expect(fitted).not.toMatch(/[\uD800-\uDBFF]$/u);
      expect(fitted).not.toMatch(/^[\uDC00-\uDFFF]/u);
    }
    expect(ellipsize('name', 0, measure)).toBe('');
    expect(ellipsize('name', -1, measure)).toBe('');
    expect(ellipsize('name', 3, measure)).toBe('');
    expect(ellipsize('ok', 16, measure)).toBe('ok');
  });

  it('drops the filler copy and keeps labels in proper UTF-8', () => {
    const source = readFileSync(new URL('../src/pixel-ui.ts', import.meta.url), 'utf8');
    const welcome = source.slice(source.indexOf('drawWelcome('), source.indexOf('private syncControls'));
    expect(welcome).toContain('WELCOME BACK');
    expect(welcome).toContain('Farmed ');
    for (const filler of ['Rewards already saved', 'Rewards are already in your save', 'Rate earned by this formation', 'Ticket progress carried', 'best of', 'per hour', 'complete', 'Gear sent to inventory']) expect(welcome).not.toContain(filler);
    expect(source).toContain('· Again needs');
    expect(source).not.toContain('â€¦');
    expect(source).not.toContain('Â·');
  });
});
