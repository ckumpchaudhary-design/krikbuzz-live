/**
 * Pure backend cricket calculation utilities.
 */

export function calculateRunRateFromLegalBalls(runs: number, legalBalls: number): number {
  if (runs < 0 || legalBalls <= 0) return 0;
  const overs = legalBalls / 6;
  return Number((runs / overs).toFixed(2));
}

export function formatLegalBallsToOvers(legalBalls: number): string {
  if (legalBalls <= 0) return '0.0';
  const completedOvers = Math.floor(legalBalls / 6);
  const remainingBalls = legalBalls % 6;
  return `${completedOvers}.${remainingBalls}`;
}

export function sanitizeMatchId(raw: string): string {
  return raw.trim().toLowerCase();
}
