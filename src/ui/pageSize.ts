import { useState } from 'react';

export const PAGE_SIZES = [5, 10, 25, 50, 75, 100];
const KEY = 'chess-stats:page-size';
const DEFAULT = 10;

function load(): number {
  try {
    const n = Number(localStorage.getItem(KEY));
    return PAGE_SIZES.includes(n) ? n : DEFAULT;
  } catch {
    return DEFAULT;
  }
}

/** Rows per page, remembered across visits. */
export function usePageSize(): [number, (n: number) => void] {
  const [size, setSize] = useState(load);
  const set = (n: number) => {
    setSize(n);
    try {
      localStorage.setItem(KEY, String(n));
    } catch {
      /* private mode: keep it for this visit only */
    }
  };
  return [size, set];
}
