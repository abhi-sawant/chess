import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useState } from 'react';
import { Link } from 'react-router-dom';

interface Props {
  fen: string;
  /** address that opens the page at this position again */
  link?: string;
  /** address of this position on the analysis board; absent there */
  analysis?: string;
  buildPgn: () => string;
  fileName: string;
  gameUrl?: string;
}

/** Copy FEN / PGN, download annotated PGN, open position on lichess (plain link, nothing is posted). */
export default function ExportMenu({ fen, link, analysis, buildPgn, fileName, gameUrl }: Props) {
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
    <div>
      <div className="flex flex-wrap items-center gap-2.5">
        <Button variant="outline" onClick={() => void copy(fen, 'FEN')}>
          Copy FEN
        </Button>
        {link && (
          <Button variant="outline" onClick={() => void copy(link, 'Link')}>
            Copy link to this position
          </Button>
        )}
        <Button variant="outline" onClick={() => void copy(buildPgn(), 'PGN')}>
          {link ? 'Copy annotated PGN' : 'Copy PGN'}
        </Button>
        <Button variant="outline" onClick={download}>
          Download PGN
        </Button>
        {analysis && (
          <Button asChild variant="outline">
            <Link to={analysis}>Open in analysis board</Link>
          </Button>
        )}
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
        className="mt-2.5 w-full font-mono sm:text-xs"
        readOnly
        value={fen}
        onFocus={(e) => e.currentTarget.select()}
        aria-label="FEN"
      />
      {msg && <p className="mt-1.5 text-sm text-muted-foreground">{msg}</p>}
    </div>
  );
}
