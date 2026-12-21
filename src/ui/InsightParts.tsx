import type { ReactNode } from 'react';
import { CardHeader } from '@/components/ui/card';

/** A card's title row on the Insights page: h2, a muted note, and something on the right. */
export function Head({ title, note, end }: { title: string; note?: string; end?: ReactNode }) {
  return (
    <CardHeader>
      <div>
        <h2>{title}</h2>
        {note && <p>{note}</p>}
      </div>
      {end}
    </CardHeader>
  );
}

export function SubHead({ children }: { children: ReactNode }) {
  return <h3 className="mt-5 mb-2.5 text-sm font-semibold first:mt-0">{children}</h3>;
}
