import { Button } from '@/components/ui/button';
const KEYS: [string, string][] = [
  ['← / →', 'Previous / next move'],
  ['Home / End', 'Start / end of the line'],
  ['↑ / ↓', 'Switch between variations at this move'],
  ['Mouse wheel on board', 'Step through moves'],
  ['Space', 'Play the best engine move'],
  ['L', 'Toggle live engine'],
  ['X', 'Show opponent threat'],
  ['F', 'Flip board'],
  ['A', 'Autoplay'],
  ['R', 'Learn from your mistakes'],
  ['N / P', 'Next / previous key moment'],
  ['Right-click drag', 'Draw arrow (Shift red, Alt blue, Shift+Alt yellow)'],
  ['Right-click square', 'Draw circle'],
  ['Right-click a move', 'Comment, promote or delete a variation'],
  ['?', 'This help'],
  ['Esc', 'Close help / leave retry mode'],
];

export default function ShortcutHelp({ onClose }: { onClose: () => void }) {
  return (
    <div className="modal" onClick={onClose}>
      <div className="card" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 460, width: '100%' }}>
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <h2 style={{ margin: 0 }}>Keyboard shortcuts</h2>
          <Button variant="link" onClick={onClose} aria-label="Close">
            ✕
          </Button>
        </div>
        <table style={{ marginTop: 8 }}>
          <tbody>
            {KEYS.map(([k, d]) => (
              <tr key={k}>
                <td>
                  <kbd>{k}</kbd>
                </td>
                <td style={{ textAlign: 'left' }}>{d}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
