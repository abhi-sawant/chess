import { Card } from '@/components/ui/card';
import { phaseAccuracy, type Phase, type Phases } from '../phases';
import { acpl, estimateRating } from '../rating';
import { CLS_LABEL, CLS_ORDER, type Cls, type GameReview } from '../types';
import { ClsDot } from './MoveCard';

interface Props {
  review: GameReview;
  names: { w: string; b: string };
  elos: { w?: number; b?: number };
  phases: Phases;
  currentPly: number;
  onGo: (ply: number) => void;
}

const PHASES: { key: Phase; label: string }[] = [
  { key: 'opening', label: 'Opening' },
  { key: 'middlegame', label: 'Middlegame' },
  { key: 'endgame', label: 'Endgame' },
];

function phaseMark(acc: number | null) {
  if (acc === null) return <span className="text-xs text-muted-foreground">–</span>;
  const cls =
    acc >= 90
      ? 'great'
      : acc >= 80
        ? 'best'
        : acc >= 70
          ? 'good'
          : acc >= 55
            ? 'inaccuracy'
            : acc >= 40
              ? 'mistake'
              : 'blunder';
  return (
    <span title={`${acc.toFixed(1)} accuracy`}>
      <ClsDot cls={cls} /> {acc.toFixed(0)}
    </span>
  );
}

const swatch = (c: 'w' | 'b') => <i className="sq" style={{ background: c === 'w' ? '#f4f4f4' : '#2b2b2b' }} />;

/** Compact game summary: both players' accuracy side by side, then classification counts in two columns. */
export default function SummaryPanel({ review, names, elos, phases, currentPly, onGo }: Props) {
  const sides = (['w', 'b'] as const).map((c) => {
    const s = c === 'w' ? review.white : review.black;
    return { c, s, rating: estimateRating(s.accuracy), acpl: acpl(review, c) };
  });

  /** next move of this class for this side after the current ply, wrapping around (chess.com) */
  const cycle = (cls: Cls, c: 'w' | 'b') => {
    const plies = review.moves.filter((m) => m.cls === cls && m.color === c).map((m) => m.ply);
    if (!plies.length) return;
    onGo(plies.find((p) => p > currentPly) ?? plies[0]);
  };

  const kinds = CLS_ORDER.concat('forced').filter((k) => review.white.counts[k] + review.black.counts[k] > 0);
  const half = Math.ceil(kinds.length / 2);
  const columns = [kinds.slice(0, half), kinds.slice(half)].filter((col) => col.length);

  return (
    <Card role="region" aria-label="Game summary">
      <div className="sumplayers">
        {sides.map(({ c, s, rating, acpl: loss }) => (
          <div key={c} className="sumplayer">
            <div className="who">
              {swatch(c)}
              <span>{names[c]}</span>
            </div>
            <div className="accnum">{s.accuracy.toFixed(1)}</div>
            <div className="meta">Accuracy</div>
            <div
              className="meta"
              title="Game rating is a rough estimate from this game's accuracy alone; ACPL is average centipawn loss"
            >
              <b>{rating}</b> est.{elos[c] ? ` · ${elos[c]} rated` : ''} · ACPL <b>{loss}</b>
            </div>
            <div className="sumphases">
              {PHASES.map((p) => (
                <div key={p.key}>
                  <span className="lbl">{p.label}</span>
                  {phaseMark(phaseAccuracy(review, phases, p.key, c))}
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>

      {/* Narrow screens: one comparison table (label, white, black) instead of two repeated player blocks. */}
      <div className="sumcompare" role="table" aria-label="Game summary comparison">
        <div className="srow shead" role="row">
          <span />
          {sides.map(({ c }) => (
            <span key={c} className="who" role="columnheader">
              {swatch(c)}
              <span> {names[c]}</span>
            </span>
          ))}
        </div>
        <div className="srow sacc" role="row">
          <span className="slbl" role="rowheader">
            Accuracy
          </span>
          {sides.map(({ c, s }) => (
            <b key={c} role="cell">
              {s.accuracy.toFixed(1)}
            </b>
          ))}
        </div>
        <div className="srow" role="row" title="Game rating is a rough estimate from this game's accuracy alone">
          <span className="slbl" role="rowheader">
            Estimated rating
          </span>
          {sides.map(({ c, rating }) => (
            <span key={c} role="cell">
              {rating}
            </span>
          ))}
        </div>
        {(elos.w || elos.b) && (
          <div className="srow" role="row">
            <span className="slbl" role="rowheader">
              Rated
            </span>
            {sides.map(({ c }) => (
              <span key={c} role="cell">
                {elos[c] ?? '–'}
              </span>
            ))}
          </div>
        )}
        <div className="srow" role="row" title="Average centipawn loss">
          <span className="slbl" role="rowheader">
            Avg. centipawn loss
          </span>
          {sides.map(({ c, acpl: loss }) => (
            <span key={c} role="cell">
              {loss}
            </span>
          ))}
        </div>
        {PHASES.map((p) => (
          <div key={p.key} className="srow" role="row">
            <span className="slbl" role="rowheader">
              {p.label}
            </span>
            {sides.map(({ c }) => (
              <span key={c} role="cell">
                {phaseMark(phaseAccuracy(review, phases, p.key, c))}
              </span>
            ))}
          </div>
        ))}
        {kinds.length > 0 && <div className="ssep" aria-hidden="true" />}
        {kinds.map((k) => (
          <div key={k} className="srow" role="row">
            <span className="slbl cname" role="rowheader">
              <ClsDot cls={k} /> {CLS_LABEL[k]}
            </span>
            {sides.map(({ c, s }) => (
              <span key={c} role="cell">
                {s.counts[k] > 0 ? (
                  <button
                    className="link countbtn"
                    onClick={() => cycle(k, c)}
                    title={`Jump to next ${CLS_LABEL[k].toLowerCase()} (${names[c]})`}
                  >
                    {s.counts[k]}
                  </button>
                ) : (
                  <span className="text-xs text-muted-foreground">0</span>
                )}
              </span>
            ))}
          </div>
        ))}
      </div>

      {columns.length > 0 && (
        <div className="sumcounts">
          {columns.map((col, i) => (
            <div key={i}>
              <div className="crow chead" aria-hidden="true">
                <span />
                {swatch('w')}
                {swatch('b')}
              </div>
              {col.map((k) => (
                <div key={k} className="crow">
                  <span className="cname">
                    <ClsDot cls={k} /> {CLS_LABEL[k]}
                  </span>
                  {sides.map(({ c, s }) => (
                    <span key={c}>
                      {s.counts[k] > 0 ? (
                        <button
                          className="link countbtn"
                          onClick={() => cycle(k, c)}
                          title={`Jump to next ${CLS_LABEL[k].toLowerCase()} (${names[c]})`}
                        >
                          {s.counts[k]}
                        </button>
                      ) : (
                        <span className="text-xs text-muted-foreground">0</span>
                      )}
                    </span>
                  ))}
                </div>
              ))}
            </div>
          ))}
        </div>
      )}
    </Card>
  );
}
