import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Tile } from '@/components/ui/tile';
import { count_ } from '../../ui/format';
import Icon from '../../ui/Icon';
import { useCardCounts, useOldMisses } from '../store';

/**
 * Missed puzzles waiting for their review. Nothing while none is due, except with `old`: while nothing is on repeat yet
 * it points to the puzzles missed before there was a review.
 */
export default function PuzzlesDue({ old = false }: { old?: boolean }) {
  const cards = useCardCounts();
  const none = old && cards && !cards.active && !cards.known;
  const missed = useOldMisses(Boolean(none));
  if (!cards?.due && !(none && missed)) return null;
  return (
    <Card className="flex flex-wrap items-center gap-x-3.5 gap-y-2.5">
      <Tile size="lg" tone="soft">
        <Icon name="retry" />
      </Tile>
      <div className="min-w-0 flex-1 basis-48">
        <h2 className="text-base">
          {cards?.due ? `${count_(cards.due, 'puzzle')} due for review` : `You missed ${count_(missed!, 'puzzle')}`}
        </h2>
        <p className="text-sm text-muted-foreground">
          {cards?.due ? 'Missed or solved with a hint' : 'They can come back until you know them'}
        </p>
      </div>
      <Button asChild variant={cards?.due ? 'default' : 'outline'}>
        <Link to={cards?.due ? '/puzzles/review?go=1' : '/puzzles/review'}>Review</Link>
      </Button>
    </Card>
  );
}
