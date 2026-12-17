import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import type { EngineId } from '../../engine/engines';
import { DEPTHS, type ReviewPrefs } from '../../engine/prefs';
import EnginePicker from '../EnginePicker';

interface Props {
  prefs: ReviewPrefs;
  reviewed: boolean;
  busy: boolean;
  onEngine: (id: EngineId) => void;
  onDepth: (depth: number) => void;
}

/** What to analyse the game with. The start and cancel buttons live in the screen's footer. */
export default function SetupPanel({ prefs, reviewed, busy, onEngine, onDepth }: Props) {
  return (
    <div className="grid gap-4">
      <div>
        <h2 className="m-0">{reviewed ? 'Analyse again' : 'This game is not reviewed yet'}</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Stockfish 19 analyses every position on your device. Nothing is uploaded.
        </p>
      </div>
      <EnginePicker value={prefs.engine} onChange={onEngine} disabled={busy} />
      <label className="flex items-center gap-2.5">
        Depth
        <Select value={String(prefs.depth)} disabled={busy} onValueChange={(v) => onDepth(Number(v))}>
          <SelectTrigger>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {DEPTHS.map((d) => (
              <SelectItem key={d} value={String(d)}>
                {d}
                {d === 16 ? ' (balanced)' : d <= 12 ? ' (fast)' : d >= 20 ? ' (slow)' : ''}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </label>
    </div>
  );
}
