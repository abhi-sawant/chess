import { Button } from '@/components/ui/button';

/** The button under a list that starts with its first rows. */
export function ShowAll({ total, onClick, className }: { total: number; onClick: () => void; className?: string }) {
  return (
    <div className={className}>
      <Button variant="outline" size="sm" onClick={onClick}>
        Show all {total.toLocaleString()}
      </Button>
    </div>
  );
}
