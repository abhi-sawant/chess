import { useEffect, useState } from 'react';
import type { Game } from '../db/schema';
import { bookExit, type BookExit } from '../openings/bookExit';
import { loadCourses, openingData } from '../openings/courses';

/**
 * Where the game left the opening book. The book is loaded after the page is up; without it (offline before it was ever
 * loaded) there is simply nothing to show.
 */
export function useBookExit(game: Pick<Game, 'moves' | 'opening'> | null | undefined): BookExit | null {
  const [exit, setExit] = useState<BookExit | null>(null);
  useEffect(() => {
    if (!game) return;
    let on = true;
    loadCourses().then(
      (courses) => {
        if (on) setExit(bookExit(game.moves, game.opening.plies, courses, openingData()));
      },
      () => undefined,
    );
    return () => {
      on = false;
    };
  }, [game]);
  return exit;
}
