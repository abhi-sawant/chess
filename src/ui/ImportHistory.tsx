import { Fragment, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, type ImportLog, type SkippedRow } from '../db/schema';
import { importRunner, useImport } from '../import/runner';
import { gamesOfImport } from '../db/gameFacts';
import { count_ } from './format';
import RemoveGamesDialog from './RemoveGamesDialog';
import { Button } from '@/components/ui/button';
import { Card, CardHeader } from '@/components/ui/card';

const KIND_LABEL: Record<ImportLog['kind'], string> = {
  pgn: 'PGN',
  'chesscom-month': 'Chess.com month',
  'chesscom-bulk': 'Chess.com export',
  'chesscom-sync': 'Chess.com sync',
  'lichess-sync': 'Lichess sync',
  mixed: 'Several kinds',
};
const REASON_LABEL: Record<SkippedRow['reason'], string> = {
  duplicate: 'Already there',
  skipped: 'Skipped',
  failed: 'Could not be read',
};

/** Games of an import that were not added, and why. */
export function LeftOut({ rows }: { rows: SkippedRow[] }) {
  return (
    <div className="tw max-h-80 overflow-auto">
      <table className="cards">
        <thead>
          <tr>
            <th>Game</th>
            <th className="text-left">Reason</th>
            <th className="text-left">Detail</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i}>
              <td className="c-main c-full break-words whitespace-normal">{r.label}</td>
              <td className="c-meta text-left" data-label="Reason">
                {REASON_LABEL[r.reason]}
              </td>
              <td className="c-meta text-left whitespace-normal">{r.detail}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** The last imports, each with the games it left out. */
export default function ImportHistory() {
  const { running } = useImport();
  const [open, setOpen] = useState<number | null>(null);
  const [undo, setUndo] = useState<{ id: number; ids?: string[]; note?: string } | null>(null);
  async function askUndo(h: ImportLog) {
    const id = h.id!;
    setUndo({ id });
    const ids = await gamesOfImport(db, id);
    // more games than it added: they carry the number of an import made in another browser (a restored backup)
    const note =
      ids.length > h.added
        ? 'The games of this import can no longer be told apart. Select them on the Games page instead.'
        : ids.length
          ? undefined
          : 'None of the games it added are here any more.';
    // closed or asked for another one while it looked
    setUndo((u) => (u?.id === id ? { id, ids: note ? undefined : ids, note } : u));
  }
  const history = useLiveQuery(() => db.imports.orderBy('at').reverse().limit(10).toArray(), []);
  if (!history?.length) return null;
  const undoing = undo?.ids && undo;
  return (
    <Card flush>
      <CardHeader>
        <h2>Recent imports</h2>
      </CardHeader>
      <div className="tw">
        <table className="cards trio">
          <thead>
            <tr>
              <th>When</th>
              <th className="text-left">Source</th>
              <th className="text-left">Type</th>
              <th>Added</th>
              <th>Already there</th>
              <th>Left out</th>
              <th>
                <span className="sr-only">Details</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {history.map((h, i) => {
              // the newest unfinished one can be the import that is running now
              const stopped = h.finished === false && !(running && i === 0);
              const leftOut = h.failed + (h.skipped ?? 0);
              const canUndoIt = h.added > 0 && !h.undone && !(running && i === 0);
              const more = canUndoIt || h.rows.length > 0 || !!h.error || !!h.updated;
              const shown = open === h.id;
              const asked = undo && undo.id === h.id ? undo : undefined;
              return (
                <Fragment key={h.id}>
                  <tr>
                    <td className="c-main">
                      {new Date(h.at).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}
                    </td>
                    <td className="c-meta text-left break-words whitespace-normal" data-label="Source">
                      {h.source}
                    </td>
                    <td className="c-meta text-left" data-label="Type">
                      {KIND_LABEL[h.kind]}
                      {stopped && <span className="text-warn"> · Stopped early</span>}
                      {h.undone && ' · Undone'}
                    </td>
                    <td className="c-stat" data-label="Added">
                      {h.added.toLocaleString()}
                    </td>
                    <td className="c-stat" data-label="Already there">
                      {h.duplicates.toLocaleString()}
                    </td>
                    <td className="c-stat" data-label="Left out">
                      {leftOut.toLocaleString()}
                    </td>
                    <td className={more ? 'c-full' : 'max-sm:hidden'}>
                      {more && (
                        <Button
                          variant="link"
                          aria-expanded={shown}
                          aria-label={`Details of the import of ${h.source}`}
                          onClick={() => setOpen(shown ? null : (h.id ?? null))}
                        >
                          {shown ? 'Hide' : 'Details'}
                        </Button>
                      )}
                    </td>
                  </tr>
                  {shown && (
                    <tr>
                      <td colSpan={7} className="c-full whitespace-normal">
                        {h.error && <p className="mb-2 text-sm text-destructive">{h.error}</p>}
                        {!!h.updated && (
                          <p className="mb-2 text-sm text-muted-foreground">
                            {count_(h.updated, 'game')} got clocks or ratings that were missing.
                          </p>
                        )}
                        {canUndoIt && (
                          <div className="mb-2 flex flex-wrap items-center gap-2.5 text-sm text-muted-foreground">
                            <Button
                              variant="danger"
                              disabled={asked && !asked.ids && !asked.note}
                              onClick={() => void askUndo(h)}
                            >
                              Undo this import
                            </Button>
                            <span role="status">
                              {!asked
                                ? `Deletes the ${count_(h.added, 'game')} it added.`
                                : (asked.note ?? (asked.ids ? '' : 'Looking for its games…'))}
                            </span>
                          </div>
                        )}
                        {h.rows.length > 0 && <LeftOut rows={h.rows} />}
                      </td>
                    </tr>
                  )}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
      {undoing && (
        <RemoveGamesDialog
          ids={undoing.ids!}
          importId={undoing.id}
          onClose={() => setUndo(null)}
          onDeleted={() => {
            // its result card would still say that the games were added
            if (importRunner().getState().summary?.id === undoing.id) importRunner().dismiss();
          }}
        />
      )}
    </Card>
  );
}
