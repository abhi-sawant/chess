// The last errors of this browser, for Settings > Diagnostics. Kept in localStorage and never sent anywhere. What could
// be about a person or a game is taken out before anything is stored.

export interface LoggedError {
  /** when it last happened */
  at: string;
  /** how often in a row */
  n: number;
  /** the section of the app: the first part of the path, never an id */
  page: string;
  text: string;
  /** where in the code: function, file, line and column */
  frames: string[];
}

const KEY = 'chess-stats:errors';
const KEEP = 10;
const MAX_TEXT = 300;
/** What is looked at of a message or a stack line: the patterns below take minutes on a very long one. */
const MAX_READ = 1000;

/** Takes out addresses, tokens and ids, positions and moves. */
export function withoutPersonal(text: string): string {
  return text
    .slice(0, MAX_READ)
    .replace(/\b((?:https?|wss?):\/\/[^/\s"'?#]+)[^\s"')]*/g, '$1/…')
    .replace(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, '<email>')
    .replace(
      /(?:[pnbrqk1-8]{1,8}\/){7}[pnbrqk1-8]{1,8}(?: [wb] (?:-|[KQkqA-Ha-h]+) (?:-|[a-h][36])(?: \d+ \d+)?)?/gi,
      '<position>',
    )
    .replace(/\{[^{}]*\}/g, '{…}')
    .replace(/\[[A-Z]\w* "[^"]*"\]/g, '<tag>')
    .replace(/(invalid (?:move|pgn|fen)\b:?).*/is, '$1 …')
    .replace(/[\w-]{20,}/g, '<id>')
    .slice(0, MAX_TEXT);
}

/** "    at Foo (http://…/assets/index-a1b2.js?t=1:10:20)" or "Foo@http://…" as "Foo index-a1b2.js:10:20". */
export function framesOf(stack: string | undefined): string[] {
  return (stack ?? '')
    .split('\n')
    .flatMap((line) => {
      if (line.length > MAX_READ) return []; // part of the message
      const m = /^\s*(?:at )?(.*?)[@(\s]*(?:https?|blob):\S*?([^/\s?]+)(?:\?\S*?)?:(\d+):(\d+)\)?$/.exec(line);
      return m ? [`${m[1] ? `${m[1]} ` : ''}${m[2]}:${m[3]}:${m[4]}`] : [];
    })
    .slice(0, 3);
}

/** The list with this error added: newest first, and the same one again only counts up. */
export function addError(list: LoggedError[], e: Omit<LoggedError, 'n'>): LoggedError[] {
  const [last, ...older] = list;
  if (last?.text === e.text && last.page === e.page && last.frames[0] === e.frames[0])
    return [{ ...last, at: e.at, n: last.n + 1 }, ...older];
  return [{ ...e, n: 1 }, ...list].slice(0, KEEP);
}

export function loggedErrors(): LoggedError[] {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? '[]') as unknown;
    return Array.isArray(v) ? (v as LoggedError[]) : [];
  } catch {
    return [];
  }
}

export function logError(error: unknown) {
  try {
    const stack = error instanceof Error ? error.stack : undefined;
    const text = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
    // harmless, and code of browser extensions, which runs in the page too
    if (/^(?:Error: )?ResizeObserver loop|^Script error/.test(text) || stack?.includes('-extension://')) return;
    const page = location.pathname.slice(import.meta.env.BASE_URL.length).split('/')[0] || 'overview';
    const entry = { at: new Date().toISOString(), page, text: withoutPersonal(text), frames: framesOf(stack) };
    localStorage.setItem(KEY, JSON.stringify(addError(loggedErrors(), entry)));
  } catch {
    /* no storage: nothing to keep it in */
  }
}

/** Notes what nobody caught. Errors in rendering come from ui/ErrorBoundary.tsx. */
export function startErrorLog() {
  addEventListener('error', (e) => logError(e.error ?? e.message));
  addEventListener('unhandledrejection', (e) => logError(e.reason));
}
