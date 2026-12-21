import { Button } from '@/components/ui/button';
import { ButtonGroup, ButtonGroupItem } from '@/components/ui/button-group';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import type { GameFact } from '../db/gameFacts';
import type { Platform } from '../db/schema';
import { timeClassesByCount } from '../stats';
import { pickRange, RANGES, resetStatsFilters, setKey, useStatsFilters } from './filterStore';
import { PLATFORM_LABEL } from './reviewQueue';

/** The controls, for a `PageHeader`'s children. `mine` is every game matched to you (the choices come from it). */
export function StatsFilterControls({ mine }: { mine: GameFact[] }) {
  const { f, range, filtered } = useStatsFilters();
  const platforms = [...new Set(mine.map((g) => g.platform))] as Platform[];
  const classes = timeClassesByCount(mine);
  return (
    <>
      <ButtonGroup aria-label="Time control">
        <ButtonGroupItem active={!f.timeClass} onClick={() => setKey('timeClass', '')}>
          All time controls
        </ButtonGroupItem>
        {classes.map((c) => (
          <ButtonGroupItem
            key={c}
            active={f.timeClass === c}
            className="capitalize"
            onClick={() => setKey('timeClass', c)}
          >
            {c}
          </ButtonGroupItem>
        ))}
      </ButtonGroup>
      {platforms.length > 1 && (
        <Select value={f.platform ?? 'all'} onValueChange={(v) => setKey('platform', v === 'all' ? '' : v)}>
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
      <Select value={f.color ?? 'all'} onValueChange={(v) => setKey('color', v === 'all' ? '' : v)}>
        <SelectTrigger aria-label="Colour">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="all">Both colours</SelectItem>
          <SelectItem value="white">As White</SelectItem>
          <SelectItem value="black">As Black</SelectItem>
        </SelectContent>
      </Select>
      <Select value={range} onValueChange={pickRange}>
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
      {filtered && (
        <Button variant="link" onClick={resetStatsFilters}>
          Reset
        </Button>
      )}
    </>
  );
}
