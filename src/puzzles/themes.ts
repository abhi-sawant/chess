// Theme catalogue for the lichess puzzle tags. Keys come from the database; anything not listed here
// still shows up (group "Other") with a name made from its key.
import { courseFamily, puzzleTag } from '../openings/courses';

export interface ThemeInfo {
  key: string;
  name: string;
  desc: string;
}
export interface ThemeGroup {
  name: string;
  themes: ThemeInfo[];
}

const t = (key: string, name: string, desc: string): ThemeInfo => ({ key, name, desc });

export const THEME_GROUPS: ThemeGroup[] = [
  {
    name: 'Phases',
    themes: [
      t('opening', 'Opening', 'A tactic in the first moves of the game.'),
      t('middlegame', 'Middlegame', 'A tactic in the middle of the game.'),
      t('endgame', 'Endgame', 'A tactic in the last phase of the game.'),
      t('rookEndgame', 'Rook endgame', 'Only rooks and pawns left.'),
      t('bishopEndgame', 'Bishop endgame', 'Only bishops and pawns left.'),
      t('pawnEndgame', 'Pawn endgame', 'Only kings and pawns left.'),
      t('knightEndgame', 'Knight endgame', 'Only knights and pawns left.'),
      t('queenEndgame', 'Queen endgame', 'Only queens and pawns left.'),
      t('queenRookEndgame', 'Queen and rook', 'Only queens, rooks and pawns left.'),
    ],
  },
  {
    name: 'Motifs',
    themes: [
      t('advancedPawn', 'Advanced pawn', 'A pawn deep in enemy territory, maybe about to promote.'),
      t('attackingF2F7', 'Attacking f2 or f7', 'Go after the weak f2/f7 pawn next to the king.'),
      t('capturingDefender', 'Capture the defender', 'Remove the piece that guards something important.'),
      t('discoveredAttack', 'Discovered attack', 'Move one piece to unmask an attack by another.'),
      t('discoveredCheck', 'Discovered check', 'Move a piece to uncover a check from another.'),
      t('doubleCheck', 'Double check', 'Check with two pieces at once.'),
      t('exposedKing', 'Exposed king', 'Punish a king with few defenders.'),
      t('fork', 'Fork', 'One piece attacks two targets.'),
      t('hangingPiece', 'Hanging piece', 'Win a piece that is undefended or under-defended.'),
      t('kingsideAttack', 'Kingside attack', 'Attack a king that castled short.'),
      t('pin', 'Pin', 'A piece cannot move without exposing something more valuable.'),
      t('queensideAttack', 'Queenside attack', 'Attack a king that castled long.'),
      t('sacrifice', 'Sacrifice', 'Give up material for a bigger gain.'),
      t('skewer', 'Skewer', 'Attack a valuable piece that must move and expose another behind it.'),
      t('trappedPiece', 'Trapped piece', 'A piece with no safe square.'),
    ],
  },
  {
    name: 'Advanced',
    themes: [
      t('attraction', 'Attraction', 'Lure an enemy piece onto a bad square.'),
      t('clearance', 'Clearance', 'Clear a square, file or diagonal for another piece.'),
      t('collinearMove', 'Collinear move', 'The key move travels along the same line as the previous one.'),
      t('defensiveMove', 'Defensive move', 'The only move that avoids losing.'),
      t('deflection', 'Deflection', 'Pull a defender away from its duty.'),
      t('interference', 'Interference', 'Block the line between an enemy piece and what it guards.'),
      t('intermezzo', 'Intermezzo', 'An in-between move before the expected one.'),
      t('quietMove', 'Quiet move', 'No check or capture, but it sets up the win.'),
      t('xRayAttack', 'X-ray attack', 'A piece attacks or defends through an enemy piece.'),
      t('zugzwang', 'Zugzwang', 'The opponent must move and every move hurts.'),
    ],
  },
  {
    name: 'Mates',
    themes: [
      t('mate', 'Checkmate', 'Win the game outright.'),
      t('mateIn1', 'Mate in 1', 'Deliver mate in one move.'),
      t('mateIn2', 'Mate in 2', 'Deliver mate in two moves.'),
      t('mateIn3', 'Mate in 3', 'Deliver mate in three moves.'),
      t('mateIn4', 'Mate in 4', 'Deliver mate in four moves.'),
      t('mateIn5', 'Mate in 5+', 'A long forced mate.'),
      t('anastasiaMate', 'Anastasia mate', 'Knight and rook (or queen) trap the king on the edge.'),
      t('arabianMate', 'Arabian mate', 'Knight and rook mate in the corner.'),
      t('backRankMate', 'Back rank mate', 'Mate on the home rank, the king boxed in by its own pawns.'),
      t('bodenMate', "Boden's mate", 'Two bishops on crossing diagonals.'),
      t('doubleBishopMate', 'Double bishop mate', 'Two bishops on adjacent diagonals.'),
      t('dovetailMate', 'Dovetail mate', 'Queen mates a king whose escape squares are blocked by its own pieces.'),
      t('hookMate', 'Hook mate', 'Rook, knight and pawn hook the king.'),
      t('killBoxMate', 'Kill box mate', 'Rook and queen box in the king.'),
      t('vukovicMate', 'Vukovic mate', 'Rook and knight mate with the knight guarding the rook.'),
      t('smotheredMate', 'Smothered mate', 'A knight mates a king surrounded by its own pieces.'),
      t(
        'swallowstailMate',
        "Swallow's tail mate",
        'Queen mates a king whose retreat squares are blocked diagonally behind it.',
      ),
      t('balestraMate', 'Balestra mate', 'Bishop and queen mate.'),
      t('blindSwineMate', 'Blind swine mate', 'Two rooks on the seventh rank.'),
      t('cornerMate', 'Corner mate', 'The king is trapped in the corner.'),
      t('epauletteMate', 'Epaulette mate', 'The king is blocked on both sides by its own pieces.'),
      t('morphysMate', "Morphy's mate", 'Bishop and rook mate in the corner.'),
      t('operaMate', 'Opera mate', 'Rook mates on the back rank, guarded by a bishop.'),
      t('pillsburysMate', "Pillsbury's mate", 'Rook and bishop mate near the corner.'),
      t('triangleMate', 'Triangle mate', 'Queen and rook form a triangle around the king.'),
    ],
  },
  {
    name: 'Special moves',
    themes: [
      t('castling', 'Castling', 'Castle at the right moment.'),
      t('enPassant', 'En passant', 'Capture a pawn en passant.'),
      t('promotion', 'Promotion', 'Promote a pawn.'),
      t('underPromotion', 'Underpromotion', 'Promote to a knight, bishop or rook.'),
    ],
  },
  {
    name: 'Goals',
    themes: [
      t('equality', 'Equality', 'Save a losing position.'),
      t('advantage', 'Advantage', 'Get a decisive advantage.'),
      t('crushing', 'Crushing', 'Win big: a blunder punished.'),
    ],
  },
  {
    name: 'Lengths',
    themes: [
      t('oneMove', 'One move', 'Solved in a single move.'),
      t('short', 'Short', 'Two moves to win.'),
      t('long', 'Long', 'Three moves to win.'),
      t('veryLong', 'Very long', 'Four moves or more.'),
    ],
  },
  {
    name: 'Origin',
    themes: [
      t('master', 'Master games', 'From games by titled players.'),
      t('masterVsMaster', 'Master vs master', 'From games between two titled players.'),
      t('superGM', 'Super GM games', 'From games of the best players in the world.'),
    ],
  },
];

const BY_KEY = new Map(THEME_GROUPS.flatMap((g) => g.themes.map((x) => [x.key, x] as const)));

export function humanize(key: string): string {
  const s = key
    .replace(/_/g, ' ')
    .replace(/([a-z])([A-Z0-9])/g, '$1 $2')
    .toLowerCase();
  return s.charAt(0).toUpperCase() + s.slice(1);
}

export function themeInfo(key: string): ThemeInfo {
  return BY_KEY.get(key) ?? { key, name: humanize(key), desc: '' };
}

/** Catalogue groups, plus an "Other" group for database keys the catalogue doesn't know. */
export function groupsFor(keys: string[]): ThemeGroup[] {
  const known = new Set(keys);
  const groups = THEME_GROUPS.map((g) => ({ ...g, themes: g.themes.filter((x) => known.has(x.key)) })).filter(
    (g) => g.themes.length,
  );
  const other = keys.filter((k) => !BY_KEY.has(k)).map(themeInfo);
  return other.length ? [...groups, { name: 'Other', themes: other }] : groups;
}

/**
 * The openings a player plays most, as puzzle opening tags with how many games had them. `families` holds one entry
 * per game; only tags that have puzzles (`tags`) are kept.
 */
export function yourOpenings(families: string[], tags: string[], limit = 8): { tag: string; games: number }[] {
  const known = new Set(tags);
  const by = new Map<string, number>();
  for (const f of families) {
    const tag = puzzleTag(courseFamily(f));
    if (known.has(tag)) by.set(tag, (by.get(tag) ?? 0) + 1);
  }
  return [...by]
    .map(([tag, games]) => ({ tag, games }))
    .sort((a, b) => b.games - a.games)
    .slice(0, limit);
}

/** "Sicilian_Defense_Najdorf_Variation" -> "Sicilian Defense Najdorf Variation" */
export const openingName = (tag: string) => tag.replace(/_/g, ' ');

/** The opening a puzzle comes from: its family (what can be trained) and the rest of its name. */
export function puzzleOpening(tags: string[]): { tag: string; family: string; variation: string } | undefined {
  if (!tags.length) return undefined;
  const family = openingName(tags[0]);
  const full = openingName(tags[tags.length - 1]);
  return { tag: tags[0], family, variation: full.startsWith(`${family} `) ? full.slice(family.length + 1) : '' };
}

const HINTS = new Set(
  THEME_GROUPS.filter((g) => ['Motifs', 'Advanced', 'Mates', 'Special moves'].includes(g.name)).flatMap((g) =>
    g.themes.map((x) => x.key),
  ),
);

/** Training one motif or mate tells what to look for, so those puzzles move the rating only this much. */
const HINT_WEIGHT = 0.5;
export const angleWeight = (angle: string): number | undefined => (HINTS.has(angle) ? HINT_WEIGHT : undefined);

export function angleLabel(angle: string): string {
  if (angle === 'mix') return 'Healthy mix';
  if (angle === 'mine') return 'My games';
  if (angle.startsWith('opening:')) return openingName(angle.slice(8).split(',')[0]);
  return themeInfo(angle).name;
}
