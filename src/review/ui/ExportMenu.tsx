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
    <section className="card">
      <h2>Share &amp; export</h2>
      <div className="row">
        <button onClick={() => void copy(fen, 'FEN')}>Copy FEN</button>
        <button onClick={() => void copy(buildPgn(), 'PGN')}>Copy annotated PGN</button>
        <button onClick={download}>Download PGN</button>
        <a
          className="btnlink"
          href={`https://lichess.org/analysis/standard/${fen.replace(/ /g, '_')}`}
          target="_blank"
          rel="noreferrer"
        >
          Open position on lichess ↗
        </a>
        {gameUrl && (
          <a className="btnlink" href={gameUrl} target="_blank" rel="noreferrer">
            Original game ↗
          </a>
        )}
      </div>
      <input className="fenbox" readOnly value={fen} onFocus={(e) => e.currentTarget.select()} aria-label="FEN" />
      {msg && (
        <p className="muted" style={{ marginTop: 6 }}>
          {msg}
        </p>
      )}
    </section>
  );
}
