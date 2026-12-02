import { useState } from 'react';
import type { PlayByPlayItem } from '@nba-rpg/sim-core';
import { ChevronDown, ChevronUp } from 'lucide-react';

interface PlayByPlayFeedProps {
  feed: PlayByPlayItem[];
}

/** Compact FM Broadcast Commentary Strip beneath the 2D court + expandable match log */
export function PlayByPlayFeed({ feed }: PlayByPlayFeedProps) {
  const [expanded, setExpanded] = useState(false);
  const latest = feed[0];

  return (
    <section className={`fm-ticker-bar ${expanded ? 'expanded' : ''}`} aria-label="Canlı Spiker Anlatımı">
      <div className="fm-ticker-top">
        {latest ? (
          <div className="fm-ticker-current">
            <span className="pbp-clock">
              {latest.quarter <= 4 ? `Q${latest.quarter}` : `OT${latest.quarter - 4}`} {latest.clockStr}
            </span>
            <span className="fm-ticker-text">{latest.text}</span>
          </div>
        ) : (
          <span className="fm-ticker-text">Maç başlıyor...</span>
        )}
        <button type="button" className="ticker-toggle" onClick={() => setExpanded((e) => !e)}>
          {expanded ? 'Kapat' : `Log (${feed.length})`}
          {expanded ? <ChevronDown size={12} /> : <ChevronUp size={12} />}
        </button>
      </div>

      {expanded && (
        <div className="fm-ticker-drawer">
          {feed.map((item) => {
            const qStr = item.quarter <= 4 ? `Q${item.quarter}` : `OT${item.quarter - 4}`;
            return (
              <div key={item.id} className={`pbp-item ${item.isUserInvolved ? 'user-hit' : ''}`}>
                <span className="pbp-clock">
                  {qStr} {item.clockStr}
                </span>
                <span className="pbp-text">{item.text}</span>
                <span className="pbp-score">
                  {item.scoreHome}-{item.scoreAway}
                </span>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
