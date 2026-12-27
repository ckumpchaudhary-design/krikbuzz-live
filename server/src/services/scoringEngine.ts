import { BallExtraType, IBall } from '../models/Ball';
import { IMatch } from '../models/Match';
import { calculateRunRateFromLegalBalls, formatLegalBallsToOvers } from '../utils/runRate';

export const DEMO_MATCH_ID = 'demo';
export const DEMO_TEAM_A = 'India';
export const DEMO_TEAM_B = 'Australia';
export const DEMO_OVERS_LIMIT = 20;

export const TEAM_ROSTERS: Record<string, { batters: string[]; bowlers: string[] }> = {
  India: {
    batters: [
      'Yashasvi Jaiswal',
      'Shubman Gill',
      'Suryakumar Yadav',
      'Tilak Varma',
      'Rishabh Pant',
      'Hardik Pandya',
      'Rinku Singh',
      'Axar Patel',
      'Kuldeep Yadav',
      'Jasprit Bumrah',
      'Arshdeep Singh',
    ],
    bowlers: [
      'Jasprit Bumrah',
      'Arshdeep Singh',
      'Hardik Pandya',
      'Kuldeep Yadav',
      'Axar Patel',
    ],
  },
  Australia: {
    batters: [
      'Travis Head',
      'Mitchell Marsh',
      'Josh Inglis',
      'Glenn Maxwell',
      'Marcus Stoinis',
      'Tim David',
      'Matthew Short',
      'Pat Cummins',
      'Mitchell Starc',
      'Adam Zampa',
      'Josh Hazlewood',
    ],
    bowlers: [
      'Mitchell Starc',
      'Josh Hazlewood',
      'Pat Cummins',
      'Adam Zampa',
      'Glenn Maxwell',
    ],
  },
};

export interface DeliveryOutcome {
  runs: number;
  extras: number;
  extraType: BallExtraType;
  isLegal: boolean;
  wickets: number;
  dismissalType?: string;
  commentary: string;
}

export interface ScoringTransitionResult {
  updatedMatch: IMatch;
  ball: IBall;
  inningsTransitioned: boolean;
  matchCompleted: boolean;
}

export function createInitialDemoMatch(cycleNumber = 1, now = new Date()): IMatch {
  const indiaRoster = TEAM_ROSTERS[DEMO_TEAM_A];
  const australiaRoster = TEAM_ROSTERS[DEMO_TEAM_B];

  return {
    matchId: DEMO_MATCH_ID,
    teamA: DEMO_TEAM_A,
    teamB: DEMO_TEAM_B,
    matchType: 'T20',
    oversLimit: DEMO_OVERS_LIMIT,
    status: 'live',
    innings: 1,
    battingTeam: DEMO_TEAM_A,
    bowlingTeam: DEMO_TEAM_B,
    runs: 0,
    wickets: 0,
    legalBalls: 0,
    runRate: 0,
    striker: indiaRoster.batters[0],
    nonStriker: indiaRoster.batters[1],
    currentBowler: australiaRoster.bowlers[0],
    nextBatterIndex: 2,
    bowlerIndex: 0,
    lastSeq: 0,
    cycleNumber,
    createdAt: now,
    updatedAt: now,
  };
}

const DISMISSAL_TYPES = [
  'caught',
  'bowled',
  'lbw',
  'caught behind',
  'run out',
] as const;

export function pickRandomDelivery(
  batter: string,
  bowler: string,
  rng: () => number = Math.random
): DeliveryOutcome {
  const roll = rng();

  if (roll < 0.27) {
    return {
      runs: 0,
      extras: 0,
      extraType: 'none',
      isLegal: true,
      wickets: 0,
      commentary: `Dot ball. ${bowler} hits a disciplined length; ${batter} defends solidly.`,
    };
  }
  if (roll < 0.55) {
    return {
      runs: 1,
      extras: 0,
      extraType: 'none',
      isLegal: true,
      wickets: 0,
      commentary: `1 run. ${batter} works ${bowler} cleanly into the gap and rotates strike.`,
    };
  }
  if (roll < 0.65) {
    return {
      runs: 2,
      extras: 0,
      extraType: 'none',
      isLegal: true,
      wickets: 0,
      commentary: `2 runs. ${batter} places it wide of the sweeper and hustles back for a brace.`,
    };
  }
  if (roll < 0.67) {
    return {
      runs: 3,
      extras: 0,
      extraType: 'none',
      isLegal: true,
      wickets: 0,
      commentary: `3 runs. Timed nicely past deep cover by ${batter}; great running between the wickets.`,
    };
  }
  if (roll < 0.80) {
    return {
      runs: 4,
      extras: 0,
      extraType: 'none',
      isLegal: true,
      wickets: 0,
      commentary: `FOUR! Crisp drive from ${batter} off ${bowler} racing away to the boundary rope.`,
    };
  }
  if (roll < 0.86) {
    return {
      runs: 6,
      extras: 0,
      extraType: 'none',
      isLegal: true,
      wickets: 0,
      commentary: `SIX! ${batter} launches ${bowler} high and handsome into the stands!`,
    };
  }
  if (roll < 0.91) {
    const dismissal = DISMISSAL_TYPES[Math.floor(rng() * DISMISSAL_TYPES.length)] ?? 'caught';
    return {
      runs: 0,
      extras: 0,
      extraType: 'none',
      isLegal: true,
      wickets: 1,
      dismissalType: dismissal,
      commentary: `WICKET! ${batter} is out (${dismissal})! Big breakthrough for ${bowler}.`,
    };
  }
  if (roll < 0.96) {
    return {
      runs: 0,
      extras: 1,
      extraType: 'wide',
      isLegal: false,
      wickets: 0,
      commentary: `Wide ball. ${bowler} strays outside the tramline; extra run added, ball to be re-bowled.`,
    };
  }

  const offNoBallRuns = rng() < 0.35 ? 4 : rng() < 0.6 ? 1 : 0;
  return {
    runs: offNoBallRuns,
    extras: 1,
    extraType: 'no-ball',
    isLegal: false,
    wickets: 0,
    commentary:
      offNoBallRuns > 0
        ? `No-ball! ${bowler} oversteps and ${batter} punishes it for ${offNoBallRuns} run${offNoBallRuns > 1 ? 's' : ''} plus the extra.`
        : `No-ball! ${bowler} oversteps the crease; 1 extra added, delivery does not count.`,
  };
}

/**
 * Pure, deterministic state transition engine for applying a single cricket delivery
 * to a match snapshot while obeying T20 scoring rules.
 */
export function applyDelivery(
  current: IMatch,
  outcome: DeliveryOutcome,
  now = new Date()
): ScoringTransitionResult {
  const battingTeam = current.battingTeam || current.teamA;
  const bowlingTeam = current.bowlingTeam || current.teamB;
  const oversLimit = current.oversLimit || DEMO_OVERS_LIMIT;
  const maxLegalBalls = oversLimit * 6;

  const battingRoster = TEAM_ROSTERS[battingTeam]?.batters ?? TEAM_ROSTERS.India.batters;
  const bowlingRoster = TEAM_ROSTERS[bowlingTeam]?.bowlers ?? TEAM_ROSTERS.Australia.bowlers;

  const batter = current.striker || battingRoster[0];
  let nonStriker = current.nonStriker || battingRoster[1];
  const bowler = current.currentBowler || bowlingRoster[0];

  const nextSeq = (current.lastSeq ?? 0) + 1;
  const overBefore = Math.floor(current.legalBalls / 6);
  const ballInOver = (current.legalBalls % 6) + 1;

  const ballRecord: IBall = {
    matchId: current.matchId,
    seq: nextSeq,
    innings: Math.max(current.innings || 1, 1),
    over: overBefore,
    ball: ballInOver,
    batter,
    bowler,
    runs: outcome.runs,
    extras: outcome.extras,
    extraType: outcome.extraType,
    isLegal: outcome.isLegal,
    wickets: outcome.wickets,
    ...(outcome.dismissalType ? { dismissalType: outcome.dismissalType } : {}),
    commentary: outcome.commentary,
    createdAt: now,
  };

  const updatedRuns = current.runs + outcome.runs + outcome.extras;
  const updatedWickets = Math.min(10, current.wickets + outcome.wickets);
  const updatedLegalBalls = current.legalBalls + (outcome.isLegal ? 1 : 0);
  const updatedRunRate = calculateRunRateFromLegalBalls(updatedRuns, updatedLegalBalls);

  let nextStriker = batter;
  let nextNonStriker = nonStriker;
  let nextBatterIndex = current.nextBatterIndex ?? 2;
  let nextBowlerIndex = current.bowlerIndex ?? 0;
  let nextBowler = bowler;

  // Replace dismissed batter (keep run-out handling simple & consistent)
  if (outcome.wickets > 0 && updatedWickets < 10) {
    nextStriker = battingRoster[nextBatterIndex] ?? `Batter ${updatedWickets + 2}`;
    nextBatterIndex = Math.min(battingRoster.length, nextBatterIndex + 1);
  }

  // Rotate strike on odd bat runs
  if (outcome.runs % 2 === 1) {
    const temp = nextStriker;
    nextStriker = nextNonStriker;
    nextNonStriker = temp;
  }

  // End-of-over strike swap & bowler rotation (only on legal deliveries)
  const completedOver = outcome.isLegal && updatedLegalBalls > 0 && updatedLegalBalls % 6 === 0;
  if (completedOver) {
    const temp = nextStriker;
    nextStriker = nextNonStriker;
    nextNonStriker = temp;

    nextBowlerIndex = (nextBowlerIndex + 1) % bowlingRoster.length;
    nextBowler = bowlingRoster[nextBowlerIndex] ?? bowler;
  }

  const baseUpdated: IMatch = {
    ...current,
    battingTeam,
    bowlingTeam,
    runs: updatedRuns,
    wickets: updatedWickets,
    legalBalls: updatedLegalBalls,
    runRate: updatedRunRate,
    striker: nextStriker,
    nonStriker: nextNonStriker,
    currentBowler: nextBowler,
    nextBatterIndex,
    bowlerIndex: nextBowlerIndex,
    lastSeq: nextSeq,
    updatedAt: now,
  };

  // Innings 1 completion -> transition immediately to Innings 2
  if (baseUpdated.innings === 1 && (updatedLegalBalls >= maxLegalBalls || updatedWickets >= 10)) {
    const nextBattingTeam = bowlingTeam;
    const nextBowlingTeam = battingTeam;
    const nextBattingRoster =
      TEAM_ROSTERS[nextBattingTeam]?.batters ?? TEAM_ROSTERS.Australia.batters;
    const nextBowlingRoster =
      TEAM_ROSTERS[nextBowlingTeam]?.bowlers ?? TEAM_ROSTERS.India.bowlers;

    return {
      ball: ballRecord,
      inningsTransitioned: true,
      matchCompleted: false,
      updatedMatch: {
        ...baseUpdated,
        firstInnings: {
          battingTeam,
          runs: updatedRuns,
          wickets: updatedWickets,
          legalBalls: updatedLegalBalls,
          overs: formatLegalBallsToOvers(updatedLegalBalls),
        },
        target: updatedRuns + 1,
        innings: 2,
        battingTeam: nextBattingTeam,
        bowlingTeam: nextBowlingTeam,
        runs: 0,
        wickets: 0,
        legalBalls: 0,
        runRate: 0,
        striker: nextBattingRoster[0],
        nonStriker: nextBattingRoster[1],
        currentBowler: nextBowlingRoster[0],
        nextBatterIndex: 2,
        bowlerIndex: 0,
        resultSummary: `Innings break: ${nextBattingTeam} need ${updatedRuns + 1} runs in ${oversLimit} overs.`,
      },
    };
  }

  // Innings 2 completion -> determine winner or tie
  if (baseUpdated.innings === 2) {
    const target = baseUpdated.target ?? 1;
    const chasedDown = updatedRuns >= target;
    const inningsOver = updatedLegalBalls >= maxLegalBalls || updatedWickets >= 10;

    if (chasedDown || inningsOver) {
      let winner: string;
      let resultSummary: string;

      if (chasedDown) {
        const wicketsLeft = Math.max(0, 10 - updatedWickets);
        winner = battingTeam;
        resultSummary = `${battingTeam} won by ${wicketsLeft} wicket${wicketsLeft === 1 ? '' : 's'}`;
      } else if (updatedRuns === target - 1) {
        winner = 'TIE';
        resultSummary = 'Match tied!';
      } else {
        const runsMargin = target - 1 - updatedRuns;
        winner = bowlingTeam;
        resultSummary = `${bowlingTeam} won by ${runsMargin} run${runsMargin === 1 ? '' : 's'}`;
      }

      return {
        ball: ballRecord,
        inningsTransitioned: false,
        matchCompleted: true,
        updatedMatch: {
          ...baseUpdated,
          status: 'completed',
          winner,
          resultSummary,
        },
      };
    }
  }

  return {
    ball: ballRecord,
    inningsTransitioned: false,
    matchCompleted: false,
    updatedMatch: baseUpdated,
  };
}
