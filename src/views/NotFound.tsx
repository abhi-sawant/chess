import { Link, useLocation } from 'react-router-dom';
import Icon from '../ui/Icon';
import { Button } from '@/components/ui/button';

/** Catch-all for paths no route matches: a stale bookmark, a mistyped URL or a game deleted on another device. */
export default function NotFound() {
  const { pathname } = useLocation();
  return (
    <section className="card empty">
      <h2>Page not found</h2>
      <p className="muted">
        Nothing lives at <code>{pathname}</code>. The link may be old or mistyped.
      </p>
      <div className="row">
        <Button asChild>
          <Link to="/">
            <Icon name="overview" />
            Go to overview
          </Link>
        </Button>
        <Button asChild variant="outline">
          <Link to="/games">
            <Icon name="games" />
            Browse games
          </Link>
        </Button>
      </div>
    </section>
  );
}
