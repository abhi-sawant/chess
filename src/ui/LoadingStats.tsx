import { Button } from '@/components/ui/button';

/** Shown until the facts are read (db/factsStore.ts); when that failed, says so and offers another try. */
export function LoadingStats({ failed, retry }: { failed: boolean; retry: () => void }) {
  if (!failed) return <p className="text-sm text-muted-foreground">Loading…</p>;
  return (
    <div role="alert" className="flex flex-wrap items-center gap-3">
      <p className="text-sm text-muted-foreground">Your games could not be read from this browser&apos;s storage.</p>
      <Button variant="outline" onClick={retry}>
        Try again
      </Button>
    </div>
  );
}
