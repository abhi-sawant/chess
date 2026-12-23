import { useEffect, useEffectEvent, useState } from 'react';

const SEARCH_DELAY = 250;

/** A search box over a URL parameter: what is typed shows at once and reaches the URL after a pause. */
export function useSearchBox(search: string, commit: (text: string) => void): [string, (text: string) => void] {
  // `seen` is the URL's search this text belongs to; `sent` is the text last put in the URL
  const [typed, setTyped] = useState<{ text: string; seen: string; sent?: string } | null>(null);
  if (typed && typed.text === search) setTyped(null);
  // our own text arrived while more was typed: keep that. Anything else is a new link, which replaces the box.
  else if (typed && typed.seen !== search) setTyped(typed.sent === search ? { ...typed, seen: search } : null);
  const text = typed?.text;
  const send = useEffectEvent((t: string) => {
    setTyped((cur) => cur && { ...cur, sent: t });
    commit(t);
  });
  useEffect(() => {
    if (text === undefined) return;
    const t = setTimeout(() => send(text), SEARCH_DELAY);
    return () => clearTimeout(t);
  }, [text]);
  return [text ?? search, (t) => setTyped((cur) => ({ seen: search, sent: cur?.sent, text: t }))];
}
