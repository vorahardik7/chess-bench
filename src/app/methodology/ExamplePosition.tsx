'use client';

import { useState } from 'react';
import { ArrowRight, RotateCcw } from 'lucide-react';
import ChessBoard from '../components/ChessBoard';

export default function ExamplePosition({ fen }: { fen: string }) {
  const [solved, setSolved] = useState(false);
  return (
    <figure className="mx-auto w-full max-w-[320px] rounded-2xl border border-[var(--border-strong)] bg-[var(--surface)] p-3 shadow-xl">
      <div role="img" aria-label={solved ? 'White rook on e8 checkmates the king on g8.' : 'White to move. Rook on e1, black king on g8 behind three pawns.'}>
        <ChessBoard
          className="overflow-hidden rounded-lg"
          fen={solved ? '4R1k1/5ppp/8/8/8/8/5PPP/6K1 b - - 1 1' : fen}
          lastMove={solved ? ['e1', 'e8'] : []}
          shapes={solved ? [] : [{ orig: 'e1', dest: 'e8', brush: 'green' }]}
        />
      </div>
      <figcaption className="flex items-center justify-between gap-2 px-1 pt-3">
        <div aria-live="polite" className="text-sm font-medium">
          {solved ? 'Re8# · Solved' : 'Mate in one'}
          <p className="text-[13px] font-normal text-[var(--text-secondary)]">{solved ? 'Accepted: e1e8' : 'White to move'}</p>
        </div>
        <button type="button" onClick={() => setSolved(!solved)}
          className="inline-flex items-center gap-2 rounded-lg border border-[var(--accent-border)] bg-[var(--accent-light)] px-3 py-2 text-[13px] font-medium text-[var(--accent-strong)] hover:border-[var(--accent)]">
          {solved ? <>Reset <RotateCcw size={14} /></> : <>Play e1e8 <ArrowRight size={14} /></>}
        </button>
      </figcaption>
    </figure>
  );
}
