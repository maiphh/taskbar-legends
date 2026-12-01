import { vfxConfig } from './config';
import { advanceLingering, collectCombatVfx, mergeOneshots, vfxAttachOrigin, type VfxBodyBox, type VfxInstance } from './core/vfx';
import type { GameState, Unit } from './core/model';
import catalogJson from './vfx-catalog.json';

export type VfxAnchorPos = VfxBodyBox;

const COLS = 8;

/** Presentation-only combat VFX. Never constructed by the sim or offline path. */
export class CombatVfxLayer {
  private readonly sheets = new Map<string, HTMLImageElement>();
  private lingering: VfxInstance[] = [];

  constructor() {
    if (typeof Image === 'undefined') return;
    for (const sheet of catalogJson.sheets) {
      const image = new Image();
      image.src = new URL(`${import.meta.env.BASE_URL}assets/vfx/${sheet.key}/sprites.png`, window.location.href).href;
      image.onerror = () => { image.dataset.unavailable = 'true'; };
      this.sheets.set(sheet.key, image);
    }
  }

  clear(): void { this.lingering = []; }

  draw(
    ctx: CanvasRenderingContext2D,
    state: GameState,
    nowTick: number,
    positionOf: (unit: Unit) => VfxBodyBox | null,
    minY?: number,
  ): void {
    const config = vfxConfig();
    if (!config || config.enabled === false) { this.lingering = []; return; }
    const collected = collectCombatVfx(state, nowTick, config.cap);
    const liveShots = collected.filter(inst => inst.kind === 'oneshot');
    const auras = collected.filter(inst => inst.kind === 'aura');
    const shots = mergeOneshots(liveShots, advanceLingering(this.lingering, nowTick), config.cap);
    this.lingering = shots;
    const units = new Map<string, Unit>([...state.party, ...state.enemies].map(unit => [unit.id, unit]));
    ctx.save();
    ctx.imageSmoothingEnabled = false;
    for (const inst of [...shots, ...auras]) {
      const unit = units.get(inst.unitId);
      const pos = unit ? positionOf(unit) : null;
      if (!pos) continue;
      this.blit(ctx, inst, pos, minY);
    }
    ctx.restore();
  }

  private blit(ctx: CanvasRenderingContext2D, inst: VfxInstance, pos: VfxBodyBox, minY?: number): void {
    const image = this.sheets.get(inst.sheet);
    if (!image?.complete || !image.naturalWidth || inst.alpha <= 0) return;
    const [w, h] = inst.size;
    const sx = (inst.frame % COLS) * w;
    const sy = Math.floor(inst.frame / COLS) * h;
    const dw = Math.round(w * inst.scale);
    const dh = Math.round(h * inst.scale);
    const origin = vfxAttachOrigin(pos, inst.slot, {
      scale: inst.scale, pivot: inst.pivot, size: inst.size,
      offsetX: inst.offsetX, offsetY: inst.offsetY, minY,
    });
    const dx = Math.round(origin.x - inst.pivot[0] * inst.scale);
    const dy = Math.round(origin.y - inst.pivot[1] * inst.scale);
    ctx.save();
    ctx.globalAlpha = inst.alpha;
    ctx.globalCompositeOperation = inst.blend;
    ctx.drawImage(image, sx, sy, w, h, dx, dy, dw, dh);
    ctx.restore();
  }
}
