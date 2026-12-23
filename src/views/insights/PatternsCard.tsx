import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Card } from '@/components/ui/card';
import { usePuzzleMeta } from '../../puzzles/ui/hooks';
import { REASON } from '../../review/reasonKinds';
import type { ReviewMethod } from '../../review/types';
import { mistakePatterns, patternFilter, punishing, type PatternRow } from '../../stats/patterns';
import type { MyReview } from '../../stats/reviewInsights';
import { useGamesHref } from '../../ui/filterStore';
import { count_, fmtPct, games_ } from '../../ui/format';
import { GamesLink } from '../../ui/GamesLink';
import { Head, SubHead } from '../../ui/InsightParts';
import { ShowAll } from '../../ui/ShowAll';

/** Kinds listed before "Show all". */
const SHOWN = 6;

function Rows({
  rows,
  method,
  themes,
  none,
}: {
  rows: PatternRow[];
  method: ReviewMethod;
  themes: Set<string>;
  none: string;
}) {
  const [all, setAll] = useState(false);
  const gamesOf = useGamesHref();
  if (!rows.length) return <p className="text-sm text-muted-foreground">{none}</p>;
  const most = rows[0].errors;
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-2.5">
      {rows.slice(0, all ? undefined : SHOWN).map((r) => {
        const { label, theme } = REASON[r.kind];
        return (
          <div key={r.kind}>
            <div className="flex items-baseline justify-between gap-3 text-sm">
              <span className="min-w-0">{label}</span>
              <b className="tabular-nums">{r.errors.toLocaleString()}</b>
            </div>
            <div className="mt-1 h-1.5 rounded-full bg-muted" aria-hidden>
              <div className="h-full rounded-full bg-primary" style={{ width: `${(r.errors / most) * 100}%` }} />
            </div>
            <div className="mt-1 flex flex-wrap gap-x-3 text-xs text-muted-foreground">
              <GamesLink n={r.games} to={gamesOf({ review: 'reviewed', pattern: patternFilter(r, method) })}>
                {games_(r.games)}
              </GamesLink>
              <Link
                to={`/game/${r.last.gameId}/review?view=moves&ply=${r.last.ply}`}
                aria-label={`See the latest: ${label}`}
              >
                See the latest
              </Link>
              {theme && themes.has(theme) && (
                <Link to={`/puzzles/train/${theme}`} aria-label={`Puzzles: ${label}`}>
                  Puzzles
                </Link>
              )}
            </div>
          </div>
        );
      })}
      {!all && rows.length > SHOWN && <ShowAll total={rows.length} onClick={() => setAll(true)} />}
    </div>
  );
}

/** What kind of mistakes you make, and how often you punish your opponents' blunders. */
export default function PatternsCard({ rs, method }: { rs: MyReview[]; method: ReviewMethod }) {
  const meta = usePuzzleMeta();
  const themes = useMemo(() => new Set(meta?.themes), [meta]);
  const p = useMemo(() => mistakePatterns(rs), [rs]);
  const { me, opp } = useMemo(() => punishing(rs), [rs]);
  const gamesOf = useGamesHref();
  if (!p.errors && !me.gifts) return null;
  const named = p.errors - p.unnamed;
  return (
    <Card>
      <Head
        title="Kinds of mistakes"
        note={`What your ${count_(p.errors, 'mistake')} missed or allowed; one can do both`}
      />
      <div className="grid grid-cols-[minmax(0,1fr)] gap-x-10 gap-y-5 min-[761px]:grid-cols-2">
        <div>
          <SubHead>You missed</SubHead>
          <Rows rows={p.missed} method={method} themes={themes} none="Nothing with a name." />
        </div>
        <div>
          <SubHead>You allowed</SubHead>
          <Rows rows={p.allowed} method={method} themes={themes} none="Nothing with a name." />
        </div>
      </div>
      {p.games < rs.length && (
        <p className="mt-4 text-sm text-muted-foreground">
          Worked out for {p.games.toLocaleString()} of {games_(rs.length)} so far. The rest is being added in the
          background.
        </p>
      )}
      {p.errors > 0 && (
        <p className="mt-4 text-sm text-muted-foreground">
          {named.toLocaleString()} of your {count_(p.errors, 'mistake')} have a reason the app can name. For the other{' '}
          {p.unnamed.toLocaleString()} ({fmtPct((p.unnamed / p.errors) * 100)}) it only knows that your winning chances
          dropped, so they are in neither list.
        </p>
      )}
      {me.pct !== undefined && (
        <>
          <SubHead>Blunders you punish</SubHead>
          <p className="text-sm">
            You punished <b>{fmtPct(me.pct)}</b> of your opponents' {count_(me.gifts, 'blunder')}
            {opp.pct !== undefined && <>; they punished {fmtPct(opp.pct)} of yours</>}.{' '}
            <span className="text-muted-foreground">
              Punished means your reply kept at least half of the winning chances it gave you.
            </span>{' '}
            {me.punished < me.gifts && (
              <Link to={gamesOf({ review: 'reviewed', pattern: patternFilter('unpunished', method) })}>
                See the games where you let one go
              </Link>
            )}
          </p>
        </>
      )}
    </Card>
  );
}
