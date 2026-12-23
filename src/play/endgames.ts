import type { Goal, Side } from './play';

/**
 * The basic endgames everyone should be able to win or hold. Each result was checked with the Full engine: a deep
 * search, then the position played out with both sides at their best (mate for a win; for a draw a repetition,
 * stalemate or fifty moves). Check a new one the same way, and add it to its group.
 */
export interface Endgame {
  id: string;
  name: string;
  group: string;
  fen: string;
  side: Side;
  goal: Goal;
  /** how it is done, shown when asked for */
  plan: string;
}

const MATES = 'Checkmates';
const PAWNS = 'Pawn endings';
const ROOKS = 'Rook endings';
const QUEENS = 'Queen endings';
const BISHOPS = 'Bishop endings';

export const ENDGAMES: readonly Endgame[] = [
  {
    id: 'two-rooks',
    name: 'Two rooks',
    group: MATES,
    fen: '8/8/3k4/8/8/8/8/R3K2R w - - 0 1',
    side: 'white',
    goal: 'win',
    plan: 'One rook holds a rank, the other checks on the next one. When the king comes close to a rook, move it to the far side of the same rank.',
  },
  {
    id: 'queen',
    name: 'King and queen',
    group: MATES,
    fen: '8/8/8/4k3/8/8/8/1Q2K3 w - - 0 1',
    side: 'white',
    goal: 'win',
    plan: 'Take squares away with the queen, without checks, until the king is on the edge. Then bring your own king. Leave the enemy king a move until it is mate: stalemate is the only danger.',
  },
  {
    id: 'rook',
    name: 'King and rook',
    group: MATES,
    fen: '8/8/8/4k3/8/8/8/R3K3 w - - 0 1',
    side: 'white',
    goal: 'win',
    plan: 'Cut the king off with the rook and make its box smaller, with your king next to the rook. When the kings face each other, a check drives it back a rank.',
  },
  {
    id: 'two-bishops',
    name: 'Two bishops',
    group: MATES,
    fen: '8/8/8/4k3/8/8/8/2B1KB2 w - - 0 1',
    side: 'white',
    goal: 'win',
    plan: 'Bishops side by side make a wall the king can’t cross. Move the wall forward with your king beside it, to an edge and then into a corner.',
  },
  {
    id: 'bishop-knight',
    name: 'Bishop and knight',
    group: MATES,
    fen: '8/8/8/4k3/8/8/8/1N2KB2 w - - 0 1',
    side: 'white',
    goal: 'win',
    plan: 'The hardest one, and the fifty-move rule counts. Mate works only in a corner of the bishop’s colour: here a8 or h1. Drive the king to the edge first, then along it to that corner.',
  },
  {
    id: 'opposition',
    name: 'Win with the opposition',
    group: PAWNS,
    fen: '8/8/4k3/8/4K3/8/4P3/8 w - - 0 1',
    side: 'white',
    goal: 'win',
    plan: 'The king goes in front of the pawn. Use the pawn’s spare move so that the other king has to give way when the two face each other.',
  },
  {
    id: 'hold-opposition',
    name: 'Hold a pawn down',
    group: PAWNS,
    fen: '8/8/8/4k3/4P3/4K3/8/8 b - - 0 1',
    side: 'black',
    goal: 'draw',
    plan: 'Step straight back in front of the pawn. When the white king comes forward, face it with one square between the kings.',
  },
  {
    id: 'rook-pawn',
    name: 'Hold against a rook’s pawn',
    group: PAWNS,
    fen: '8/8/2k5/8/P1K5/8/8/8 b - - 0 1',
    side: 'black',
    goal: 'draw',
    plan: 'Get to the corner in front of the pawn. Nothing can drive the king out of it.',
  },
  {
    id: 'breakthrough',
    name: 'Pawn breakthrough',
    group: PAWNS,
    fen: '7k/ppp5/8/PPP5/8/8/8/7K w - - 0 1',
    side: 'white',
    goal: 'win',
    plan: 'Give up two pawns so that the third gets through. Start with the one in the middle.',
  },
  {
    id: 'outside-pawn',
    name: 'Outside passed pawn',
    group: PAWNS,
    fen: '8/5pp1/4k2p/8/P7/4K2P/5PP1/8 w - - 0 1',
    side: 'white',
    goal: 'win',
    plan: 'The far pawn pulls the black king away. While it goes to take that pawn, your king takes the others.',
  },
  {
    id: 'lucena',
    name: 'Lucena position',
    group: ROOKS,
    fen: '1K6/1P1k4/8/8/8/8/r7/2R5 w - - 0 1',
    side: 'white',
    goal: 'win',
    plan: 'Check the king one file further away, put your rook on the fourth rank, then walk your king out. The rook steps in between to stop the checks.',
  },
  {
    id: 'philidor',
    name: 'Philidor position',
    group: ROOKS,
    fen: '4k3/7R/8/3KP3/8/8/8/r7 b - - 0 1',
    side: 'black',
    goal: 'draw',
    plan: 'Keep your rook on the sixth rank, so the white king can’t come forward. Once the pawn steps there, go to the first rank and check from behind.',
  },
  {
    id: 'rook-pawn-race',
    name: 'Rook against a pawn',
    group: ROOKS,
    fen: '7R/8/8/8/2kp4/8/8/5K2 w - - 0 1',
    side: 'white',
    goal: 'win',
    plan: 'The rook can’t do it alone. Bring your king in front of the pawn first, then attack the pawn with the rook as well.',
  },
  {
    id: 'queen-pawn',
    name: 'Queen against a pawn on the seventh',
    group: QUEENS,
    fen: 'K6Q/8/8/8/8/8/3pk3/8 w - - 0 1',
    side: 'white',
    goal: 'win',
    plan: 'Come closer with checks until the king has to stand in front of its pawn. That gives you one free move: bring your king a step nearer, and repeat.',
  },
  {
    id: 'bishop-pawn-stalemate',
    name: 'Bishop’s pawn against a queen',
    group: QUEENS,
    fen: 'K7/8/8/8/8/1Q6/2p5/1k6 b - - 0 1',
    side: 'black',
    goal: 'draw',
    plan: 'Go into the corner, not in front of the pawn: if the queen takes the pawn, it is stalemate.',
  },
  {
    id: 'queen-rook',
    name: 'Queen against a rook',
    group: QUEENS,
    fen: '8/8/3k4/3r4/8/8/8/Q3K3 w - - 0 1',
    side: 'white',
    goal: 'win',
    plan: 'A hard one. Bring your king close and push the other side to the edge, king and rook together. Then find the check that also hits the rook once it has to leave its king.',
  },
  {
    id: 'wrong-bishop',
    name: 'The wrong bishop',
    group: BISHOPS,
    fen: '6k1/8/6K1/7P/8/3B4/8/8 b - - 0 1',
    side: 'black',
    goal: 'draw',
    plan: 'The pawn promotes on a dark square and the bishop is on the light ones. Stay in the corner: it can’t drive you out.',
  },
  {
    id: 'opposite-bishops',
    name: 'Opposite-coloured bishops',
    group: BISHOPS,
    fen: '8/4k3/8/3bP3/3P4/3KB3/8/8 b - - 0 1',
    side: 'black',
    goal: 'draw',
    plan: 'Two pawns down, but only you can fight for the light squares. Keep the king and bishop on the ones in front of the pawns and wait.',
  },
];

export const ENDGAME_GROUPS = [...new Set(ENDGAMES.map((e) => e.group))];
export const endgameById = (id: string) => ENDGAMES.find((e) => e.id === id);
/** The next one in the list that isn't done yet. */
export const nextEndgame = (id: string, done: (id: string) => boolean): Endgame | undefined => {
  const at = ENDGAMES.findIndex((e) => e.id === id);
  return [...ENDGAMES.slice(at + 1), ...ENDGAMES.slice(0, Math.max(at, 0))].find((e) => !done(e.id));
};
