import { Link } from 'react-router-dom';
import { bookExitHref, type BookExit } from '../../openings/bookExit';
import { formatSans } from '../../openings/courses';
import { UNCLASSIFIED } from '../../openings/family';
import type { Game } from '../../db/schema';
import Icon from '../../ui/Icon';

/** Shares under this say only that hardly anyone plays the move. */
const MIN_SHARE = 5;

const bookMoves = (book: BookExit['book']) =>
  book
    .slice(0, 2)
    .map(({ san, share }) => `${san}${share !== undefined && share >= MIN_SHARE ? ` (${share}% of club games)` : ''}`)
    .join(' or ');

/** Where the game left the opening book: who, with which move, what the book has there, and the way to the line. */
export default function BookNote({ exit, game }: { exit: BookExit; game: Pick<Game, 'myColor' | 'opening'> }) {
  const { path, san, by, book, pitfall } = exit;
  const move = (s: string, ply: number) =>
    formatSans([s], ply)
      .replace('…', '... ')
      .replace(/^(\d+\.)(?=\w)/, '$1 ');
  const who = !game.myColor ? (by === 'white' ? 'White' : 'Black') : by === game.myColor ? 'You' : 'Your opponent';
  return (
    <div className="grid gap-1 text-sm">
      {san ? (
        <p>
          <Icon name="book" size="sm" /> {who} left the book with{' '}
          <b className="font-semibold">{move(san, path.length)}</b>.
          {book.length > 0 && ` The book has ${bookMoves(book)}.`}
        </p>
      ) : (
        <p>
          <Icon name="book" size="sm" /> The book line ends after{' '}
          <b className="font-semibold">{move(path[path.length - 1], path.length - 1)}</b>. Nobody left it.
        </p>
      )}
      {pitfall && (
        <p>
          A common mistake ({pitfall.share}% of club games): the answer is{' '}
          <b className="font-semibold">{pitfall.line[0]}</b>.
        </p>
      )}
      {game.opening.name !== UNCLASSIFIED.name && path.length > 0 && (
        <Link className="justify-self-start" to={bookExitHref(exit, game.opening.name, game.myColor)}>
          Study this line
        </Link>
      )}
    </div>
  );
}
