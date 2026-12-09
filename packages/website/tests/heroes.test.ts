import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { CHAMPION_REGISTRY } from '@zoonexus/content';
import { getAvailableHeroRoles, getWebsiteHeroes } from '../src/data/heroes';

const PUBLIC_DIR = resolve(__dirname, '../public');

function publicFileExists(urlPath: string): boolean {
  const clean = urlPath.replace(/^\.?\//, '');
  return existsSync(resolve(PUBLIC_DIR, clean));
}

describe('Website hero roster and asset integrity', () => {
  const heroes = getWebsiteHeroes('/');

  it('includes every champion from CHAMPION_REGISTRY', () => {
    expect(heroes.length).toBe(Object.keys(CHAMPION_REGISTRY).length);
    expect(heroes.map((h) => h.id)).toEqual(expect.arrayContaining(['kikicha', 'lily', 'ignatius']));
  });

  it('uses updated canonical hero titles', () => {
    const byId = Object.fromEntries(heroes.map((h) => [h.id, h]));
    expect(byId.kikicha?.title).toBe('The Nocturnal Hex');
    expect(byId.lily?.title).toBe('The Harvest Marksman');
    expect(byId.ignatius?.title).toBe('The Unmovable Guard');
  });

  it('derives role filter tabs dynamically', () => {
    expect(getAvailableHeroRoles(heroes)).toEqual(['ALL', 'Mage', 'Tank', 'Marksman']);
  });

  it('has valid artwork, spell icons, lore, and 5 spells on disk for every hero', () => {
    for (const hero of heroes) {
      expect(hero.lore.trim().length).toBeGreaterThan(20);
      expect(publicFileExists(hero.portraitSrc)).toBe(true);
      expect(publicFileExists(hero.iconSrc)).toBe(true);
      expect(publicFileExists(hero.abstractBgSrc)).toBe(true);
      expect(hero.spells.map((s) => s.slot)).toEqual(['P', 'Q', 'W', 'E', 'R']);

      for (const spell of hero.spells) {
        expect(spell.description.trim().length).toBeGreaterThan(0);
        expect(publicFileExists(spell.icon)).toBe(true);
      }
    }
  });

  it('contains all shared UI images, HUD frames, and promo videos on disk', () => {
    const requiredAssets = [
      'images/zoonexus.png',
      'images/zoonexus_logo_vertical.png',
      'images/splicefall_crystal.png',
      'hud/hud_portrait_frame.png',
      'hud/hud_slot_frame.png',
      'videos/zoonexus_promo_16x9.webm',
      'videos/zoonexus_promo_9x16.webm',
    ];
    for (const asset of requiredAssets) {
      expect(publicFileExists(asset)).toBe(true);
    }
  });
});
