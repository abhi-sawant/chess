import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';

const KEYS: [string, string][] = [
  ['← / →', 'Previous / next move'],
  ['Home / End', 'Start / end of the line'],
  ['↑ / ↓', 'Switch between variations at this move; without any, start / end'],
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

export default function ShortcutHelp({
  onClose,
  analysis = false,
  keys = analysis ? KEYS.filter(([k]) => !REVIEW_ONLY.has(k)) : KEYS,
}: {
  onClose: () => void;
  analysis?: boolean;
  /** the keys of another board */
  keys?: [string, string][];
}) {
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-115"
        aria-describedby={undefined}
        // the key that opened it closes it too
        onKeyDown={(e) => e.key === '?' && onClose()}
      >
        <DialogTitle>Keyboard shortcuts</DialogTitle>
        <table className="[&_td]:whitespace-normal">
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
      </DialogContent>
    </Dialog>
  );
}
