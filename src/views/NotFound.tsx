import { Link, useLocation } from 'react-router-dom';
import Icon from '../ui/Icon';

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
        <Link className="btnlink primary" to="/">
          <Icon name="overview" />
          Go to overview
        </Link>
        <Link className="btnlink" to="/games">
          <Icon name="games" />
          Browse games
        </Link>
      </div>
    </section>
  );
}
