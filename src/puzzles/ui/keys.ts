/** The keys of the puzzle boards, for the ? help. */
export const RUN_KEYS: [string, string][] = [
  ['M', 'Type a move, such as Nf3'],
  ['Right-click drag', 'Draw arrow (Shift red, Alt blue, Shift+Alt yellow)'],
  ['Right-click square', 'Draw circle'],
  ['?', 'This help'],
  ['Esc', 'Close help'],
];
export const PUZZLE_KEYS: [string, string][] = [
  ['N / Enter', 'Next puzzle, once this one is over'],
  ['H', 'Hint, then the move'],
  ['← / →', 'Previous / next move'],
  ['Home / End', 'Start / end of the line'],
  ['A', 'Autoplay'],
  ['F', 'Flip board'],
  ...RUN_KEYS,
];
