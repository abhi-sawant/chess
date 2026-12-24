import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useState } from 'react';
import type { GameFact } from '../db/gameFacts';
import type { Platform, TimeClass } from '../db/schema';
import { dayLabel } from '../import/dates';
import { isRatedGame, timeClassesByCount } from '../stats';
import { hasDate, localDay } from '../stats/dates';
import { isWholeDay, RANGES, useCarriedFilters, useStatsFilters, type Range } from './filterStore';
import { PLATFORM_LABEL } from './reviewQueue';
import { FilterRow, FiltersPopover, type ActiveFilter } from './FiltersPopover';

/** Keeps the year at four digits. */
const LAST_DAY = '9999-12-31';
const COLOR_LABEL = { white: 'As White', black: 'As Black' };

const capital = (s: string) => s[0].toUpperCase() + s.slice(1);
const day = (d: string) => dayLabel({ playedAt: `${d}T00:00:00Z` });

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
 * The Filters button and the filters in use, for a `PageHeader`'s children. `mine` is every game matched to you (the
 * choices come from it). `carry`: filters that came with a link follow to the other pages; off where a link sets them
 * for one row (Openings).
 */
export function StatsFilterControls({ mine, carry = true }: { mine: GameFact[]; carry?: boolean }) {
  useCarriedFilters(carry);
  const { f, state, set, reset } = useStatsFilters();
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
  const dates = () => {
    if (state.range !== 'custom') return RANGES.find(([r]) => r === state.range)![1];
    const { from, to } = state;
    if (from && to) return from === to ? day(from) : `${day(from)} – ${day(to)}`;
    return from ? `From ${day(from)}` : to ? `Until ${day(to)}` : 'Custom dates';
  };
  const active: (ActiveFilter | false)[] = [
    !!f.timeClass && { text: capital(f.timeClass), clear: () => set({ timeClass: undefined }) },
    !!f.platform && { text: PLATFORM_LABEL[f.platform], clear: () => set({ platform: undefined }) },
    !!f.color && { text: COLOR_LABEL[f.color], clear: () => set({ color: undefined }) },
    state.range !== 'all' && { text: dates(), clear: () => pickRange('all') },
    !!f.rated && { text: 'Rated only', clear: () => set({ rated: undefined }) },
  ];
  const twoSites = platforms.length > 1 || !!f.platform;
  return (
    <FiltersPopover active={active.filter((a) => !!a)} onClear={reset}>
      <FilterRow label="Time control">
        <Select
          value={f.timeClass ?? 'all'}
          onValueChange={(v) => set({ timeClass: v === 'all' ? undefined : (v as TimeClass) })}
        >
          <SelectTrigger aria-label="Time control">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All time controls</SelectItem>
            {classes.map((c) => (
              <SelectItem key={c} value={c}>
                {capital(c)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </FilterRow>
      {twoSites && (
        <FilterRow label="Platform">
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
        </FilterRow>
      )}
      <FilterRow label="Colour">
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
      </FilterRow>
      <FilterRow label="Date range" className={twoSites ? 'col-span-2' : undefined}>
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
      </FilterRow>
      {state.range === 'custom' && (
        <div className="col-span-2 grid grid-cols-2 gap-2.5 [&_input]:w-full [&_input]:min-w-0">
          <FilterRow label="From">
            <DayInput
              label="From date"
              value={state.from}
              max={state.to ?? LAST_DAY}
              onPick={(from) => set({ from })}
            />
          </FilterRow>
          <FilterRow label="To">
            <DayInput label="To date" value={state.to} min={state.from} max={LAST_DAY} onPick={(to) => set({ to })} />
          </FilterRow>
        </div>
      )}
      {(casual || f.rated) && (
        <label className="col-span-2 flex min-h-8 cursor-pointer items-center gap-2 text-sm">
          <Checkbox checked={!!f.rated} onCheckedChange={(on) => set({ rated: on === true ? true : undefined })} />
          Rated only
        </label>
      )}
    </FiltersPopover>
  );
}
