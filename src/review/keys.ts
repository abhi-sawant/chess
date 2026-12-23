const PRESSABLE = 'button, a[href], summary, [role=button], [role=checkbox], [role=switch], [role=menuitem]';

/** the control that has the focus because it was clicked (`:focus-visible` can't tell: any key press turns it on) */
let clicked: Element | null = null;
/** the control Space pressed last: one that turned itself off (Previous, at the start) drops the focus to the page */
let pressed: Element | null = null;
if (typeof window !== 'undefined') {
  window.addEventListener(
    'pointerdown',
    (e) => {
      clicked = (e.target as Element).closest?.(PRESSABLE) ?? null;
      pressed = null;
    },
    true,
  );
  window.addEventListener('focusin', (e) => {
    if (e.target !== clicked) clicked = null;
    pressed = null;
  });
}

/** True when a key press belongs to the browser, a form field, menu, tab, dropdown or dialog rather than to the board. */
export function keyIsTaken(e: KeyboardEvent): boolean {
  // Alt+Left is the browser's Back
  if (e.ctrlKey || e.metaKey || e.altKey || e.defaultPrevented) return true;
  const el = e.target as HTMLElement;
  // Space presses the control reached with the keyboard. A mouse click leaves the focus on what was clicked, and there
  // Space stays a board key.
  if (e.key === ' ') {
    if (el !== clicked && el.matches?.(PRESSABLE)) {
      pressed = el;
      return true;
    }
    if (pressed?.matches(':disabled')) return true;
  }
  return (
    ['INPUT', 'SELECT', 'TEXTAREA'].includes(el.tagName) ||
    !!el.closest?.('[data-slot=popover-content], [role=tab], [role=combobox], [role=listbox], [role=dialog]')
  );
}
