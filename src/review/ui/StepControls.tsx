import type { ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import Icon, { type IconName } from '../../ui/Icon';

interface Props {
  /** stepping is off, e.g. while a mistake is being retried */
  locked?: boolean;
  atStart: boolean;
  atEnd: boolean;
  onFirst: () => void;
  onPrev: () => void;
  onNext: () => void;
  onLast: () => void;
  autoplay: boolean;
  autoplayDisabled?: boolean;
  onAutoplay: () => void;
  onFlip: () => void;
  /** more buttons at the end of the group */
  children?: ReactNode;
}

export const STEP = 'h-9 min-w-10 px-2.5 @max-[580px]:min-w-8 @max-[580px]:px-0 @max-[479px]:flex-1';

/** The stepping buttons under a board, shared by the review and the puzzles. */
export default function StepControls(p: Props) {
  const step = (icon: IconName, label: string, title: string, onClick: () => void, disabled: boolean) => (
    <Button
      className={STEP}
      variant="outline"
      onClick={onClick}
      disabled={p.locked || disabled}
      aria-label={label}
      title={title}
    >
      <Icon name={icon} />
    </Button>
  );
  return (
    <div className="flex items-center gap-1.5 @max-[580px]:gap-1 @max-[479px]:w-full">
      {step('first', 'First move', 'Start (Home)', p.onFirst, p.atStart)}
      {step('prev', 'Previous move', 'Previous (←)', p.onPrev, p.atStart)}
      <Button
        className={STEP}
        variant={p.autoplay ? 'default' : 'outline'}
        onClick={p.onAutoplay}
        disabled={p.locked || p.autoplayDisabled}
        aria-pressed={p.autoplay}
        aria-label="Autoplay"
        title="Autoplay (A)"
      >
        <Icon name={p.autoplay ? 'pause' : 'play'} />
      </Button>
      {step('next', 'Next move', 'Next (→)', p.onNext, p.atEnd)}
      {step('last', 'Last move', 'End', p.onLast, p.atEnd)}
      <Button className={STEP} variant="outline" onClick={p.onFlip} aria-label="Flip board" title="Flip board (F)">
        <Icon name="flip" />
      </Button>
      {p.children}
    </div>
  );
}
