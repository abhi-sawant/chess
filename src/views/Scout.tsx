import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, type Scout as ScoutRow, type TimeClass } from '../db/schema';
import type { GameFact } from '../db/gameFacts';
import { isStorageFull } from '../db/storageFull';
import { dayLabel } from '../import/dates';
import { SCOUT_GAMES, scoutId, scoutPlayer, type ScoutSite } from '../import/scout';
import { useUiPrefs } from '../review/uiPrefs';
import { currentRatings, openingTree, summary, timeClassesByCount } from '../stats';
import { scoreRow, type ScoreRow } from '../stats/insights';
import { games_ } from '../ui/format';
import Icon from '../ui/Icon';
import { PLATFORM_LABEL } from '../ui/reviewQueue';
import { ScoreBars } from '../ui/ScoreBars';
import { scoutHref } from '../ui/scoutHref';
import { timeAgo } from '../ui/timeAgo';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { ButtonGroup, ButtonGroupItem } from '@/components/ui/button-group';
import { Card, CardHeader } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { PageHeader } from '@/components/page-header';

const SITES: ScoutSite[] = ['chesscom', 'lichess'];
const RESULT = { win: ['W', 'Won'], loss: ['L', 'Lost'], draw: ['D', 'Drew'] } as const;
const FORM = 10;
const OPENINGS = 8;
/** Below this, an opening is dimmed: 200 games spread over many. */
const FEW = 5;

/** Without the ratings' expectation: Chess.com's are from after each game, and this page only shows what is played. */
const plain = (r: ScoreRow): ScoreRow => ({ ...r, expPct: undefined, diff: undefined });

function Openings({ title, games }: { title: string; games: GameFact[] }) {
  const rows = useMemo(
    () =>
      openingTree(games)
        .slice(0, OPENINGS)
        .map(({ name }) =>
          plain(
            scoreRow(
              name,
              name,
              games.filter((g) => g.opening.family === name),
            ),
          ),
        ),
    [games],
  );
  return (
    <Card>
      <h2>{title}</h2>
      {rows.length ? (
        <ScoreBars rows={rows} min={FEW} />
      ) : (
        <p className="text-sm text-muted-foreground">No games with this colour.</p>
      )}
    </Card>
  );
}

function Report({ row }: { row: ScoutRow }) {
  const [picked, setPicked] = useState<TimeClass | 'all'>('all');
  const classes = useMemo(() => timeClassesByCount(row.games), [row]);
  // a new download may lack the one that was picked
  const tc = picked !== 'all' && classes.includes(picked) ? picked : 'all';
  const games = useMemo(() => (tc === 'all' ? row.games : row.games.filter((g) => g.timeClass === tc)), [row, tc]);
  const [white, black] = useMemo(
    () => (['white', 'black'] as const).map((c) => games.filter((g) => g.myColor === c)),
    [games],
  );
  const s = summary(games);
  // the statistics read games oldest first
  const ratings = useMemo(() => currentRatings([...row.games].reverse()), [row]);
  return (
    <>
      <Card role="region" aria-label={`About ${row.name}`}>
        <CardHeader className="items-start">
          <div className="min-w-0">
            <h2 className="break-words">{row.name}</h2>
            <p>
              {PLATFORM_LABEL[row.platform]} · last {games_(s.games)}
              {s.first && s.last && `, ${dayLabel(s.first)} – ${dayLabel(s.last)}`}
            </p>
            {ratings.length > 0 && (
              <p>
                {ratings.map((r) => `${r.timeClass[0].toUpperCase()}${r.timeClass.slice(1)} ${r.rating}`).join(' · ')}
              </p>
            )}
          </div>
          {classes.length > 1 && (
            <ButtonGroup aria-label="Time control">
              {(['all', ...classes] as const).map((c) => (
                <ButtonGroupItem key={c} active={tc === c} onClick={() => setPicked(c)} className="capitalize">
                  {c}
                </ButtonGroupItem>
              ))}
            </ButtonGroup>
          )}
        </CardHeader>
        <div className="grid gap-x-8 gap-y-4 md:grid-cols-2">
          <div>
            <h3 className="mb-2 text-sm font-semibold">
              Results: {s.wins} won, {s.draws} drawn, {s.losses} lost
            </h3>
            <ScoreBars
              min={FEW}
              rows={[plain(scoreRow('white', 'As White', white)), plain(scoreRow('black', 'As Black', black))]}
            />
          </div>
          <div>
            <h3 className="mb-2 text-sm font-semibold">Recent form, newest first</h3>
            <ol className="m-0 flex list-none flex-wrap gap-1.5 p-0">
              {games.slice(0, FORM).map((g) => {
                const [letter, word] = RESULT[g.myResult!];
                const about = `${word} against ${g.opponent}, ${dayLabel(g)}`;
                return (
                  <li key={g.id} title={about}>
                    <Badge variant={g.myResult} className="min-w-7 justify-center">
                      <span aria-hidden="true">{letter}</span>
                      <span className="sr-only">{about}</span>
                    </Badge>
                  </li>
                );
              })}
            </ol>
          </div>
        </div>
      </Card>
      <div className="grid items-start gap-4 md:grid-cols-2">
        <Openings title="Openings as White" games={white} />
        <Openings title="Openings as Black" games={black} />
      </div>
      <p className="text-xs text-muted-foreground">
        A bar is {row.name}'s score: a draw counts half. Openings with fewer than {FEW} games are dimmed.
      </p>
    </>
  );
}

/** A look at another player's recent public games. Fetching only ever starts with the button. */
export default function Scout() {
  const [params, setParams] = useSearchParams();
  const site: ScoutSite = params.get('site') === 'lichess' ? 'lichess' : 'chesscom';
  const asked = params.get('name') ?? '';
  const [{ lichessToken: token }] = useUiPrefs();
  const [typed, setTyped] = useState<{ of: string; text: string }>();
  // another player opened by a link or Back takes the place of what was typed
  const name = typed && typed.of === asked ? typed.text : asked;
  const [busy, setBusy] = useState<string>();
  const [error, setError] = useState('');
  const running = useRef<AbortController | null>(null);
  useEffect(() => () => running.current?.abort(), []);
  const input = useRef<HTMLInputElement>(null);
  const noteId = useId();

  const scouts = useLiveQuery(() => db.scouts.orderBy('fetchedAt').reverse().toArray(), []);
  const row = scouts?.find((s) => s.id === scoutId(site, asked));
  const known = scouts?.some((s) => s.id === scoutId(site, name));
  const needsToken = site === 'lichess' && !token;

  const show = (platform: ScoutSite, player: string) => {
    setError('');
    setParams(player ? { site: platform, name: player } : { site: platform }, { replace: true });
  };

  async function fetchGames() {
    if (!name.trim() || busy || needsToken) return;
    const run = new AbortController();
    running.current = run;
    setError('');
    setBusy('Looking for the player…');
    try {
      const got = await scoutPlayer(db, site, name, { token, signal: run.signal, onProgress: setBusy });
      setTyped(undefined);
      show(got.platform, got.name);
    } catch (e) {
      if (!run.signal.aborted)
        setError(
          isStorageFull(e)
            ? "This browser's storage is full."
            : (e as Error).message || 'The games could not be fetched.',
        );
    } finally {
      running.current = null;
      setBusy(undefined);
    }
  }

  async function remove(s: ScoutRow) {
    await db.scouts.delete(s.id);
    if (s.id === row?.id) {
      setTyped(undefined);
      show(site, '');
      input.current?.focus();
    }
  }

  return (
    <>
      <PageHeader title="Scout an opponent" />
      <Card>
        <form
          className="flex flex-wrap items-center gap-2.5"
          onSubmit={(e) => {
            e.preventDefault();
            void fetchGames();
          }}
        >
          <ButtonGroup aria-label="Site">
            {SITES.map((s) => (
              <ButtonGroupItem
                key={s}
                type="button"
                active={site === s}
                disabled={!!busy}
                onClick={() => {
                  setTyped({ of: name, text: name });
                  show(s, name);
                }}
              >
                {PLATFORM_LABEL[s]}
              </ButtonGroupItem>
            ))}
          </ButtonGroup>
          <Input
            ref={input}
            aria-label={`${PLATFORM_LABEL[site]} username`}
            aria-describedby={noteId}
            placeholder={`${PLATFORM_LABEL[site]} username`}
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            value={name}
            disabled={!!busy}
            onChange={(e) => setTyped({ of: asked, text: e.target.value })}
          />
          {busy ? (
            // keys: as one element, it would turn into the submit button during its own click and start again
            <Button key="cancel" type="button" variant="outline" onClick={() => running.current?.abort()}>
              Cancel
            </Button>
          ) : (
            <Button key="fetch" type="submit" disabled={!name.trim() || needsToken}>
              <Icon name={known ? 'retry' : 'search'} />
              {known ? 'Fetch again' : 'Fetch recent games'}
            </Button>
          )}
          <span role="status" className="text-sm text-muted-foreground tabular-nums">
            {busy}
          </span>
        </form>
        {error && (
          <p role="alert" className="mt-2.5 text-sm text-destructive">
            {error}
          </p>
        )}
        {needsToken && (
          <p className="mt-2.5 text-sm">
            Lichess only gives games to someone with an API token. <Link to="/import">Add yours on Import</Link> first.
          </p>
        )}
        <p id={noteId} className="mt-2.5 text-sm text-muted-foreground">
          These are another player's public games, not yours: up to {SCOUT_GAMES} of the latest.{' '}
          {site === 'chesscom'
            ? 'Only the name is sent, to api.chess.com.'
            : 'Only the name and your API token are sent, to lichess.org.'}{' '}
          They stay in this browser until you delete them, apart from your games, statistics, backup and account.
        </p>
        {!!scouts?.length && (
          <div className="mt-3 border-t border-border pt-3">
            <h2 className="mb-1.5 text-sm">Scouted players</h2>
            <ul className="m-0 grid list-none gap-1 p-0">
              {scouts.map((s) => (
                <li key={s.id} className="flex items-center gap-2 text-sm">
                  <Link
                    to={scoutHref(s.platform, s.name)}
                    className="min-w-0 truncate py-1.5"
                    aria-current={s.id === row?.id || undefined}
                    // also when this player is already shown: what was typed or went wrong is about another one
                    onClick={() => {
                      setTyped(undefined);
                      setError('');
                    }}
                  >
                    {s.name}
                  </Link>
                  <span className="shrink-0 text-xs text-muted-foreground">
                    {PLATFORM_LABEL[s.platform]}, fetched {timeAgo(s.fetchedAt)}
                  </span>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    disabled={!!busy}
                    aria-label={`Delete the games of ${s.name}`}
                    title={`Delete the games of ${s.name}`}
                    onClick={() => void remove(s)}
                  >
                    <Icon name="trash" />
                  </Button>
                </li>
              ))}
            </ul>
          </div>
        )}
      </Card>
      {row && <Report key={row.id} row={row} />}
    </>
  );
}
