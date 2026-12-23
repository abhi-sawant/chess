import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { cn } from '@/lib/utils';
import { Chess } from 'chess.js';
import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useEffectEvent, useState } from 'react';
import { Link } from 'react-router-dom';
import { gamesHref } from '../../gamesFilter';
import { epdOf } from '../../openings/courses';
import type { MyExplorerResult } from '../../positions/answers';
import { exploreMine, useIndexStamp } from '../../positions/client';
import { games_ } from '../../ui/format';
import {
  ExplorerAuthError,
  fetchLichessExplorer,
  REMOTE_SETTLE_MS,
  type ExplorerResult,
  type ExplorerSource,
} from '../explorer';
import {
  bandsText,
  explorerGroup,
  ownRating,
  RATING_CHOICES,
  ratingBands,
  SPEED_CHOICES,
  SPEED_LABEL,
  type RatingChoice,
  type SpeedChoice,
} from '../explorerGroups';
import { useUiPrefs } from '../uiPrefs';

interface Props {
  fen: string;
  /** SAN moves from the start of a game to this position; null when they are not known (a position set up by hand) */
  sans: string[] | null;
  myColor?: 'white' | 'black';
  enabled: boolean;
  token: string;
  onEnable: () => void;
  onMove: (uci: string) => void;
}

/** the same for your own games, which are on this device */
const LOCAL_SETTLE_MS = 120;

const LABEL: Record<ExplorerSource, string> = { mine: 'My games', masters: 'Masters', lichess: 'Lichess' };

const SEG = 'flex items-center justify-center overflow-hidden';

function Bar({ w, d, b }: { w: number; d: number; b: number }) {
  const t = Math.max(1, w + d + b);
  const pct = (x: number) => (x / t) * 100;
  return (
    <span className="flex h-4.5 overflow-hidden rounded-sm border border-border text-[10px] font-bold">
      <span className={`${SEG} bg-neutral-100 text-neutral-700`} style={{ width: `${pct(w)}%` }}>
        {pct(w) >= 12 ? `${Math.round(pct(w))}%` : ''}
      </span>
      <span className={`${SEG} bg-neutral-400 text-white`} style={{ width: `${pct(d)}%` }}>
        {pct(d) >= 12 ? `${Math.round(pct(d))}%` : ''}
      </span>
      <span className={`${SEG} bg-neutral-800 text-neutral-200`} style={{ width: `${pct(b)}%` }}>
        {pct(b) >= 12 ? `${Math.round(pct(b))}%` : ''}
      </span>
    </span>
  );
}

export default function ExplorerPanel({ fen, sans, myColor, enabled, token, onEnable, onMove }: Props) {
  const [source, setSource] = useState<ExplorerSource>('mine');
  const [mineOnly, setMineOnly] = useState(true);
  const [res, setRes] = useState<{
    key: string;
    source: ExplorerSource;
    data?: ExplorerResult & Partial<Pick<MyExplorerResult, 'left' | 'anyOrder'>>;
    error?: string;
    auth?: boolean;
  } | null>(null);
  const [tries, setTries] = useState(0);
  const remote = source !== 'mine';
  // your games are indexed in the background: look again when there are more
  const stamp = useIndexStamp();
  const grown = remote ? '' : stamp;
  const [{ explorerRatings: ratings, explorerSpeeds: speeds }, setUi] = useUiPrefs();
  // only where it is shown: with none to find it reads every game, again after each write
  const own = useLiveQuery(() => (source === 'lichess' ? ownRating() : undefined), [source]);
  const group = explorerGroup(ratings, speeds, own);
  const key = `${source}|${fen}|${source === 'mine' ? mineOnly : source === 'lichess' ? `${group.ratings}|${group.speeds}` : ''}`;
  /** the games around the user's rating can't be asked for before it is known */
  const waiting = source === 'lichess' && ratings === 'near' && own === undefined;

  // An effect event: `key` stands for the position, and `sans` is a new array on every move-tree change.
  const load = useEffectEvent((signal: AbortSignal): Promise<ExplorerResult> =>
    source === 'mine'
      ? exploreMine(fen, sans ?? undefined, mineOnly ? myColor : undefined)
      : fetchLichessExplorer(source, fen, group, token || undefined, signal),
  );
  useEffect(() => {
    if (remote && !enabled) {
      setRes(null);
      return;
    }
    if (waiting) return;
    const ctrl = new AbortController();
    const wait = setTimeout(
      () => {
        load(ctrl.signal).then(
          (data) => {
            if (!ctrl.signal.aborted) setRes({ key, source, data });
          },
          (e: Error) => {
            if (!ctrl.signal.aborted) setRes({ key, source, error: e.message, auth: e instanceof ExplorerAuthError });
          },
        );
      },
      remote ? REMOTE_SETTLE_MS : LOCAL_SETTLE_MS,
    );
    return () => {
      clearTimeout(wait);
      ctrl.abort();
    };
  }, [key, source, remote, enabled, waiting, token, tries, grown]);

  const play = (san: string) => {
    try {
      const m = new Chess(fen).move(san);
      onMove(m.from + m.to + (m.promotion ?? ''));
    } catch {
      /* not legal here */
    }
  };

  // the last position's numbers stay, greyed, until the new ones are in
  const shown = res?.source === source && (!remote || enabled) ? res : null;
  const data = shown?.data;
  const stale = shown?.key !== key;
  const total = data ? data.white + data.draws + data.black : 0;
  return (
    <div aria-busy={stale}>
      <div className="flex flex-wrap items-center gap-2.5 justify-between">
        <h2 className="m-0">Opening explorer</h2>
        <Tabs value={source} onValueChange={(v) => setSource(v as ExplorerSource)} className="block gap-0">
          <TabsList small>
            {(['mine', 'masters', 'lichess'] as const).map((s) => (
              <TabsTrigger key={s} value={s}>
                {LABEL[s]}
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
      </div>
      {data?.opening && (
        <p className="text-sm text-muted-foreground">
          {data.opening.eco} {data.opening.name}
        </p>
      )}
      {source === 'mine' && myColor && (
        <label className="mt-1 flex items-start gap-2.5 text-xs text-muted-foreground">
          <Checkbox checked={mineOnly} onCheckedChange={(v) => setMineOnly(v === true)} /> Only games where I played{' '}
          {myColor}
        </label>
      )}
      {source === 'mine' && data && !shown?.error && (
        <div className={cn('mt-1.5 grid gap-1 text-xs text-muted-foreground', stale && 'opacity-60')}>
          {data.anyOrder && total > 0 && (
            <Link
              to={gamesHref({ position: epdOf(fen), color: mineOnly ? myColor : undefined })}
              className="justify-self-start"
            >
              {total === 1 ? 'See the game' : `See the ${games_(total)}`} with this position
            </Link>
          )}
          {data.anyOrder === false && <p>After move 15, only games with exactly the same moves are counted.</p>}
          {!!data.left && <p>{games_(data.left)} still being added in the background.</p>}
        </div>
      )}
      {remote && !enabled && (
        <div className="mt-2">
          <p className="text-sm text-muted-foreground">
            The Masters and Lichess databases come from lichess.org. Turning this on sends the board position (FEN), and
            which ratings and speeds to count, to explorer.lichess.ovh; your games and usernames stay here.
          </p>
          <Button className="mt-1.5" onClick={onEnable}>
            Enable lichess explorer
          </Button>
        </div>
      )}
      {source === 'masters' && enabled && (
        <p className="mt-1 text-xs text-muted-foreground">Over-the-board games of players rated 2200 and up</p>
      )}
      {source === 'lichess' && enabled && (
        <div className="mt-1.5 flex flex-wrap gap-1.5">
          <Select value={ratings} onValueChange={(v) => setUi({ explorerRatings: v as RatingChoice })}>
            <SelectTrigger size="sm" className="grow px-2" aria-label="Rating of the players">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {RATING_CHOICES.map((r) => {
                const text = bandsText(ratingBands(r, own));
                return (
                  <SelectItem key={r} value={r}>
                    {r === 'near' ? `${own ? 'Near you' : 'Club players'}: ${text}` : text.replace(/^u/, 'U')}
                  </SelectItem>
                );
              })}
            </SelectContent>
          </Select>
          <Select value={speeds} onValueChange={(v) => setUi({ explorerSpeeds: v as SpeedChoice })}>
            <SelectTrigger size="sm" className="grow px-2" aria-label="Speed of the games">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {SPEED_CHOICES.map((s) => (
                <SelectItem key={s} value={s}>
                  {SPEED_LABEL[s]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <p className="w-full text-xs text-muted-foreground">Rated Lichess games, by the players' average rating</p>
        </div>
      )}
      {shown?.error && !stale && (
        <div className="mt-1.5 flex flex-wrap items-center gap-2.5" role="alert">
          <p className="text-sm text-destructive">{shown.error}</p>
          {!shown.auth && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                setRes(null);
                setTries((n) => n + 1);
              }}
            >
              Try again
            </Button>
          )}
        </div>
      )}
      {stale && !data && (!remote || enabled) && <p className="text-sm text-muted-foreground">Loading…</p>}
      {data &&
        (data.moves.length === 0 ? (
          <p className={cn('mt-1.5 text-sm text-muted-foreground', stale && 'opacity-60')}>
            {total ? 'No game went on from here.' : 'No games reached this position.'}
          </p>
        ) : (
          <table className={stale ? 'pointer-events-none opacity-60' : undefined}>
            <thead>
              <tr>
                <th>Move</th>
                <th>Games</th>
                <th className="w-1/2">White / Draw / Black</th>
              </tr>
            </thead>
            <tbody>
              {data.moves.map((m) => {
                const n = m.white + m.draws + m.black;
                return (
                  <tr key={m.san} className="relative hover:*:bg-muted">
                    <td>
                      {/* stretched over the row */}
                      <button
                        className="cursor-pointer border-0 bg-transparent p-0 font-bold text-foreground after:absolute after:inset-0 focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-ring"
                        aria-label={`Play ${m.san}`}
                        onClick={() => play(m.san)}
                      >
                        {m.san}
                      </button>
                    </td>
                    <td>
                      {n.toLocaleString()}
                      {m.averageRating ? (
                        <span className="text-xs text-muted-foreground"> · {m.averageRating}</span>
                      ) : (
                        ''
                      )}
                    </td>
                    <td className="w-1/2">
                      <Bar w={m.white} d={m.draws} b={m.black} />
                    </td>
                  </tr>
                );
              })}
              <tr className="text-xs text-muted-foreground">
                <td>Σ</td>
                <td>{(data.white + data.draws + data.black).toLocaleString()}</td>
                <td className="w-1/2">
                  <Bar w={data.white} d={data.draws} b={data.black} />
                </td>
              </tr>
            </tbody>
          </table>
        ))}
    </div>
  );
}
