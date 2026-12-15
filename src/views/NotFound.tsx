import { Link, useLocation } from 'react-router-dom';
import Icon from '../ui/Icon';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { EmptyState } from '@/components/page-header';

/** Catch-all for paths no route matches: a stale bookmark, a mistyped URL or a game deleted on another device. */
export default function NotFound() {
  const { pathname } = useLocation();
  return (
    <Card flush>
      <EmptyState
        title="Page not found"
        actions={
          <>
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
          </>
        }
      >
        Nothing lives at <code>{pathname}</code>. The link may be old or mistyped.
      </EmptyState>
    </Card>
  );
}
