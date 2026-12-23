/** The address that opens a position on the analysis board, seen from `side`. */
export const analysisHref = (fen: string, side?: 'white' | 'black') =>
  `/analysis?fen=${fen.trim().replace(/\s+/g, '_')}${side === 'black' ? '&side=black' : ''}`;

/** The same with moves (UCI) played from there. */
export const analysisLineHref = (fen: string, side: 'white' | 'black', ucis: string[]) =>
  analysisHref(fen, side) + (ucis.length ? `&line=${ucis.join('_')}` : '');

/** The FEN of such an address. */
export const linkedFen = (param: string) => param.replace(/_/g, ' ');
