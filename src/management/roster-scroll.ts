export function syncRosterRail(strip: HTMLElement) {
  const rail = strip.parentElement?.querySelector<HTMLInputElement>('.roster-rail');
  if (!rail) return;
  rail.max = String(strip.scrollWidth - strip.clientWidth);
  rail.value = String(strip.scrollLeft);
  rail.disabled = strip.scrollWidth <= strip.clientWidth;
  rail.style.setProperty('--thumb', `${100 * strip.clientWidth / Math.max(1, strip.scrollWidth)}%`);
}

/** Keep native touch/trackpad/scrollbar behaviour and let a mouse pan the same strip. */
export function rosterScroll(root: HTMLElement, signal: AbortSignal, onEnd: () => void) {
  const stripOf = (target: EventTarget | null) => target instanceof Element ? target.closest<HTMLElement>('.hero-strip') : null;
  root.addEventListener('scroll', event => {
    const strip = stripOf(event.target);
    if (strip) syncRosterRail(strip);
  }, { signal, capture: true });
  root.addEventListener('input', event => {
    if (!(event.target instanceof HTMLInputElement) || !event.target.matches('.roster-rail')) return;
    const strip = root.querySelector<HTMLElement>('.hero-strip');
    if (strip) strip.scrollLeft = event.target.valueAsNumber;
  }, { signal });
  let railPointer = false;
  let drag: { id: number; start: number; left: number; strip: HTMLElement; moved: boolean } | null = null;
  root.addEventListener('wheel', event => {
    const strip = stripOf(event.target);
    if (!strip || event.ctrlKey || event.shiftKey || Math.abs(event.deltaX) >= Math.abs(event.deltaY)) return;
    const before = strip.scrollLeft;
    strip.scrollLeft += event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? strip.clientWidth : 1);
    if (strip.scrollLeft !== before) event.preventDefault();
  }, { signal, passive: false });
  root.addEventListener('pointerdown', event => {
    railPointer = event.target instanceof HTMLInputElement && event.target.matches('.roster-rail');
    const strip = stripOf(event.target);
    if (!strip || event.button !== 0 || event.pointerType !== 'mouse' || event.target === strip) return;
    drag = { id: event.pointerId, start: event.clientX, left: strip.scrollLeft, strip, moved: false };
  }, { signal });
  window.addEventListener('pointermove', event => {
    if (!drag || drag.id !== event.pointerId) return;
    const distance = event.clientX - drag.start;
    if (!drag.moved && Math.abs(distance) < 5) return;
    if (!drag.moved) drag.strip.setPointerCapture(event.pointerId);
    drag.moved = true;
    drag.strip.scrollLeft = drag.left - distance * drag.strip.offsetWidth / drag.strip.getBoundingClientRect().width;
  }, { signal });
  const finish = () => {
    if (!drag && !railPointer) return;
    railPointer = false;
    drag = null;
    // Capture retargets the drag's click to the strip instead of the card.
    window.setTimeout(onEnd, 0);
  };
  window.addEventListener('pointerup', finish, { signal });
  window.addEventListener('pointercancel', finish, { signal });
  window.addEventListener('blur', finish, { signal });
  return () => !!drag || railPointer;
}
