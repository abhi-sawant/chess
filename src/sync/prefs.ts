// The preferences that follow the account (sync kind `pref`). They stay in localStorage, each in the module that owns
// it; this maps them to sync items. Left out on purpose: what depends on the device (theme, engine, depth, page size)
// and what lets the app contact lichess (explorer, tablebase, token), which every browser has to be asked for.
import { loadPrefs, savePrefs } from '../engine/prefs';
import { DEFAULT_PUZZLE_PREFS, loadPuzzlePrefs, savePuzzlePrefs } from '../puzzles/prefs';
import { DEFAULT_REVIEW_METHOD, isReviewMethod } from '../review/methods';
import { DEFAULT_UI, isBoardColor, loadUi, saveUi } from '../review/uiPrefs';

type Values = Record<string, unknown>;

export interface SyncedPref {
  key: string;
  get(): Values;
  set(v: Values): void;
  /** the value as this version understands it; what is missing or makes no sense stays as it is here */
  read(wire: unknown): Values;
  isDefault(v: Values): boolean;
}

const same = (a: Values, b: Values) => JSON.stringify(a) === JSON.stringify(b);

export function makePref(
  key: string,
  defaults: Values,
  load: () => object,
  save: (v: Values) => void,
  valid: (field: string, v: unknown) => boolean = () => true,
): SyncedPref {
  const fields = Object.keys(defaults);
  const get = () => {
    const now = load() as Values;
    return Object.fromEntries(fields.map((f) => [f, now[f]]));
  };
  return {
    key,
    get,
    set: (v) => {
      if (!same(v, get())) save(v);
    },
    read(wire) {
      const w = (typeof wire === 'object' && wire ? wire : {}) as Values;
      const now = get();
      return Object.fromEntries(
        fields.map((f) => [f, typeof w[f] === typeof defaults[f] && valid(f, w[f]) ? w[f] : now[f]]),
      );
    },
    isDefault: (v) => same(v, defaults),
  };
}

const { sounds, arrows, badges, boardColor, coordinates, safeColors, evalBar, liveLines, compactMoves } = DEFAULT_UI;
const { myMoments, autoplayMs } = DEFAULT_UI;
const { difficulty, color, rated, behind, rushMode, sounds: puzzleSounds } = DEFAULT_PUZZLE_PREFS;

export const SYNCED_PREFS: SyncedPref[] = [
  makePref(
    'reviewMethod',
    { method: DEFAULT_REVIEW_METHOD },
    loadPrefs,
    (v) => savePrefs({ ...loadPrefs(), ...v }),
    (_, v) => isReviewMethod(v),
  ),
  makePref(
    'board',
    {
      sounds,
      arrows,
      badges,
      boardColor,
      coordinates,
      safeColors,
      evalBar,
      liveLines,
      compactMoves,
      myMoments,
      autoplayMs,
    },
    loadUi,
    (v) => saveUi({ ...loadUi(), ...v }),
    (f, v) => f !== 'boardColor' || isBoardColor(v),
  ),
  makePref('puzzles', { difficulty, color, rated, behind, rushMode, sounds: puzzleSounds }, loadPuzzlePrefs, (v) =>
    savePuzzlePrefs({ ...loadPuzzlePrefs(), ...v }),
  ),
];
