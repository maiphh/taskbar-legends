type Kind = 'hit' | 'crit' | 'heal' | 'death' | 'gear' | 'levelUp';
type Burst = { kind: Kind; x: number; y: number; tick: number; direction: number };

/** Bounded presentation-only pool. Every offset is an integer function of the event's age. */
export class DungeonEffects {
  private readonly slots: Burst[] = Array.from({ length: 24 }, () => ({ kind: 'hit', x: 0, y: 0, tick: -1000, direction: 1 }));
  private next = 0;
  private impact = -1000;
  private critImpact = -1000;

  clear(): void {
    for (const burst of this.slots) burst.tick = -1000;
    this.impact = -1000;
    this.critImpact = -1000;
  }

  add(kind: Kind, x: number, y: number, tick: number, direction: number, bossHit: boolean): void {
    const burst = this.slots[this.next]!;
    burst.kind = kind; burst.x = x; burst.y = y; burst.tick = tick; burst.direction = direction;
    this.next = (this.next + 1) % this.slots.length;
    if (kind === 'crit') this.critImpact = tick;
    if (bossHit) this.impact = tick;
  }

  shake(tick: number): number {
    const critAge = tick - this.critImpact;
    if (critAge === 0) return 3;
    if (critAge === 1) return -2;
    const age = tick - this.impact;
    return age === 0 ? 1 : age === 1 ? -1 : 0;
  }

  draw(ctx: CanvasRenderingContext2D, tick: number): void {
    for (const burst of this.slots) {
      const age = tick - burst.tick;
      const maxAge = burst.kind === 'levelUp' ? 12 : 8;
      if (age < 0 || age >= maxAge) continue;
      const { x, y, kind, direction } = burst;
      if (kind === 'levelUp') {
        const offsets = [-12, -7, -2, 3, 8, 12];
        for (let i = 0; i < 6; i++) {
          const drift = (i < 3 ? -1 : 1) * Math.floor(age / 3);
          const sx = x + offsets[i]! + drift;
          const sy = y - age * 2 - (i % 3) * 3;
          ctx.fillStyle = (age + i) % 2 === 0 ? '#fff4bf' : '#ffd77e';
          if (age < 8) {
            ctx.fillRect(sx - 1, sy, 3, 1);
            ctx.fillRect(sx, sy - 1, 1, 3);
          } else {
            ctx.fillRect(sx, sy, 2, 2);
          }
        }
        if (age < 4) {
          ctx.fillStyle = '#fff4bf';
          ctx.fillRect(x - 2, y - age * 2, 5, 1);
          ctx.fillRect(x, y - age * 2 - 2, 1, 5);
        }
        continue;
      }
      if (kind === 'gear') {
        const top = y - Math.min(6, age) * 2;
        ctx.fillStyle = '#ae7744'; ctx.fillRect(x - 3, top, 7, 7);
        ctx.fillStyle = '#ffda80'; ctx.fillRect(x - 2, top - 1, 5, 7);
        ctx.fillStyle = '#fff2c4'; ctx.fillRect(x - 1, top, 1, 4);
        continue;
      }
      for (let i = 0; i < 4; i++) {
        const dx = x + (i % 2 ? 1 : -1) * (3 + age * (1 + i % 3));
        const dy = y + (i < 2 ? -age : age) - (kind === 'hit' ? 0 : age * 2);
        if (kind === 'heal') {
          ctx.fillStyle = i % 2 ? '#98dcc2' : '#e2f8cf';
          ctx.fillRect(dx - 2, dy, 5, 1); ctx.fillRect(dx, dy - 2, 1, 5);
        } else if (kind === 'crit') {
          ctx.fillStyle = i % 2 ? '#ffc14a' : '#fff3c2';
          ctx.fillRect(dx, dy, 3 + (i % 2), 2);
          if (age < 4 && i === 0) {
            ctx.fillStyle = '#fff7e6';
            ctx.fillRect(x - 2, y - 2 - age, 5, 2);
            ctx.fillRect(x - 4 + age, y - 1, 2, 5);
          }
        } else {
          ctx.fillStyle = kind === 'death' ? (i % 2 ? '#aaa4ab' : '#6c667a') : (i % 2 ? '#ffcf75' : '#fff5cf');
          ctx.fillRect(dx, dy, kind === 'death' ? 5 - Math.floor(age / 2) : 3, 2);
        }
      }
      if ((kind === 'hit' || kind === 'crit') && age < 3) {
        ctx.fillStyle = kind === 'crit' ? '#ffd77e' : '#fff5d3';
        for (let i = 0; i < 5; i++) ctx.fillRect(x + direction * (i * 3 - 7), y + 6 - i * 3, 4, 2);
      }
    }
  }
}
