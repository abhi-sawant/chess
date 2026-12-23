import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
const KEYS: [string, string][] = [
  ['← / →', 'Previous / next move'],
  ['Home / End', 'Start / end of the line'],
  ['↑ / ↓', 'Switch between variations at this move'],
  ['Mouse wheel on board', 'Step through moves (panel beside the board)'],
  ['M', 'Type a move, such as Nf3'],
  ['Space', 'Play the best engine move'],
  ['L', 'Toggle live engine arrows'],
  ['X', 'Show opponent threat'],
  ['F', 'Flip board'],
  ['A', 'Autoplay'],
  ['R', 'Learn from your mistakes'],
  ['N / P', 'Next / previous key moment'],
  ['Right-click drag', 'Draw arrow (Shift red, Alt blue, Shift+Alt yellow)'],
  ['Right-click square', 'Draw circle'],
  ['Right-click a move', 'Comment, promote or delete; also under the move list'],
  ['?', 'This help'],
  ['Esc', 'Close help, retry mode or key moments'],
];

/** Keys that need a reviewed game. */
const REVIEW_ONLY = new Set(['R', 'N / P', 'Esc']);

export default function ShortcutHelp({ onClose, analysis = false }: { onClose: () => void; analysis?: boolean }) {
  const keys = analysis ? KEYS.filter(([k]) => !REVIEW_ONLY.has(k)) : KEYS;
  return (
    <div className="fixed inset-0 z-60 flex items-center justify-center bg-black/45 p-4" onClick={onClose}>
      <Card className="w-full max-w-115" onClick={(e) => e.stopPropagation()}>
        <div className="flex flex-wrap items-center gap-2.5 justify-between">
          <h2 className="m-0">Keyboard shortcuts</h2>
          <Button variant="link" onClick={onClose} aria-label="Close">
            ✕
          </Button>
        </div>
        <table className="mt-2">
          <tbody>
            {keys.map(([k, d]) => (
              <tr key={k}>
                <td>
                  <kbd>{k}</kbd>
                </td>
                <td className="text-left">{d}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
    </div>
  );
}
