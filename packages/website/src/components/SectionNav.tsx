import React from 'react';

export interface SectionDescriptor {
  id: 'overview' | 'lore' | 'heroes';
  number: string;
  label: string;
}

export const WEBSITE_SECTIONS: readonly SectionDescriptor[] = [
  { id: 'overview', number: '01', label: 'OVERVIEW' },
  { id: 'lore', number: '02', label: 'THE LORE' },
  { id: 'heroes', number: '03', label: 'HEROES' },
];

interface SectionNavProps {
  activeSection: SectionDescriptor['id'];
  onSelectSection: (id: SectionDescriptor['id']) => void;
}

export const SectionNav: React.FC<SectionNavProps> = ({ activeSection, onSelectSection }) => {
  return (
    <nav className="zn-section-rail" aria-label="Section navigation">
      <div className="zn-section-rail-track" aria-hidden="true" />
      {WEBSITE_SECTIONS.map((section) => {
        const isActive = activeSection === section.id;
        return (
          <button
            key={section.id}
            type="button"
            onClick={() => onSelectSection(section.id)}
            aria-current={isActive ? 'location' : undefined}
            className={`zn-rail-item ${isActive ? 'is-active' : ''}`}
          >
            <span className="zn-rail-text">
              <span className="zn-rail-num">{section.number}</span>
              <span className="zn-rail-label">{section.label}</span>
            </span>
            <span className="zn-rail-dot" aria-hidden="true" />
          </button>
        );
      })}
    </nav>
  );
};
