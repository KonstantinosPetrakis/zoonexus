import React, { useEffect, useRef, useState } from 'react';
import { PurchasePlanResult, resolveEffectiveMechanics } from '@zoonexus/shared';
import { ITEM_CATALOG_BY_ID, ITEM_MECHANICS_BY_ID } from '@zoonexus/content';
import { ShopRecipeTreeNode } from './shop_recipe_tree';

export interface HoveredRecipeItem {
  nodeKey: string;
  itemId: string;
  anchorRect: DOMRect;
}

const DOUBLE_CLICK_DISAMBIGUATION_MS = 220;

function findNodeByKey(
  node: ShopRecipeTreeNode,
  key: string
): ShopRecipeTreeNode | undefined {
  if (node.key === key) return node;
  for (const child of node.children) {
    const found = findNodeByKey(child, key);
    if (found) return found;
  }
  return undefined;
}

interface ShopRecipeTreeProps {
  rootNode: ShopRecipeTreeNode;
  selectedItemId: string;
  canTransact: boolean;
  computeNetCost: (itemId: string) => number;
  computeRealPlan: (itemId: string) => PurchasePlanResult;
  onSelectItem: (itemId: string) => void;
  onBuyItem: (itemId: string) => void;
}

const TOOLTIP_WIDTH_PX = 270;
const TOOLTIP_OFFSET_PX = 10;

export function computeTooltipPosition(
  anchorRect: DOMRect,
  tooltipWidth = TOOLTIP_WIDTH_PX,
  estimatedHeight = 300
): { top: number; left: number } {
  const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
  const vh = typeof window !== 'undefined' ? window.innerHeight : 720;

  let left = anchorRect.left - tooltipWidth - TOOLTIP_OFFSET_PX;
  if (left < 12) {
    left = Math.min(vw - tooltipWidth - 12, anchorRect.right + TOOLTIP_OFFSET_PX);
  }
  const top = Math.max(12, Math.min(vh - estimatedHeight, anchorRect.top - 12));
  return { top, left };
}

export const ShopItemHoverTooltip: React.FC<{
  hovered: HoveredRecipeItem;
  ownedState: 'none' | 'direct' | 'ancestor';
  canTransact: boolean;
  computeNetCost: (itemId: string) => number;
  computeRealPlan: (itemId: string) => PurchasePlanResult;
}> = ({ hovered, ownedState, canTransact, computeNetCost, computeRealPlan }) => {
  const entry = ITEM_CATALOG_BY_ID[hovered.itemId];
  if (!entry) return null;

  const spec = resolveEffectiveMechanics(entry.id, ITEM_MECHANICS_BY_ID);
  const netCost = computeNetCost(entry.id);
  const realPlan = computeRealPlan(entry.id);
  const pos = computeTooltipPosition(hovered.anchorRect);

  return (
    <div
      className="shop-hover-tooltip"
      style={{ top: `${pos.top}px`, left: `${pos.left}px`, width: `${TOOLTIP_WIDTH_PX}px` }}
    >
      <div className="shop-hover-tooltip-head">
        <img src={entry.icon} alt={entry.name} className="shop-hover-tooltip-icon" />
        <div className="shop-hover-tooltip-meta">
          <div className="shop-hover-tooltip-name">{entry.name}</div>
          <div className="shop-hover-tooltip-cost">
            Cost: <strong>{netCost}g</strong>
            {netCost < entry.gold.total && (
              <span className="shop-price-discount"> (Base {entry.gold.total}g)</span>
            )}
            {' • '}Sell: {entry.gold.sell}g
          </div>
        </div>
        {ownedState !== 'none' && (
          <span className="shop-hover-owned-badge">
            {ownedState === 'direct' ? 'Owned ✓' : 'Covered ✓'}
          </span>
        )}
      </div>

      {entry.plaintext && <div className="shop-hover-tooltip-plaintext">{entry.plaintext}</div>}

      <div className="shop-hover-tooltip-desc">
        {entry.description.split('\n').map((line, i) => (
          <p key={i}>{line}</p>
        ))}
      </div>

      {spec?.active && (
        <div className="shop-hover-tooltip-active">
          Active [1–6] • CD: {spec.active.cooldownSeconds}s
        </div>
      )}

      {canTransact && !realPlan.ok && ownedState === 'none' && (
        <div className="shop-hover-tooltip-warn">{realPlan.reason}</div>
      )}

      <div className="shop-hover-tooltip-hint">
        Click to inspect • {canTransact ? 'Double-click to buy' : 'Return to spawn to buy'}
      </div>
    </div>
  );
};

interface BranchProps {
  node: ShopRecipeTreeNode;
  selectedItemId: string;
  computeNetCost: (itemId: string) => number;
  onHoverStart: (item: HoveredRecipeItem) => void;
  onHoverEnd: () => void;
  onNodeClick: (e: React.MouseEvent<HTMLButtonElement>, itemId: string) => void;
  onNodeDoubleClick: (itemId: string) => void;
}

const RecipeTreeBranch: React.FC<BranchProps> = ({
  node,
  selectedItemId,
  computeNetCost,
  onHoverStart,
  onHoverEnd,
  onNodeClick,
  onNodeDoubleClick,
}) => {
  const isOwned = node.ownedDirectly || node.satisfiedByAncestor;
  const netCost = computeNetCost(node.itemId);
  const isSelected = node.itemId === selectedItemId;

  return (
    <div className="shop-tree-node-wrap">
      <button
        type="button"
        className={`shop-tree-node ${isSelected ? 'selected' : ''} ${node.ownedDirectly ? 'owned' : ''} ${node.satisfiedByAncestor ? 'covered' : ''}`}
        onClick={(e) => onNodeClick(e, node.itemId)}
        onDoubleClick={() => onNodeDoubleClick(node.itemId)}
        onMouseEnter={(e) =>
          onHoverStart({
            nodeKey: node.key,
            itemId: node.itemId,
            anchorRect: e.currentTarget.getBoundingClientRect(),
          })
        }
        onMouseLeave={onHoverEnd}
      >
        <div className="shop-tree-node-icon-box">
          <img src={node.entry.icon} alt={node.entry.name} className="shop-tree-node-icon" />
          {isOwned && <span className="shop-tree-owned-check">✓</span>}
        </div>
        <span className="shop-tree-node-cost">
          {isOwned ? 'Owned' : `${netCost}g`}
        </span>
      </button>

      {node.children.length > 0 && (
        <>
          <div className="shop-tree-stem-down" />
          <div className="shop-tree-children">
            {node.children.map((child) => (
              <div key={child.key} className="shop-tree-branch">
                <RecipeTreeBranch
                  node={child}
                  selectedItemId={selectedItemId}
                  computeNetCost={computeNetCost}
                  onHoverStart={onHoverStart}
                  onHoverEnd={onHoverEnd}
                  onNodeClick={onNodeClick}
                  onNodeDoubleClick={onNodeDoubleClick}
                />
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
};

export function useShopClickOrDoubleClick(params: {
  selectedItemId: string;
  canTransact: boolean;
  onSelectItem: (itemId: string) => void;
  onBuyItem: (itemId: string) => void;
}) {
  const { selectedItemId, canTransact, onSelectItem, onBuyItem } = params;
  const pendingInspectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearPendingInspect = () => {
    if (pendingInspectTimerRef.current !== null) {
      clearTimeout(pendingInspectTimerRef.current);
      pendingInspectTimerRef.current = null;
    }
  };

  useEffect(() => clearPendingInspect, []);

  const handleItemClick = (e: React.MouseEvent<HTMLButtonElement>, itemId: string) => {
    clearPendingInspect();
    if (e.detail >= 2 || itemId === selectedItemId) return;
    pendingInspectTimerRef.current = setTimeout(() => {
      pendingInspectTimerRef.current = null;
      onSelectItem(itemId);
    }, DOUBLE_CLICK_DISAMBIGUATION_MS);
  };

  const handleItemDoubleClick = (itemId: string) => {
    clearPendingInspect();
    if (canTransact) {
      onBuyItem(itemId);
    }
  };

  return { handleItemClick, handleItemDoubleClick };
}

export const ShopRecipeTree: React.FC<ShopRecipeTreeProps> = ({
  rootNode,
  selectedItemId,
  canTransact,
  computeNetCost,
  computeRealPlan,
  onSelectItem,
  onBuyItem,
}) => {
  const [hoveredItem, setHoveredItem] = useState<HoveredRecipeItem | null>(null);
  const { handleItemClick, handleItemDoubleClick } = useShopClickOrDoubleClick({
    selectedItemId,
    canTransact,
    onSelectItem,
    onBuyItem,
  });

  const hoveredNode = hoveredItem ? findNodeByKey(rootNode, hoveredItem.nodeKey) : undefined;
  const hoveredOwnedState: 'none' | 'direct' | 'ancestor' = hoveredNode?.ownedDirectly
    ? 'direct'
    : hoveredNode?.satisfiedByAncestor
      ? 'ancestor'
      : 'none';

  return (
    <div className="shop-recipe-tree-scroll" onMouseLeave={() => setHoveredItem(null)}>
      <div className="shop-recipe-tree-canvas">
        <RecipeTreeBranch
          node={rootNode}
          selectedItemId={selectedItemId}
          computeNetCost={computeNetCost}
          onHoverStart={setHoveredItem}
          onHoverEnd={() => setHoveredItem(null)}
          onNodeClick={handleItemClick}
          onNodeDoubleClick={handleItemDoubleClick}
        />
      </div>

      {hoveredItem && (
        <ShopItemHoverTooltip
          hovered={hoveredItem}
          ownedState={hoveredOwnedState}
          canTransact={canTransact}
          computeNetCost={computeNetCost}
          computeRealPlan={computeRealPlan}
        />
      )}
    </div>
  );
};

interface ShopBuildsIntoProps {
  parentItemIds: readonly string[];
  ownedItemIds: ReadonlySet<string>;
  selectedItemId: string;
  canTransact: boolean;
  computeNetCost: (itemId: string) => number;
  computeRealPlan: (itemId: string) => PurchasePlanResult;
  onSelectItem: (itemId: string) => void;
  onBuyItem: (itemId: string) => void;
}

export const ShopBuildsIntoList: React.FC<ShopBuildsIntoProps> = ({
  parentItemIds,
  ownedItemIds,
  selectedItemId,
  canTransact,
  computeNetCost,
  computeRealPlan,
  onSelectItem,
  onBuyItem,
}) => {
  const [hoveredItem, setHoveredItem] = useState<HoveredRecipeItem | null>(null);
  const { handleItemClick, handleItemDoubleClick } = useShopClickOrDoubleClick({
    selectedItemId,
    canTransact,
    onSelectItem,
    onBuyItem,
  });

  return (
    <div className="shop-recipe-chips" onMouseLeave={() => setHoveredItem(null)}>
      {parentItemIds.map((pid) => {
        const parent = ITEM_CATALOG_BY_ID[pid];
        if (!parent) return null;
        const isOwned = ownedItemIds.has(pid);
        const netCost = computeNetCost(pid);
        return (
          <button
            key={pid}
            type="button"
            className={`shop-recipe-chip ${isOwned ? 'owned' : ''}`}
            onClick={(e) => handleItemClick(e, pid)}
            onDoubleClick={() => handleItemDoubleClick(pid)}
            onMouseEnter={(e) =>
              setHoveredItem({
                nodeKey: pid,
                itemId: pid,
                anchorRect: e.currentTarget.getBoundingClientRect(),
              })
            }
            onMouseLeave={() => setHoveredItem(null)}
          >
            <img src={parent.icon} alt={parent.name} />
            <span>{isOwned ? 'Owned' : `${netCost}g`}</span>
          </button>
        );
      })}

      {hoveredItem && (
        <ShopItemHoverTooltip
          hovered={hoveredItem}
          ownedState={ownedItemIds.has(hoveredItem.itemId) ? 'direct' : 'none'}
          canTransact={canTransact}
          computeNetCost={computeNetCost}
          computeRealPlan={computeRealPlan}
        />
      )}
    </div>
  );
};
