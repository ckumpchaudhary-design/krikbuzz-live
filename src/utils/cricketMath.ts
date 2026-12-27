import {
  AuthValidationResult,
  BattingEntry,
  CricketMatch,
  InningsScorecard,
  OverPredictionOptionId,
} from '../types/cricket';

/**
 * Converts cricket overs notation (e.g. "16.4") into decimal overs (e.g. 16.6667).
 * Returns 0 for invalid or negative inputs.
 */
export function oversToDecimal(overs: string | number): number {
  const raw = typeof overs === 'number' ? overs.toString() : overs.trim();
  if (!raw) return 0;

  const parts = raw.split('.');
  const completedOvers = Number.parseInt(parts[0], 10);
  if (!Number.isFinite(completedOvers) || completedOvers < 0) return 0;

  const ballsPart = parts[1] ? Number.parseInt(parts[1].slice(0, 1), 10) : 0;
  const clampedBalls = Number.isFinite(ballsPart) ? Math.min(Math.max(ballsPart, 0), 5) : 0;

  return completedOvers + clampedBalls / 6;
}

export function oversToTotalBalls(overs: string | number): number {
  const raw = typeof overs === 'number' ? overs.toString() : overs.trim();
  if (!raw) return 0;

  const parts = raw.split('.');
  const completedOvers = Number.parseInt(parts[0], 10);
  if (!Number.isFinite(completedOvers) || completedOvers < 0) return 0;

  const ballsPart = parts[1] ? Number.parseInt(parts[1].slice(0, 1), 10) : 0;
  const clampedBalls = Number.isFinite(ballsPart) ? Math.min(Math.max(ballsPart, 0), 5) : 0;

  return completedOvers * 6 + clampedBalls;
}

export function calculateRunRate(runs: number, overs: string | number): number {
  const decimalOvers = oversToDecimal(overs);
  if (decimalOvers <= 0 || runs < 0) return 0;
  return Number((runs / decimalOvers).toFixed(2));
}

export function calculateRequiredRunRate(
  target: number,
  currentRuns: number,
  oversBowled: string | number,
  totalOvers: number
): number {
  const runsNeeded = Math.max(0, target - currentRuns);
  if (runsNeeded === 0) return 0;

  const ballsRemaining = totalOvers * 6 - oversToTotalBalls(oversBowled);
  if (ballsRemaining <= 0) return 0;

  return Number(((runsNeeded / ballsRemaining) * 6).toFixed(2));
}

export function calculateStrikeRate(runs: number, balls: number): number {
  if (balls <= 0 || runs < 0) return 0;
  return Number(((runs / balls) * 100).toFixed(1));
}

export function calculateEconomy(runs: number, overs: string | number): number {
  const decimalOvers = oversToDecimal(overs);
  if (decimalOvers <= 0 || runs < 0) return 0;
  return Number((runs / decimalOvers).toFixed(2));
}

export function calculateAccuracyPercent(correct: number, total: number): number {
  if (total <= 0 || correct < 0) return 0;
  return Math.round((Math.min(correct, total) / total) * 100);
}

export function classifyOverRunsBucket(runs: number): OverPredictionOptionId {
  if (runs <= 5) return '0-5';
  if (runs <= 10) return '6-10';
  return '11+';
}

export function getTopScorer(inningsList: InningsScorecard[] | undefined): {
  batter: BattingEntry;
  teamName: string;
} | null {
  if (!inningsList || inningsList.length === 0) return null;

  let best: { batter: BattingEntry; teamName: string } | null = null;
  for (const innings of inningsList) {
    for (const batter of innings.batting) {
      if (
        !best ||
        batter.runs > best.batter.runs ||
        (batter.runs === best.batter.runs && batter.balls < best.batter.balls)
      ) {
        best = { batter, teamName: innings.teamName };
      }
    }
  }
  return best;
}

export function getTotalWicketsFallen(match: CricketMatch): number {
  if (!match.innings || match.innings.length === 0) {
    return (match.teams[0].wickets ?? 0) + (match.teams[1].wickets ?? 0);
  }
  return match.innings.reduce((sum, inn) => sum + inn.wickets, 0);
}

/**
 * Deterministic preview Q&A resolver strictly grounded in the loaded match dataset.
 * Ready to be replaced with a backend Gemini API call via POST /api/assistant/ask.
 */
export function buildPreviewAssistantAnswer(question: string, match: CricketMatch): string {
  const q = question.trim().toLowerCase();
  const battingTeam =
    match.teams.find((t) => t.id === match.battingTeamId) ?? match.teams[1];
  const bowlingTeam =
    match.teams.find((t) => t.id === match.bowlingTeamId) ?? match.teams[0];
  const activeInnings =
    match.innings?.find((inn) => inn.teamId === battingTeam.id) ??
    match.innings?.[match.innings.length - 1];

  if (q.includes('top scorer') || q.includes('highest score') || q.includes('most runs')) {
    const top = getTopScorer(match.innings);
    if (!top) return 'No batting scorecard data is available for this match yet.';
    const sr = calculateStrikeRate(top.batter.runs, top.batter.balls);
    return `${top.batter.name} (${top.teamName}) leads the match with ${top.batter.runs} runs off ${top.batter.balls} balls (${top.batter.fours} fours, ${top.batter.sixes} sixes, strike rate ${sr}).`;
  }

  if (q.includes('run rate') || q.includes('crr') || q.includes('rrr') || q.includes('required')) {
    const crr =
      match.currentRunRate ??
      calculateRunRate(battingTeam.score ?? 0, battingTeam.overs ?? '0.0');
    if (match.target && match.requiredRunRate !== undefined) {
      const runsNeeded = Math.max(0, match.target - (battingTeam.score ?? 0));
      const ballsLeft =
        (match.format === 'ODI' ? 50 : 20) * 6 - oversToTotalBalls(battingTeam.overs ?? '0.0');
      return `${battingTeam.name}'s current run rate is ${crr.toFixed(2)} (${battingTeam.score}/${battingTeam.wickets} in ${battingTeam.overs} overs). Required run rate is ${match.requiredRunRate.toFixed(2)} — ${runsNeeded} runs needed from ${Math.max(ballsLeft, 0)} balls.`;
    }
    return `Current run rate is ${crr.toFixed(2)} (${battingTeam.name} ${battingTeam.score ?? 0}/${battingTeam.wickets ?? 0} in ${battingTeam.overs ?? '0.0'} overs).`;
  }

  if (q.includes('wicket')) {
    const totalWickets = getTotalWicketsFallen(match);
    const currentWickets = battingTeam.wickets ?? 0;
    const firstInnings = match.innings?.[0];
    if (firstInnings && match.innings && match.innings.length > 1) {
      return `${totalWickets} wickets have fallen across the match so far — ${firstInnings.wickets} in ${firstInnings.shortName}'s innings and ${currentWickets} in ${battingTeam.shortName}'s current chase.`;
    }
    return `${currentWickets} wickets have fallen in the current innings (${totalWickets} total in the match).`;
  }

  if (q.includes('bowler') || q.includes('bowling')) {
    const currentBowler = activeInnings?.bowling.find((b) => b.isCurrent);
    if (currentBowler) {
      const econ = calculateEconomy(currentBowler.runs, currentBowler.overs);
      return `${currentBowler.name} (${bowlingTeam.name}) is currently bowling with figures of ${currentBowler.wickets}/${currentBowler.runs} from ${currentBowler.overs} overs (economy ${econ.toFixed(2)}).`;
    }
  }

  if (q.includes('pitch') || q.includes('venue') || q.includes('stadium') || q.includes('weather')) {
    return `${match.info.venue}, ${match.info.city}. ${match.info.pitchReport} Weather: ${match.info.weather}.`;
  }

  if (q.includes('partnership')) {
    if (match.partnership) {
      const batters = activeInnings?.batting.filter((b) => b.isNotOut) ?? [];
      const pair = batters.map((b) => `${b.name} (${b.runs}*)`).join(' & ');
      return `Current partnership: ${match.partnership.runs} runs off ${match.partnership.balls} balls${pair ? ` between ${pair}` : ''}.`;
    }
  }

  if (q.includes('target') || q.includes('chase') || q.includes('need')) {
    if (match.target) {
      const runsNeeded = Math.max(0, match.target - (battingTeam.score ?? 0));
      return `${battingTeam.name} is chasing ${match.target} and currently needs ${runsNeeded} more runs. Status: ${match.statusSummary}.`;
    }
  }

  const top = getTopScorer(match.innings);
  const crr =
    match.currentRunRate ??
    calculateRunRate(battingTeam.score ?? 0, battingTeam.overs ?? '0.0');
  return `${match.teams[0].shortName} vs ${match.teams[1].shortName} (${match.info.venue}): ${match.statusSummary}. Current run rate is ${crr.toFixed(2)}${top ? `, and ${top.batter.name} is the top scorer with ${top.batter.runs} (${top.batter.balls})` : ''}. Try asking about the top scorer, current run rate, wickets fallen, active bowler, or pitch report.`;
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function validateLoginForm(email: string, password: string): AuthValidationResult {
  const errors: AuthValidationResult['errors'] = {};
  const trimmedEmail = email.trim();

  if (!trimmedEmail) {
    errors.email = 'Please enter your email address.';
  } else if (!EMAIL_PATTERN.test(trimmedEmail)) {
    errors.email = 'Please enter a valid email address (for example, name@domain.com).';
  }

  if (!password) {
    errors.password = 'Please enter your password.';
  } else if (password.length < 8) {
    errors.password = 'Password must be at least 8 characters long.';
  }

  return {
    isValid: Object.keys(errors).length === 0,
    errors,
  };
}

export function validateSignupForm(
  name: string,
  email: string,
  password: string
): AuthValidationResult {
  const base = validateLoginForm(email, password);
  const errors: AuthValidationResult['errors'] = { ...base.errors };
  const trimmedName = name.trim();

  if (!trimmedName) {
    errors.name = 'Please enter your full name.';
  } else if (trimmedName.length < 2) {
    errors.name = 'Name must be at least 2 characters long.';
  }

  return {
    isValid: Object.keys(errors).length === 0,
    errors,
  };
}
