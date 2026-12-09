import { mobaToMeters } from '../config';

/**
 * Duration (seconds) an unseen attacker stays revealed after attacking an enemy unit.
 * Mirrors League of Legends fog-of-war / brush reveal decay window.
 */
export const ATTACK_REVEAL_DURATION_SECONDS = 4.5;

/**
 * Radius (MOBA design units) of the localized vision bubble granted around an attacker
 * when attacking an enemy from Fog of War or an unrevealed bush.
 */
export const ATTACK_REVEAL_RADIUS_MOBA = 400;

/**
 * Localized attack reveal radius converted into physical world meters.
 */
export const ATTACK_REVEAL_RADIUS_METERS = mobaToMeters(ATTACK_REVEAL_RADIUS_MOBA);

/**
 * Spatial cell resolution (meters) for the client Fog of War visibility mask texture.
 */
export const FOW_GRID_CELL_SIZE_METERS = 1.5;
