import { ButtonGroup, ButtonGroupItem } from '@/components/ui/button-group';
import { METHOD_INFO, REVIEW_METHODS, type ReviewMethod } from './methods';

interface Props {
  value: ReviewMethod;
  onChange: (m: ReviewMethod) => void;
  disabled?: boolean;
  /** short labels and no sentence describing the selected method */
  compact?: boolean;
}

/** The review method: how moves are classified and accuracy is counted. */
export default function MethodPicker({ value, onChange, disabled, compact }: Props) {
  return (
    <div className="grid gap-1.5">
      <ButtonGroup aria-label="Review method">
        {REVIEW_METHODS.map((m) => (
          <ButtonGroupItem
            key={m}
            active={value === m}
            disabled={disabled}
            onClick={() => onChange(m)}
            title={compact ? METHOD_INFO[m].description : undefined}
          >
            {compact ? METHOD_INFO[m].short : METHOD_INFO[m].label}
          </ButtonGroupItem>
        ))}
      </ButtonGroup>
      {!compact && <p className="m-0 text-xs text-muted-foreground">{METHOD_INFO[value].description}</p>}
    </div>
  );
}
