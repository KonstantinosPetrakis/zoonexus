/**
 * Calculates champion respawn time in seconds.
 * Linearly scales from 10 seconds at 0 minutes (0:00) to 30 seconds at 30 minutes (30:00).
 * Beyond 30 minutes, caps at 30 seconds.
 *
 * @param gameElapsedSeconds Time elapsed since match start in seconds.
 * @returns Respawn delay in seconds.
 */
export function calculateRespawnTimeSeconds(gameElapsedSeconds: number): number {
  const clampedSeconds = Math.max(0, gameElapsedSeconds);
  const progressTo30Min = Math.min(1, clampedSeconds / 1800); // 1800s = 30min
  return Math.round(10 + progressTo30Min * 20);
}
