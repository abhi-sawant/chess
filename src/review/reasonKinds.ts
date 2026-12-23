// The kinds of reasons that the statistics count (explain.ts finds them). Apart from explain.ts, so that a page that only
// needs their names doesn't load the move generator.

/**
 * Stored by their place in this list (`SideFacts.why`), so only add at the end. What says nothing about the kind of
 * mistake (the change of the win chance, a word of praise) is not in it.
 */
export const COUNTED_REASONS = [
  'hanging',
  'fork',
  'pin',
  'discovered',
  'trapped',
  'mate',
  'back-rank',
  'promotion',
  'material',
  'pawn',
  'threat',
  'slower-mate',
] as const;
export type CountedReason = (typeof COUNTED_REASONS)[number];

/** missed: what a better move would have done; allowed: what the move let the opponent do */
export const ROLES = ['missed', 'allowed'] as const;
export type Role = (typeof ROLES)[number];

export interface Why {
  ply: number;
  kind: CountedReason;
  role: Role;
}

export const packWhy = ({ ply, kind, role }: Why) => ply * 64 + COUNTED_REASONS.indexOf(kind) * 2 + ROLES.indexOf(role);
export const unpackWhy = (n: number): Why => ({
  ply: Math.floor(n / 64),
  kind: COUNTED_REASONS[(n % 64) >> 1],
  role: ROLES[n % 2],
});

interface Names {
  /** in the lists "You missed" and "You allowed" */
  label: string;
  /** the puzzle theme that trains it */
  theme?: string;
}
export const REASON: Record<CountedReason, Names> = {
  hanging: { label: 'Hanging piece', theme: 'hangingPiece' },
  fork: { label: 'Fork', theme: 'fork' },
  pin: { label: 'Pin', theme: 'pin' },
  discovered: { label: 'Discovered attack', theme: 'discoveredAttack' },
  trapped: { label: 'Trapped piece', theme: 'trappedPiece' },
  mate: { label: 'Checkmate', theme: 'mate' },
  'back-rank': { label: 'Back-rank mate', theme: 'backRankMate' },
  promotion: { label: 'Promotion', theme: 'promotion' },
  material: { label: 'Material, no single tactic' },
  pawn: { label: 'A pawn' },
  threat: { label: 'A strong threat' },
  'slower-mate': { label: 'A faster mate', theme: 'mate' },
};
