import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Chess } from 'chess.js';
import { useEffect, useEffectEvent, useState } from 'react';
import {
  ExplorerAuthError,
  fetchLichessExplorer,
  localExplorer,
  type ExplorerResult,
  type ExplorerSource,
} from '../explorer';

interface Props {
  fen: string;
  /** SAN moves from the start to this position */
  sans: string[];
  myColor?: 'white' | 'black';
  enabled: boolean;
  token: string;
  onEnable: () => void;
  onMove: (uci: string) => void;
}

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
  const [res, setRes] = useState<{ key: string; data?: ExplorerResult; error?: string; auth?: boolean } | null>(null);
  const key = `${source}|${fen}|${mineOnly}`;
  const remote = source !== 'mine';

  // An effect event: `key` stands for the position, and `sans` is a new array on every move-tree change.
  const load = useEffectEvent((signal: AbortSignal) =>
    source === 'mine'
      ? localExplorer(sans, mineOnly ? myColor : undefined)
      : fetchLichessExplorer(source, fen, token || undefined, signal),
  );
  useEffect(() => {
    if (remote && !enabled) {
      setRes(null);
      return;
    }
    const ctrl = new AbortController();
    setRes({ key });
    load(ctrl.signal).then(
      (data) => {
        if (!ctrl.signal.aborted) setRes({ key, data });
      },
      (e: Error) => {
        if (!ctrl.signal.aborted) setRes({ key, error: e.message, auth: e instanceof ExplorerAuthError });
      },
    );
    return () => ctrl.abort();
  }, [key, remote, enabled, token]);

  const play = (san: string) => {
    try {
      const m = new Chess(fen).move(san);
      onMove(m.from + m.to + (m.promotion ?? ''));
    } catch {
      /* not legal here */
    }
  };

  const data = res?.key === key ? res.data : undefined;
  return (
    <Card>
      <div className="flex flex-wrap items-center gap-2.5 justify-between">
        <h2 className="m-0">Opening explorer</h2>
        <Tabs value={source} onValueChange={(v) => setSource(v as ExplorerSource)} className="block gap-0">
          <TabsList small>
            {(['mine', 'masters', 'lichess'] as ExplorerSource[]).map((s) => (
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
      {remote && !enabled && (
        <div className="mt-2">
          <p className="text-sm text-muted-foreground">
            The Masters and Lichess databases come from lichess.org. Turning this on sends only the board position (FEN)
            to explorer.lichess.ovh; your games and usernames stay here.
          </p>
          <Button className="mt-1.5" onClick={onEnable}>
            Enable lichess explorer
          </Button>
        </div>
      )}
      {res?.error && <p className="mt-1.5 text-destructive">{res.error}</p>}
      {res && !data && !res.error && <p className="text-sm text-muted-foreground">Loading…</p>}
      {data &&
        (data.moves.length === 0 ? (
          <p className="mt-1.5 text-sm text-muted-foreground">No games reached this position.</p>
        ) : (
          <table>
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
                  <tr key={m.san} onClick={() => play(m.san)} className="cursor-pointer hover:*:bg-muted">
                    <td>
                      <strong>{m.san}</strong>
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
    </Card>
  );
}
