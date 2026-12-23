import { usePageLoading } from './lazyPage';

/** A thin bar at the top of the window while the next page's script loads; quick loads never show it. */
export default function PageProgress() {
  const on = usePageLoading();
  return (
    <div role="status" className="pointer-events-none fixed inset-x-0 top-0 z-70">
      {on && (
        <div className="h-0.75 animate-in overflow-hidden bg-primary/20 delay-200 duration-200 fade-in fill-mode-backwards">
          <div className="h-full w-1/3 bg-primary motion-safe:animate-page-load" />
          <span className="sr-only">Loading the page…</span>
        </div>
      )}
    </div>
  );
}
