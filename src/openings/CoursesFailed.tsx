import { useState } from 'react';
import { EmptyState } from '@/components/page-header';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import Icon from '../ui/Icon';

/** The opening lines could not be loaded: a dropped connection, or files replaced by a newer version of the app. */
export default function CoursesFailed({ retry }: { retry: () => void }) {
  const [tried, setTried] = useState(false);
  return (
    <Card className="p-0 max-sm:p-0">
      <EmptyState
        title="Couldn't load the openings"
        className="max-sm:p-4"
        actions={
          <>
            <Button
              onClick={() => {
                setTried(true);
                retry();
              }}
            >
              <Icon name="retry" />
              Try again
            </Button>
            {tried && (
              <Button variant="outline" onClick={() => window.location.reload()}>
                Reload the page
              </Button>
            )}
          </>
        }
      >
        {tried
          ? 'It failed again. If you are online, the app may have been updated: reload the page.'
          : 'Check your connection, then try again.'}
      </EmptyState>
    </Card>
  );
}
