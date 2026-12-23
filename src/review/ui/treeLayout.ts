/**
 * The page grid shared by the analysis board and the opening trainer: the same as the moves screen of the game review
 * (see there for --chrome). A header and a panel on the right, the board card on the left; stacked on narrow screens.
 */
export const TREE_GRID =
  'grid flex-1 gap-x-5 gap-y-3 [--chrome:176px] [--panel-min:320px] min-[1080px]:[--chrome:108px] min-[1280px]:[--panel-min:370px] review-wide:grid-cols-[minmax(0,clamp(420px,calc(100dvh-var(--chrome)),940px))_minmax(var(--panel-min),1fr)] review-wide:grid-rows-[auto_minmax(0,1fr)]';
export const TREE_HEADER = 'flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 review-wide:col-start-2';
export const TREE_TITLE = 'min-w-0 flex-1 truncate text-lg leading-tight font-bold tracking-tight max-[960px]:sr-only';
export const TREE_BOARD_CARD =
  '@container px-3 py-2 max-sm:px-2.5 max-sm:py-2 review-stacked:mx-auto review-stacked:w-full review-stacked:max-w-[max(340px,calc(100dvh-var(--chrome)))] review-wide:col-start-1 review-wide:row-span-2 review-wide:row-start-1 review-wide:self-start';
export const TREE_PANEL_CARD =
  'flex flex-col review-stacked:overflow-visible review-wide:col-start-2 review-wide:min-h-120 review-wide:overflow-y-auto review-wide:[contain:size]';
