export interface PhaseLabel {
  text: string;
  x: number;
  anchor: 'start' | 'end';
}

/** width of a label at 10px, rounded up */
const WIDTH: Record<string, number> = { Middlegame: 62, Endgame: 50, Middle: 34, End: 22 };
const GAP = 4;

/**
 * Where the names of the phases go above the evaluation graph: right of their line, or left of it, or shortened, so that
 * they neither touch each other nor run off the graph. `x` is where each phase starts.
 */
export function phaseLabels(middle: number | undefined, end: number | undefined, width: number): PhaseLabel[] {
  const options = (x: number | undefined, long: string, short: string) =>
    x === undefined
      ? [undefined]
      : [long, short].flatMap((text) =>
          (['start', 'end'] as const).map((anchor) => {
            const from = anchor === 'start' ? x + GAP : x - GAP - WIDTH[text];
            return { text, anchor, x: anchor === 'start' ? x + GAP : x - GAP, from, to: from + WIDTH[text] };
          }),
        );
  const fits = (l: { from: number; to: number } | undefined) => !l || (l.from >= 0 && l.to <= width);
  for (const e of options(end, 'Endgame', 'End')) {
    for (const m of options(middle, 'Middlegame', 'Middle')) {
      if (!fits(m) || !fits(e) || (m && e && m.to + GAP > e.from && e.to + GAP > m.from)) continue;
      return [m, e].flatMap((l) => (l ? [{ text: l.text, x: l.x, anchor: l.anchor }] : []));
    }
  }
  return [];
}
