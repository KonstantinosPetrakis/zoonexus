import React, { useMemo, useState } from 'react';
import { ChampionRole } from '@zoonexus/content';
import { assetUrl } from '../data/assets';
import { getAvailableHeroRoles, getWebsiteHeroes, WebsiteHero } from '../data/heroes';

export const HeroesSection: React.FC = () => {
  const heroes = useMemo(() => getWebsiteHeroes(), []);
  const roles = useMemo(() => getAvailableHeroRoles(heroes), [heroes]);

  const [roleFilter, setRoleFilter] = useState<'ALL' | ChampionRole>('ALL');
  const [selectedId, setSelectedId] = useState<string>(() => heroes[0]?.id ?? 'kikicha');

  const filteredHeroes = useMemo(
    () => (roleFilter === 'ALL' ? heroes : heroes.filter((h) => h.role === roleFilter)),
    [heroes, roleFilter]
  );

  const selectedHero: WebsiteHero | undefined =
    heroes.find((h) => h.id === selectedId) ?? filteredHeroes[0] ?? heroes[0];

  const handleSelectRole = (nextRole: 'ALL' | ChampionRole) => {
    setRoleFilter(nextRole);
    if (nextRole === 'ALL') return;
    const match = heroes.find((h) => h.role === nextRole);
    if (match && selectedHero?.role !== nextRole) {
      setSelectedId(match.id);
    }
  };

  if (!selectedHero) return null;

  return (
    <section id="heroes" className="zn-section zn-heroes" aria-label="Heroes and Abilities">
      <div className="zn-heroes-bg-stack" aria-hidden="true">
        {heroes.map((hero) => (
          <img
            key={hero.id}
            src={hero.abstractBgSrc}
            alt=""
            className={`zn-heroes-bg-img ${hero.id === selectedHero.id ? 'is-active' : ''}`}
          />
        ))}
        <div className="zn-heroes-bg-scrim" />
      </div>

      <div className="zn-heroes-stage">
        {/* LEFT COLUMN: ROLE FILTER + VERTICAL PORTRAIT PICKER */}
        <div className="zn-hero-picker-panel">
          <div className="zn-picker-header">
            <h2>CHOOSE YOUR HERO</h2>
            <p>Select a champion to explore abilities and lore</p>
          </div>

          <div className="zn-role-filters" role="tablist" aria-label="Filter heroes by role">
            {roles.map((role) => {
              const isActive = roleFilter === role;
              return (
                <button
                  key={role}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  className={`zn-role-pill ${isActive ? 'is-active' : ''}`}
                  onClick={() => handleSelectRole(role)}
                >
                  {role.toUpperCase()}
                </button>
              );
            })}
          </div>

          <div className="zn-hero-cards-grid">
            {filteredHeroes.map((hero) => {
              const isSelected = hero.id === selectedHero.id;
              return (
                <button
                  key={hero.id}
                  type="button"
                  onClick={() => setSelectedId(hero.id)}
                  className={`zn-hero-card ${isSelected ? 'is-selected' : ''}`}
                  style={{ '--hero-accent': hero.accentColor } as React.CSSProperties}
                >
                  <div className="zn-hero-card-art-wrap">
                    <img
                      src={hero.portraitSrc}
                      alt={`${hero.name} portrait`}
                      className="zn-hero-card-art"
                    />
                    <div className="zn-hero-card-vignette" aria-hidden="true" />
                    <div className="zn-hero-card-caption">
                      <span className="zn-hero-card-name">{hero.name}</span>
                      <span className="zn-hero-card-role">{hero.role}</span>
                    </div>
                  </div>
                </button>
              );
            })}
          </div>

          <div className="zn-picker-divider" aria-hidden="true" />
        </div>

        {/* RIGHT COLUMN: SELECTED HERO BIO + ABILITIES */}
        <div
          className="zn-hero-detail-panel"
          style={
            {
              '--hero-accent': selectedHero.accentColor,
              '--hero-glow': selectedHero.glowColor,
            } as React.CSSProperties
          }
        >
          <div className="zn-hero-banner">
            <img
              src={selectedHero.abstractBgSrc}
              alt=""
              aria-hidden="true"
              className="zn-hero-banner-bg"
            />
            <div className="zn-hero-banner-scrim" aria-hidden="true" />

            <div className="zn-hero-banner-inner">
              <div className="zn-hero-small-avatar">
                <img
                  src={selectedHero.iconSrc}
                  alt={selectedHero.name}
                  className="zn-hero-small-avatar-img"
                />
                <img
                  src={assetUrl('hud/hud_portrait_frame.png')}
                  alt=""
                  aria-hidden="true"
                  className="zn-hero-small-avatar-frame"
                />
              </div>

              <div className="zn-hero-banner-copy">
                <h3>{selectedHero.name.toUpperCase()}</h3>
                <p className="zn-hero-banner-subtitle">
                  {selectedHero.title} • {selectedHero.role}
                </p>
                <p className="zn-hero-lore-bio">{selectedHero.lore}</p>
              </div>
            </div>
          </div>

          <div className="zn-abilities-section">
            <h4 className="zn-abilities-heading">ABILITIES OVERVIEW</h4>
            <div className="zn-abilities-list">
              {selectedHero.spells.map((spell) => (
                <div key={spell.slot} className="zn-ability-row">
                  <div className="zn-ability-icon-box">
                    <img src={spell.icon} alt={spell.name} className="zn-ability-icon-img" />
                    <img
                      src={assetUrl('hud/hud_slot_frame.png')}
                      alt=""
                      aria-hidden="true"
                      className="zn-ability-icon-frame"
                    />
                    <span className="zn-ability-key">{spell.slot}</span>
                  </div>

                  <div className="zn-ability-copy">
                    <div className="zn-ability-title-row">
                      <span className="zn-ability-name">{spell.name}</span>
                      <span className="zn-ability-slot-meta">
                        {spell.slotLabel} • {spell.cooldownLabel}
                      </span>
                    </div>
                    <p className="zn-ability-desc">{spell.description}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
};
