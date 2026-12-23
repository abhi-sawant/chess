// What the searches compare: plain lowercase words, so "caro kann", "Caro-Kann" and "queens gambit" find what they mean.

/** Letters that Unicode does not split into a plain letter and an accent. */
const PLAIN: Record<string, string> = { ø: 'o', ł: 'l', đ: 'd', ð: 'd', ı: 'i', ß: 'ss', æ: 'ae', œ: 'oe' };

/** Lowercase, without accents and apostrophes, and with every other sign as a space. */
export function foldText(s: string): string {
  return s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\p{M}'’‘`]/gu, '')
    .replace(/[øłđðıßæœ]/g, (c) => PLAIN[c])
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

/** The words of a search; none for a search without letters or digits. */
export function searchWords(query: string): string[] {
  return foldText(query).split(' ').filter(Boolean);
}

/** True when every word is somewhere in the text (already folded), in any order. */
export const hasWords = (folded: string, words: string[]) => words.every((w) => folded.includes(w));
