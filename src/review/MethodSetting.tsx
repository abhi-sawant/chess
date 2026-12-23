import { useSyncExternalStore } from 'react';
import { loadPrefs, savePrefs } from '../engine/prefs';
import { onPrefChange } from '../sync/prefEvents';
import MethodPicker from './MethodPicker';
import type { ReviewMethod } from './methods';

/**
 * The default review method (Settings). Every review is scored by all three methods and saves all three accuracies,
 * so this only picks which one is used where a single one is: the tab a review opens with, the accuracy in the Games
 * list and on the Dashboard, and how puzzles from games and the analysis board judge moves.
 */
export default function MethodSetting() {
  const method = useSyncExternalStore(onPrefChange, () => loadPrefs().method); // the account sync can change it too
  const setMethod = (m: ReviewMethod) => savePrefs({ ...loadPrefs(), method: m });
  return (
    <div className="grid gap-2">
      <b>Review method</b>
      <MethodPicker value={method} onChange={setMethod} />
      <p className="m-0 text-sm text-muted-foreground">
        Every review is scored all three ways. This one is the tab a review opens with, the accuracy in the Games list
        and on the Overview, and how puzzles from your games and the analysis board judge moves.
      </p>
    </div>
  );
}
