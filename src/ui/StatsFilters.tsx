import { Button } from '@/components/ui/button';
import { ButtonGroup, ButtonGroupItem } from '@/components/ui/button-group';
import { Chip } from '@/components/ui/chip';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useState } from 'react';
import type { GameFact } from '../db/gameFacts';
import type { Platform } from '../db/schema';
import { isRatedGame, timeClassesByCount } from '../stats';
import { hasDate, localDay } from '../stats/dates';
import { isWholeDay, RANGES, useCarriedFilters, useStatsFilters, type Range } from './filterStore';
import { PLATFORM_LABEL } from './reviewQueue';
import { ScrollRow } from './ScrollRow';

/** Keeps the year at four digits. */
const LAST_DAY = '9999-12-31';

/**
 * One end of the custom range. While it is typed in, a date field holds a half-written date (year 0002, or none at all):
 * that stays in the field, and only a full date, or the field as it is left, becomes the filter.
 */
export function DayInput({
  label,
  value = '',
  onPick,
  ...limits
}: {
  label: string;
  value?: string;
  min?: string;
  max?: string;
  onPick: (day: string | undefined) => void;
}) {
  const [draft, setDraft] = useState<string>();
  return (
    <Input
      type="date"
      aria-label={label}
      className="w-auto"
      {...limits}
      value={draft ?? value}
      onChange={(e) => {
        setDraft(e.target.value);
        if (isWholeDay(e.target.value)) onPick(e.target.value);
      }}
      onBlur={() => {
        if (draft === '' && value) onPick(undefined);
        setDraft(undefined);
      }}
    />
  );
}

/**
 * The controls, for a `PageHeader`'s children. `mine` is every game matched to you (the choices come from it). `carry`:
 * filters that came with a link follow to the other pages; off where a link sets them for one row (Openings).
 */
export function StatsFilterControls({ mine, carry = true }: { mine: GameFact[]; carry?: boolean }) {
  useCarriedFilters(carry);
  const { f, state, set, filtered, reset } = useStatsFilters();
  const platforms = [...new Set(mine.map((g) => g.platform))] as Platform[];
  const classes = timeClassesByCount(mine);
  const casual = mine.some((g) => !isRatedGame(g));
  const pickRange = (range: Range) => {
    if (range !== 'custom') return set({ range, from: undefined, to: undefined });
    // starts from the dates in view, so the page doesn't change until one is edited
    const today = localDay(Date.now());
    const first = mine.find(hasDate); // an undated game is stored as 1970
    return set({ range, from: f.from ?? (first ? localDay(first.playedAt) : today), to: today });
  };
  return (
    <>
      <ScrollRow active={f.timeClass ?? ''} className="max-sm:-mx-3 max-sm:max-w-[calc(100%+1.5rem)] max-sm:px-3">
        <ButtonGroup aria-label="Time control">
          <ButtonGroupItem active={!f.timeClass} onClick={() => set({ timeClass: undefined })}>
            All time controls
          </ButtonGroupItem>
          {classes.map((c) => (
            <ButtonGroupItem
              key={c}
              active={f.timeClass === c}
              className="capitalize"
              onClick={() => set({ timeClass: c })}
            >
              {c}
            </ButtonGroupItem>
          ))}
        </ButtonGroup>
      </ScrollRow>
      {platforms.length > 1 && (
        <Select
          value={f.platform ?? 'all'}
          onValueChange={(v) => set({ platform: v === 'all' ? undefined : (v as Platform) })}
        >
          <SelectTrigger aria-label="Platform">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All sites</SelectItem>
            {platforms.map((p) => (
              <SelectItem key={p} value={p}>
                {PLATFORM_LABEL[p]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      )}
      <Select
        value={f.color ?? 'all'}
        onValueChange={(v) => set({ color: v === 'all' ? undefined : (v as 'white' | 'black') })}
      >
        <SelectTrigger aria-label="Colour">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="all">Both colours</SelectItem>
          <SelectItem value="white">As White</SelectItem>
          <SelectItem value="black">As Black</SelectItem>
        </SelectContent>
      </Select>
      <Select value={state.range} onValueChange={(v) => pickRange(v as Range)}>
        <SelectTrigger aria-label="Date range">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {RANGES.map(([v, l]) => (
            <SelectItem key={v} value={v}>
              {l}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {state.range === 'custom' && (
        <span className="inline-flex items-center gap-1.5 text-sm text-muted-foreground">
          <DayInput label="From date" value={state.from} max={state.to ?? LAST_DAY} onPick={(from) => set({ from })} />
          to
          <DayInput label="To date" value={state.to} min={state.from} max={LAST_DAY} onPick={(to) => set({ to })} />
        </span>
      )}
      {(casual || f.rated) && (
        <Chip on={!!f.rated} aria-pressed={!!f.rated} onClick={() => set({ rated: f.rated ? undefined : true })}>
          Rated only
        </Chip>
      )}
      {filtered && (
        <Button variant="link" onClick={reset}>
          Reset
        </Button>
      )}
    </>
  );
}
