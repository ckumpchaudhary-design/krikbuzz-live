import { useCallback, useEffect, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { Pause, Play, RotateCcw, SkipForward, Wifi, WifiOff } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useMatchWebSocket, WsCommentaryPayload, WsConnectionStatus, WsInningsSummaryPayload } from '../hooks/useMatchWebSocket';
import { fetchMatchSummaries, InningsSummaryDto } from '../services/aiApi';
import {
  BackendBallDto,
  BackendMatchDto,
  loadMatchesWithSource,
  mapBackendBallToCommentary,
  mapBackendMatchToUi,
  MatchesLoadResult,
  SimulateMatchAction,
  simulateMatchAction,
} from '../services/matchService';
import { ChatMessageDto } from '../services/chatApi';
import { CommentaryBall, CricketMatch, MatchStatus } from '../types/cricket';
import { LiveScoreboard } from '../components/LiveScoreboard';
import { CommentaryList } from '../components/CommentaryList';
import { ScorecardTable } from '../components/ScorecardTable';
import { MatchInfoPanel } from '../components/MatchInfoPanel';
import { FanChat } from '../components/FanChat';
import { MatchCard } from '../components/MatchCard';
import { EmptyState, ErrorState, LoadingSkeleton } from '../components/StateViews';

type CentreTab = 'commentary' | 'scorecard' | 'info';
type StatusFilter = 'all' | MatchStatus;

const MAX_COMMENTARY_ITEMS = 120;

interface MatchesPageProps {
  onSelectActiveMatch?: (match: CricketMatch) => void;
}

function getConnectionLabel(status: WsConnectionStatus): {
  label: string;
  className: string;
} {
  if (status === 'connected') {
    return {
      label: 'Connected',
      className: 'text-[#4ADE80] border-[#22C55E]/40 bg-[#22C55E]/10',
    };
  }
  if (status === 'reconnecting') {
    return {
      label: 'Reconnecting',
      className: 'text-amber-300 border-amber-500/40 bg-amber-500/10',
    };
  }
  return {
    label: 'Disconnected',
    className: 'text-slate-400 border-[#283955] bg-[#0D1524]',
  };
}

export function MatchesPage({ onSelectActiveMatch }: MatchesPageProps) {
  const { matchId } = useParams<{ matchId?: string }>();
  const navigate = useNavigate();
  const { isAdmin } = useAuth();

  const [matches, setMatches] = useState<CricketMatch[]>([]);
  const [sourceInfo, setSourceInfo] = useState<Omit<MatchesLoadResult, 'matches'> | null>(null);
  const [liveChatMessages, setLiveChatMessages] = useState<ChatMessageDto[]>([]);
  const [activeTab, setActiveTab] = useState<CentreTab>('commentary');
  const [filter, setFilter] = useState<StatusFilter>('all');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [liveCommentary, setLiveCommentary] = useState<CommentaryBall[]>([]);
  const [inningsSummaries, setInningsSummaries] = useState<InningsSummaryDto[]>([]);
  const [simBusy, setSimBusy] = useState(false);
  const [simFeedback, setSimFeedback] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const matchResult = await loadMatchesWithSource();
      setMatches(matchResult.matches);
      setSourceInfo({
        source: matchResult.source,
        backendHealthy: matchResult.backendHealthy,
        connectionState: matchResult.connectionState,
        notice: matchResult.notice,
      });
    } catch {
      setError('Failed to load match centre data.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const selectedMatch =
    (matchId ? matches.find((m) => m.id === matchId) : null) ??
    matches.find((m) => m.id === 'demo') ??
    matches.find((m) => m.isFeatured) ??
    matches[0];

  const activeBackendMatchId =
    sourceInfo?.source === 'backend' && selectedMatch ? selectedMatch.id : null;

  // Reset live feed arrays and load stored innings summaries when switching matches
  useEffect(() => {
    setLiveCommentary([]);
    setLiveChatMessages([]);
    setInningsSummaries([]);

    if (!activeBackendMatchId) return;

    let cancelled = false;
    void fetchMatchSummaries(activeBackendMatchId)
      .then((items) => {
        if (!cancelled) {
          setInningsSummaries(items);
        }
      })
      .catch(() => {
        // Keep summaries empty cleanly when unavailable
      });

    return () => {
      cancelled = true;
    };
  }, [activeBackendMatchId]);

  const handleWsBall = useCallback(
    (ball: BackendBallDto, matchSnapshot?: BackendMatchDto) => {
      if (matchSnapshot) {
        const mappedMatch = mapBackendMatchToUi(matchSnapshot);
        setMatches((prev) =>
          prev.map((m) => (m.id === mappedMatch.id ? mappedMatch : m))
        );
      }

      const mappedBall = mapBackendBallToCommentary(ball);
      setLiveCommentary((prev) => {
        if (prev.some((existing) => existing.id === mappedBall.id)) {
          return prev;
        }
        return [mappedBall, ...prev].slice(0, MAX_COMMENTARY_ITEMS);
      });
    },
    []
  );

  const handleWsMatchUpdate = useCallback(
    (matchDto: BackendMatchDto, resetSeq?: boolean) => {
      const mappedMatch = mapBackendMatchToUi(matchDto);
      setMatches((prev) =>
        prev.map((m) => (m.id === mappedMatch.id ? mappedMatch : m))
      );
      if (resetSeq) {
        setLiveCommentary([]);
        setInningsSummaries([]);
      }
    },
    []
  );

  const handleWsChatMessage = useCallback((message: ChatMessageDto) => {
    setLiveChatMessages((prev) => {
      if (prev.some((existing) => existing.id === message.id)) {
        return prev;
      }
      return [...prev, message];
    });
  }, []);

  const handleWsCommentary = useCallback((payload: WsCommentaryPayload) => {
    setLiveCommentary((prev) => {
      const idx = prev.findIndex((item) => item.seq === payload.seq);
      if (idx === -1) {
        return prev;
      }
      const next = [...prev];
      next[idx] = {
        ...next[idx],
        text: payload.commentary,
        commentarySource: payload.source,
      };
      return next;
    });
  }, []);

  const handleWsInningsSummary = useCallback((payload: WsInningsSummaryPayload) => {
    setInningsSummaries((prev) => {
      const existingIdx = prev.findIndex((s) => s.innings === payload.innings);
      if (existingIdx !== -1) {
        return prev;
      }
      return [
        ...prev,
        {
          matchId: payload.matchId,
          innings: payload.innings,
          battingTeam: payload.battingTeam,
          bowlingTeam: payload.bowlingTeam,
          runs: payload.runs,
          wickets: payload.wickets,
          overs: payload.overs,
          summary: payload.summary,
          highlights: payload.highlights,
          source: payload.source,
          createdAt: payload.createdAt,
        },
      ].sort((a, b) => a.innings - b.innings);
    });
  }, []);

  const { status: wsStatus, resetSequence } = useMatchWebSocket({
    matchId: activeBackendMatchId,
    enabled: Boolean(activeBackendMatchId),
    onBall: handleWsBall,
    onMatchUpdate: handleWsMatchUpdate,
    onChatMessage: handleWsChatMessage,
    onCommentary: handleWsCommentary,
    onInningsSummary: handleWsInningsSummary,
  });

  const liveRecentBalls = liveCommentary
    .slice(0, 6)
    .reverse()
    .map((ball) => ball.outcomeBadge);

  const displayedMatch: CricketMatch | undefined =
    selectedMatch && sourceInfo?.source === 'backend'
      ? {
          ...selectedMatch,
          commentary: liveCommentary,
          recentBalls: liveRecentBalls,
        }
      : selectedMatch;

  useEffect(() => {
    if (displayedMatch && onSelectActiveMatch) {
      onSelectActiveMatch(displayedMatch);
    }
  }, [displayedMatch, onSelectActiveMatch]);

  const handleAdminSimAction = async (action: SimulateMatchAction) => {
    if (!displayedMatch || displayedMatch.id !== 'demo') return;
    setSimBusy(true);
    setSimFeedback(null);
    try {
      const res = await simulateMatchAction('demo', action);
      const updatedUi = mapBackendMatchToUi(res.match);
      setMatches((prev) => prev.map((m) => (m.id === updatedUi.id ? updatedUi : m)));

      if (action === 'restart') {
        resetSequence(0);
        setLiveCommentary([]);
        setLiveChatMessages([]);
        setInningsSummaries([]);
        setSimFeedback(
          `Archived previous match and started cycle #${res.match.cycleNumber ?? 1}.`
        );
      } else if (res.ball) {
        handleWsBall(res.ball, res.match);
        setSimFeedback(`Bowled delivery #${res.ball.seq}.`);
      } else {
        setSimFeedback(
          action === 'start'
            ? 'Automatic simulator running every 3 seconds.'
            : 'Automatic simulator paused.'
        );
      }
    } catch (err) {
      setSimFeedback(err instanceof Error ? err.message : 'Simulation request failed.');
    } finally {
      setSimBusy(false);
    }
  };

  const filteredMatches =
    filter === 'all' ? matches : matches.filter((m) => m.status === filter);
  const connectionBadge = getConnectionLabel(wsStatus);

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 sm:py-10 pb-24 md:pb-16 space-y-10">
      {/* Page Title */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="font-display text-4xl sm:text-5xl font-bold text-white tracking-tight">
              Live Match Centre
            </h1>
            {sourceInfo?.source === 'backend' && (
              <span
                role="status"
                aria-live="polite"
                className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-medium whitespace-nowrap ${connectionBadge.className}`}
              >
                {wsStatus === 'connected' ? (
                  <Wifi className="w-3.5 h-3.5" aria-hidden="true" />
                ) : (
                  <WifiOff className="w-3.5 h-3.5" aria-hidden="true" />
                )}
                {connectionBadge.label}
              </span>
            )}
          </div>
          <p className="mt-1 text-sm text-slate-400">
            {sourceInfo?.notice
              ? sourceInfo.notice
              : sourceInfo?.source === 'backend'
                ? 'Real-time WebSocket stream with automatic missed-ball recovery.'
                : 'Match telemetry with commentary, scorecards, venue info, and fan lounge.'}
          </p>
        </div>

        {/* Quick match selector */}
        {matches.length > 0 && displayedMatch && (
          <div className="shrink-0">
            <label htmlFor="match-switcher" className="sr-only">
              Select match to inspect
            </label>
            <select
              id="match-switcher"
              value={displayedMatch.id}
              onChange={(e) => navigate(`/matches/${e.target.value}`)}
              className="w-full sm:w-auto rounded-lg bg-[#0D1524] border border-[#1E2C45] px-3.5 py-2.5 text-sm text-white focus:outline-none focus:border-[#22C55E]"
            >
              {matches.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.teams[0].shortName} vs {m.teams[1].shortName} — {m.matchLabel} ({m.status})
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      {loading ? (
        <LoadingSkeleton rows={5} label="Loading match centre" />
      ) : error || !displayedMatch ? (
        <ErrorState
          title="Match centre unavailable"
          description={error ?? 'We could not find the requested match.'}
          onRetry={() => void loadData()}
        />
      ) : (
        <>
          {/* Large Live Scoreboard */}
          <LiveScoreboard match={displayedMatch} />

          {/* Admin-only simulator controls for the demo match */}
          {isAdmin && sourceInfo?.source === 'backend' && displayedMatch.id === 'demo' && (
            <div className="rounded-2xl bg-[#0D1524] border border-[#1E2C45] p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <h2 className="text-sm font-semibold text-white">
                  Admin Simulator Controls
                </h2>
                <p className="text-xs text-slate-400 mt-0.5">
                  {simFeedback ?? 'Manage the live demo ball generator.'}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={simBusy}
                  onClick={() => void handleAdminSimAction('start')}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#22C55E] text-[#052E16] text-xs font-semibold hover:bg-[#16A34A] disabled:opacity-60 cursor-pointer"
                >
                  <Play className="w-3.5 h-3.5" aria-hidden="true" />
                  Start
                </button>
                <button
                  type="button"
                  disabled={simBusy}
                  onClick={() => void handleAdminSimAction('stop')}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#283955] text-slate-200 text-xs font-medium hover:border-slate-400 disabled:opacity-60 cursor-pointer"
                >
                  <Pause className="w-3.5 h-3.5" aria-hidden="true" />
                  Pause
                </button>
                <button
                  type="button"
                  disabled={simBusy}
                  onClick={() => void handleAdminSimAction('step')}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#38BDF8]/50 text-[#7DD3FC] text-xs font-medium hover:bg-[#38BDF8]/10 disabled:opacity-60 cursor-pointer"
                >
                  <SkipForward className="w-3.5 h-3.5" aria-hidden="true" />
                  Next Ball
                </button>
                <button
                  type="button"
                  disabled={simBusy}
                  onClick={() => void handleAdminSimAction('restart')}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#283955] text-slate-200 text-xs font-medium hover:border-amber-400 hover:text-amber-200 disabled:opacity-60 cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                  New Cycle
                </button>
              </div>
            </div>
          )}

          {/* Main 2-column split: Tabs on left, Fan Chat on right */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <div className="lg:col-span-8 rounded-2xl bg-[#0D1524] border border-[#1E2C45] overflow-hidden">
              {/* Tabs bar */}
              <div
                className="flex items-center border-b border-[#1E2C45] px-2 sm:px-4 overflow-x-auto"
                role="tablist"
                aria-label="Match centre sections"
              >
                {(
                  [
                    { id: 'commentary', label: 'Commentary' },
                    { id: 'scorecard', label: 'Scorecard' },
                    { id: 'info', label: 'Match Info' },
                  ] as const
                ).map((tab) => {
                  const active = activeTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => setActiveTab(tab.id)}
                      className={`relative px-4 py-4 text-sm font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                        active ? 'text-[#22C55E]' : 'text-slate-400 hover:text-white'
                      }`}
                    >
                      {tab.label}
                      {active && (
                        <span className="absolute left-3 right-3 bottom-0 h-[2px] bg-[#22C55E]" />
                      )}
                    </button>
                  );
                })}
              </div>

              {/* Tab Content */}
              <div className="p-4 sm:p-6">
                {activeTab === 'commentary' && (
                  <div className="space-y-6">
                    {inningsSummaries.length > 0 && (
                      <section
                        aria-label="Innings summaries"
                        className="space-y-3"
                      >
                        {inningsSummaries.map((item) => (
                          <article
                            key={`${item.matchId}-inn-${item.innings}`}
                            className="rounded-xl bg-[#121D31] border border-[#22C55E]/30 p-4 space-y-2.5"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                              <span className="font-semibold text-[#22C55E]">
                                Innings {item.innings} Summary · {item.battingTeam} {item.runs}/{item.wickets} ({item.overs} ov)
                              </span>
                              <span className="text-slate-400">
                                {item.source === 'ai' ? 'AI Summary' : 'Match Summary'}
                              </span>
                            </div>
                            <p className="text-sm text-slate-200 leading-relaxed">
                              {item.summary}
                            </p>
                            <ul className="space-y-1 text-xs text-slate-300 list-disc pl-4">
                              {item.highlights.map((highlight, idx) => (
                                <li key={`${item.innings}-h-${idx}`}>{highlight}</li>
                              ))}
                            </ul>
                          </article>
                        ))}
                      </section>
                    )}
                    <CommentaryList commentary={displayedMatch.commentary} />
                  </div>
                )}
                {activeTab === 'scorecard' && (
                  <ScorecardTable innings={displayedMatch.innings} />
                )}
                {activeTab === 'info' && (
                  <MatchInfoPanel info={displayedMatch.info} />
                )}
              </div>
            </div>

            {/* Fan Chat sidebar */}
            <div className="lg:col-span-4 lg:sticky lg:top-20">
              <FanChat
                matchId={activeBackendMatchId}
                backendConnected={sourceInfo?.source === 'backend'}
                wsStatus={wsStatus}
                liveMessages={liveChatMessages}
                onMessageAccepted={handleWsChatMessage}
                roomLabel={`${displayedMatch.teams[0].shortName} vs ${displayedMatch.teams[1].shortName}`}
              />
            </div>
          </div>
        </>
      )}

      {/* All Fixtures Directory */}
      <section className="pt-4 border-t border-[#1E2C45]/80 space-y-5" aria-labelledby="all-fixtures-heading">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <h2 id="all-fixtures-heading" className="text-xl font-semibold text-white">
            {sourceInfo?.source === 'backend' ? 'Browse Matches' : 'Browse All Sample Matches'}
          </h2>
          <div className="flex items-center gap-1 p-1 rounded-lg bg-[#0D1524] border border-[#1E2C45] w-fit">
            {(
              [
                { id: 'all', label: 'All' },
                { id: 'live', label: 'Live' },
                { id: 'completed', label: 'Results' },
                { id: 'upcoming', label: 'Upcoming' },
              ] as const
            ).map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setFilter(item.id)}
                className={`px-3 py-1.5 rounded-md text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
                  filter === item.id
                    ? 'bg-[#22C55E] text-[#052E16] font-semibold'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>

        {filteredMatches.length === 0 ? (
          <EmptyState
            title="No matches match this filter"
            description="Switch to All to browse every available fixture."
            actionLabel="Show all matches"
            onAction={() => setFilter('all')}
          />
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
            {filteredMatches.map((match) => (
              <MatchCard key={match.id} match={match} />
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

