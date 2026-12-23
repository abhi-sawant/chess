import type { ReactNode } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import type { GamesFilter } from '../gamesQuery';
import { openingFamilies, openingVariations, useHasUnmatched } from '../gamesQuery';
import { ENDINGS, NO_FILTER, TROUBLE } from '../gamesFilter';
import { dayLabel } from '../import/dates';
import { TERMINATION_LABEL } from '../stats';
import { SHAPE_LABEL } from '../stats/gameShape';
import { readPattern } from '../stats/patterns';
import Icon from './Icon';
import { DayInput } from './StatsFilters';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { cn } from '@/lib/utils';

type Change = (change: Partial<GamesFilter>) => void;

const TROUBLE_LABEL: Record<(typeof TROUBLE)[number], string> = {
  me: 'You in time trouble',
  opp: 'Opponent in time trouble',
  onlyMe: 'Only you in time trouble',
  onlyOpp: 'Only the opponent in time trouble',
  both: 'Both in time trouble',
  neither: 'Nobody in time trouble',
};
const COLOR_LABEL = { white: 'As White', black: 'As Black' };
const RATED_LABEL = { yes: 'Rated', no: 'Casual' };
const MINE_LABEL = { yes: 'My games', no: 'Not matched to me' };

const day = (d: string) => dayLabel({ playedAt: `${d}T00:00:00Z` });
const dates = ({ from, to }: GamesFilter) =>
  from && to
    ? from === to
      ? day(from)
      : `${day(from)} – ${day(to)}`
    : from
      ? `From ${day(from)}`
      : `Until ${day(to)}`;

/** Each filter that has no control in view, in words, with what clears it. */
function chipsOf(f: GamesFilter): { text: string; clear: Partial<GamesFilter>; hint?: string }[] {
  const N = NO_FILTER;
  const { opponent, color, ending, opening, variation, trouble, shape, rated, mine } = f;
  const pattern = readPattern(f.pattern);
  return [
    opponent && { text: `vs ${opponent}`, clear: { opponent: N.opponent }, hint: 'Show all opponents' },
    f.star === 'yes' && { text: 'Starred', clear: { star: N.star } },
    f.notes === 'yes' && { text: 'With notes', clear: { notes: N.notes } },
    color !== 'all' && { text: COLOR_LABEL[color], clear: { color: N.color } },
    (f.from || f.to) && { text: dates(f), clear: { from: N.from, to: N.to } },
    ending !== 'all' && { text: `Ending: ${TERMINATION_LABEL[ending].toLowerCase()}`, clear: { ending: N.ending } },
    opening && { text: opening, clear: { opening: N.opening, variation: N.variation } },
    variation && { text: variation, clear: { variation: N.variation } },
    trouble !== 'all' && { text: TROUBLE_LABEL[trouble], clear: { trouble: N.trouble } },
    shape !== 'all' && { text: SHAPE_LABEL[shape], clear: { shape: N.shape } },
    pattern && { text: pattern.label, clear: { pattern: N.pattern } },
    f.position && { text: 'Reached one position', clear: { position: N.position } },
    rated !== 'all' && { text: RATED_LABEL[rated], clear: { rated: N.rated } },
    mine !== 'all' && { text: MINE_LABEL[mine], clear: { mine: N.mine } },
  ].filter((c) => !!c);
}

/** The filters set by "More filters" or by a link from another page; a click removes one. */
export function FilterChips({ filter, onChange }: { filter: GamesFilter; onChange: Change }) {
  // every link from the statistics asks for your games, which goes without saying when all of them are yours
  const unmatched = useHasUnmatched();
  return chipsOf(filter.mine === 'yes' && !unmatched ? { ...filter, mine: 'all' } : filter).map(
    ({ text, clear, hint = 'Remove this filter' }) => (
      <Button
        key={text}
        variant="outline"
        className="max-w-full min-w-0 shrink bg-accent text-primary sm:max-w-70"
        aria-label={`${text}. ${hint}`}
        title={hint}
        onClick={() => onChange(clear)}
      >
        <span className="truncate">{text}</span>
        <Icon name="x" />
      </Button>
    ),
  );
}

const ANY = 'all';

function Choice({
  label,
  any,
  value,
  options,
  onPick,
}: {
  label: string;
  /** what "no filter" is called */
  any: string;
  value: string;
  options: readonly (readonly [value: string, label: string])[];
  onPick: (value: string) => void;
}) {
  return (
    <Select value={value} onValueChange={onPick}>
      <SelectTrigger aria-label={label} className="w-full min-w-0 [&>span]:truncate">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value={ANY}>{any}</SelectItem>
        {options.map(([v, l]) => (
          <SelectItem key={v} value={v}>
            {l}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

const Row = ({ label, children }: { label: string; children: ReactNode }) => (
  <div className="grid gap-1">
    <span className="text-xs text-muted-foreground">{label}</span>
    {children}
  </div>
);
const entries = (labels: Record<string, string>) => Object.entries(labels);

function Fields({ filter: f, onChange }: { filter: GamesFilter; onChange: Change }) {
  const unmatched = useHasUnmatched();
  const families = useLiveQuery(openingFamilies, []) ?? [];
  // a link can name a variation alone
  const family = f.opening || f.variation.split(':')[0];
  const variations = useLiveQuery(() => (family ? openingVariations(family) : []), [family]) ?? [];
  const named = (list: string[], now: string) =>
    (now && !list.includes(now) ? [now, ...list] : list).map((n) => [n, n] as const);
  const text = (v: string) => (v === ANY ? '' : v);
  return (
    <>
      <div className="grid grid-cols-2 gap-2.5 text-sm">
        <label className="flex min-h-8 cursor-pointer items-center gap-2">
          <Checkbox
            checked={f.star === 'yes'}
            onCheckedChange={(on) => onChange({ star: on === true ? 'yes' : ANY })}
          />
          Starred
        </label>
        <label
          className="flex min-h-8 cursor-pointer items-center gap-2"
          title="Games with a lesson, comments, variations or drawings of yours"
        >
          <Checkbox
            checked={f.notes === 'yes'}
            onCheckedChange={(on) => onChange({ notes: on === true ? 'yes' : ANY })}
          />
          With notes
        </label>
      </div>
      <div className="grid grid-cols-2 gap-2.5 [&_input]:w-full [&_input]:min-w-0">
        <Row label="From">
          <DayInput
            label="From date"
            value={f.from}
            max={f.to || '9999-12-31'}
            onPick={(d) => onChange({ from: d ?? '' })}
          />
        </Row>
        <Row label="To">
          <DayInput
            label="To date"
            value={f.to}
            min={f.from}
            max="9999-12-31"
            onPick={(d) => onChange({ to: d ?? '' })}
          />
        </Row>
      </div>
      <Row label="Colour">
        <Choice
          label="Colour"
          any="Both colours"
          value={f.color}
          options={entries(COLOR_LABEL)}
          onPick={(v) => onChange({ color: v as GamesFilter['color'] })}
        />
      </Row>
      <Row label="Ending">
        <Choice
          label="Ending"
          any="Any ending"
          value={f.ending}
          options={ENDINGS.map((e) => [e, TERMINATION_LABEL[e]])}
          onPick={(v) => onChange({ ending: v as GamesFilter['ending'] })}
        />
      </Row>
      <Row label="Opening">
        <Choice
          label="Opening"
          any="Any opening"
          value={f.opening || ANY}
          options={named(families, f.opening)}
          onPick={(v) => onChange({ opening: text(v), variation: '' })}
        />
        {family && (variations.length > 1 || f.variation) && (
          <Choice
            label="Variation"
            any="Any variation"
            value={f.variation || ANY}
            options={named(variations, f.variation)}
            onPick={(v) => onChange({ variation: text(v) })}
          />
        )}
      </Row>
      <Row label="How it went">
        <Choice
          label="How it went"
          any="Any game"
          value={f.shape}
          options={entries(SHAPE_LABEL)}
          onPick={(v) => onChange({ shape: v as GamesFilter['shape'] })}
        />
      </Row>
      <Row label="Time trouble">
        <Choice
          label="Time trouble"
          any="Any clock"
          value={f.trouble}
          options={entries(TROUBLE_LABEL)}
          onPick={(v) => onChange({ trouble: v as GamesFilter['trouble'] })}
        />
      </Row>
      <div className="grid grid-cols-2 gap-2.5 [&>:only-child]:col-span-2">
        <Row label="Rated or casual">
          <Choice
            label="Rated or casual"
            any="Both"
            value={f.rated}
            options={entries(RATED_LABEL)}
            onPick={(v) => onChange({ rated: v as GamesFilter['rated'] })}
          />
        </Row>
        {(unmatched || f.mine === 'no') && (
          <Row label="Whose games">
            <Choice
              label="Whose games"
              any="Everyone's"
              value={f.mine}
              options={entries(MINE_LABEL)}
              onPick={(v) => onChange({ mine: v as GamesFilter['mine'] })}
            />
          </Row>
        )}
      </div>
    </>
  );
}

/** The filters used less often. What is set shows as chips (`FilterChips`). */
export function MoreFilters({ className, ...props }: { filter: GamesFilter; onChange: Change; className?: string }) {
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant="outline" className={cn('aria-expanded:bg-accent aria-expanded:text-primary', className)}>
          More filters
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        collisionPadding={12}
        aria-label="More filters"
        className="grid max-h-(--radix-popover-content-available-height) w-88 max-w-[calc(100vw-24px)] gap-2.5 overflow-y-auto rounded-xl"
      >
        <Fields {...props} />
      </PopoverContent>
    </Popover>
  );
}
