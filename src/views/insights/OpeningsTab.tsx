import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Card } from '@/components/ui/card';
import { cn } from '@/lib/utils';
import { MIN_GAMES, mostlyRated, repertoire, type InsightGame, type ScoreRow } from '../../stats/insights';
import { useStatsFilters, writeStatsUrl } from '../../ui/filterStore';
import { fmtPct } from '../../ui/format';
import { FewGamesNote, Head } from '../../ui/InsightParts';
import { Diff } from '../../ui/ScoreBars';
import { ShowAll } from '../../ui/ShowAll';

const int = (n: number) => n.toLocaleString();

/** Rows a phone shows before "Show all"; a wider screen scrolls the table instead. */
const PHONE_ROWS = 8;

/** Opening families with one colour: games, score and score against the ratings. */
function RepertoireTable({ rows, color }: { rows: ScoreRow[]; color: 'White' | 'Black' }) {
  const nav = useNavigate();
  const [all, setAll] = useState(false);
  const { state } = useStatsFilters();
  /** the opening with this table's colour and the page's filters, so it shows the same games */
  const hrefOf = (family: string) =>
    `/openings?${writeStatsUrl(new URLSearchParams({ sel: family }), { ...state, color: color === 'White' ? 'white' : 'black' })}`;
  const usual = `Score compared with your usual as ${color}, allowing for your opponents' ratings, in percentage points`;
  return (
    <Card flush>
      <Head title={`Repertoire as ${color}`} note="Opening families played 3 times or more" />
      {rows.length === 0 ? (
        <p className="px-5 pb-4.5 text-sm text-muted-foreground">Not enough games with {color} in this view.</p>
      ) : (
        <div className="tw sm:max-h-150 sm:overflow-y-auto">
          <table>
            <thead>
              <tr>
                <th className="left">Opening</th>
                <th>Games</th>
                <th>Score</th>
                <th title={usual}>vs usual</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => (
                <tr
                  key={r.key}
                  className={cn(
                    'clickrow',
                    r.games < MIN_GAMES && 'opacity-60',
                    !all && i >= PHONE_ROWS && 'max-sm:hidden',
                  )}
                  onClick={() => void nav(hrefOf(r.label))}
                >
                  <td className="left">{r.label}</td>
                  <td>{int(r.games)}</td>
                  <td>{fmtPct(r.pct)}</td>
                  <td>
                    {r.games >= MIN_GAMES && mostlyRated(r) ? (
                      <Diff value={r.diff} className="text-sm" title={usual} />
                    ) : (
                      '–'
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {!all && rows.length > PHONE_ROWS && (
            <ShowAll total={rows.length} onClick={() => setAll(true)} className="p-3 text-center sm:hidden" />
          )}
        </div>
      )}
    </Card>
  );
}

/** The Openings tab: how each opening scores, with White and with Black. */
export default function OpeningsTab({ games }: { games: InsightGame[] }) {
  const white = useMemo(() => repertoire(games, 'white'), [games]);
  const black = useMemo(() => repertoire(games, 'black'), [games]);
  return (
    <>
      <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-5 max-sm:gap-3 min-[1181px]:grid-cols-2">
        <RepertoireTable rows={white} color="White" />
        <RepertoireTable rows={black} color="Black" />
      </div>
      <FewGamesNote />
    </>
  );
}
