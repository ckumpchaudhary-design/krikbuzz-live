import {
  PREVIEW_FAN_CHAT,
  PREVIEW_LEADERBOARD,
  PREVIEW_MATCHES,
  PREVIEW_PREDICTION_MARKETS,
} from '../data/previewData';
import {
  CommentaryBall,
  CricketMatch,
  FanChatMessage,
  LeaderboardPlayer,
  MatchStatus,
  PredictionMarket,
} from '../types/cricket';
import { buildPreviewAssistantAnswer } from '../utils/cricketMath';
import { apiClient, extractApiError } from './apiClient';
import { API_CONFIG } from './apiConfig';

/**
 * Backend API DTOs matching Part 2 Mongoose models
 */
export interface BackendFirstInningsDto {
  battingTeam: string;
  runs: number;
  wickets: number;
  legalBalls: number;
  overs: string;
}

export interface BackendMatchDto {
  matchId: string;
  teamA: string;
  teamB: string;
  matchType?: string;
  oversLimit?: number;
  status: MatchStatus;
  innings: number;
  battingTeam?: string;
  bowlingTeam?: string;
  runs: number;
  wickets: number;
  legalBalls: number;
  runRate: number;
  overs: string;
  target?: number;
  striker?: string;
  nonStriker?: string;
  currentBowler?: string;
  firstInnings?: BackendFirstInningsDto;
  winner?: string;
  resultSummary?: string;
  lastSeq?: number;
  cycleNumber?: number;
  createdAt: string;
  updatedAt?: string;
}

export interface BackendBallDto {
  matchId: string;
  seq: number;
  innings: number;
  over: number;
  ball: number;
  batter: string;
  bowler: string;
  runs: number;
  extras: number;
  extraType?: 'none' | 'wide' | 'no-ball';
  isLegal?: boolean;
  wickets: number;
  dismissalType?: string;
  commentary: string;
  aiCommentary?: string;
  commentarySource?: 'pending' | 'ai' | 'fallback';
  commentaryGeneratedAt?: string;
  createdAt: string;
}

export type SimulateMatchAction = 'start' | 'stop' | 'step' | 'restart';

export interface BackendSimulatorStatus {
  running: boolean;
  matchId: string;
  intervalMs: number;
  lastSeq: number;
  innings: number;
  status: string;
  cycleNumber: number;
  overs: string;
  runs: number;
  wickets: number;
}

export interface BackendSimulateResponse {
  action: string;
  simulator: BackendSimulatorStatus;
  match: BackendMatchDto;
  ball?: BackendBallDto;
  archivedMatchId?: string;
  inningsTransitioned?: boolean;
  matchCompleted?: boolean;
}

export interface HealthResponse {
  status: string;
}

export interface BackendMatchListResponse {
  count: number;
  matches: BackendMatchDto[];
}

export interface BackendMatchDetailResponse {
  match: BackendMatchDto;
}

export interface BackendMatchBallsResponse {
  matchId: string;
  since: number;
  count: number;
  lastSeq: number;
  balls: BackendBallDto[];
}

export type BackendConnectionState =
  | 'connected'
  | 'db-unavailable'
  | 'empty'
  | 'offline';

export interface MatchesLoadResult {
  matches: CricketMatch[];
  source: 'backend' | 'preview';
  backendHealthy: boolean;
  connectionState: BackendConnectionState;
  notice?: string;
}

function makeShortName(teamName: string): string {
  const words = teamName.trim().split(/\s+/);
  if (words.length >= 2) {
    return words
      .slice(0, 3)
      .map((w) => w[0]?.toUpperCase() ?? '')
      .join('');
  }
  return teamName.slice(0, 3).toUpperCase();
}

export function mapBackendMatchToUi(dto: BackendMatchDto): CricketMatch {
  const shortA = makeShortName(dto.teamA);
  const shortB = makeShortName(dto.teamB);
  const hasStarted = dto.status !== 'upcoming';
  const battingName = dto.battingTeam || dto.teamA;
  const bowlingName = dto.bowlingTeam || (battingName === dto.teamA ? dto.teamB : dto.teamA);
  const teamAIsBatting = battingName.toLowerCase() === dto.teamA.toLowerCase();
  const teamAId = `${dto.matchId}-a`;
  const teamBId = `${dto.matchId}-b`;
  const battingTeamId = teamAIsBatting ? teamAId : teamBId;
  const bowlingTeamId = teamAIsBatting ? teamBId : teamAId;
  const oversLimit = dto.oversLimit ?? 20;

  let requiredRunRate: number | undefined;
  if (dto.innings === 2 && dto.target && dto.status === 'live') {
    const ballsRemaining = Math.max(0, oversLimit * 6 - dto.legalBalls);
    const runsNeeded = Math.max(0, dto.target - dto.runs);
    if (ballsRemaining > 0 && runsNeeded > 0) {
      requiredRunRate = Number(((runsNeeded / ballsRemaining) * 6).toFixed(2));
    }
  }

  const teamAScore =
    hasStarted && teamAIsBatting
      ? { score: dto.runs, wickets: dto.wickets, overs: dto.overs }
      : dto.firstInnings &&
          dto.firstInnings.battingTeam.toLowerCase() === dto.teamA.toLowerCase()
        ? {
            score: dto.firstInnings.runs,
            wickets: dto.firstInnings.wickets,
            overs: dto.firstInnings.overs,
          }
        : {};

  const teamBScore =
    hasStarted && !teamAIsBatting
      ? { score: dto.runs, wickets: dto.wickets, overs: dto.overs }
      : dto.firstInnings &&
          dto.firstInnings.battingTeam.toLowerCase() === dto.teamB.toLowerCase()
        ? {
            score: dto.firstInnings.runs,
            wickets: dto.firstInnings.wickets,
            overs: dto.firstInnings.overs,
          }
        : {};

  const statusSummary =
    dto.resultSummary && dto.status === 'completed'
      ? dto.resultSummary
      : dto.innings === 2 && dto.target && dto.status === 'live'
        ? `${battingName} need ${Math.max(0, dto.target - dto.runs)} runs from ${Math.max(
            0,
            oversLimit * 6 - dto.legalBalls
          )} balls`
        : dto.status === 'live'
          ? `${battingName} ${dto.runs}/${dto.wickets} (${dto.overs} ov)`
          : dto.status === 'completed'
            ? `Final score: ${dto.runs}/${dto.wickets} (${dto.overs} ov)`
            : 'Fixture scheduled in backend database';

  return {
    id: dto.matchId,
    series:
      dto.matchId === 'demo'
        ? `Live T20 Simulator · Cycle #${dto.cycleNumber ?? 1}`
        : 'Krikbuzz Live Backend Feed',
    matchLabel: `${dto.matchType || 'T20'} · Innings ${dto.innings || 1}`,
    format: (dto.matchType === 'ODI' || dto.matchType === 'Test' || dto.matchType === 'T20I'
      ? dto.matchType
      : 'T20'),
    status: dto.status,
    venue: dto.matchId === 'demo' ? 'Krikbuzz Live Simulation Ground' : 'Connected MongoDB Record',
    city: 'Live API',
    startTimeLabel: hasStarted
      ? `Innings ${dto.innings} · ${dto.overs}/${oversLimit} ov`
      : 'Scheduled',
    statusSummary,
    battingTeamId,
    bowlingTeamId,
    target: dto.target,
    currentRunRate: dto.runRate,
    requiredRunRate,
    dataSource: 'backend',
    striker: dto.striker,
    nonStriker: dto.nonStriker,
    currentBowler: dto.currentBowler,
    winner: dto.winner,
    resultSummary: dto.resultSummary,
    lastSeq: dto.lastSeq ?? 0,
    cycleNumber: dto.cycleNumber,
    oversLimit,
    inningsNumber: dto.innings,
    teams: [
      {
        id: teamAId,
        name: dto.teamA,
        shortName: shortA,
        countryCode: shortA.slice(0, 2),
        primaryColor: '#22C55E',
        secondaryColor: '#052E16',
        ...teamAScore,
      },
      {
        id: teamBId,
        name: dto.teamB,
        shortName: shortB,
        countryCode: shortB.slice(0, 2),
        primaryColor: '#38BDF8',
        secondaryColor: '#0C4A6E',
        ...teamBScore,
      },
    ],
    info: {
      series:
        dto.matchId === 'demo'
          ? `Krikbuzz Live T20 Simulator (Cycle #${dto.cycleNumber ?? 1})`
          : 'Krikbuzz Live Backend Feed',
      matchNumber: dto.matchId,
      venue: dto.matchId === 'demo' ? 'Live Automated T20 Centre' : 'Provided by REST API',
      city: bowlingName ? `${battingName} batting · ${bowlingName} bowling` : '—',
      dateTime: new Date(dto.createdAt).toLocaleString(),
      toss: dto.innings >= 1 ? `${dto.teamA} batted first` : 'Pending toss',
      umpires: ['Simulated Match Official'],
      thirdUmpire: '—',
      matchReferee: '—',
      pitchReport: 'Ball-by-ball updates persisted in MongoDB every delivery.',
      weather: 'Clear under floodlights',
      capacity: '—',
    },
  };
}

export function mapBackendBallToCommentary(ball: BackendBallDto): CommentaryBall {
  const isWicket = ball.wickets > 0;
  const isSix = !isWicket && ball.runs === 6 && ball.extras === 0;
  const isFour = !isWicket && ball.runs === 4 && ball.extras === 0;
  const isExtra = ball.extras > 0 || ball.extraType === 'wide' || ball.extraType === 'no-ball';
  const outcomeBadge = isWicket
    ? 'W'
    : ball.extraType === 'wide'
      ? 'Wd'
      : ball.extraType === 'no-ball'
        ? ball.runs > 0
          ? `Nb+${ball.runs}`
          : 'Nb'
        : ball.runs === 0 && !isExtra
          ? '•'
          : isExtra
            ? `${ball.runs + ball.extras}e`
            : String(ball.runs);

  return {
    id: `${ball.matchId}-seq-${ball.seq}`,
    overLabel: `${ball.over}.${ball.ball}`,
    runs: ball.runs,
    isWicket,
    isFour,
    isSix,
    isExtra,
    extraType: ball.extraType,
    isLegal: ball.isLegal ?? !isExtra,
    dismissalType: ball.dismissalType,
    outcomeBadge,
    bowler: ball.bowler,
    batter: ball.batter,
    text: ball.aiCommentary?.trim() || ball.commentary,
    timestamp: `Inn ${ball.innings} · #${ball.seq}`,
    seq: ball.seq,
    commentarySource: ball.commentarySource,
  };
}

export async function checkBackendHealth(): Promise<boolean> {
  if (!API_CONFIG.isConfigured) {
    return false;
  }
  try {
    const response = await apiClient.get<HealthResponse>(API_CONFIG.endpoints.health);
    return response.data?.status === 'ok';
  } catch {
    return false;
  }
}

export async function fetchBackendMatches(status?: MatchStatus): Promise<BackendMatchDto[]> {
  const response = await apiClient.get<BackendMatchListResponse>(API_CONFIG.endpoints.matches, {
    params: status ? { status } : undefined,
  });
  return response.data.matches;
}

export async function fetchBackendMatchById(matchId: string): Promise<BackendMatchDto> {
  const response = await apiClient.get<BackendMatchDetailResponse>(
    API_CONFIG.endpoints.matchById(matchId)
  );
  return response.data.match;
}

export async function fetchBackendMatchBalls(
  matchId: string,
  since = 0
): Promise<BackendMatchBallsResponse> {
  const response = await apiClient.get<BackendMatchBallsResponse>(
    API_CONFIG.endpoints.matchBalls(matchId),
    { params: { since } }
  );
  return response.data;
}

export async function simulateMatchAction(
  matchId: string,
  action: SimulateMatchAction
): Promise<BackendSimulateResponse> {
  try {
    const response = await apiClient.post<BackendSimulateResponse>(
      API_CONFIG.endpoints.simulateMatch(matchId),
      { action },
      { headers: { 'X-Requested-With': 'KrikbuzzLive' } }
    );
    return response.data;
  } catch (error) {
    throw new Error(extractApiError(error).message);
  }
}

/**
 * Loads matches from the Express backend via Axios.
 * Falls back honestly to clearly labeled sample preview fixtures ONLY when the
 * backend is unreachable, MongoDB is disconnected (503), or the database is empty.
 */
export async function loadMatchesWithSource(): Promise<MatchesLoadResult> {
  if (!API_CONFIG.isConfigured) {
    return {
      matches: PREVIEW_MATCHES.map((m) => ({ ...m })),
      source: 'preview',
      backendHealthy: false,
      connectionState: 'offline',
      notice:
        API_CONFIG.configError ??
        'Backend API URL is missing. Set VITE_API_BASE_URL in your environment configuration.',
    };
  }

  const backendHealthy = await checkBackendHealth();

  if (!backendHealthy) {
    return {
      matches: PREVIEW_MATCHES.map((m) => ({ ...m })),
      source: 'preview',
      backendHealthy: false,
      connectionState: 'offline',
      notice: `Backend API unreachable at ${API_CONFIG.baseUrl}. Showing clearly marked sample preview data.`,
    };
  }

  try {
    const backendMatches = await fetchBackendMatches();
    if (backendMatches.length === 0) {
      return {
        matches: PREVIEW_MATCHES.map((m) => ({ ...m })),
        source: 'preview',
        backendHealthy: true,
        connectionState: 'empty',
        notice:
          'Backend API is healthy, but MongoDB has no match records yet. Showing sample preview data.',
      };
    }

    return {
      matches: backendMatches.map(mapBackendMatchToUi),
      source: 'backend',
      backendHealthy: true,
      connectionState: 'connected',
    };
  } catch (error) {
    const apiError = extractApiError(error);
    if (apiError.status === 503 || apiError.code === 'DATABASE_UNAVAILABLE') {
      return {
        matches: PREVIEW_MATCHES.map((m) => ({ ...m })),
        source: 'preview',
        backendHealthy: true,
        connectionState: 'db-unavailable',
        notice:
          'Backend API is healthy (GET /api/health ok), awaiting MongoDB connection. Showing sample preview data.',
      };
    }

    throw new Error(apiError.message);
  }
}

export async function fetchMatches(): Promise<CricketMatch[]> {
  const result = await loadMatchesWithSource();
  return result.matches;
}

export async function fetchFeaturedMatch(): Promise<CricketMatch> {
  const matches = await fetchMatches();
  return matches.find((m) => m.isFeatured) ?? matches[0] ?? PREVIEW_MATCHES[0];
}

export async function fetchMatchById(matchId: string): Promise<CricketMatch | null> {
  try {
    const dto = await fetchBackendMatchById(matchId);
    const uiMatch = mapBackendMatchToUi(dto);
    const ballsPayload = await fetchBackendMatchBalls(matchId, 0);
    if (ballsPayload.balls.length > 0) {
      uiMatch.commentary = [...ballsPayload.balls]
        .reverse()
        .map(mapBackendBallToCommentary);
    }
    return uiMatch;
  } catch {
    const match = PREVIEW_MATCHES.find((m) => m.id === matchId) ?? null;
    return match ? { ...match } : null;
  }
}

export async function fetchPredictionMarkets(): Promise<PredictionMarket[]> {
  return Promise.resolve(PREVIEW_PREDICTION_MARKETS.map((market) => ({ ...market })));
}

export async function fetchLeaderboard(): Promise<LeaderboardPlayer[]> {
  return Promise.resolve(PREVIEW_LEADERBOARD.map((entry) => ({ ...entry })));
}

export async function fetchInitialFanChat(): Promise<FanChatMessage[]> {
  return Promise.resolve(PREVIEW_FAN_CHAT.map((message) => ({ ...message })));
}

export async function askMatchAssistant(
  question: string,
  match: CricketMatch
): Promise<{ answer: string; sourceNote: string }> {
  const answer = buildPreviewAssistantAnswer(question, match);
  return Promise.resolve({
    answer,
    sourceNote: 'Preview answer derived from sample match data · Ready for Gemini AI endpoint',
  });
}
