import { describe, expect, it } from 'vitest';
import { addMove, gameNodeId, pathTo, type MoveTree } from '../review/tree';
import { buildBook, buildCourses } from './courses';
import { addDemo, courseState, showLine, type CourseState } from './courseTree';

const [course] = buildCourses([
  ['C50', 'Italian Game', 'e4 e5 Nf3 Nc6 Bc4'],
  ['C50', 'Italian Game: Hungarian', 'e4 e5 Nf3 Nc6 Bc4 Be7'],
  ['C50', 'Italian Game: Giuoco', 'e4 e5 Nf3 Nc6 Bc4 Bc5 c3'],
]);
const book = buildBook(course);
const HUNGARIAN = ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Be7'];
const GIUOCO = ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Bc5', 'c3'];
const play = (s: CourseState, uci: string): CourseState => {
  const r = addMove(s.tree, s.nodeId, uci)!;
  return { ...s, tree: r.tree, nodeId: r.id };
};
const sansTo = (tree: MoveTree, id: string) =>
  pathTo(tree, id)
    .slice(1)
    .map((x) => tree.nodes[x].san)
    .join(' ');
const lines = (tree: MoveTree) =>
  Object.values(tree.nodes)
    .filter((n) => !n.children.length)
    .map((n) => sansTo(tree, n.id))
    .sort();

describe('the tree of a course page', () => {
  it('names the moves where a line starts', () => {
    const { tree, nodeId } = courseState(book, GIUOCO, 5);
    expect(nodeId).toBe(gameNodeId(5));
    expect(tree.nodes[gameNodeId(5)].comment).toBe('Italian Game');
    expect(tree.nodes[gameNodeId(7)].comment).toBe('Giuoco');
  });

  it('takes a damaged ply to the nearest move', () => {
    expect(courseState(book, GIUOCO, 1.5).nodeId).toBe(gameNodeId(1));
    expect(courseState(book, GIUOCO, 99).nodeId).toBe(gameNodeId(7));
  });

  it('keeps the moves and drawings of the user when another line is picked, and drops the old line', () => {
    let s = courseState(book, GIUOCO, 5);
    s = play(play(s, 'g8f6'), 'd2d3');
    s = { ...s, shapes: { [s.nodeId]: [{ from: 'a1', to: 'a1', brush: 'green' }] } };
    const next = showLine(s, book, HUNGARIAN, 6);
    expect(lines(next.tree)).toEqual([HUNGARIAN.join(' '), 'e4 e5 Nf3 Nc6 Bc4 Nf6 d3']);
    expect(sansTo(next.tree, next.nodeId)).toBe(HUNGARIAN.join(' '));
    const [drawn] = Object.keys(next.shapes);
    expect(sansTo(next.tree, drawn)).toBe('e4 e5 Nf3 Nc6 Bc4 Nf6 d3');
    // and back
    expect(lines(showLine(next, book, GIUOCO, 0).tree)).toEqual([GIUOCO.join(' '), 'e4 e5 Nf3 Nc6 Bc4 Nf6 d3'].sort());
  });

  it('gives back moves of the user that a line had taken over', () => {
    const s = play(play(courseState(book, HUNGARIAN, 5), 'f8c5'), 'e1g1');
    // Bc5 is a move of the new line now, 0-0 a variation of it
    const on = showLine(s, book, GIUOCO, 7);
    expect(on.tree.nodes[gameNodeId(6)]).toMatchObject({ san: 'Bc5', game: true });
    const back = showLine(on, book, HUNGARIAN, 6);
    expect(lines(back.tree)).toEqual(['e4 e5 Nf3 Nc6 Bc4 Bc5 O-O', HUNGARIAN.join(' ')]);
    // without O-O the move Bc5 alone is still the user's
    const short = showLine(play(courseState(book, HUNGARIAN, 5), 'f8c5'), book, GIUOCO, 7);
    expect(lines(showLine(short, book, HUNGARIAN, 6).tree)).toEqual(['e4 e5 Nf3 Nc6 Bc4 Bc5', HUNGARIAN.join(' ')]);
  });

  it('drops a mistake it showed, unless the user went on from it', () => {
    const shown = addDemo(courseState(book, GIUOCO, 5), gameNodeId(5), ['c6d4', 'f3d4'], 0);
    expect(shown.tree.nodes[shown.nodeId].san).toBe('Nd4');
    expect(lines(showLine(shown, book, HUNGARIAN, 0).tree)).toEqual([HUNGARIAN.join(' ')]);
    const tried = showLine(play(shown, 'f3e5'), book, HUNGARIAN, 0);
    expect(lines(tried.tree)).toEqual([HUNGARIAN.join(' '), 'e4 e5 Nf3 Nc6 Bc4 Nd4 Nxe5']);
  });
});
