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

export function hideTip(root: HTMLElement) {
  const t = root.querySelector<HTMLDivElement>('.tip');
  if (t) t.hidden = true;
}
