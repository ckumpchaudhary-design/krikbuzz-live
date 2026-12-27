export type UserRole = 'fan' | 'admin';

export interface AuthUser {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  avatar?: string;
  totalPoints: number;
  createdAt: string;
}

export interface AuthResponse {
  token: string;
  user: AuthUser;
}

export interface CommentaryStatusCounts {
  ai: number;
  fallback: number;
  pending: number;
}

export interface AdminSimulatorStatus {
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

export interface AdminMatchSummary {
  matchId: string;
  teamA: string;
  teamB: string;
  matchType?: string;
  oversLimit?: number;
  status: string;
  innings: number;
  battingTeam?: string;
  bowlingTeam?: string;
  runs: number;
  wickets: number;
  legalBalls: number;
  overs: string;
  runRate: number;
  target?: number;
  lastSeq: number;
  cycleNumber?: number;
  winner?: string;
  resultSummary?: string;
  updatedAt?: string;
}

export interface AdminBallRecord {
  matchId: string;
  seq: number;
  innings: number;
  over: number;
  ball: number;
  batter: string;
  bowler: string;
  runs: number;
  extras: number;
  extraType?: string;
  wickets: number;
  commentary: string;
  aiCommentary?: string;
  commentarySource: 'pending' | 'ai' | 'fallback';
  commentaryGeneratedAt?: string;
  createdAt: string;
}

export interface AdminPredictionRecord {
  id: string;
  userId: string;
  matchId: string;
  innings: number;
  over: number;
  bucket: string;
  points: number;
  status: string;
  actualRuns?: number;
  createdAt: string;
  scoredAt?: string;
}

export interface AdminChatRecord {
  id: string;
  matchId: string;
  username: string;
  text: string;
  moderationStatus: string;
  createdAt: string;
}

export interface AdminSummaryRecord {
  matchId: string;
  innings: number;
  battingTeam: string;
  bowlingTeam: string;
  runs: number;
  wickets: number;
  overs: string;
  summary: string;
  highlights: string[];
  source: string;
  createdAt: string;
}

export interface AdminAuditLogEntry {
  id: string;
  adminId: string;
  action: string;
  target: string;
  metadata?: Record<string, unknown>;
  timestamp: string;
}

export interface AdminOverviewResponse {
  admin: AuthUser;
  databaseConnected: boolean;
  stats: {
    totalUsers: number;
    totalMatches: number;
    totalDeliveries: number;
    totalPredictions: number;
    totalChatMessages: number;
    totalSummaries: number;
    commentaryStatus: CommentaryStatusCounts;
  };
  demoMatch: AdminMatchSummary | null;
  simulator: AdminSimulatorStatus;
  simulationStatus: string;
  recentActivity: AdminAuditLogEntry[];
  message: string;
}
