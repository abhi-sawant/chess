import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';

/** Shown instead of the app when the browser keeps the site from storing anything (main.tsx). */
export default function StorageBlocked() {
  return (
    <main className="mx-auto max-w-140 px-3 pt-[15vh]">
      <Card>
        <h1 className="mb-2">This browser blocks storage, which the app needs</h1>
        <p className="text-sm text-muted-foreground">
          Chess Stats keeps your games in this browser. Allow cookies and site data for this site in the browser's
          settings, then reload.
        </p>
        <p className="mt-2 text-sm text-muted-foreground">
          It works in Chrome and Edge 111, Firefox 128 and Safari 16.4, or newer.
        </p>
        <Button className="mt-3.5" onClick={() => location.reload()}>
          Reload
        </Button>
      </Card>
    </main>
  );
}
