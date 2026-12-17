/** True when a key press belongs to a form field, menu, tab or dropdown rather than to the board. */
export function keyIsTaken(e: KeyboardEvent): boolean {
  if (e.ctrlKey || e.metaKey || e.defaultPrevented) return true;
  const el = e.target as HTMLElement;
  return (
    ['INPUT', 'SELECT', 'TEXTAREA'].includes(el.tagName) ||
    !!el.closest?.('[data-slot=popover-content], [role=tab], [role=combobox], [role=listbox]')
  );
}
