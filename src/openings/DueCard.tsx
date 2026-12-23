import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Tile } from '@/components/ui/tile';
import Icon from '../ui/Icon';
import { drillHref } from './useCourses';
import { useDueDrills } from './useDue';

/** On the Overview: opening lines waiting for their review. Nothing while none is due. */
export default function DueCard() {
  const due = useDueDrills();
  if (!due?.first) return null;
  return (
    <Card className="flex flex-wrap items-center gap-x-3.5 gap-y-2.5">
      <Tile size="lg" tone="soft">
        <Icon name="book" />
      </Tile>
      <div className="min-w-0 flex-1 basis-48">
        <h2 className="text-base">
          {due.count} opening {due.count === 1 ? 'line' : 'lines'} due for review
        </h2>
        <p className="truncate text-sm text-muted-foreground">
          {due.first.name}, as {due.first.side === 'white' ? 'White' : 'Black'}
        </p>
      </div>
      <Button asChild>
        <Link to={drillHref(due.first)}>
          <Icon name="target" />
          Practise
        </Link>
      </Button>
      {due.count > 1 && (
        <Button asChild variant="outline">
          <Link to="/openings/learn">See all</Link>
        </Button>
      )}
    </Card>
  );
}
