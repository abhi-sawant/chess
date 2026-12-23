import { Chess, type Square } from 'chess.js';

// The board in words: what a screen reader says after a move, and moves typed instead of played with a pointer
// (ui/TypedMove.tsx).

const PIECE: Record<string, string> = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' };
const SIDE = { w: 'White', b: 'Black' } as const;

/** "Nbxd7+" as "knight b takes d7, check". */
export function sayMove(san: string): string {
  const end = san.endsWith('#') ? ', checkmate' : san.endsWith('+') ? ', check' : '';
  if (/^O-O-O/.test(san)) return `castles queenside${end}`;
  if (/^O-O/.test(san)) return `castles kingside${end}`;
  const m = /^([NBRQK]?)([a-h]?[1-8]?)(x?)([a-h][1-8])(?:=([NBRQ]))?/.exec(san);
  if (!m) return san;
  const [, piece, from, takes, to, promo] = m;
  const who = [PIECE[piece.toLowerCase() || 'p'], piece && from].filter(Boolean).join(' ');
  return `${who} ${takes ? 'takes' : 'to'} ${to}${promo ? `, promotes to ${PIECE[promo.toLowerCase()]}` : ''}${end}`;
}

/** The last move and whose turn it is. Without its SAN, the move is read off the board from its squares. */
export function describePosition(fen: string, last?: { from: string; to: string }, san?: string): string {
  let c: Chess;
  try {
    c = new Chess(fen);
  } catch {
    return '';
  }
  const turn = c.turn();
  const parts: string[] = [];
  const moved = last && c.get(last.to as Square);
  if (moved) {
    let said: string;
    if (san) said = sayMove(san);
    else {
      const two = Math.abs(last.from.charCodeAt(0) - last.to.charCodeAt(0)) === 2;
      if (moved.type === 'k' && two) said = last.to[0] === 'g' ? 'castles kingside' : 'castles queenside';
      else said = `${PIECE[moved.type]} from ${last.from} to ${last.to}`;
      if (c.isCheckmate()) said += ', checkmate';
      else if (c.inCheck()) said += ', check';
    }
    parts.push(`${SIDE[moved.color]}: ${said}.`);
  }
  if (c.isCheckmate()) {
    if (!moved) parts.push('Checkmate.');
  } else if (c.isStalemate()) parts.push('Stalemate.');
  else parts.push(`${SIDE[turn]} to move${!moved && c.inCheck() ? ', in check' : ''}.`);
  return parts.join(' ');
}

const LETTER = (type: string) => (type === 'p' ? '' : type.toUpperCase());

/** A typed move as UCI: "Nf3", "nf3", "exd5", "e2e4", "e8=Q" or "0-0", with any spare file or rank. */
export function parseTyped(fen: string, text: string): { uci: string } | { error: string } {
  const typed = text.trim();
  let moves;
  try {
    moves = new Chess(fen).moves({ verbose: true });
  } catch {
    return { error: 'No moves can be played here.' };
  }
  const plain = typed.replace(/[\s+#!?=x:\-–().]/gi, '');
  const castle = /^[o0]{2,3}$/i.exec(plain);
  const forms = moves.map((m) => {
    const p = LETTER(m.piece);
    const uci = m.from + m.to + (m.promotion ?? '');
    if (castle) return { m, uci, names: [m.san.replace(/[^O]/g, '')] };
    const promo = m.promotion?.toUpperCase() ?? '';
    const names = [uci, m.from + m.to];
    for (const from of ['', m.from[0], m.from[1], m.from]) {
      // "d5" is never the capture exd5
      if (!from && !p && m.captured) continue;
      names.push(p + from + m.to + promo, p + from + m.to);
    }
    return { m, uci, names };
  });
  const wanted = castle ? 'O'.repeat(plain.length) : plain;
  // as written first: "bc4" is the pawn's move if it has one, and only then the bishop's
  let hits = forms.filter((f) => f.names.includes(wanted));
  if (!hits.length) hits = forms.filter((f) => f.names.some((n) => n.toLowerCase() === wanted.toLowerCase()));
  if (hits.length === 1) return { uci: hits[0].uci };
  if (!hits.length) return { error: `${typed} is not a legal move here.` };
  if (hits.every((h) => h.m.promotion && h.m.from === hits[0].m.from)) {
    const queen = hits.find((h) => h.m.promotion === 'q') ?? hits[0];
    return { error: `Add the piece to promote to, such as ${queen.m.san.replace(/[+#]/, '')}.` };
  }
  return { error: `More than one piece can go there. Try ${hits[0].m.san} or ${hits[1].m.san}.` };
}
