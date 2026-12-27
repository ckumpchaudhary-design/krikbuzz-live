import { useCallback, useEffect, useState } from 'react';
import { Award, Medal, Trophy, Wifi, WifiOff } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useMatchWebSocket } from '../hooks/useMatchWebSocket';
import { loadMatchesWithSource, MatchesLoadResult } from '../services/matchService';
import {
  fetchMatchLeaderboard,
  fetchMyPredictions,
  LiveLeaderboardEntryDto,
  UserPredictionStatsDto,
} from '../services/predictionApi';
import { CricketMatch } from '../types/cricket';
import { EmptyState, ErrorState, LoadingSkeleton } from '../components/StateViews';

function getInitials(name: string): string {
  return name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('') || 'F';
}

function PlayerAvatar({ name, avatar }: { name: string; avatar?: string }) {
  if (avatar && (avatar.startsWith('https://') || avatar.startsWith('http://'))) {
    return (
      <img
        src={avatar}
        alt={name}
        referrerPolicy="no-referrer"
        className="w-9 h-9 rounded-full object-cover border border-[#283955] shrink-0"
      />
    );
  }
  return (
    <span
      aria-hidden="true"
      className="w-9 h-9 rounded-full bg-[#121D31] border border-[#283955] text-xs font-semibold text-[#38BDF8] flex items-center justify-center shrink-0"
    >
      {getInitials(name)}
    </span>
  );
}

export function LeaderboardPage() {
  const { user, isAuthenticated } = useAuth();

  const [matches, setMatches] = useState<CricketMatch[]>([]);
  const [selectedMatchId, setSelectedMatchId] = useState<string>('demo');
  const [sourceInfo, setSourceInfo] = useState<Omit<MatchesLoadResult, 'matches'> | null>(null);
  const [entries, setEntries] = useState<LiveLeaderboardEntryDto[]>([]);
  const [myStats, setMyStats] = useState<UserPredictionStatsDto | null>(null);
  const [lastSettledNote, setLastSettledNote] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadLeaderboard = useCallback(
    async (matchId: string) => {
      try {
        const data = await fetchMatchLeaderboard(matchId);
        setEntries(data.leaderboard);
        if (isAuthenticated) {
          const mine = await fetchMyPredictions(matchId);
          setMyStats(mine.stats);
        } else {
          setMyStats(null);
        }
        setError(null);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Could not load leaderboard standings.');
      }
    },
    [isAuthenticated]
  );

  const loadInitial = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const result = await loadMatchesWithSource();
      setMatches(result.matches);
      setSourceInfo({
        source: result.source,
        backendHealthy: result.backendHealthy,
        connectionState: result.connectionState,
        notice: result.notice,
      });

      if (result.source === 'backend' && result.matches.length > 0) {
        const target =
          result.matches.find((m) => m.id === 'demo') ??
          result.matches.find((m) => m.status === 'live') ??
          result.matches[0];
        setSelectedMatchId(target.id);
        await loadLeaderboard(target.id);
      } else {
        setEntries([]);
        setMyStats(null);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load leaderboard standings.');
    } finally {
      setLoading(false);
    }
  }, [loadLeaderboard]);

  useEffect(() => {
    void loadInitial();
  }, [loadInitial]);

  const activeBackendMatchId = sourceInfo?.source === 'backend' ? selectedMatchId : null;

  const { status: wsStatus } = useMatchWebSocket({
    matchId: activeBackendMatchId,
    enabled: Boolean(activeBackendMatchId),
    onLeaderboard: (payload) => {
      setEntries(payload.leaderboard);
      setLastSettledNote(
        `Updated after Innings ${payload.innings}, Over ${payload.over} (${payload.actualRuns} runs · ${payload.actualBucket}).`
      );
      if (isAuthenticated && user) {
        const mine = payload.leaderboard.find((e) => e.userId === user.id);
        if (mine) {
          setMyStats({
            totalPoints: mine.totalPoints,
            totalPredictions: mine.totalPredictions,
            correctPredictions: mine.correctPredictions,
            accuracyPercent: mine.accuracyPercent,
            rank: mine.rank,
          });
        }
      }
    },
  });

  const handleMatchChange = async (nextMatchId: string) => {
    setSelectedMatchId(nextMatchId);
    setLastSettledNote(null);
    if (sourceInfo?.source === 'backend') {
      await loadLeaderboard(nextMatchId);
    }
  };

  const topThree = entries.slice(0, 3);

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 sm:py-10 pb-24 md:pb-16 space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="font-display text-4xl sm:text-5xl font-bold text-white tracking-tight">
              Live Leaderboard
            </h1>
            {sourceInfo?.source === 'backend' && (
              <span
                className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-medium whitespace-nowrap ${
                  wsStatus === 'connected'
                    ? 'text-[#4ADE80] border-[#22C55E]/40 bg-[#22C55E]/10'
                    : wsStatus === 'reconnecting'
                      ? 'text-amber-300 border-amber-500/40 bg-amber-500/10'
                      : 'text-slate-400 border-[#283955] bg-[#0D1524]'
                }`}
              >
                {wsStatus === 'connected' ? (
                  <Wifi className="w-3.5 h-3.5" aria-hidden="true" />
                ) : (
                  <WifiOff className="w-3.5 h-3.5" aria-hidden="true" />
                )}
                {wsStatus === 'connected'
                  ? 'Connected'
                  : wsStatus === 'reconnecting'
                    ? 'Reconnecting'
                    : 'Disconnected'}
              </span>
            )}
          </div>
          <p className="mt-1 text-sm text-slate-400">
            {lastSettledNote ??
              'Standings computed strictly from scored MongoDB predictions and updated live after each completed over.'}
          </p>
        </div>

        {sourceInfo?.source === 'backend' && matches.length > 1 && (
          <div className="shrink-0">
            <label htmlFor="lb-match-select" className="sr-only">
              Select match leaderboard
            </label>
            <select
              id="lb-match-select"
              value={selectedMatchId}
              onChange={(e) => void handleMatchChange(e.target.value)}
              className="rounded-lg bg-[#0D1524] border border-[#1E2C45] px-3 py-2 text-xs text-white focus:outline-none focus:border-[#22C55E]"
            >
              {matches.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.teams[0].shortName} vs {m.teams[1].shortName} ({m.id})
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      {/* Logged-in user real DB profile strip */}
      {isAuthenticated && user && sourceInfo?.source === 'backend' && myStats && (
        <section
          aria-label="Your leaderboard summary"
          className="rounded-2xl bg-[#0D1524] border border-[#22C55E]/35 p-5 grid grid-cols-2 sm:grid-cols-4 gap-4"
        >
          <div>
            <span className="text-xs text-slate-400">Your Rank</span>
            <div className="mt-0.5 font-mono-num text-2xl font-bold text-[#22C55E]">
              {myStats.rank !== null ? `#${myStats.rank}` : '—'}
            </div>
          </div>
          <div>
            <span className="text-xs text-slate-400">Total Points</span>
            <div className="mt-0.5 font-mono-num text-2xl font-bold text-white">
              {myStats.totalPoints}
            </div>
          </div>
          <div>
            <span className="text-xs text-slate-400">Correct Picks</span>
            <div className="mt-0.5 font-mono-num text-2xl font-bold text-[#38BDF8]">
              {myStats.correctPredictions}/{myStats.totalPredictions}
            </div>
          </div>
          <div>
            <span className="text-xs text-slate-400">Accuracy</span>
            <div className="mt-0.5 font-mono-num text-2xl font-bold text-white">
              {myStats.accuracyPercent}%
            </div>
          </div>
        </section>
      )}

      {loading ? (
        <LoadingSkeleton rows={6} label="Loading leaderboard" />
      ) : sourceInfo?.source !== 'backend' ? (
        <EmptyState
          title="Live leaderboard requires the connected backend & MongoDB"
          description="Backend API is currently unavailable. No sample rankings are displayed — start the Express backend with MONGODB_URI configured to view live player standings."
          actionLabel="Retry connection"
          onAction={() => void loadInitial()}
        />
      ) : error ? (
        <ErrorState
          title="Leaderboard unavailable"
          description={error}
          onRetry={() => void loadInitial()}
        />
      ) : entries.length === 0 ? (
        <EmptyState
          title="No rankings yet for this match"
          description="Standings appear automatically once fans submit predictions and overs are scored."
        />
      ) : (
        <>
          {/* Top 3 Highlighted Podium */}
          <section aria-label="Top three players" className="grid grid-cols-1 md:grid-cols-3 gap-5">
            {topThree.map((player) => {
              const isFirst = player.rank === 1;
              const isSecond = player.rank === 2;
              const Icon = isFirst ? Trophy : isSecond ? Medal : Award;
              const accentClass = isFirst
                ? 'border-[#22C55E]/60 bg-gradient-to-b from-[#22C55E]/12 to-[#0D1524]'
                : isSecond
                  ? 'border-[#38BDF8]/50 bg-gradient-to-b from-[#38BDF8]/10 to-[#0D1524]'
                  : 'border-amber-400/40 bg-gradient-to-b from-amber-500/8 to-[#0D1524]';
              const iconColor = isFirst
                ? 'text-[#22C55E]'
                : isSecond
                  ? 'text-[#38BDF8]'
                  : 'text-amber-300';

              return (
                <article
                  key={player.userId}
                  className={`rounded-2xl border p-6 flex flex-col justify-between ${accentClass}`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <PlayerAvatar name={player.name} avatar={player.avatar} />
                      <div className="min-w-0">
                        <span className={`font-display text-2xl font-extrabold ${iconColor}`}>
                          #{player.rank}
                        </span>
                        <h2 className="text-base font-semibold text-white truncate">
                          {player.name}
                        </h2>
                      </div>
                    </div>
                    <Icon className={`w-6 h-6 shrink-0 ${iconColor}`} aria-hidden="true" />
                  </div>

                  <div className="mt-6 pt-4 border-t border-white/10 grid grid-cols-2 gap-4">
                    <div>
                      <div className="text-xs text-slate-400">Total Points</div>
                      <div className="mt-0.5 font-mono-num text-2xl font-bold text-white">
                        {player.totalPoints.toLocaleString()}
                      </div>
                    </div>
                    <div>
                      <div className="text-xs text-slate-400">Accuracy</div>
                      <div className="mt-0.5 font-mono-num text-lg font-semibold text-[#38BDF8]">
                        {player.accuracyPercent}%
                      </div>
                    </div>
                  </div>
                </article>
              );
            })}
          </section>

          {/* Full Rankings Table */}
          <section className="rounded-2xl bg-[#0D1524] border border-[#1E2C45] overflow-hidden">
            <div className="px-5 py-4 border-b border-[#1E2C45] flex items-center justify-between">
              <h2 className="text-base font-semibold text-white">All Rankings</h2>
              <span className="text-xs text-slate-400 font-mono-num">
                {entries.length} {entries.length === 1 ? 'player' : 'players'}
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse min-w-[540px]">
                <thead>
                  <tr className="bg-[#121D31]/70 text-xs text-slate-400 border-b border-[#1E2C45]">
                    <th className="py-3 px-5 font-medium w-20">Rank</th>
                    <th className="py-3 px-4 font-medium">Player</th>
                    <th className="py-3 px-4 font-medium text-right">Correct</th>
                    <th className="py-3 px-4 font-medium text-right">Accuracy</th>
                    <th className="py-3 px-5 font-medium text-right">Points</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#1E2C45]/70 text-sm">
                  {entries.map((player) => {
                    const isSelf = user?.id === player.userId;
                    const isTop3 = player.rank <= 3;
                    return (
                      <tr
                        key={player.userId}
                        className={`transition-colors hover:bg-[#121D31]/50 ${
                          isSelf
                            ? 'bg-[#38BDF8]/[0.08]'
                            : isTop3
                              ? 'bg-[#22C55E]/[0.03]'
                              : ''
                        }`}
                      >
                        <td className="py-3.5 px-5 font-mono-num font-semibold text-white">
                          #{player.rank}
                        </td>
                        <td className="py-3.5 px-4">
                          <div className="flex items-center gap-3">
                            <PlayerAvatar name={player.name} avatar={player.avatar} />
                            <div className="font-medium text-white truncate">
                              {player.name}
                              {isSelf && (
                                <span className="ml-2 text-xs text-[#38BDF8] font-normal">
                                  (You)
                                </span>
                              )}
                            </div>
                          </div>
                        </td>
                        <td className="py-3.5 px-4 text-right font-mono-num text-slate-200">
                          {player.correctPredictions}/{player.totalPredictions}
                        </td>
                        <td className="py-3.5 px-4 text-right font-mono-num text-[#38BDF8]">
                          {player.accuracyPercent}%
                        </td>
                        <td className="py-3.5 px-5 text-right font-mono-num font-semibold text-white">
                          {player.totalPoints.toLocaleString()}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}
    </div>
  );
}
