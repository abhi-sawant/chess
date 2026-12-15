const GLYPH: Record<string, string> = { k: '♚', q: '♛', r: '♜', b: '♝', n: '♞', p: '♟︎' };

/** Small static board for a FEN. `from`/`to` are highlighted; `bad` marks the destination red (a mistake). */
export default function MiniBoard({
  fen,
  flip,
  from,
  to,
  bad,
}: {
  fen: string;
  flip?: boolean;
  from?: string;
  to?: string;
  bad?: boolean;
}) {
  const rows = fen
    .split(' ')[0]
    .split('/')
    .map((r) => r.replace(/\d/g, (d) => '.'.repeat(+d)));
  const cells = [];
  for (let i = 0; i < 64; i++) {
    const r = flip ? 7 - Math.floor(i / 8) : Math.floor(i / 8);
    const f = flip ? 7 - (i % 8) : i % 8;
    const sq = 'abcdefgh'[f] + (8 - r);
    const c = rows[r]?.[f] ?? '.';
    const cls = [(r + f) % 2 === 1 ? 'd' : '', sq === to && bad ? 'bl' : sq === from || sq === to ? 'hl' : '']
      .filter(Boolean)
      .join(' ');
    cells.push(
      <i key={sq} className={cls || undefined}>
        {c !== '.' && <span className={c === c.toUpperCase() ? 'pw' : 'pb'}>{GLYPH[c.toLowerCase()]}</span>}
      </i>,
    );
  }
  return (
    <div className="mini" role="img" aria-label="Board position">
      {cells}
    </div>
  );
}
