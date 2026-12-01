import { CONFIG, type Rarity } from '../config';

export const heroFrameFile = (rarity: Rarity) => `dungeon/hero-${rarity}.png`;
export function heroFrameStyle(rarity: Rarity) {
  return `data-hero-frame="${rarity}" style="--hero-frame:url('${import.meta.env.BASE_URL}ui/${heroFrameFile(rarity)}');--hero-color:${CONFIG.ui.heroFrames[rarity]}"`;
}
