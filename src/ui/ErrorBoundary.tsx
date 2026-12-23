import { Component, useState, type ReactNode } from 'react';
import { logError } from '../errorLog';
import { downloadBackup } from './backupReminder';
import Icon from './Icon';
import { PageLoadError } from './lazyPage';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { EmptyState } from '@/components/page-header';

const messageOf = (e: unknown) => (e instanceof Error ? e.message : String(e)) || 'Unknown error';

/** The page's script did not arrive: usually an old tab after an update, whose files are gone. */
function NotLoaded() {
  return (
    <Card flush role="alert">
      <EmptyState
        title="This page didn't load"
        actions={
          <Button onClick={() => location.reload()}>
            <Icon name="retry" />
            Reload
          </Button>
        }
      >
        {navigator.onLine
          ? 'Chess Stats may have been updated since you opened it. Reload to get the new version.'
          : 'You are offline. Connect to the internet, then reload.'}
      </EmptyState>
    </Card>
  );
}

/** Uses nothing that may be the broken part: no router, no database hooks. */
function Failed({ error, page }: { error: unknown; page: boolean }) {
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  async function save() {
    setBusy(true);
    setStatus('Preparing the backup…');
    try {
      await downloadBackup();
      setStatus('Backup exported.');
    } catch (e) {
      setStatus(`Export failed: ${messageOf(e)}`);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Card flush role="alert">
      <EmptyState
        title={page ? 'This page stopped working' : 'Chess Stats stopped working'}
        actions={
          <>
            <Button onClick={() => location.reload()}>
              <Icon name="retry" />
              Reload
            </Button>
            <Button variant="outline" onClick={() => void save()} disabled={busy}>
              <Icon name="database" />
              Export backup
            </Button>
          </>
        }
      >
        Your games are still stored in this browser. Reload to try again{page && ', or open another page'}.
      </EmptyState>
      <div className="-mt-8 px-4 pb-10 text-center text-sm text-muted-foreground">
        <p aria-live="polite">{status}</p>
        <p className="mt-2 text-xs break-words">Error: {messageOf(error)}</p>
      </div>
    </Card>
  );
}

interface Props {
  children: ReactNode;
  /** `page`: inside the shell, so the navigation still works. `app`: the last resort around everything. */
  level: 'page' | 'app';
  /** A change (another page opened) clears the error. */
  resetKey?: string;
}

/** Shows a message with Reload and Export backup instead of a blank app when rendering throws. */
export default class ErrorBoundary extends Component<Props, { failed: boolean; error: unknown }> {
  state = { failed: false, error: undefined as unknown };

  static getDerivedStateFromError(error: unknown) {
    return { failed: true, error };
  }

  componentDidCatch(error: unknown) {
    logError(error);
  }

  componentDidUpdate(prev: Props, prevState: { failed: boolean }) {
    // not for the update that failed: opening a page that breaks changes the key too
    if (this.state.failed && prevState.failed && prev.resetKey !== this.props.resetKey)
      this.setState({ failed: false, error: undefined });
  }

  render() {
    if (!this.state.failed) return this.props.children;
    const page = this.props.level === 'page';
    if (page && this.state.error instanceof PageLoadError) return <NotLoaded />;
    const view = <Failed error={this.state.error} page={page} />;
    return page ? view : <main className="mx-auto max-w-160 px-3 py-16">{view}</main>;
  }
}
