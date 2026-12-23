import type * as d3 from 'd3';
import { useEffect, useRef, useState } from 'react';

export function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [w, setW] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    setW(el.clientWidth);
    const ro = new ResizeObserver(() => setW(el.clientWidth));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, w] as const;
}

export function showTip(root: HTMLElement, x: number, y: number, lines: string[]) {
  let t = root.querySelector<HTMLDivElement>('.tip');
  if (!t) {
    t = document.createElement('div');
    t.className = 'tip';
    root.appendChild(t);
  }
  t.replaceChildren(
    ...lines.map((s) => {
      const d = document.createElement('div');
      d.textContent = s;
      return d;
    }),
  );
  t.hidden = false;
  t.style.left = `${Math.max(0, Math.min(root.clientWidth - t.offsetWidth, x + 12))}px`;
  t.style.top = `${Math.max(0, y - 44)}px`;
}

/**
 * Shows a chart's tooltip under a mouse, or where a finger taps or drags sideways. After a touch it stays until the next
 * tap outside the chart. Returns the cleanup for the chart's effect.
 */
export function bindTip<D, PE extends d3.BaseType, PD>(
  root: HTMLElement,
  target: d3.Selection<SVGRectElement, D, PE, PD>,
  show: (ev: PointerEvent, d: D) => void,
  hide: () => void,
): () => void {
  target
    // a vertical swipe still scrolls the page
    .style('touch-action', 'pan-y')
    .on('pointerdown', function (ev: PointerEvent, d) {
      // a finger is captured by what it first touched; let go, so a drag reaches the next bar
      if (this.hasPointerCapture(ev.pointerId)) this.releasePointerCapture(ev.pointerId);
      show(ev, d);
    })
    .on('pointermove', show)
    .on('pointercancel', hide)
    .on('pointerleave', (ev: PointerEvent) => {
      if (ev.pointerType === 'mouse') hide();
    });
  const outside = (ev: PointerEvent) => {
    if (!root.contains(ev.target as Node)) hide();
  };
  document.addEventListener('pointerdown', outside);
  return () => document.removeEventListener('pointerdown', outside);
}

export function hideTip(root: HTMLElement) {
  const t = root.querySelector<HTMLDivElement>('.tip');
  if (t) t.hidden = true;
}
