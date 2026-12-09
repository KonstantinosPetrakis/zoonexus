import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {
  isChampionRoleTab,
  SHOP_CATEGORY_TABS,
  ShopModal,
} from '../src/ui/ShopModal';

function renderShop(overrides: Partial<React.ComponentProps<typeof ShopModal>> = {}): string {
  return renderToStaticMarkup(
    React.createElement(ShopModal, {
      isOpen: true,
      onClose: () => {},
      currentGold: 1500,
      championLevel: 1,
      inventory: [],
      activeElixir: null,
      canUndoShop: false,
      isOnFountain: true,
      isDead: false,
      shopError: null,
      localTeam: 'blue',
      ...overrides,
    })
  );
}

describe('ShopModal Class Recommendations & Tabs', () => {
  it('places All Items as the last browse category tab', () => {
    const lastTab = SHOP_CATEGORY_TABS[SHOP_CATEGORY_TABS.length - 1];
    expect(lastTab?.id).toBe('all');
    expect(lastTab?.label).toBe('All Items');
    expect(isChampionRoleTab('Mage')).toBe(true);
    expect(isChampionRoleTab('Marksman')).toBe(true);
    expect(isChampionRoleTab('all')).toBe(false);
  });

  it('defaults to the hero role tab with Starting, Early, Core, and Defensive sections', () => {
    const html = renderShop({ championRole: 'Mage', championName: 'Kikicha' });
    expect(html).toContain('Mage Recommended • Kikicha');
    expect(html).toContain('Starting &amp; Consumables');
    expect(html).toContain('Early Items');
    expect(html).toContain('Core Items');
    expect(html).toContain('Defensive &amp; Situational');
    expect(html).toContain('Blossom Signet');
  });

  it('shows Offensive &amp; Utility alternatives for Tank and Support tabs', () => {
    const tankHtml = renderShop({ championRole: 'Tank', initialTab: 'Tank' });
    expect(tankHtml).toContain('Tank Recommended');
    expect(tankHtml).toContain('Offensive &amp; Utility');
    expect(tankHtml).toContain('Ember-Straw Mantle');

    const supportHtml = renderShop({ championRole: 'Support', initialTab: 'Support' });
    expect(supportHtml).toContain('Support Recommended');
    expect(supportHtml).toContain('Offensive &amp; Utility');
    expect(supportHtml).toContain('Wellspring Rain-Urn');
  });

  it('injects Smite jungle items across any viewed class tab when Smite is equipped', () => {
    const html = renderShop({
      championRole: 'Mage',
      championName: 'Kikicha',
      initialTab: 'Marksman',
      hasSmite: true,
    });
    expect(html).toContain('Marksman Recommended');
    expect(html).toContain('Smite Included');
    expect(html).toContain('Burrowing Billhook');
    expect(html).toContain('Sluice-Stalker Blade');
    expect(html).toContain('Sluiceblade Bloodspike');
  });

  it('renders All Items catalog when the last tab is active', () => {
    const html = renderShop({ initialTab: 'all' });
    expect(html).toContain('Tri-Harvest Crest');
    expect(html).not.toContain('Starting &amp; Consumables');
  });
});
