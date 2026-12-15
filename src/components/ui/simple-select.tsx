import * as React from 'react';
import { Select, SelectContent, SelectTrigger, SelectValue } from '@/components/ui/select';

/** A shadcn Select with the usual trigger + content wired up. Children are `SelectItem`s (string values). */
function SimpleSelect({
  value,
  onValueChange,
  disabled,
  size,
  className,
  children,
  ...rest
}: {
  value: string;
  onValueChange: (value: string) => void;
  disabled?: boolean;
  size?: 'sm' | 'default';
  className?: string;
  'aria-label'?: string;
  children: React.ReactNode;
}) {
  return (
    <Select value={value} onValueChange={onValueChange} disabled={disabled}>
      <SelectTrigger size={size} className={className} aria-label={rest['aria-label']}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent position="popper" align="start">
        {children}
      </SelectContent>
    </Select>
  );
}

export { SimpleSelect };
