import { MenuDrawer } from '../../ui/Sidebar';
import { useNarrow } from '../../ui/useNarrow';

/** The menu button in a board page's own header, for the very low windows where App.tsx hides the top bar. */
export default function ShortMenu() {
  return useNarrow() ? (
    <span className="hidden shrink-0 review-short:contents">
      <MenuDrawer />
    </span>
  ) : null;
}
