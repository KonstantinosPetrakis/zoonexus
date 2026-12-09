import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActiveElixirState,
  computePurchasePlan,
  EntityInventorySlotSnapshot,
  EntitySnapshot,
  getEquivalentItemIds,
  InventorySlot,
  ItemCatalogEntry,
  MAX_ITEM_SLOTS,
  resolveEffectiveMechanics,
} from '@zoonexus/shared';
import {
  ALL_CHAMPION_ROLES,
  ChampionRole,
  getRecommendedGroupsForRole,
  ITEM_CATALOG_BY_ID,
  ITEM_MECHANICS_BY_ID,
  PURCHASABLE_ITEMS,
} from '@zoonexus/content';
import { playUiClick } from '../audio';
import { gameClient } from '../network/game_client';
import { HoveredItemTarget, ItemHoverTooltip } from './ItemHoverTooltip';
import { HoveredRecipeItem } from './ShopRecipeTree';
import { buildShopRecipeTree } from './shop_recipe_tree';
import { ShopCatalogPane } from './shop/ShopCatalogPane';
import { ShopDetailInspector } from './shop/ShopDetailInspector';
import { ShopInventoryFooter } from './shop/ShopInventoryFooter';
import { SHOP_CATEGORY_TABS, ShopSidebar } from './shop/ShopSidebar';

export type ShopCategory =
  | 'starter'
  | 'attack'
  | 'magic'
  | 'defense'
  | 'mobility'
  | 'all';

export type ShopTab = ChampionRole | ShopCategory;

export { SHOP_CATEGORY_TABS };

const CHAMPION_ROLE_SET: ReadonlySet<string> = new Set(ALL_CHAMPION_ROLES);

export function isChampionRoleTab(tab: ShopTab): tab is ChampionRole {
  return CHAMPION_ROLE_SET.has(tab);
}

export interface ShopModalProps {
  isOpen: boolean;
  onClose: () => void;
  currentGold: number;
  championLevel: number;
  championRole?: ChampionRole;
  championName?: string;
  hasSmite?: boolean;
  inventory: EntityInventorySlotSnapshot[];
  activeElixir: EntitySnapshot['activeElixir'] | null;
  canUndoShop: boolean;
  isOnFountain: boolean;
  isDead: boolean;
  shopError: string | null;
  localTeam?: 'blue' | 'red';
  initialTab?: ShopTab;
  activeTab?: ShopTab;
  onTabChange?: (tab: ShopTab) => void;
  onShopIntent?: (action: 'buy' | 'sell' | 'undo') => void;
}

function matchesSearchQuery(item: ItemCatalogEntry, normalizedQuery: string): boolean {
  if (!normalizedQuery) return true;
  return (
    item.name.toLowerCase().includes(normalizedQuery) ||
    item.plaintext.toLowerCase().includes(normalizedQuery) ||
    item.description.toLowerCase().includes(normalizedQuery) ||
    item.tags.some((t) => t.toLowerCase().includes(normalizedQuery)) ||
    item.id.includes(normalizedQuery)
  );
}

function matchesCategory(item: ItemCatalogEntry, category: ShopCategory): boolean {
  if (category === 'all') return true;
  const tags = new Set(item.tags);
  switch (category) {
    case 'starter':
      return (
        tags.has('Consumable') ||
        tags.has('Lane') ||
        tags.has('Jungle') ||
        tags.has('GoldPer')
      );
    case 'attack':
      return (
        tags.has('Damage') ||
        tags.has('CriticalStrike') ||
        tags.has('AttackSpeed') ||
        tags.has('LifeSteal') ||
        tags.has('ArmorPenetration')
      );
    case 'magic':
      return (
        tags.has('SpellDamage') ||
        tags.has('Mana') ||
        tags.has('ManaRegen') ||
        tags.has('CooldownReduction') ||
        tags.has('MagicPenetration')
      );
    case 'defense':
      return (
        tags.has('Armor') ||
        tags.has('SpellBlock') ||
        tags.has('Health') ||
        tags.has('HealthRegen') ||
        tags.has('Tenacity')
      );
    case 'mobility':
      return tags.has('Boots') || tags.has('NonbootsMovement');
  }
}

function toInventorySlots(snapshots: readonly EntityInventorySlotSnapshot[]): (InventorySlot | null)[] {
  const slots: (InventorySlot | null)[] = Array.from({ length: MAX_ITEM_SLOTS }, () => null);
  for (const snap of snapshots) {
    if (snap.slotIndex >= 0 && snap.slotIndex < MAX_ITEM_SLOTS) {
      slots[snap.slotIndex] = {
        itemId: snap.itemId,
        quantity: snap.quantity,
        charges: snap.charges,
        stacks: snap.stacks,
        cooldownRemaining: snap.cooldownRemaining,
        maxCooldown: snap.maxCooldown,
        questProgress: snap.questProgress,
        questCompleted: snap.questCompleted,
      };
    }
  }
  return slots;
}

const ShopModalContent: React.FC<ShopModalProps> = ({
  isOpen,
  onClose,
  currentGold,
  championLevel,
  championRole = 'Mage',
  championName,
  hasSmite = false,
  inventory,
  activeElixir,
  canUndoShop,
  isOnFountain,
  isDead,
  shopError,
  localTeam = 'blue',
  initialTab,
  activeTab: controlledActiveTab,
  onTabChange,
  onShopIntent,
}) => {
  const defaultTab = initialTab ?? championRole;
  const defaultFirstItem =
    getRecommendedGroupsForRole(championRole, { hasSmite })[0]?.itemIds[0] ??
    PURCHASABLE_ITEMS[0]?.id ??
    '1001';

  const [searchQuery, setSearchQuery] = useState('');
  const [internalActiveTab, setInternalActiveTab] = useState<ShopTab>(defaultTab);
  const activeTab = controlledActiveTab ?? internalActiveTab;
  const [selectedItemId, setSelectedItemId] = useState<string>(defaultFirstItem);
  const [selectedOwnedSlotIdx, setSelectedOwnedSlotIdx] = useState<number | null>(null);
  const [hoveredCatalogItem, setHoveredCatalogItem] = useState<HoveredRecipeItem | null>(null);
  const [hoveredOwnedItem, setHoveredOwnedItem] = useState<HoveredItemTarget | null>(null);

  const canTransact = isOnFountain || isDead;
  const slotsArray = useMemo(() => toInventorySlots(inventory), [inventory]);
  const ownedItemIds = useMemo(() => {
    const owned = new Set<string>();
    for (const slot of slotsArray) {
      if (!slot) continue;
      for (const eqId of getEquivalentItemIds(slot.itemId, ITEM_CATALOG_BY_ID)) {
        owned.add(eqId);
      }
    }
    if (activeElixir) {
      owned.add(activeElixir.itemId);
    }
    return owned;
  }, [slotsArray, activeElixir]);

  const elixirState: ActiveElixirState | null = useMemo(
    () =>
      activeElixir
        ? {
            itemId: activeElixir.itemId,
            expiresAtSimSec: activeElixir.remainingSec,
            durationSec: activeElixir.durationSec,
          }
        : null,
    [activeElixir]
  );

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'Escape' || e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [isOpen, onClose]);

  const normalizedQuery = searchQuery.trim().toLowerCase();
  const isRoleTab = isChampionRoleTab(activeTab);

  const recommendedSections = useMemo(() => {
    if (!isRoleTab) return [];
    return getRecommendedGroupsForRole(activeTab, { hasSmite })
      .map((group) => ({
        ...group,
        items: group.itemIds
          .map((id) => ITEM_CATALOG_BY_ID[id])
          .filter(
            (item): item is ItemCatalogEntry =>
              item !== undefined &&
              item.gold.purchasable &&
              matchesSearchQuery(item, normalizedQuery)
          ),
      }))
      .filter((group) => group.items.length > 0);
  }, [activeTab, isRoleTab, hasSmite, normalizedQuery]);

  const filteredCategoryItems = useMemo(() => {
    if (isRoleTab) return [];
    return PURCHASABLE_ITEMS.filter(
      (item) => matchesCategory(item, activeTab) && matchesSearchQuery(item, normalizedQuery)
    );
  }, [activeTab, isRoleTab, normalizedQuery]);

  const netCostByItemId = useMemo(() => {
    const map = new Map<string, number>();
    for (const item of PURCHASABLE_ITEMS) {
      const plan = computePurchasePlan({
        itemId: item.id,
        currentSlots: slotsArray,
        activeElixir: elixirState,
        currentGold: Number.MAX_SAFE_INTEGER,
        championLevel,
        catalog: ITEM_CATALOG_BY_ID,
        mechanicsById: ITEM_MECHANICS_BY_ID,
      });
      map.set(item.id, plan.ok ? plan.goldCost : item.gold.total);
    }
    return map;
  }, [slotsArray, elixirState, championLevel]);

  const getNetCost = useCallback(
    (itemId: string) =>
      netCostByItemId.get(itemId) ?? ITEM_CATALOG_BY_ID[itemId]?.gold.total ?? 0,
    [netCostByItemId]
  );

  const computeRealPlan = useCallback(
    (itemId: string) =>
      computePurchasePlan({
        itemId,
        currentSlots: slotsArray,
        activeElixir: elixirState,
        currentGold,
        championLevel,
        catalog: ITEM_CATALOG_BY_ID,
        mechanicsById: ITEM_MECHANICS_BY_ID,
      }),
    [slotsArray, elixirState, currentGold, championLevel]
  );

  const firstVisibleItem = isRoleTab
    ? recommendedSections[0]?.items[0]
    : filteredCategoryItems[0];
  const selectedEntry = ITEM_CATALOG_BY_ID[selectedItemId] ?? firstVisibleItem;
  const selectedRecipeTree = useMemo(
    () =>
      selectedEntry && selectedEntry.childItemIds.length > 0
        ? buildShopRecipeTree(selectedEntry.id, slotsArray, ITEM_CATALOG_BY_ID)
        : null,
    [selectedEntry, slotsArray]
  );
  const selectedRealPlan = selectedEntry ? computeRealPlan(selectedEntry.id) : null;
  const selectedSpec = selectedEntry
    ? resolveEffectiveMechanics(selectedEntry.id, ITEM_MECHANICS_BY_ID)
    : undefined;

  const handleBuyItem = useCallback(
    (itemId: string) => {
      onShopIntent?.('buy');
      gameClient.buyItem(itemId);
    },
    [onShopIntent]
  );

  const handleSellItem = useCallback(
    (slotIndex: number) => {
      onShopIntent?.('sell');
      gameClient.sellItem(slotIndex);
    },
    [onShopIntent]
  );

  const handleUndoShop = useCallback(() => {
    onShopIntent?.('undo');
    gameClient.undoShop();
  }, [onShopIntent]);

  const handleSelectTab = useCallback((tab: ShopTab) => {
    playUiClick();
    if (controlledActiveTab === undefined) {
      setInternalActiveTab(tab);
    }
    onTabChange?.(tab);
  }, [controlledActiveTab, onTabChange]);

  const handleSelectItem = useCallback((itemId: string) => {
    playUiClick();
    setSelectedItemId(itemId);
  }, []);

  if (!isOpen) return null;

  const selectedNetCost = selectedEntry ? getNetCost(selectedEntry.id) : 0;
  const activeTabLabel = isRoleTab
    ? activeTab
    : (SHOP_CATEGORY_TABS.find((t) => t.id === activeTab)?.label ?? 'Shop');

  return (
    <div
      className={`shop-modal-backdrop team-${localTeam}`}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="shop-modal-panel" onClick={(e) => e.stopPropagation()}>
        <header className="shop-header">
          <div className="shop-header-left">
            <h2 className="shop-title">HARVEST MARKET</h2>
            <span className={`shop-status-pill ${canTransact ? 'can-trade' : 'browse-only'}`}>
              {canTransact
                ? '✓ At Spawn — Ready to Trade'
                : '👁️ Browse Only — Return to Spawn to Buy/Sell'}
            </span>
          </div>
          <div className="shop-header-actions">
            <div className="shop-gold-pill" title="Current Gold">
              <img src="/hud/hud_gold_pouch_icon.png" alt="" className="shop-gold-pouch-img" />
              <strong>{Math.floor(currentGold)}</strong>
            </div>
            <button
              type="button"
              className="shop-btn-secondary"
              disabled={!canUndoShop || !canTransact}
              onClick={handleUndoShop}
              title={canUndoShop ? 'Refund last shop purchase or sale' : 'Nothing to undo'}
            >
              ↶ Undo
            </button>
            <button
              type="button"
              className="shop-btn-close"
              onClick={onClose}
              title="Close Shop [P / Esc]"
            >
              ✕
            </button>
          </div>
        </header>

        {shopError && <div className="shop-error-banner">{shopError}</div>}

        <div className="shop-body">
          <ShopSidebar
            activeTab={activeTab}
            activeTabLabel={activeTabLabel}
            championRole={championRole}
            searchQuery={searchQuery}
            onSearchChange={setSearchQuery}
            onSelectTab={handleSelectTab}
          />

          <ShopCatalogPane
            isRoleTab={isRoleTab}
            activeTab={activeTab}
            activeTabLabel={activeTabLabel}
            championRole={championRole}
            championName={championName}
            hasSmite={hasSmite}
            searchQuery={searchQuery}
            recommendedSections={recommendedSections}
            filteredCategoryItems={filteredCategoryItems}
            selectedItemId={selectedEntry?.id}
            currentGold={currentGold}
            ownedItemIds={ownedItemIds}
            canTransact={canTransact}
            hoveredCatalogItem={hoveredCatalogItem}
            onHoverChange={setHoveredCatalogItem}
            onSelectItem={handleSelectItem}
            onBuyItem={handleBuyItem}
            getNetCost={getNetCost}
            computeRealPlan={computeRealPlan}
          />

          <ShopDetailInspector
            selectedEntry={selectedEntry}
            selectedSpec={selectedSpec}
            selectedRecipeTree={selectedRecipeTree}
            selectedNetCost={selectedNetCost}
            selectedRealPlan={selectedRealPlan}
            ownedItemIds={ownedItemIds}
            slotsArray={slotsArray}
            selectedOwnedSlotIdx={selectedOwnedSlotIdx}
            canTransact={canTransact}
            getNetCost={getNetCost}
            computeRealPlan={computeRealPlan}
            onSelectItem={handleSelectItem}
            onBuyItem={handleBuyItem}
            onSellItem={handleSellItem}
            onClearOwnedSlotIdx={() => setSelectedOwnedSlotIdx(null)}
          />
        </div>

        <ShopInventoryFooter
          slotsArray={slotsArray}
          activeElixir={activeElixir}
          selectedOwnedSlotIdx={selectedOwnedSlotIdx}
          canTransact={canTransact}
          onSelectOwnedSlot={(idx, itemId) => {
            playUiClick();
            setSelectedOwnedSlotIdx(idx);
            setSelectedItemId(itemId);
          }}
          onSellItem={handleSellItem}
          onHoverChange={setHoveredOwnedItem}
        />
        {hoveredOwnedItem && <ItemHoverTooltip hovered={hoveredOwnedItem} />}
      </div>
    </div>
  );
};

export const ShopModal: React.FC<ShopModalProps> = React.memo((props) => {
  if (!props.isOpen) return null;
  return <ShopModalContent {...props} />;
});
