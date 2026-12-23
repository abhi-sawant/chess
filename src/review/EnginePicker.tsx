import { cn } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { useEffect, useEffectEvent, useRef } from 'react';
import { DEFAULT_ENGINE, ENGINES, unavailableReason, type EngineId } from '../engine/engines';
import { fullEngine, useFullEngine } from '../engine/engineDownload';

interface Props {
  value: EngineId;
  onChange: (id: EngineId) => void;
  disabled?: boolean;
}

export default function EnginePicker({ value, onChange, disabled }: Props) {
  const { cached: fullCached, progress, error } = useFullEngine();

  useEffect(() => {
    void fullEngine.check();
  }, []);

  // whoever is waiting for the download gets the engine selected when it is there
  const waited = useRef(!!progress);
  const select = useEffectEvent(() => onChange('full'));
  useEffect(() => {
    if (progress) waited.current = true;
    else if (waited.current) {
      waited.current = false;
      if (fullCached) select();
    }
  }, [progress, fullCached]);

  // a selected engine that turns out unusable falls back to the default
  useEffect(() => {
    if (unavailableReason(value) || (value === 'full' && fullCached === false)) {
      if (value !== DEFAULT_ENGINE) onChange(DEFAULT_ENGINE);
    }
  }, [value, fullCached, onChange]);

  async function remove() {
    await fullEngine.remove();
    if (value === 'full') onChange(DEFAULT_ENGINE);
  }

  return (
    <div className="grid gap-1.5">
      {(Object.keys(ENGINES) as EngineId[]).map((id) => {
        const e = ENGINES[id];
        const blocked = unavailableReason(id);
        const needsDownload = e.optIn && fullCached === false;
        const unusable = !!blocked || needsDownload;
        return (
          <label
            key={id}
            className={cn('flex items-start gap-2', blocked && 'opacity-55')}
            title={blocked ?? undefined}
          >
            <input
              type="radio"
              name="engine"
              checked={value === id}
              disabled={disabled || unusable}
              onChange={() => onChange(id)}
              className="mt-1"
            />
            <span>
              {e.label} <Badge variant="tag">{e.sizeMB} MB</Badge>
              <br />
              <span className="text-xs text-muted-foreground">{blocked ?? e.description}</span>
              {e.optIn && (
                <span className="mt-1 block">
                  {progress ? (
                    <>
                      <progress value={progress.loaded} max={progress.total} className="w-50" />{' '}
                      <span className="text-xs text-muted-foreground">
                        {Math.round(progress.loaded / 1048576)} / {Math.round(progress.total / 1048576)} MB
                      </span>{' '}
                      <Button variant="link" onClick={() => fullEngine.cancel()}>
                        Cancel
                      </Button>
                    </>
                  ) : fullCached ? (
                    <Button variant="link" disabled={disabled} onClick={() => void remove()}>
                      Downloaded · remove
                    </Button>
                  ) : (
                    <Button
                      variant="outline"
                      disabled={disabled || fullCached === null}
                      onClick={() => void fullEngine.start()}
                    >
                      Download (~94 MB)
                    </Button>
                  )}
                </span>
              )}
            </span>
          </label>
        );
      })}
      {error && <p className="text-destructive">{error}</p>}
    </div>
  );
}
