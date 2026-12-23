/**
 * The page grid shared by the analysis board and the opening trainer: the same as the moves screen of the game review
 * (see there for --chrome). A header and a panel on the right, the board card on the left; stacked on narrow screens.
 * In a very low window (`review-short`, a phone on its side) there is no top bar, the board is as tall as the window
 * (--board) and what is around it otherwise goes beside it.
 */
export const TREE_GRID =
  'grid flex-1 gap-x-5 gap-y-3 [--chrome:176px] [--panel-min:320px] min-[1080px]:[--chrome:108px] min-[1280px]:[--panel-min:370px] review-wide:grid-cols-[minmax(0,clamp(420px,calc(100dvh-var(--chrome)),940px))_minmax(var(--panel-min),1fr)] review-wide:grid-rows-[auto_minmax(0,1fr)] review-short:gap-x-3 review-short:gap-y-1.5 review-short:[--board:min(calc(100dvh-28px),calc(100vw-370px))] review-short:grid-cols-[auto_minmax(0,1fr)] review-short:min-[960px]:[--board:min(calc(100dvh-28px),calc(100vw-670px))]';
export const TREE_HEADER = 'flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 review-wide:col-start-2';
/** The back button and the title: a row of their own from 960px, below that beside the page's buttons. */
export const TREE_HEADLINE = 'flex min-w-0 items-center gap-2 min-[960px]:w-full';
export const TREE_TITLE = 'min-w-0 flex-1 truncate text-lg leading-tight font-bold tracking-tight max-[960px]:sr-only';
export const TREE_BOARD_CARD =
  '@container px-3 py-2 max-sm:px-2.5 max-sm:py-2 review-stacked:mx-auto review-stacked:w-full review-stacked:max-w-[max(340px,calc(100dvh-var(--chrome)))] review-wide:col-start-1 review-wide:row-span-2 review-wide:row-start-1 review-wide:self-start review-short:p-1.5 review-short:[container-type:normal]';
/** The box around the board itself. */
export const TREE_BOARD = 'min-w-0 flex-1 review-short:w-(--board) review-short:flex-none';
export const TREE_PANEL_CARD =
  'flex flex-col review-stacked:overflow-visible review-wide:col-start-2 review-wide:min-h-120 review-wide:overflow-y-auto review-wide:[contain:size] review-short:min-h-0';
/** `BoardControls` as a column beside the board. */
export const SHORT_CONTROLS =
  'review-short:mt-0 review-short:w-9 review-short:shrink-0 review-short:flex-col review-short:flex-nowrap review-short:justify-start review-short:[&_button]:h-auto review-short:[&_button]:min-h-6 review-short:[&_button]:w-9 review-short:[&_button]:min-w-0 review-short:[&_button]:flex-1 review-short:[&_button]:px-0 review-short:[&_button]:max-h-9 review-short:[&>div]:h-full review-short:[&>div]:w-9 review-short:[&>div]:flex-col review-short:[&>div]:gap-1';
