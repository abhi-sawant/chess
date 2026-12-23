import { cn } from '@/lib/utils';

/**
 * The grid of every puzzle page with a board. In a landscape window (sideways phones too) and from 1080px the panel
 * sits beside the board, which is sized by the window's height so that the whole position can be seen; in a portrait
 * window the panel goes below it. --chrome is what the board's column holds besides the board: the header rows, the
 * paddings and the stepping buttons. In a window lower than that allows, the board card alone fills the height.
 */
export const PUZZLE_GRID =
  'grid flex-1 items-start gap-5 [--chrome:188px] max-sm:gap-3.5 min-[961px]:[--chrome:140px] puzzle-wide:grid-cols-[minmax(0,clamp(min(400px,calc(100dvh-1rem)),calc(100dvh-var(--chrome)),860px))_minmax(240px,1fr)] puzzle-wide:min-[761px]:grid-cols-[minmax(0,clamp(min(400px,calc(100dvh-1rem)),calc(100dvh-var(--chrome)),860px))_minmax(320px,1fr)]';
/** The same on a page with a line of text between the header and the board. */
export const PUZZLE_GRID_TITLED = cn(PUZZLE_GRID, '[--chrome:228px] min-[961px]:[--chrome:176px]');
export const PUZZLE_BOARD =
  '@container px-3.5 pt-3 pb-3.5 max-sm:p-3 puzzle-stacked:mx-auto puzzle-stacked:w-full puzzle-stacked:max-w-[max(min(400px,calc(100dvh-1rem)),calc(100dvh-var(--chrome)))]';
/** Beside the board the panel is as tall as the board and scrolls inside, unless the window is too low for that. */
export const PUZZLE_PANEL =
  'flex min-w-0 flex-col gap-3.5 *:shrink-0 puzzle-wide:[@media(height>=600px)]:h-full puzzle-wide:[@media(height>=600px)]:min-h-120 puzzle-wide:[@media(height>=600px)]:overflow-x-hidden puzzle-wide:[@media(height>=600px)]:overflow-y-auto puzzle-wide:[@media(height>=600px)]:overscroll-contain puzzle-wide:[@media(height>=600px)]:[contain:size]';
