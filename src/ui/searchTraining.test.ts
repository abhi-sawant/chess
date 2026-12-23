import { describe, expect, it } from 'vitest';
import { courseNames, loadCourses } from '../openings/courses';
import { SearchHits, showHits, type Hit } from './searchHits';
import { trainingHits } from './searchTraining';

const COURSES = ['Sicilian Defense', "Queen's Pawn Game", 'Italian Game', 'Four Knights Game', "Queen's Gambit"];
const find = (q: string) => trainingHits(q, COURSES).map((h) => `${h.kind} ${h.label} ${h.to}`);

describe('what the search finds to train', () => {
  it('finds courses and puzzle themes', () => {
    expect(find('sicilian')).toEqual(['course Sicilian Defense /openings/learn/sicilian-defense']);
    expect(find('fork')).toEqual(['theme Fork /puzzles/train/fork']);
    expect(find('queens gam')).toEqual([
      "course Queen's Gambit /openings/learn/queen-s-gambit",
      "course Queen's Pawn Game /openings/learn/queen-s-pawn-game",
    ]);
    expect(find('!!')).toEqual([]);
  });
  it('puts names that start with the search first and lists three of each at most', () => {
    expect(find('endgame')[0]).toContain('theme Endgame ');
    expect(find('endgame')).toHaveLength(3);
    expect(find('game').filter((h) => h.startsWith('course'))).toHaveLength(3);
  });
  it('lists them after your own openings and before the pages', () => {
    const s = new SearchHits('endgame');
    s.add({ opponent: 'endgamer', opening: { name: 'X', family: 'X', eco: '' } });
    const kinds = s.hits(trainingHits('endgame', COURSES)).map((h) => h.kind);
    expect(kinds).toEqual(['opponent', 'theme', 'theme', 'theme', 'page']);
  });
  it('does not hold back your own games while the courses download', async () => {
    const labels = async (query: string, wait: number) => {
      const s = new SearchHits(query);
      s.add({ opponent: 'siciliano', opening: { name: 'X', family: 'X', eco: '' } });
      const shown: string[][] = [];
      let arrive!: (hits: Hit[]) => void;
      const done = showHits(s, new Promise((r) => (arrive = r)), (h) => shown.push(h.map((x) => x.label)), wait);
      if (wait < 100) await new Promise((r) => setTimeout(r, 30));
      arrive(trainingHits(query, COURSES));
      await done;
      return shown;
    };
    expect(await labels('sicilian', 5)).toEqual([['siciliano'], ['siciliano', 'Sicilian Defense']]);
    expect(await labels('sicilian', 500)).toEqual([['siciliano', 'Sicilian Defense']]);
    // nothing yet is not "nothing matches"
    expect(await labels('fork', 5)).toEqual([['Fork']]);
  });
  it('knows the courses by the names the trainer has, without the move data', async () => {
    expect(await courseNames()).toEqual((await loadCourses()).map((c) => c.family));
  });
});
