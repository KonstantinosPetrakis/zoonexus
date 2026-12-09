import React from 'react';
import { ItemCatalogEntry, PurchasePlanResult } from '@zoonexus/shared';
import { ChampionRole, RECOMMENDED_BUILDS_BY_ROLE } from '@zoonexus/content';
import { playUiHover } from '../../audio';
import { HoveredRecipeItem, ShopItemHoverTooltip } from '../ShopRecipeTree';
import type { ShopTab } from '../ShopModal';

interface ShopItemCardProps {
  item: ItemCatalogEntry;
  netCost: number;
  affordable: boolean;
  isSelected: boolean;
  isOwned: boolean;
  canTransact: boolean;
  onSelect: (itemId: string) => void;
  onBuy: (itemId: string) => void;
  onHoverStart: (hovered: HoveredRecipeItem) => void;
  onHoverEnd: () => void;
}

const ShopItemCard: React.FC<ShopItemCardProps> = ({
  item,
  netCost,
  affordable,
  isSelected,
  isOwned,
  canTransact,
  onSelect,
  onBuy,
  onHoverStart,
  onHoverEnd,
}) => {
  const hasDiscount = netCost < item.gold.total;
  return (
    <button
      type="button"
      className={`shop-item-card ${isSelected ? 'selected' : ''} ${affordable ? 'affordable' : 'unaffordable'} ${isOwned ? 'owned' : ''}`}
      onClick={() => onSelect(item.id)}
      onDoubleClick={() => {
        if (canTransact) onBuy(item.id);
      }}
      onMouseEnter={(e) => {
        playUiHover();
        onHoverStart({
          nodeKey: item.id,
          itemId: item.id,
          anchorRect: e.currentTarget.getBoundingClientRect(),
        });
      }}
      onMouseLeave={onHoverEnd}
    >
      <div className="shop-item-icon-wrap">
        <img src={item.icon} alt={item.name} className="shop-item-icon" />
        {isOwned && <span className="shop-item-owned-badge">✓</span>}
      </div>
      <span className="shop-item-name">{item.name}</span>
      <span className="shop-item-price">
        {hasDiscount && <span className="shop-price-strike">{item.gold.total}</span>}
        {netCost}g
      </span>
    </button>
  );
};

interface RecommendedSectionView {
  id: string;
  title: string;
  subtitle: string;
  items: ItemCatalogEntry[];
}

interface ShopCatalogPaneProps {
  isRoleTab: boolean;
  activeTab: ShopTab;
  activeTabLabel: string;
  championRole: ChampionRole;
  championName?: string;
  hasSmite: boolean;
  searchQuery: string;
  recommendedSections: readonly RecommendedSectionView[];
  filteredCategoryItems: readonly ItemCatalogEntry[];
  selectedItemId?: string;
  currentGold: number;
  ownedItemIds: ReadonlySet<string>;
  canTransact: boolean;
  hoveredCatalogItem: HoveredRecipeItem | null;
  onHoverChange: (hovered: HoveredRecipeItem | null) => void;
  onSelectItem: (itemId: string) => void;
  onBuyItem: (itemId: string) => void;
  getNetCost: (itemId: string) => number;
  computeRealPlan: (itemId: string) => PurchasePlanResult;
}

export const ShopCatalogPane: React.FC<ShopCatalogPaneProps> = ({
  isRoleTab,
  activeTab,
  activeTabLabel,
  championRole,
  championName,
  hasSmite,
  searchQuery,
  recommendedSections,
  filteredCategoryItems,
  selectedItemId,
  currentGold,
  ownedItemIds,
  canTransact,
  hoveredCatalogItem,
  onHoverChange,
  onSelectItem,
  onBuyItem,
  getNetCost,
  computeRealPlan,
}) => {
  const renderItemCard = (item: ItemCatalogEntry) => {
    const netCost = getNetCost(item.id);
    const affordable = currentGold >= netCost && computeRealPlan(item.id).ok;
    return (
      <ShopItemCard
        key={item.id}
        item={item}
        netCost={netCost}
        affordable={affordable}
        isSelected={selectedItemId === item.id}
        isOwned={ownedItemIds.has(item.id)}
        canTransact={canTransact}
        onSelect={onSelectItem}
        onBuy={onBuyItem}
        onHoverStart={onHoverChange}
        onHoverEnd={() => onHoverChange(null)}
      />
    );
  };

  return (
    <main
      className="shop-catalog-pane"
      onMouseLeave={() => onHoverChange(null)}
      onScroll={() => onHoverChange(null)}
    >
      {isRoleTab ? (
        <div className="shop-rec-view">
          <div className="shop-rec-banner">
            <div>
              <div className="shop-rec-banner-title">
                {activeTab} Recommended
                {activeTab === championRole && championName ? ` • ${championName}` : ''}
              </div>
              <div className="shop-rec-banner-sub">
                {RECOMMENDED_BUILDS_BY_ROLE[activeTab as ChampionRole].summary}
              </div>
            </div>
            {hasSmite && (
              <span className="shop-rec-smite-badge" title="Smite equipped: Jungle items included">
                Smite Included
              </span>
            )}
          </div>

          {recommendedSections.map((section) => (
            <section key={section.id} className="shop-rec-section">
              <div className="shop-rec-section-header">
                <h3 className="shop-rec-section-title">{section.title}</h3>
                <span className="shop-rec-section-sub">{section.subtitle}</span>
              </div>
              <div className="shop-item-grid">{section.items.map(renderItemCard)}</div>
            </section>
          ))}

          {recommendedSections.length === 0 && (
            <div className="shop-empty-hint">
              No items match "{searchQuery}" in {activeTab}.
            </div>
          )}
        </div>
      ) : (
        <div className="shop-item-grid">
          {filteredCategoryItems.map(renderItemCard)}
          {filteredCategoryItems.length === 0 && (
            <div className="shop-empty-hint">
              No items match "{searchQuery}" in {activeTabLabel}.
            </div>
          )}
        </div>
      )}

      {hoveredCatalogItem && (
        <ShopItemHoverTooltip
          hovered={hoveredCatalogItem}
          ownedState={ownedItemIds.has(hoveredCatalogItem.itemId) ? 'direct' : 'none'}
          canTransact={canTransact}
          computeNetCost={getNetCost}
          computeRealPlan={computeRealPlan}
        />
      )}
    </main>
  );
};
