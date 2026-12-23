import { useAnnouncement } from './announce';

/** The one live region for `announce()`; mounted once, in App. */
export default function Status() {
  return (
    <p className="sr-only" role="status">
      {useAnnouncement()}
    </p>
  );
}
