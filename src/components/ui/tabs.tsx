import * as React from 'react';
import { cn } from '@/lib/utils';
import { Tabs as TabsPrimitive } from 'radix-ui';

function Tabs({ className, ...props }: React.ComponentProps<typeof TabsPrimitive.Root>) {
  return <TabsPrimitive.Root data-slot="tabs" className={cn('flex flex-col gap-2', className)} {...props} />;
}

/** Pill-shaped tab strip on a sunken track. `small` is the compact one used inside panels. */
function TabsList({
  className,
  small = false,
  ...props
}: React.ComponentProps<typeof TabsPrimitive.List> & { small?: boolean }) {
  return (
    <TabsPrimitive.List
      data-slot="tabs-list"
      data-size={small ? 'small' : undefined}
      className={cn('group/tabs-list flex gap-0.5 rounded-xl bg-muted p-1 data-[size=small]:p-0.75', className)}
      {...props}
    />
  );
}

function TabsTrigger({ className, ...props }: React.ComponentProps<typeof TabsPrimitive.Trigger>) {
  return (
    <TabsPrimitive.Trigger
      data-slot="tabs-trigger"
      className={cn(
        'min-w-0 flex-1 cursor-pointer rounded-[9px] border-0 bg-transparent px-2 py-1.5 text-sm font-medium whitespace-nowrap text-muted-foreground outline-none group-data-[size=small]/tabs-list:flex-none group-data-[size=small]/tabs-list:px-2.5 group-data-[size=small]/tabs-list:py-0.75 hover:bg-transparent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50 data-[state=active]:bg-card data-[state=active]:font-semibold data-[state=active]:text-foreground data-[state=active]:shadow-sm',
        className,
      )}
      {...props}
    />
  );
}

function TabsContent({ className, ...props }: React.ComponentProps<typeof TabsPrimitive.Content>) {
  return (
    <TabsPrimitive.Content
      data-slot="tabs-content"
      className={cn(
        'flex-1 rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset',
        className,
      )}
      {...props}
    />
  );
}

export { Tabs, TabsList, TabsTrigger, TabsContent };
