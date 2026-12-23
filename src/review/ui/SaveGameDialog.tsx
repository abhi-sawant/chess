import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import type { UsernameEntry } from '../../db/schema';
import { useUsernames } from '../../useGames';
import type { SavedAnalysis } from '../analysis';
import { formError, notAGame, saveGame, startForm, type GameForm, type Result } from '../saveGame';
import { Button } from '@/components/ui/button';
import { ButtonGroup, ButtonGroupItem } from '@/components/ui/button-group';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Spinner } from '@/components/ui/spinner';

/** The details a game needs that the board doesn't know, then it is added to the library. */
export default function SaveGameDialog({ state, onClose }: { state: SavedAnalysis; onClose: () => void }) {
  const usernames = useUsernames();
  const reason = notAGame(state);
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Save as game</DialogTitle>
          <DialogDescription>
            {reason ?? 'Adds the main line to your games. Variations and comments come along as notes.'}
          </DialogDescription>
        </DialogHeader>
        {reason ? (
          <DialogFooter>
            <Button variant="outline" onClick={onClose}>
              Close
            </Button>
          </DialogFooter>
        ) : (
          usernames && <Form state={state} usernames={usernames} onClose={onClose} />
        )}
      </DialogContent>
    </Dialog>
  );
}

const ME = [
  ['white', 'White'],
  ['black', 'Black'],
  ['none', 'Not my game'],
] as const;
const FIELD = 'grid min-w-0 gap-1 text-sm font-medium';

function Form({
  state,
  usernames,
  onClose,
}: {
  state: SavedAnalysis;
  usernames: UsernameEntry[];
  onClose: () => void;
}) {
  const navigate = useNavigate();
  const [start] = useState(() => startForm(state, usernames, new Date()));
  const [form, setForm] = useState(start);
  const set = (patch: Partial<GameForm>) => {
    setError('');
    setForm((f) => ({ ...f, ...patch }));
  };
  const [error, setError] = useState('');
  const [there, setThere] = useState('');
  const [busy, setBusy] = useState(false);

  const setMe = (me: GameForm['me']) => {
    // the user's own name goes along to the other side
    const swap = me !== 'none' && form.me !== 'none' && me !== form.me;
    set({ me, ...(swap && { white: form.black, black: form.white }) });
  };
  const save = async () => {
    const wrong = formError(form);
    if (wrong) return setError(wrong);
    setBusy(true);
    setThere('');
    try {
      const { id, added } = await saveGame(state, form, start);
      if (added) return void navigate(`/game/${id}/review`);
      setThere(id);
    } catch (e) {
      setError((e as Error).message);
    }
    setBusy(false);
  };

  return (
    <form
      className="grid gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (!busy) void save();
      }}
    >
      <div className={FIELD}>
        You played
        <ButtonGroup aria-label="You played">
          {ME.map(([k, label]) => (
            <ButtonGroupItem key={k} type="button" active={form.me === k} onClick={() => setMe(k)}>
              {label}
            </ButtonGroupItem>
          ))}
        </ButtonGroup>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <label className={FIELD}>
          White
          <Input
            value={form.white}
            placeholder={form.me === 'white' ? 'Your name' : 'Name'}
            onChange={(e) => set({ white: e.target.value })}
          />
        </label>
        <label className={FIELD}>
          Black
          <Input
            value={form.black}
            placeholder={form.me === 'black' ? 'Your name' : 'Name'}
            onChange={(e) => set({ black: e.target.value })}
          />
        </label>
        <div className={FIELD}>
          Result
          <Select value={form.result} onValueChange={(v) => set({ result: v as Result })}>
            <SelectTrigger aria-label="Result" className="w-full">
              <SelectValue placeholder="Choose" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="1-0">White won</SelectItem>
              <SelectItem value="0-1">Black won</SelectItem>
              <SelectItem value="1/2-1/2">Draw</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <label className={FIELD}>
          Date
          <Input
            type="date"
            className="max-sm:px-2"
            value={form.date}
            onChange={(e) => set({ date: e.target.value })}
          />
        </label>
        <label className={FIELD}>
          Minutes + seconds
          <Input value={form.time} placeholder="90+30" onChange={(e) => set({ time: e.target.value })} />
        </label>
      </div>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      {there && (
        <p role="status" className="text-sm">
          This game is already in your library. <Link to={`/game/${there}/review`}>Open it</Link>
        </p>
      )}
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose}>
          Cancel
        </Button>
        <Button type="submit" disabled={busy}>
          {busy && <Spinner />}
          Save game
        </Button>
      </DialogFooter>
    </form>
  );
}
