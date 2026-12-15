import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useState } from 'react';

interface Props {
  fen: string;
  buildPgn: () => string;
  fileName: string;
  gameUrl?: string;
}

/** Copy FEN / PGN, download annotated PGN, open position on lichess (plain link, nothing is posted). */
export default function ExportMenu({ fen, buildPgn, fileName, gameUrl }: Props) {
  const [msg, setMsg] = useState('');
  const flash = (s: string) => {
    setMsg(s);
    setTimeout(() => setMsg(''), 1800);
  };
  const copy = async (text: string, what: string) => {
    try {
      await navigator.clipboard.writeText(text);
      flash(`${what} copied`);
    } catch {
      flash('Copy failed');
    }
  };
  const download = () => {
    const url = URL.createObjectURL(new Blob([buildPgn()], { type: 'application/x-chess-pgn' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    a.click();
    URL.revokeObjectURL(url);
    flash('PGN downloaded');
  };
  return (
    <Card>
      <h2>Share &amp; export</h2>
      <div className="flex flex-wrap items-center gap-2.5">
        <Button variant="outline" onClick={() => void copy(fen, 'FEN')}>
          Copy FEN
        </Button>
        <Button variant="outline" onClick={() => void copy(buildPgn(), 'PGN')}>
          Copy annotated PGN
        </Button>
        <Button variant="outline" onClick={download}>
          Download PGN
        </Button>
        <Button asChild variant="outline">
          <a href={`https://lichess.org/analysis/standard/${fen.replace(/ /g, '_')}`} target="_blank" rel="noreferrer">
            Open position on lichess ↗
          </a>
        </Button>
        {gameUrl && (
          <Button asChild variant="outline">
            <a href={gameUrl} target="_blank" rel="noreferrer">
              Original game ↗
            </a>
          </Button>
        )}
      </div>
      <Input
        className="mt-2.5 w-full font-mono text-xs"
        readOnly
        value={fen}
        onFocus={(e) => e.currentTarget.select()}
        aria-label="FEN"
      />
      {msg && <p className="mt-1.5 text-sm text-muted-foreground">{msg}</p>}
    </Card>
  );
}
