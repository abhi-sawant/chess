import { useState } from 'react';
import { endedText, formatScore } from '../winProbability';

interface Props {
  /** white's win% (0..100); undefined while the engine is still starting on a new position */
  whiteWin?: number;
  score?: { cp?: number; mate?: number };
  orientation: 'white' | 'black';
  /** the game is over on the board: show how instead of a score */
  ended?: boolean;
}

/** Score short enough for the 24px bar: one decimal, none from 10 pawns up. The tooltip has the exact value. */
function barScore(score: { cp?: number; mate?: number }): string {
  if (score.mate !== undefined) return formatScore(score);
  const v = (score.cp ?? 0) / 100;
  const text = Math.abs(v).toFixed(Math.abs(v) < 9.95 ? 1 : 0);
  return text === '0.0' ? text : `${v > 0 ? '+' : '-'}${text}`;
}

/** Vertical evaluation bar. Without a value it stays where it was instead of snapping to 50%. */
export default function EvalBar({ whiteWin, score, orientation, ended }: Props) {
  const [held, setHeld] = useState(50);
  if (whiteWin !== undefined && !Object.is(whiteWin, held)) setHeld(whiteWin);
  const height = Math.max(0, Math.min(100, whiteWin ?? held));

  const over = ended && whiteWin !== undefined;
  const text = over ? endedText(whiteWin) : score ? barScore(score) : '';

  return (
    <div
      className="evalbar"
      title={
        over
          ? whiteWin === 50
            ? 'Draw'
            : 'Checkmate'
          : score
            ? `Evaluation ${formatScore(score)}`
            : 'Run the review or turn on the engine to see evaluations'
      }
      style={{ flexDirection: orientation === 'black' ? 'column' : 'column-reverse' }}
    >
      <div style={{ height: `${height}%`, background: '#f4f4f4', transition: 'height .25s' }} />
      <div style={{ flex: 1, background: '#2b2b2b' }} />
      <span
        className="evaltxt"
        style={{ [orientation === 'black' ? 'top' : 'bottom']: 4, color: height >= 5 ? '#555' : '#ddd' }}
      >
        {text}
      </span>
    </div>
  );
}
