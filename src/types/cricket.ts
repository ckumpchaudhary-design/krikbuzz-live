export type MatchStatus = 'live' | 'completed' | 'upcoming';

export type MatchFormat = 'T20I' | 'ODI' | 'Test' | 'T20';

export interface TeamInfo {
  id: string;
  name: string;
  shortName: string;
  countryCode: string;
  primaryColor: string;
  secondaryColor: string;
  score?: number;
  wickets?: number;
  overs?: string;
}

export interface BattingEntry {
  playerId: string;
  name: string;
  role: string;
  dismissal: string;
  runs: number;
  balls: number;
  fours: number;
  sixes: number;
  isStriker?: boolean;
  isNotOut?: boolean;
}

export interface BowlingEntry {
  playerId: string;
  name: string;
  overs: string;
  maidens: number;
  runs: number;
  wickets: number;
  wides: number;
  noBalls: number;
  isCurrent?: boolean;
}

export interface InningsScorecard {
  teamId: string;
  teamName: string;
  shortName: string;
  runs: number;
  wickets: number;
  overs: string;
  extras: {
    total: number;
    wides: number;
    noBalls: number;
    byes: number;
    legByes: number;
  };
  fallOfWickets: string[];
  batting: BattingEntry[];
  bowling: BowlingEntry[];
}

export interface CommentaryBall {
  id: string;
  overLabel: string;
  runs: number;
  isWicket: boolean;
  isFour: boolean;
  isSix: boolean;
  isExtra: boolean;
  extraType?: 'none' | 'wide' | 'no-ball';
  isLegal?: boolean;
  dismissalType?: string;
  outcomeBadge: string;
  bowler: string;
  batter: string;
  text: string;
  timestamp: string;
  seq?: number;
  commentarySource?: 'pending' | 'ai' | 'fallback';
}

export interface MatchInfoDetails {
  series: string;
  matchNumber: string;
  venue: string;
  city: string;
  dateTime: string;
  toss: string;
  umpires: string[];
  thirdUmpire: string;
  matchReferee: string;
  pitchReport: string;
  weather: string;
  capacity: string;
}

export interface CricketMatch {
  id: string;
  series: string;
  matchLabel: string;
  format: MatchFormat;
  status: MatchStatus;
  venue: string;
  city: string;
  startTimeLabel: string;
  statusSummary: string;
  battingTeamId?: string;
  bowlingTeamId?: string;
  target?: number;
  teams: [TeamInfo, TeamInfo];
  currentRunRate?: number;
  requiredRunRate?: number;
  partnership?: {
    runs: number;
    balls: number;
  };
  lastFiveOvers?: string;
  recentBalls?: string[];
  commentary?: CommentaryBall[];
  innings?: InningsScorecard[];
  info: MatchInfoDetails;
  isFeatured?: boolean;
  dataSource?: 'backend' | 'preview';
  striker?: string;
  nonStriker?: string;
  currentBowler?: string;
  winner?: string;
  resultSummary?: string;
  lastSeq?: number;
  cycleNumber?: number;
  oversLimit?: number;
  inningsNumber?: number;
}

export type OverPredictionOptionId = '0-5' | '6-10' | '11+';

export interface OverPredictionOption {
  id: OverPredictionOptionId;
  label: string;
  rangeDescription: string;
  points: number;
  communitySharePct: number;
}

export interface PredictionMarket {
  id: string;
  matchId: string;
  matchTitle: string;
  overNumber: number;
  bowlerName: string;
  battingPair: string;
  status: 'open' | 'locked' | 'settled';
  deadlineLabel: string;
  selectedOptionId?: OverPredictionOptionId;
  winningOptionId?: OverPredictionOptionId;
  actualRuns?: number;
  options: OverPredictionOption[];
}

export interface LeaderboardPlayer {
  id: string;
  rank: number;
  displayName: string;
  handle: string;
  favoriteTeam: string;
  totalPoints: number;
  correctPredictions: number;
  totalPredictions: number;
  currentStreak: number;
  deltaFromLastWeek: number;
}

export interface FanChatMessage {
  id: string;
  author: string;
  favoriteTeam: string;
  text: string;
  timestamp: string;
  isSelf?: boolean;
}

export interface MatchAssistantMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  timestamp: string;
  sourceNote?: string;
  isError?: boolean;
}

export interface AuthValidationResult {
  isValid: boolean;
  errors: {
    name?: string;
    email?: string;
    password?: string;
  };
}
