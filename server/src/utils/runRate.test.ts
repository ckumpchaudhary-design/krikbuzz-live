import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateRunRateFromLegalBalls,
  formatLegalBallsToOvers,
  sanitizeMatchId,
} from './runRate';

test('calculateRunRateFromLegalBalls computes exact run rate', () => {
  assert.equal(calculateRunRateFromLegalBalls(158, 100), 9.48);
  assert.equal(calculateRunRateFromLegalBalls(0, 0), 0);
  assert.equal(calculateRunRateFromLegalBalls(12, 0), 0);
});

test('formatLegalBallsToOvers converts balls to cricket overs notation', () => {
  assert.equal(formatLegalBallsToOvers(100), '16.4');
  assert.equal(formatLegalBallsToOvers(120), '20.0');
  assert.equal(formatLegalBallsToOvers(0), '0.0');
  assert.equal(formatLegalBallsToOvers(-3), '0.0');
});

test('sanitizeMatchId trims and lowercases safely', () => {
  assert.equal(sanitizeMatchId('  IND-AUS-T20-3 '), 'ind-aus-t20-3');
});
