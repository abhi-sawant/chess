import { useState } from 'react';
import { db, getUsernames, type Platform, type UsernameEntry } from '../db/schema';
import { rederiveAll } from '../import/rederive';
import { useUsernames } from '../useGames';
import { games_ } from './format';
import Icon from './Icon';
import { PLATFORM_LABEL } from './reviewQueue';
import { cleanUsername, gamesPerUsername, sameUsername, useGamesPerUsername } from './usernames';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';

const PLATFORMS: Platform[] = ['chesscom', 'lichess', 'other'];

/** The names that decide which games are yours. */
export default function UsernamesCard() {
  const usernames = useUsernames();
  const matched = useGamesPerUsername(usernames);
  const [name, setName] = useState('');
  const [platform, setPlatform] = useState<Platform>('chesscom');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ text: string; undo?: UsernameEntry } | null>(null);
  const label = (u: UsernameEntry) => `${u.name} (${PLATFORM_LABEL[u.platform]})`;

  async function save(next: UsernameEntry[], done: () => Promise<typeof msg> | typeof msg) {
    setBusy(true);
    setMsg({ text: 'Updating your games…' });
    try {
      await db.settings.put({ key: 'usernames', value: next });
      await rederiveAll(next);
      setMsg(await done());
    } catch (e) {
      setMsg({ text: `The games could not be updated: ${(e as Error).message}` });
    } finally {
      setBusy(false);
    }
  }
  async function add() {
    const entry = { platform, name: cleanUsername(name) };
    if (!entry.name || !usernames || busy) return;
    if (usernames.some((u) => sameUsername(u, entry))) {
      setMsg({ text: `${label(entry)} is already in the list.` });
      return;
    }
    setName('');
    await save([...usernames, entry], async () => {
      const [n] = await gamesPerUsername(db, [entry]);
      return { text: `Added ${label(entry)}: ${n ? games_(n) : 'no games'} matched.` };
    });
  }
  async function remove(entry: UsernameEntry) {
    if (!usernames || busy) return;
    const [n] = await gamesPerUsername(db, [entry]);
    await save(
      usernames.filter((u) => u !== entry),
      () => ({
        text: `Removed ${label(entry)}. ${n ? `${games_(n)} no longer ${n === 1 ? 'counts' : 'count'} as yours.` : 'It matched no games.'}`,
        undo: entry,
      }),
    );
  }
  /** Added to the list as it is by then: a sync may have changed it. */
  async function putBack(entry: UsernameEntry) {
    const now = await getUsernames();
    const next = now.some((u) => sameUsername(u, entry)) ? now : [...now, entry];
    await save(next, () => ({ text: 'Undone: the name is back in the list.' }));
  }

  return (
    <Card>
      <h2>Your usernames</h2>
      <p className="mb-2.5 text-sm text-muted-foreground">
        Games are matched to you by these names, which decides your colour and result. Add one per platform you play on.
        Changing the list updates every stored game.
      </p>
      {usernames?.length === 0 && (
        <p className="text-sm text-muted-foreground">None yet. Add your Chess.com or Lichess username below.</p>
      )}
      <ul className="m-0 mb-2.5 flex list-none flex-wrap items-center gap-2.5 p-0">
        {usernames?.map((u, i) => (
          <li
            key={`${u.platform}:${u.name}`}
            className="inline-flex max-w-full min-w-0 items-center max-[20rem]:flex-wrap max-[20rem]:rounded-xl gap-2 rounded-full border bg-muted py-0.5 pr-0.5 pl-3 font-medium"
          >
            <span className="min-w-0 break-words max-[20rem]:basis-full">{u.name}</span>
            <span className="text-xs text-muted-foreground sm:whitespace-nowrap">
              {PLATFORM_LABEL[u.platform]}
              {matched?.usernames === usernames && ` · ${games_(matched.counts[i])}`}
            </span>
            <Button
              variant="ghost"
              size="icon"
              className="size-8 rounded-full text-muted-foreground max-[960px]:size-10"
              aria-label={`Remove ${label(u)}`}
              disabled={busy}
              onClick={() => void remove(u)}
            >
              <Icon name="x" size="sm" />
            </Button>
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap items-center gap-2.5">
        <Select value={platform} onValueChange={(v) => setPlatform(v as Platform)}>
          <SelectTrigger aria-label="Platform">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {PLATFORMS.map((p) => (
              <SelectItem key={p} value={p}>
                {PLATFORM_LABEL[p]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Input
          placeholder="Username"
          aria-label="Username"
          autoComplete="off"
          spellCheck={false}
          value={name}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && void add()}
        />
        <Button onClick={() => void add()} disabled={busy || !cleanUsername(name)}>
          Add
        </Button>
      </div>
      <p className="mt-2.5 text-sm text-muted-foreground empty:hidden" role="status">
        {msg?.text}
        {msg?.undo && (
          <>
            {' '}
            <Button variant="link" onClick={() => void putBack(msg.undo!)}>
              Undo
            </Button>
          </>
        )}
      </p>
    </Card>
  );
}
