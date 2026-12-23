import { DEFAULT_POSITION } from 'chess.js';
import { describe, expect, it } from 'vitest';
import { analysisPgn, emptyAnalysis } from './analysis';
import { exportPgn } from './pgnExport';
import { pgnNotes, readPaste, readPgn } from './pgnImport';
import { fromMoves, ROOT, sameGame, type MoveTree } from './tree';

/** The tree as text: moves, comments in braces, variations in brackets. */
function show(tree: MoveTree, id = ROOT): string {
  const [main, ...alts] = tree.nodes[id].children;
  if (!main) return '';
  const move = (k: string) => tree.nodes[k].san + (tree.nodes[k].comment ? ` {${tree.nodes[k].comment}}` : '');
  const rest = (k: string) => [move(k), show(tree, k)].filter(Boolean).join(' ');
  return [move(main), ...alts.map((a) => `(${rest(a)})`), show(tree, main)].filter(Boolean).join(' ');
}
const idOf = (tree: MoveTree, san: string) => Object.values(tree.nodes).find((n) => n.san === san)!.id;

const STUDY = `[Event "A \\"study\\""]
[White "Me [1]"]
[Result "1-0"]

{ An intro } 1. e4! $14 { [%csl Ye4][%cal Gd2d4,Rf1c4] Best
by test } e5 2. Nf3 ({ Also fine: } 2. f4 exf4 (2... d5 3. exd5 e4) 3. Nf3 { sharp }) 2... Nc6 ; to the end of the line
3. Bb5 a6?! { [%clk 0:09:58] [%eval 0.3] } 1-0`;

describe('readPgn', () => {
  it('reads variations inside variations, comments, drawings and tags', () => {
    const r = readPgn(STUDY);
    expect(show(r.tree)).toBe(
      'e4 {Best by test} e5 Nf3 (f4 {Also fine:} exf4 (d5 exd5 e4) Nf3 {sharp}) Nc6 {to the end of the line} Bb5 a6',
    );
    expect(r.tree.nodes[ROOT].comment).toBe('An intro');
    expect(r.shapes).toEqual({
      [idOf(r.tree, 'e4')]: [
        { from: 'e4', to: undefined, brush: 'yellow' },
        { from: 'd2', to: 'd4', brush: 'green' },
        { from: 'f1', to: 'c4', brush: 'red' },
      ],
    });
    expect(r.tags).toEqual({ Event: 'A "study"', White: 'Me [1]', Result: '1-0' });
    expect([r.moves, r.cut]).toEqual([6, 0]);
    expect(readPgn('1. e4 (1. d4 *) e5 0-1').tags).toEqual({ Result: '0-1' });
    expect(Object.values(r.tree.nodes).filter((n) => n.game)).toHaveLength(1);
  });

  it('takes moves without numbers or spaces, zeros for castling, signs and odd marks', () => {
    const san = 'e4 e5 Nf3 Nc6 Bc4 Bc5 O-O Nf6';
    for (const pgn of [
      san,
      '1.e4 e5 2.Nf3 Nc6 3.Bc4 Bc5 4.0-0 Nf6',
      '1. e4 N e5 += 2. Nf3 2… Nc6 3. Bc4 +- Bc5 4. O-O Nf6 *',
    ])
      expect(show(readPgn(pgn).tree)).toBe(san);
  });

  it('keeps the main line first when a variation repeats its move', () => {
    expect(show(readPgn('1. e4 (1. e4 c5) 1... e5 2. Nf3').tree)).toBe('e4 e5 (c5) Nf3');
  });

  it('cuts a variation at an impossible move, but not the main line', () => {
    const r = readPgn('1. e4 e5 (1... c5 2. Ke4 (2. Nf3 d6) d6) (1... e6 2. -- d5) 2. Nf3');
    expect(show(r.tree)).toBe('e4 e5 (c5) (e6) Nf3');
    expect(r.cut).toBe(2);
    expect(() => readPgn('1. e4 e5 2. Ke3 Nc6')).toThrow('Move 2. Ke3 isn’t possible.');
    expect(() => readPgn('1. e4 e4')).toThrow('Move 1... e4');
  });

  it('drops what an engine wrote about a move, and keeps what a person wrote', () => {
    const r = readPgn(
      '1. e4 { (0.2 → 0.1) Mistake. d4 was best. } e5 { Mistake. Nf6 was best. Mine } 2. Nf3 { Mistake. He resigned } (2. f4 { [%eval 0.1] Engine line })',
    );
    expect(show(r.tree)).toBe('e4 e5 {Mine} Nf3 {Mistake. He resigned} (f4)');
  });
});

describe('readPaste', () => {
  it('takes a FEN, and refuses one the engine must not see', () => {
    const fen = '4k3/8/8/8/8/8/4P3/4K3 b - - 0 7';
    const r = readPaste(`  ${fen}\n`);
    expect([r.tree.nodes[ROOT].fen, r.tree.nodes[ROOT].ply, r.moves]).toEqual([fen, 13, 0]);
    expect(() => readPaste('4k3/8/8/8/8/8/4P3/8 w - - 0 1')).toThrow('one king');
    expect(() => readPaste('[SetUp "1"]\n[FEN "4k3/8/8/8/8/8/4P3/8 w - - 0 1"]\n\n*')).toThrow('one king');
    expect(() => readPaste('[FEN "nonsense"]\n\n1. e4 *')).toThrow('valid FEN');
  });

  it('starts from the position of the PGN', () => {
    const r = readPaste('[FEN "4k3/8/8/8/8/8/4P3/4K3 b - - 0 7"]\n\n7... Kd7 8. e4 *');
    expect(show(r.tree)).toBe('Kd7 e4');
    expect(r.tree.nodes[idOf(r.tree, 'Kd7')].ply).toBe(14);
  });

  it('opens the first of several games', () => {
    // without tags, or without an empty line between them
    expect(show(readPaste('1. e4 e5 1-0\n\n1. d4 d5 0-1').tree)).toBe('e4 e5');
    expect(show(readPaste('[Event "a"]\n\n1. e4 e5 * { Agreed }\n[Event "b"]\n\n1. d4 *').tree)).toBe('e4 e5 {Agreed}');
    expect(readPaste('[Event "a"]\n\n1. e4 e5 *\n\n[Event "b"]\n\n1. d4 *').moves).toBe(2);
  });

  it('says what is wrong with anything else', () => {
    expect(() => readPaste('hello there')).toThrow('This isn’t a FEN or a PGN.');
    expect(() => readPaste('[Event "x"]\n\n*')).toThrow('no moves');
    expect(() => readPaste('[Variant "Atomic"]\n\n1. e4 *')).toThrow('Atomic');
  });
});

describe('there and back', () => {
  it('an analysis survives Copy PGN and paste, also from a position with Black to move', () => {
    for (const pgn of [
      STUDY,
      '[FEN "4k3/8/8/8/8/8/4P3/4K3 b - - 0 7"]\n\n{ Hold it } 7... Kd7 (7... Ke7 { % of games }) 8. e4 *',
    ]) {
      const { tree, shapes, tags } = readPaste(pgn);
      const again = readPaste(analysisPgn({ tree, shapes, tags, nodeId: ROOT }));
      expect(show(again.tree)).toBe(show(tree));
      expect(again.tree.nodes[ROOT]).toEqual(tree.nodes[ROOT]);
      expect(again.shapes).toEqual(shapes);
      expect(again.tags).toMatchObject(tags!);
    }
    expect(
      analysisPgn({
        ...emptyAnalysis('4k3/8/8/8/8/8/4P3/4K3 b - - 0 7'),
        tree: readPaste('[FEN "4k3/8/8/8/8/8/4P3/4K3 b - - 0 7"]\n\n7... Kd7').tree,
      }),
    ).toMatch(/\[SetUp "1"\]\n\[FEN "4k3.*\n\n7\.\.\. Kd7 \*/);
  });
});

describe('pgnNotes', () => {
  const moves = ['e4', 'e5', 'Nf3', 'Nc6'];
  const game = fromMoves(moves);

  it('is null for a PGN with only clock times, evals or marks', () => {
    expect(
      pgnNotes('[White "(a)"]\n\n1. e4! { [%clk 0:03:00] } e5 $2 { [%eval 0.2] } 2. Nf3 Nc6 1-0', game),
    ).toBeNull();
    // only engine verdicts
    expect(pgnNotes('1. e4 { Mistake. d4 was best. } e5 2. Nf3 Nc6 1-0', game)).toBeNull();
  });

  it('puts variations, comments and arrows on the game’s own moves', () => {
    const n = pgnNotes('1. e4 { [%cal Gd2d4] } e5 { solid } 2. Nf3 (2. f4) 2... Nc6 1-0', game)!;
    expect(sameGame(n.tree, game)).toBe(true);
    expect(n.tree.nodes.m2.comment).toBe('solid');
    expect(n.tree.nodes.m2.children).toEqual(['m3', 'v1']);
    expect(n.shapes).toEqual({ m1: [{ from: 'd2', to: 'd4', brush: 'green' }] });
    // the game's tree is left alone
    expect(game.nodes.m2.children).toEqual(['m3']);
    // every device reads the same ids
    expect(pgnNotes('1. e4 { [%cal Gd2d4] } e5 { solid } 2. Nf3 (2. f4) 2... Nc6 1-0', game)).toEqual(n);
  });

  it('gives nothing when the PGN does not fit the game', () => {
    expect(pgnNotes('1. d4 { hm } d5', game)).toBeNull();
    expect(pgnNotes('1. e4 { hm } e5 2. Kh8', game)).toBeNull();
  });

  it('reads back what the review exports', () => {
    const n = pgnNotes('1. e4 e5 { solid } 2. Nf3 (2. f4) 2... Nc6 1-0', game)!;
    const pgn = exportPgn({ pgn: '[White "a"]\n[Result "1-0"]\n\n1-0', review: null, clocks: null, ...n });
    expect(pgnNotes(pgn, game)).toEqual(n);
    expect(readPgn(pgn).tree.nodes[ROOT].fen).toBe(DEFAULT_POSITION);
  });
});
