import React from 'react';
import { ALL_CHAMPION_ROLES, ChampionRole } from '@zoonexus/content';
import type { ShopCategory, ShopTab } from '../ShopModal';

export const SHOP_CATEGORY_TABS: readonly { id: ShopCategory; label: string }[] = [
  { id: 'starter', label: 'Consumables & Starter' },
  { id: 'attack', label: 'Attack' },
  { id: 'magic', label: 'Magic' },
  { id: 'defense', label: 'Defense' },
  { id: 'mobility', label: 'Boots & Speed' },
  { id: 'all', label: 'All Items' },
];

interface ShopSidebarProps {
  activeTab: ShopTab;
  activeTabLabel: string;
  championRole: ChampionRole;
  searchQuery: string;
  onSearchChange: (q: string) => void;
  onSelectTab: (tab: ShopTab) => void;
}

export const ShopSidebar: React.FC<ShopSidebarProps> = ({
  activeTab,
  activeTabLabel,
  championRole,
  searchQuery,
  onSearchChange,
  onSelectTab,
}) => (
  <aside className="shop-sidebar">
    <input
      type="text"
      className="shop-search-input"
      placeholder={`Search in ${activeTabLabel}...`}
      value={searchQuery}
      onChange={(e) => onSearchChange(e.target.value)}
    />
    <div className="shop-sidebar-section-label">Recommended Builds</div>
    <div className="shop-category-list">
      {ALL_CHAMPION_ROLES.map((role) => {
        const isDefaultRole = role === championRole;
        return (
          <button
            key={role}
            type="button"
            className={`shop-category-btn ${activeTab === role ? 'active' : ''} ${isDefaultRole ? 'is-hero-role' : ''}`}
            onClick={() => onSelectTab(role)}
          >
            <span>{role}</span>
            {isDefaultRole && <span className="shop-tab-default-tag">Hero</span>}
          </button>
        );
      })}
    </div>

    <div className="shop-sidebar-section-label">Catalog Categories</div>
    <div className="shop-category-list">
      {SHOP_CATEGORY_TABS.map((tab) => (
        <button
          key={tab.id}
          type="button"
          className={`shop-category-btn ${activeTab === tab.id ? 'active' : ''}`}
          onClick={() => onSelectTab(tab.id)}
        >
          <span>{tab.label}</span>
        </button>
      ))}
    </div>
  </aside>
);
