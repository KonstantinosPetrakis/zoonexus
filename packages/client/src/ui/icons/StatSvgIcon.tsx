import React from 'react';

export type StatIconKind =
  | 'ad'
  | 'ap'
  | 'armor'
  | 'mr'
  | 'as'
  | 'cdr'
  | 'crit'
  | 'ms'
  | 'range'
  | 'critDmg'
  | 'armorPen'
  | 'magicPen'
  | 'lifeSteal'
  | 'vamp'
  | 'tenacity'
  | 'hsp'
  | 'hp5'
  | 'mp5';

const STAT_ICON_COLORS: Record<StatIconKind, string> = {
  ad: '#fb923c',
  ap: '#c084fc',
  armor: '#fbbf24',
  mr: '#38bdf8',
  as: '#fde047',
  cdr: '#60a5fa',
  crit: '#f87171',
  ms: '#34d399',
  range: '#93c5fd',
  critDmg: '#fca5a5',
  armorPen: '#fdba74',
  magicPen: '#d8b4fe',
  lifeSteal: '#ef4444',
  vamp: '#e879f9',
  tenacity: '#cbd5e1',
  hsp: '#4ade80',
  hp5: '#22c55e',
  mp5: '#3b82f6',
};

export const StatSvgIcon: React.FC<{ kind: StatIconKind }> = ({ kind }) => {
  const color = STAT_ICON_COLORS[kind];
  const common = {
    width: 13,
    height: 13,
    viewBox: '0 0 16 16',
    fill: 'none',
    stroke: color,
    strokeWidth: 1.6,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    className: 'stat-svg-icon',
    'aria-hidden': true,
  };

  switch (kind) {
    case 'ad':
      return (
        <svg {...common}>
          <path d="M13 3L6 10" />
          <path d="M10.5 2.5H13.5V5.5" />
          <path d="M4 9.5L6.5 12" />
          <path d="M3 13L5 11" />
        </svg>
      );
    case 'ap':
      return (
        <svg {...common}>
          <circle cx="8" cy="8" r="3" fill={color} fillOpacity="0.25" />
          <path d="M8 1.5V3.5M8 12.5V14.5M1.5 8H3.5M12.5 8H14.5" />
          <path d="M3.6 3.6L5 5M11 11L12.4 12.4M12.4 3.6L11 5M5 11L3.6 12.4" />
        </svg>
      );
    case 'armor':
      return (
        <svg {...common}>
          <path d="M8 2L13 4V8C13 11.2 10.7 13.4 8 14.3C5.3 13.4 3 11.2 3 8V4L8 2Z" fill={color} fillOpacity="0.18" />
        </svg>
      );
    case 'mr':
      return (
        <svg {...common}>
          <path d="M8 2L13 5V11L8 14L3 11V5L8 2Z" fill={color} fillOpacity="0.18" />
          <circle cx="8" cy="8" r="1.7" fill={color} />
        </svg>
      );
    case 'as':
      return (
        <svg {...common}>
          <path d="M12.5 3.5L3.5 12.5" />
          <path d="M4.5 3.5L12.5 11.5" />
          <path d="M10.5 2.5L13.5 3.5L12.5 6.5" />
        </svg>
      );
    case 'cdr':
      return (
        <svg {...common}>
          <path d="M4.5 2.5H11.5M4.5 13.5H11.5" />
          <path d="M5 2.5C5 5.6 8 6.8 8 8C8 9.2 5 10.4 5 13.5" />
          <path d="M11 2.5C11 5.6 8 6.8 8 8C8 9.2 11 10.4 11 13.5" />
        </svg>
      );
    case 'crit':
      return (
        <svg {...common}>
          <path d="M8 1.8L9.8 6.2L14.2 8L9.8 9.8L8 14.2L6.2 9.8L1.8 8L6.2 6.2L8 1.8Z" fill={color} fillOpacity="0.22" />
        </svg>
      );
    case 'ms':
      return (
        <svg {...common}>
          <path d="M5 3V9L2.5 11.5V13.5H13.5V11.2L9.5 10L8.5 6.5V3H5Z" fill={color} fillOpacity="0.18" />
          <path d="M1.8 6.5H4.2M1.5 9H3.5" />
        </svg>
      );
    case 'range':
      return (
        <svg {...common}>
          <circle cx="8" cy="8" r="4.5" />
          <circle cx="8" cy="8" r="1.2" fill={color} />
          <path d="M8 1.5V3.5M8 12.5V14.5M1.5 8H3.5M12.5 8H14.5" />
        </svg>
      );
    case 'critDmg':
      return (
        <svg {...common}>
          <path d="M9 1.8L4 9H8.2L7 14.2L12.5 6.8H8.3L9 1.8Z" fill={color} fillOpacity="0.22" />
        </svg>
      );
    case 'armorPen':
      return (
        <svg {...common}>
          <path d="M8 2L13 4V8C13 10.9 10.9 13 8 14C5.1 13 3 10.9 3 8V4L8 2Z" />
          <path d="M4.5 12L11.5 4" />
        </svg>
      );
    case 'magicPen':
      return (
        <svg {...common}>
          <path d="M8 2L12.5 8L8 14L3.5 8L8 2Z" fill={color} fillOpacity="0.18" />
          <path d="M4 11.5L12 4.5" />
        </svg>
      );
    case 'lifeSteal':
    case 'vamp':
      return (
        <svg {...common}>
          <path d="M8 2.2C8 2.2 12.5 7 12.5 10C12.5 12.4 10.5 14 8 14C5.5 14 3.5 12.4 3.5 10C3.5 7 8 2.2 8 2.2Z" fill={color} fillOpacity="0.25" />
        </svg>
      );
    case 'tenacity':
      return (
        <svg {...common}>
          <rect x="3" y="4.5" width="4.2" height="7" rx="2" />
          <rect x="8.8" y="4.5" width="4.2" height="7" rx="2" />
          <path d="M6.8 8H9.2" />
        </svg>
      );
    case 'hsp':
      return (
        <svg {...common}>
          <path d="M8 3.2V12.8M3.2 8H12.8" strokeWidth="2.4" />
        </svg>
      );
    case 'hp5':
      return (
        <svg {...common}>
          <path d="M8 13.5C8 13.5 2.5 10 2.5 6.2C2.5 4.4 3.9 3 5.6 3C6.7 3 7.5 3.6 8 4.4C8.5 3.6 9.3 3 10.4 3C12.1 3 13.5 4.4 13.5 6.2C13.5 10 8 13.5 8 13.5Z" fill={color} fillOpacity="0.22" />
          <path d="M8 6.5V9.8M6.3 8.1H9.7" />
        </svg>
      );
    case 'mp5':
      return (
        <svg {...common}>
          <path d="M2.2 7C3.8 5.2 5.5 5.2 7 7C8.5 8.8 10.2 8.8 12.5 7" />
          <path d="M2.2 10.8C3.8 9 5.5 9 7 10.8C8.5 12.6 10.2 12.6 12.5 10.8" />
        </svg>
      );
  }
};
