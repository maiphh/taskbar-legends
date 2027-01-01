import {
  STATUS_BLUE,
  STATUS_FRAME,
  STATUS_GLYPHS,
  STATUS_GOLD,
  STATUS_GREEN,
  STATUS_LIGHT,
  STATUS_MUTED,
  STATUS_RED,
  statusFrameFor,
  type StatusGlyphId,
} from '../core/status-icons';

export type StatusChipIconId = StatusGlyphId | 'cleanse';

const GLYPH_INK: Readonly<Record<string, string>> = {
  '#': STATUS_LIGHT,
  g: STATUS_GREEN,
  b: STATUS_BLUE,
  r: STATUS_RED,
  y: STATUS_GOLD,
  m: STATUS_MUTED,
};

const CLEANSE_GLYPH: readonly string[] = [
  '...#...',
  '...g...',
  '.#.g.#.',
  '#ggggg#',
  '.#.g.#.',
  '...g...',
  '...#...',
];

/** Render a 9×9 combat status icon as a crisp 2× inline pixel SVG (18×18). */
export function statusGlyphSvg(id: StatusChipIconId): string {
  const colors = id === 'cleanse' ? STATUS_FRAME.buff : statusFrameFor(id);
  const rows = id === 'cleanse' ? CLEANSE_GLYPH : STATUS_GLYPHS[id];
  const rects: string[] = [
    `<rect x="0" y="0" width="9" height="9" fill="${colors.frame}"/>`,
    `<rect x="1" y="1" width="7" height="7" fill="${colors.fill}"/>`,
  ];
  for (let row = 0; row < rows.length; row += 1) {
    const line = rows[row]!;
    for (let col = 0; col < line.length; col += 1) {
      const ch = line[col]!;
      if (ch === '.') continue;
      const fill = GLYPH_INK[ch];
      if (!fill) continue;
      rects.push(`<rect x="${col + 1}" y="${row + 1}" width="1" height="1" fill="${fill}"/>`);
    }
  }
  return `<svg class="kit-status-svg" width="18" height="18" viewBox="0 0 9 9" shape-rendering="crispEdges" aria-hidden="true">${rects.join('')}</svg>`;
}
