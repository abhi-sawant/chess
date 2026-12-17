// Fresca piece set by sadsnake1 (CC BY-NC-SA 4.0), unmodified copies in public/pieces/fresca/.
const PIECE_BASE = `${import.meta.env.BASE_URL}pieces/fresca/`;

/** The image of a piece given by its FEN letter (uppercase is white). */
export const pieceUrl = (fenChar: string) =>
  `${PIECE_BASE}${fenChar === fenChar.toUpperCase() ? 'w' : 'b'}${fenChar.toUpperCase()}.svg`;
