import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { ENGINES, type EngineId } from '../../engine/engines';
import { DEPTHS, type ReviewPrefs } from '../../engine/prefs';
import { useAccount } from '../../sync/account';
import EnginePicker from '../EnginePicker';

interface Props {
  prefs: ReviewPrefs;
  reviewed: boolean;
  /** a review is running: this game goes next in it, with its settings */
  joins?: { engine: EngineId; depth: number };
  onEngine: (id: EngineId) => void;
  onDepth: (depth: number) => void;
}

/** What to analyse the game with. The start and cancel buttons live in the screen's footer. */
export default function SetupPanel({ prefs, reviewed, joins, onEngine, onDepth }: Props) {
  const account = useAccount();
  return (
    <div className="grid gap-4">
      <div>
        <h2 className="m-0">{reviewed ? 'Analyse again' : 'This game is not reviewed yet'}</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Stockfish 19 analyses every position on your device.{' '}
          {account ? 'The finished review is synced to your account.' : 'Nothing is uploaded.'}
        </p>
      </div>
      {joins ? (
        <p className="text-sm">
          A review is already running. This game can go next in it, with its settings: {ENGINES[joins.engine].label},
          depth {joins.depth}.
        </p>
      ) : (
        <>
          <EnginePicker value={prefs.engine} onChange={onEngine} />
          <label className="flex items-center gap-2.5">
            Depth
            <Select value={String(prefs.depth)} onValueChange={(v) => onDepth(Number(v))}>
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
        </>
      )}
    </div>
  );
}
