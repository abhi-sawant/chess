/** Pages of lichess.org whose name is as long as a game's id. */
const NOT_GAMES = new Set(['analysis', 'training', 'practice']);

/**
 * Which game an address is about: the same text for every form of one game's link, undefined for an address that is not
 * one game (a site's home page, a study). Indexed on the facts, to recognise a game whose file has no start time.
 */
export function gameLink(url: string | undefined): string | undefined {
  const cc = /^https?:\/\/(?:www\.)?chess\.com\/(?:game\/(live|daily)|(live|daily)\/game)\/(\d+)(?![\w-])/i.exec(
    url ?? '',
  );
  if (cc) return `chesscom/${(cc[1] ?? cc[2]).toLowerCase()}/${cc[3]}`;
  // 8 characters, or 12 in a player's own link; the colour or a move number may follow
  const li = /^https?:\/\/(?:www\.)?lichess\.org\/([A-Za-z0-9]{8})(?:[A-Za-z0-9]{4})?(?:[/?#]|$)/.exec(url ?? '');
  return li && !NOT_GAMES.has(li[1]) ? `lichess/${li[1]}` : undefined;
}
