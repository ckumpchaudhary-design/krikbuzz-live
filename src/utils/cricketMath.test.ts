import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildPreviewAssistantAnswer,
  calculateAccuracyPercent,
  calculateEconomy,
  calculateRequiredRunRate,
  calculateRunRate,
  calculateStrikeRate,
  classifyOverRunsBucket,
  getTopScorer,
  getTotalWicketsFallen,
  oversToDecimal,
  oversToTotalBalls,
  validateLoginForm,
  validateSignupForm,
} from './cricketMath';
import { PREVIEW_MATCHES } from '../data/previewData';

test('overs conversion handles completed overs and partial balls accurately', () => {
  assert.equal(oversToTotalBalls('16.4'), 100);
  assert.equal(oversToTotalBalls('0.0'), 0);
  assert.equal(oversToTotalBalls('20'), 120);
  assert.equal(Number(oversToDecimal('10.3').toFixed(2)), 10.5);
});

test('run rate and required run rate compute correctly', () => {
  assert.equal(calculateRunRate(158, '16.4'), 9.48);
  assert.equal(calculateRunRate(0, '0.0'), 0);
  assert.equal(calculateRequiredRunRate(193, 158, '16.4', 20), 10.5);
  assert.equal(calculateRequiredRunRate(150, 155, '18.2', 20), 0);
});

test('strike rate, economy, accuracy, and over bucket classification', () => {
  assert.equal(calculateStrikeRate(68, 41), 165.9);
  assert.equal(calculateEconomy(32, '3.4'), 8.73);
  assert.equal(calculateAccuracyPercent(18, 25), 72);
  assert.equal(calculateAccuracyPercent(5, 0), 0);
  assert.equal(classifyOverRunsBucket(0), '0-5');
  assert.equal(classifyOverRunsBucket(5), '0-5');
  assert.equal(classifyOverRunsBucket(6), '6-10');
  assert.equal(classifyOverRunsBucket(10), '6-10');
  assert.equal(classifyOverRunsBucket(11), '11+');
});

test('top scorer and wickets fallen derive accurately from match dataset', () => {
  const featured = PREVIEW_MATCHES[0];
  const top = getTopScorer(featured.innings);
  assert.ok(top);
  assert.equal(top.batter.runs, 74);
  assert.equal(getTotalWicketsFallen(featured), 9);
});

test('Ask the Match preview resolver answers all three example questions', () => {
  const featured = PREVIEW_MATCHES[0];
  const topScorerAnswer = buildPreviewAssistantAnswer('Who is the top scorer?', featured);
  assert.match(topScorerAnswer, /74 runs/);

  const runRateAnswer = buildPreviewAssistantAnswer('What is the current run rate?', featured);
  assert.match(runRateAnswer, /9\.48/);

  const wicketsAnswer = buildPreviewAssistantAnswer('How many wickets have fallen?', featured);
  assert.match(wicketsAnswer, /9 wickets/);
});

test('auth validators catch empty and malformed fields', () => {
  const badLogin = validateLoginForm('not-an-email', '123');
  assert.equal(badLogin.isValid, false);
  assert.ok(badLogin.errors.email);
  assert.ok(badLogin.errors.password);

  const okLogin = validateLoginForm('fan@krikbuzz.app', 'StrongPass9');
  assert.equal(okLogin.isValid, true);

  const badSignup = validateSignupForm('A', 'fan@krikbuzz.app', 'StrongPass9');
  assert.equal(badSignup.isValid, false);
  assert.ok(badSignup.errors.name);

  const okSignup = validateSignupForm('Rohan Sharma', 'fan@krikbuzz.app', 'StrongPass9');
  assert.equal(okSignup.isValid, true);
});
