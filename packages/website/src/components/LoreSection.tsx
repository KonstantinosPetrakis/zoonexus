import React from 'react';
import { assetUrl } from '../data/assets';
import { UNIVERSE_LORE } from '../data/lore';
import { ArrowDownIcon } from './OsIcons';

interface LoreSectionProps {
  onScrollToHeroes: () => void;
}

export const LoreSection: React.FC<LoreSectionProps> = ({ onScrollToHeroes }) => {
  return (
    <section id="lore" className="zn-section zn-lore" aria-label="The Universe: The Splicefall">
      <div className="zn-lore-backdrop" aria-hidden="true" />

      <div className="zn-lore-grid">
        <article className="zn-lore-card">
          <span className="zn-eyebrow">{UNIVERSE_LORE.eyebrow}</span>
          <h2 className="zn-lore-title">{UNIVERSE_LORE.title}</h2>
          <p className="zn-lore-quote">“{UNIVERSE_LORE.tagline}”</p>
          <p className="zn-lore-body">{UNIVERSE_LORE.body}</p>

          <div className="zn-shard-callout">
            <h3>{UNIVERSE_LORE.shardCalloutTitle}</h3>
            <p>{UNIVERSE_LORE.shardCalloutBody}</p>
          </div>
        </article>

        <div className="zn-crystal-stage">
          <div className="zn-crystal-frame">
            <img
              src={assetUrl('images/splicefall_crystal.png')}
              alt="Glowing cosmic emerald meteor crystal embedded in Harvest Valley"
              className="zn-crystal-img"
              loading="lazy"
            />
            <span className="zn-gem-corner zn-gem-tl" aria-hidden="true" />
            <span className="zn-gem-corner zn-gem-tr" aria-hidden="true" />
            <span className="zn-gem-corner zn-gem-bl" aria-hidden="true" />
            <span className="zn-gem-corner zn-gem-br" aria-hidden="true" />
          </div>
        </div>
      </div>

      <button type="button" className="zn-scroll-cue" onClick={onScrollToHeroes}>
        <ArrowDownIcon />
        <span>SCROLL TO DISCOVER HEROES</span>
      </button>
    </section>
  );
};
