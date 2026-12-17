import type { ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import Icon, { type IconName } from '../../ui/Icon';
import type { UiPrefs } from '../uiPrefs';

interface Props {
  /** stepping is off while a mistake is being retried */
  locked: boolean;
  atStart: boolean;
  atEnd: boolean;
  onFirst: () => void;
  onPrev: () => void;
  onNext: () => void;
  onLast: () => void;
  autoplay: boolean;
  onAutoplay: () => void;
  onFlip: () => void;
  /** absent when the game has no review */
  modes?: {
    mistakes: number;
    retrying: boolean;
    onRetry: () => void;
    moments: number;
    momentsOpen: boolean;
    onMoments: () => void;
  };
  ui: UiPrefs;
  onUi: (patch: Partial<UiPrefs>) => void;
  live: boolean;
  onLive: (on: boolean) => void;
  threat: boolean;
  onThreat: (on: boolean) => void;
  onClearShapes?: () => void;
}

// One row under a board of 480px and up, so a short laptop window keeps its height for the board; two rows on phones.
const STEP = 'h-9 min-w-10 px-2.5 @max-[580px]:min-w-8 @max-[580px]:px-0 @max-[479px]:flex-1';
const MODE = '@max-[580px]:px-2 @max-[479px]:flex-1 @min-[480px]:@max-[580px]:[&_svg]:hidden';

function Check({ on, onChange, children }: { on: boolean; onChange: (v: boolean) => void; children: ReactNode }) {
  return (
    <label className="flex items-center gap-2">
      <Checkbox checked={on} onCheckedChange={(v) => onChange(v === true)} /> {children}
    </label>
  );
}

function Count({ n }: { n: number }) {
  return <span className="tabular-nums opacity-75">{n}</span>;
}

/** The row under the board: step through the moves, open a review mode, board options. */
export default function BoardControls(p: Props) {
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
  const m = p.modes;
  return (
    <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
      <div className="flex items-center gap-1.5 @max-[580px]:gap-1 @max-[479px]:w-full">
        {step('first', 'First move', 'Start (Home)', p.onFirst, p.atStart)}
        {step('prev', 'Previous move', 'Previous (←)', p.onPrev, p.atStart)}
        <Button
          className={STEP}
          variant={p.autoplay ? 'default' : 'outline'}
          onClick={p.onAutoplay}
          disabled={p.locked}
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
        <Popover>
          <PopoverTrigger asChild>
            <Button className={STEP} variant="outline" aria-label="Board options" title="Board options">
              <Icon name="sliders" />
            </Button>
          </PopoverTrigger>
          <PopoverContent side="top" align="start" className="grid w-64 gap-2.5 text-sm">
            <Check on={p.ui.arrows} onChange={(v) => p.onUi({ arrows: v })}>
              Best-move arrows
            </Check>
            <Check on={p.ui.badges} onChange={(v) => p.onUi({ badges: v })}>
              Move badges
            </Check>
            <Check on={p.ui.evalBar} onChange={(v) => p.onUi({ evalBar: v })}>
              Evaluation bar
            </Check>
            <Check on={p.ui.sounds} onChange={(v) => p.onUi({ sounds: v })}>
              Sounds
            </Check>
            <Check on={p.ui.compactMoves} onChange={(v) => p.onUi({ compactMoves: v })}>
              Hide evaluations and times
            </Check>
            <div className="grid gap-2.5 border-t border-border pt-2.5">
              <Check on={p.live} onChange={p.onLive}>
                Live engine arrows (L)
              </Check>
              <Check on={p.threat} onChange={p.onThreat}>
                Show threats (X)
              </Check>
              <label className="flex items-center justify-between gap-2">
                Engine arrows
                <Select value={String(p.ui.liveLines)} onValueChange={(v) => p.onUi({ liveLines: Number(v) })}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {[1, 2, 3, 4, 5].map((n) => (
                      <SelectItem key={n} value={String(n)}>
                        {n}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </label>
              <label className="flex items-center justify-between gap-2">
                Autoplay speed
                <Select value={String(p.ui.autoplayMs)} onValueChange={(v) => p.onUi({ autoplayMs: Number(v) })}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {[500, 800, 1200, 2000, 3000].map((ms) => (
                      <SelectItem key={ms} value={String(ms)}>
                        {ms / 1000}s
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </label>
            </div>
            {p.onClearShapes && (
              <Button variant="outline" onClick={p.onClearShapes}>
                Clear all drawings
              </Button>
            )}
          </PopoverContent>
        </Popover>
      </div>
      {m && (
        <div className="flex items-center gap-1.5 @max-[580px]:gap-1 @max-[479px]:w-full">
          <Button
            className={MODE}
            variant={m.retrying ? 'default' : 'outline'}
            onClick={m.onRetry}
            disabled={!m.mistakes}
            aria-pressed={m.retrying}
            aria-label={`Learn from your mistakes (${m.mistakes})`}
            title="Learn from your mistakes (R)"
          >
            <Icon name="retry" />
            <span className="@max-[760px]:hidden">Learn from your mistakes</span>
            <span className="hidden @max-[760px]:inline">Mistakes</span>
            <Count n={m.mistakes} />
          </Button>
          <Button
            className={MODE}
            variant={m.momentsOpen ? 'default' : 'outline'}
            onClick={m.onMoments}
            disabled={!m.moments}
            aria-pressed={m.momentsOpen}
            title="Key moments (N / P)"
          >
            <Icon name="target" />
            Key moments
            <Count n={m.moments} />
          </Button>
        </div>
      )}
    </div>
  );
}
