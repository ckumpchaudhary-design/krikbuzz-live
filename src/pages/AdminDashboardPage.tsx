import { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  Database,
  FileText,
  Flame,
  LayoutDashboard,
  MessageSquare,
  Pause,
  Play,
  Radio,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  SkipForward,
  Sparkles,
  Users,
} from 'lucide-react';
import {
  fetchAdminAuditLogs,
  fetchAdminChatMessages,
  fetchAdminCommentary,
  fetchAdminMatchBalls,
  fetchAdminMatches,
  fetchAdminOverview,
  fetchAdminPredictions,
  fetchAdminSummaries,
} from '../services/adminApi';
import { SimulateMatchAction, simulateMatchAction } from '../services/matchService';
import {
  AdminAuditLogEntry,
  AdminBallRecord,
  AdminChatRecord,
  AdminMatchSummary,
  AdminOverviewResponse,
  AdminPredictionRecord,
  AdminSummaryRecord,
  CommentaryStatusCounts,
} from '../types/auth';
import { EmptyState, ErrorState, LoadingSkeleton } from '../components/StateViews';

type AdminTab = 'overview' | 'matches' | 'records' | 'activity';
type RecordSubTab = 'balls' | 'predictions' | 'chat' | 'commentary' | 'summaries';

function formatTimestamp(iso: string | undefined): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

function formatMetadata(metadata?: Record<string, unknown>): string {
  if (!metadata || Object.keys(metadata).length === 0) return '—';
  return Object.entries(metadata)
    .map(([k, v]) => `${k}: ${String(v)}`)
    .join(' · ');
}

export function AdminDashboardPage() {
  const [activeTab, setActiveTab] = useState<AdminTab>('overview');
  const [recordTab, setRecordTab] = useState<RecordSubTab>('balls');

  const [overview, setOverview] = useState<AdminOverviewResponse | null>(null);
  const [overviewLoading, setOverviewLoading] = useState(true);
  const [overviewError, setOverviewError] = useState<string | null>(null);

  const [matches, setMatches] = useState<AdminMatchSummary[]>([]);
  const [selectedMatchId, setSelectedMatchId] = useState('demo');
  const [matchBalls, setMatchBalls] = useState<AdminBallRecord[]>([]);
  const [matchesLoading, setMatchesLoading] = useState(false);
  const [matchesError, setMatchesError] = useState<string | null>(null);

  const [predictions, setPredictions] = useState<AdminPredictionRecord[]>([]);
  const [chatMessages, setChatMessages] = useState<AdminChatRecord[]>([]);
  const [summaries, setSummaries] = useState<AdminSummaryRecord[]>([]);
  const [commentaryBalls, setCommentaryBalls] = useState<AdminBallRecord[]>([]);
  const [commentaryCounts, setCommentaryCounts] = useState<CommentaryStatusCounts | null>(null);
  const [recordsLoading, setRecordsLoading] = useState(false);
  const [recordsError, setRecordsError] = useState<string | null>(null);

  const [auditLogs, setAuditLogs] = useState<AdminAuditLogEntry[]>([]);
  const [auditFilter, setAuditFilter] = useState('');
  const [auditLoading, setAuditLoading] = useState(false);
  const [auditError, setAuditError] = useState<string | null>(null);

  const [simBusy, setSimBusy] = useState(false);
  const [simMessage, setSimMessage] = useState<string | null>(null);
  const [simError, setSimError] = useState<string | null>(null);

  const loadOverview = useCallback(async () => {
    setOverviewLoading(true);
    setOverviewError(null);
    try {
      const data = await fetchAdminOverview();
      setOverview(data);
    } catch (err) {
      setOverviewError(err instanceof Error ? err.message : 'Unable to load admin overview.');
    } finally {
      setOverviewLoading(false);
    }
  }, []);

  const loadMatchesView = useCallback(
    async (matchId: string) => {
      setMatchesLoading(true);
      setMatchesError(null);
      try {
        const [matchRes, ballRes] = await Promise.all([
          fetchAdminMatches(50),
          fetchAdminMatchBalls(matchId, 30),
        ]);
        setMatches(matchRes.matches);
        setMatchBalls(ballRes.balls);
      } catch (err) {
        setMatchesError(err instanceof Error ? err.message : 'Unable to load match records.');
      } finally {
        setMatchesLoading(false);
      }
    },
    []
  );

  const loadRecordsView = useCallback(async (tab: RecordSubTab, matchId: string) => {
    setRecordsLoading(true);
    setRecordsError(null);
    try {
      if (tab === 'balls') {
        const res = await fetchAdminMatchBalls(matchId, 40);
        setMatchBalls(res.balls);
      } else if (tab === 'predictions') {
        const res = await fetchAdminPredictions({ limit: 50 });
        setPredictions(res.predictions);
      } else if (tab === 'chat') {
        const res = await fetchAdminChatMessages({ limit: 50 });
        setChatMessages(res.messages);
      } else if (tab === 'summaries') {
        const res = await fetchAdminSummaries({ limit: 30 });
        setSummaries(res.summaries);
      } else {
        const res = await fetchAdminCommentary({ limit: 40 });
        setCommentaryCounts(res.counts);
        setCommentaryBalls(res.balls);
      }
    } catch (err) {
      setRecordsError(err instanceof Error ? err.message : 'Unable to load system records.');
    } finally {
      setRecordsLoading(false);
    }
  }, []);

  const loadAuditView = useCallback(async (actionFilter: string) => {
    setAuditLoading(true);
    setAuditError(null);
    try {
      const res = await fetchAdminAuditLogs({
        limit: 60,
        ...(actionFilter ? { action: actionFilter } : {}),
      });
      setAuditLogs(res.logs);
    } catch (err) {
      setAuditError(err instanceof Error ? err.message : 'Unable to load audit logs.');
    } finally {
      setAuditLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  useEffect(() => {
    if (activeTab === 'matches') {
      void loadMatchesView(selectedMatchId);
    } else if (activeTab === 'records') {
      void loadRecordsView(recordTab, selectedMatchId);
    } else if (activeTab === 'activity') {
      void loadAuditView(auditFilter);
    }
  }, [activeTab, recordTab, selectedMatchId, auditFilter, loadMatchesView, loadRecordsView, loadAuditView]);

  const handleSimulate = async (action: SimulateMatchAction) => {
    setSimBusy(true);
    setSimMessage(null);
    setSimError(null);
    try {
      const res = await simulateMatchAction('demo', action);
      if (action === 'restart') {
        setSimMessage(
          `Archived previous demo match (${res.archivedMatchId ?? 'saved'}) and started cycle #${res.match.cycleNumber ?? 1}.`
        );
      } else if (res.ball) {
        setSimMessage(
          `Seq #${res.ball.seq}: ${res.match.runs}/${res.match.wickets} (${res.match.overs} ov) — ${res.ball.commentary}`
        );
      } else {
        setSimMessage(
          action === 'start'
            ? 'Automatic ball simulator started.'
            : 'Automatic ball simulator paused.'
        );
      }
      await loadOverview();
      if (activeTab === 'matches') {
        await loadMatchesView(selectedMatchId);
      } else if (activeTab === 'activity') {
        await loadAuditView(auditFilter);
      }
    } catch (err) {
      setSimError(err instanceof Error ? err.message : 'Simulator action failed.');
    } finally {
      setSimBusy(false);
    }
  };

  const navTabs: Array<{ id: AdminTab; label: string; icon: typeof LayoutDashboard }> = [
    { id: 'overview', label: 'Overview', icon: LayoutDashboard },
    { id: 'matches', label: 'Match Management', icon: Radio },
    { id: 'records', label: 'System Records', icon: Database },
    { id: 'activity', label: 'System Activity', icon: Activity },
  ];

  const handleRefreshActive = () => {
    if (activeTab === 'overview') void loadOverview();
    if (activeTab === 'matches') void loadMatchesView(selectedMatchId);
    if (activeTab === 'records') void loadRecordsView(recordTab, selectedMatchId);
    if (activeTab === 'activity') void loadAuditView(auditFilter);
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 sm:py-10 pb-24 md:pb-16 space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <div className="inline-flex items-center gap-1.5 text-xs font-medium text-[#22C55E] mb-1">
            <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
            Protected Administrator Console
          </div>
          <h1 className="font-display text-4xl sm:text-5xl font-bold text-white tracking-tight">
            Admin Control Room
          </h1>
          <p className="mt-1 text-sm text-slate-400">
            Live database metrics, demo simulator controls, record inspection, and security audit trail.
          </p>
        </div>
        <button
          type="button"
          onClick={handleRefreshActive}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-[#1E2C45] bg-[#0D1524] text-xs font-medium text-slate-200 hover:border-[#38BDF8]/60 hover:text-white transition-colors self-start sm:self-auto cursor-pointer"
        >
          <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
          Refresh
        </button>
      </div>

      {/* Admin Sub-Navigation */}
      <nav
        className="flex items-center gap-1 overflow-x-auto border-b border-[#1E2C45]"
        aria-label="Admin dashboard sections"
      >
        {navTabs.map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`inline-flex items-center gap-2 px-4 py-3 text-sm font-medium whitespace-nowrap shrink-0 border-b-2 transition-colors cursor-pointer ${
                active
                  ? 'border-[#22C55E] text-white'
                  : 'border-transparent text-slate-400 hover:text-slate-200'
              }`}
            >
              <Icon className="w-4 h-4" aria-hidden="true" />
              {tab.label}
            </button>
          );
        })}
      </nav>

      {/* OVERVIEW TAB */}
      {activeTab === 'overview' && (
        <div className="space-y-6">
          {overviewLoading ? (
            <LoadingSkeleton rows={4} label="Loading admin overview" />
          ) : overviewError || !overview ? (
            <ErrorState
              title="Admin overview unavailable"
              description={overviewError ?? 'Could not fetch protected admin metrics.'}
              onRetry={() => void loadOverview()}
            />
          ) : (
            <>
              <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
                <StatCard
                  label="Registered Users"
                  value={overview.stats.totalUsers}
                  icon={<Users className="w-4 h-4 text-[#38BDF8]" aria-hidden="true" />}
                />
                <StatCard
                  label="Matches"
                  value={overview.stats.totalMatches}
                  icon={<Radio className="w-4 h-4 text-[#22C55E]" aria-hidden="true" />}
                />
                <StatCard
                  label="Deliveries"
                  value={overview.stats.totalDeliveries}
                  icon={<Database className="w-4 h-4 text-[#38BDF8]" aria-hidden="true" />}
                />
                <StatCard
                  label="Predictions"
                  value={overview.stats.totalPredictions}
                  icon={<Flame className="w-4 h-4 text-amber-400" aria-hidden="true" />}
                />
                <StatCard
                  label="Chat Messages"
                  value={overview.stats.totalChatMessages}
                  icon={<MessageSquare className="w-4 h-4 text-[#22C55E]" aria-hidden="true" />}
                />
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
                {/* Demo Match Status */}
                <section className="lg:col-span-2 rounded-2xl bg-[#0D1524] border border-[#1E2C45] p-6 space-y-4">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div>
                      <h2 className="text-lg font-semibold text-white">Demo Match Status</h2>
                      <p className="text-xs text-slate-400">
                        {overview.databaseConnected ? 'MongoDB connected' : 'MongoDB disconnected'} · Simulator{' '}
                        <span className={overview.simulator.running ? 'text-[#22C55E]' : 'text-amber-300'}>
                          {overview.simulator.running ? 'running' : 'paused'}
                        </span>
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={simBusy}
                        onClick={() => void handleSimulate('start')}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#22C55E] text-[#052E16] text-xs font-semibold hover:bg-[#16A34A] hover:text-white disabled:opacity-60 cursor-pointer"
                      >
                        <Play className="w-3.5 h-3.5" aria-hidden="true" />
                        Start
                      </button>
                      <button
                        type="button"
                        disabled={simBusy}
                        onClick={() => void handleSimulate('stop')}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#283955] text-slate-200 text-xs font-medium hover:border-slate-400 disabled:opacity-60 cursor-pointer"
                      >
                        <Pause className="w-3.5 h-3.5" aria-hidden="true" />
                        Pause
                      </button>
                      <button
                        type="button"
                        disabled={simBusy}
                        onClick={() => void handleSimulate('step')}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#38BDF8]/50 text-[#7DD3FC] text-xs font-medium hover:bg-[#38BDF8]/10 disabled:opacity-60 cursor-pointer"
                      >
                        <SkipForward className="w-3.5 h-3.5" aria-hidden="true" />
                        Next Ball
                      </button>
                    </div>
                  </div>

                  {overview.demoMatch ? (
                    <div className="rounded-xl bg-[#080E1A] border border-[#1E2C45] p-4 grid grid-cols-2 sm:grid-cols-4 gap-4">
                      <div>
                        <div className="text-[11px] text-slate-400">Fixture</div>
                        <div className="text-sm font-semibold text-white mt-0.5">
                          {overview.demoMatch.teamA} vs {overview.demoMatch.teamB}
                        </div>
                      </div>
                      <div>
                        <div className="text-[11px] text-slate-400">Score</div>
                        <div className="font-mono-num text-sm font-semibold text-[#22C55E] mt-0.5">
                          {overview.demoMatch.runs}/{overview.demoMatch.wickets} ({overview.demoMatch.overs})
                        </div>
                      </div>
                      <div>
                        <div className="text-[11px] text-slate-400">Status / Innings</div>
                        <div className="text-sm font-medium text-slate-200 mt-0.5 capitalize">
                          {overview.demoMatch.status} · Inn {overview.demoMatch.innings}
                        </div>
                      </div>
                      <div>
                        <div className="text-[11px] text-slate-400">Last Sequence</div>
                        <div className="font-mono-num text-sm font-medium text-[#38BDF8] mt-0.5">
                          #{overview.demoMatch.lastSeq}
                        </div>
                      </div>
                    </div>
                  ) : (
                    <p className="text-xs text-slate-400">No demo match record found in MongoDB yet.</p>
                  )}

                  {simMessage && (
                    <p className="rounded-lg bg-[#22C55E]/10 border border-[#22C55E]/30 px-3.5 py-2 text-xs text-[#BBF7D0]">
                      {simMessage}
                    </p>
                  )}
                  {simError && (
                    <p className="rounded-lg bg-red-500/10 border border-red-500/30 px-3.5 py-2 text-xs text-red-200">
                      {simError}
                    </p>
                  )}
                </section>

                {/* AI Commentary & Account */}
                <section className="rounded-2xl bg-[#0D1524] border border-[#1E2C45] p-6 space-y-4">
                  <div>
                    <div className="flex items-center gap-2 text-sm font-semibold text-white">
                      <Sparkles className="w-4 h-4 text-[#38BDF8]" aria-hidden="true" />
                      AI Content Status
                    </div>
                    <dl className="mt-3 space-y-2 text-xs">
                      <div className="flex justify-between">
                        <dt className="text-slate-400">AI commentary</dt>
                        <dd className="font-mono-num text-[#22C55E]">{overview.stats.commentaryStatus.ai}</dd>
                      </div>
                      <div className="flex justify-between">
                        <dt className="text-slate-400">Fallback lines</dt>
                        <dd className="font-mono-num text-amber-300">{overview.stats.commentaryStatus.fallback}</dd>
                      </div>
                      <div className="flex justify-between">
                        <dt className="text-slate-400">Pending</dt>
                        <dd className="font-mono-num text-slate-300">{overview.stats.commentaryStatus.pending}</dd>
                      </div>
                      <div className="flex justify-between pt-2 border-t border-[#1E2C45]">
                        <dt className="text-slate-400">Innings summaries</dt>
                        <dd className="font-mono-num text-[#38BDF8]">{overview.stats.totalSummaries}</dd>
                      </div>
                    </dl>
                  </div>

                  <div className="pt-3 border-t border-[#1E2C45]">
                    <div className="text-[11px] text-slate-400">Signed-in Admin</div>
                    <div className="text-sm font-medium text-white truncate mt-0.5">
                      {overview.admin.name}
                    </div>
                    <div className="text-xs text-slate-400 truncate">{overview.admin.email}</div>
                  </div>
                </section>
              </div>

              {/* Recent Audit Activity */}
              <section className="rounded-2xl bg-[#0D1524] border border-[#1E2C45] p-6 space-y-4">
                <div className="flex items-center justify-between">
                  <h2 className="text-lg font-semibold text-white">Recent System Activity</h2>
                  <button
                    type="button"
                    onClick={() => setActiveTab('activity')}
                    className="text-xs font-medium text-[#38BDF8] hover:text-white transition-colors cursor-pointer"
                  >
                    View all
                  </button>
                </div>
                {overview.recentActivity.length === 0 ? (
                  <EmptyState
                    title="No audit events recorded"
                    description="Administrator logins and simulator actions will appear here automatically."
                  />
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead>
                        <tr className="border-b border-[#1E2C45] text-slate-400">
                          <th className="py-2 pr-4 font-medium">Action</th>
                          <th className="py-2 pr-4 font-medium">Target</th>
                          <th className="py-2 pr-4 font-medium">Details</th>
                          <th className="py-2 font-medium text-right">Time</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#1E2C45]/60">
                        {overview.recentActivity.slice(0, 8).map((entry) => (
                          <tr key={entry.id}>
                            <td className="py-2.5 pr-4 font-mono-num text-[#22C55E]">{entry.action}</td>
                            <td className="py-2.5 pr-4 text-slate-200">{entry.target}</td>
                            <td className="py-2.5 pr-4 text-slate-400 max-w-xs truncate">
                              {formatMetadata(entry.metadata)}
                            </td>
                            <td className="py-2.5 text-slate-400 text-right whitespace-nowrap">
                              {formatTimestamp(entry.timestamp)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>
            </>
          )}
        </div>
      )}

      {/* MATCH MANAGEMENT TAB */}
      {activeTab === 'matches' && (
        <div className="space-y-6">
          <section className="rounded-2xl bg-[#0D1524] border border-[#1E2C45] p-6 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <h2 className="text-lg font-semibold text-white">Demo Simulator Controls</h2>
                <p className="text-xs text-slate-400">
                  Manage the permanent <span className="font-mono-num text-slate-200">demo</span> match loop without spawning duplicate timers.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={simBusy}
                  onClick={() => void handleSimulate('start')}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#22C55E] text-[#052E16] text-xs font-semibold hover:bg-[#16A34A] hover:text-white disabled:opacity-60 cursor-pointer"
                >
                  <Play className="w-3.5 h-3.5" aria-hidden="true" />
                  Start
                </button>
                <button
                  type="button"
                  disabled={simBusy}
                  onClick={() => void handleSimulate('stop')}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-[#283955] text-slate-200 text-xs font-medium hover:border-slate-400 disabled:opacity-60 cursor-pointer"
                >
                  <Pause className="w-3.5 h-3.5" aria-hidden="true" />
                  Pause
                </button>
                <button
                  type="button"
                  disabled={simBusy}
                  onClick={() => void handleSimulate('step')}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-[#38BDF8]/50 text-[#7DD3FC] text-xs font-medium hover:bg-[#38BDF8]/10 disabled:opacity-60 cursor-pointer"
                >
                  <SkipForward className="w-3.5 h-3.5" aria-hidden="true" />
                  Next Ball
                </button>
                <button
                  type="button"
                  disabled={simBusy}
                  onClick={() => void handleSimulate('restart')}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-[#283955] text-slate-200 text-xs font-medium hover:border-amber-400 hover:text-amber-200 disabled:opacity-60 cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                  Archive &amp; Restart
                </button>
              </div>
            </div>
            {simMessage && (
              <p className="rounded-lg bg-[#22C55E]/10 border border-[#22C55E]/30 px-4 py-2 text-xs text-[#BBF7D0]">
                {simMessage}
              </p>
            )}
            {simError && (
              <p className="rounded-lg bg-red-500/10 border border-red-500/30 px-4 py-2 text-xs text-red-200">
                {simError}
              </p>
            )}
          </section>

          {matchesLoading ? (
            <LoadingSkeleton rows={4} label="Loading match records" />
          ) : matchesError ? (
            <ErrorState
              title="Unable to load matches"
              description={matchesError}
              onRetry={() => void loadMatchesView(selectedMatchId)}
            />
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <section className="rounded-2xl bg-[#0D1524] border border-[#1E2C45] p-6 space-y-4">
                <h2 className="text-lg font-semibold text-white">All Match Records</h2>
                {matches.length === 0 ? (
                  <EmptyState
                    title="No matches found"
                    description="Start the demo simulator or connect MongoDB to inspect match records."
                  />
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead>
                        <tr className="border-b border-[#1E2C45] text-slate-400">
                          <th className="py-2 pr-3 font-medium">Match ID</th>
                          <th className="py-2 pr-3 font-medium">Teams</th>
                          <th className="py-2 pr-3 font-medium">Score</th>
                          <th className="py-2 font-medium">Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#1E2C45]/60">
                        {matches.map((m) => (
                          <tr
                            key={m.matchId}
                            onClick={() => setSelectedMatchId(m.matchId)}
                            className={`cursor-pointer transition-colors ${
                              selectedMatchId === m.matchId ? 'bg-[#121D31]' : 'hover:bg-[#121D31]/50'
                            }`}
                          >
                            <td className="py-2.5 pr-3 font-mono-num text-[#38BDF8]">{m.matchId}</td>
                            <td className="py-2.5 pr-3 text-slate-200">
                              {m.teamA} vs {m.teamB}
                            </td>
                            <td className="py-2.5 pr-3 font-mono-num text-white">
                              {m.runs}/{m.wickets} ({m.overs})
                            </td>
                            <td className="py-2.5 capitalize text-slate-300">{m.status}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>

              <section className="rounded-2xl bg-[#0D1524] border border-[#1E2C45] p-6 space-y-4">
                <div className="flex items-center justify-between gap-3">
                  <h2 className="text-lg font-semibold text-white">
                    Recent Balls ({selectedMatchId})
                  </h2>
                  <span className="text-xs text-slate-400 font-mono-num">{matchBalls.length} shown</span>
                </div>
                {matchBalls.length === 0 ? (
                  <EmptyState
                    title="No deliveries recorded"
                    description="No ball events exist yet for this match ID."
                  />
                ) : (
                  <div className="space-y-2 max-h-[420px] overflow-y-auto pr-1">
                    {matchBalls.map((ball) => (
                      <div
                        key={`${ball.matchId}-${ball.seq}`}
                        className="rounded-xl bg-[#080E1A] border border-[#1E2C45] p-3 text-xs space-y-1"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono-num text-[#38BDF8]">
                            #{ball.seq} · {ball.over}.{ball.ball} (Inn {ball.innings})
                          </span>
                          <span className="font-mono-num text-slate-300">
                            {ball.runs}r{ball.extras > 0 ? `+${ball.extras}e` : ''}
                            {ball.wickets > 0 ? ' · W' : ''} · {ball.commentarySource}
                          </span>
                        </div>
                        <p className="text-slate-200">{ball.aiCommentary || ball.commentary}</p>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </div>
          )}
        </div>
      )}

      {/* SYSTEM RECORDS TAB */}
      {activeTab === 'records' && (
        <section className="rounded-2xl bg-[#0D1524] border border-[#1E2C45] p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              {(
                [
                  { id: 'balls', label: 'Balls' },
                  { id: 'predictions', label: 'Predictions' },
                  { id: 'chat', label: 'Chat' },
                  { id: 'commentary', label: 'AI Commentary' },
                  { id: 'summaries', label: 'Summaries' },
                ] as const
              ).map((sub) => (
                <button
                  key={sub.id}
                  type="button"
                  onClick={() => setRecordTab(sub.id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                    recordTab === sub.id
                      ? 'bg-[#22C55E] text-[#052E16] font-semibold'
                      : 'border border-[#1E2C45] text-slate-300 hover:text-white'
                  }`}
                >
                  {sub.label}
                </button>
              ))}
            </div>
            <span className="text-[11px] text-slate-400 inline-flex items-center gap-1">
              <FileText className="w-3.5 h-3.5" aria-hidden="true" />
              Read-only minimal fields (no secrets or passwords)
            </span>
          </div>

          {recordsLoading ? (
            <LoadingSkeleton rows={4} label="Loading system records" />
          ) : recordsError ? (
            <ErrorState
              title="Unable to load records"
              description={recordsError}
              onRetry={() => void loadRecordsView(recordTab, selectedMatchId)}
            />
          ) : recordTab === 'balls' ? (
            matchBalls.length === 0 ? (
              <EmptyState title="No ball records" description="No deliveries stored for the selected match." />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-[#1E2C45] text-slate-400">
                      <th className="py-2 pr-3 font-medium">Seq</th>
                      <th className="py-2 pr-3 font-medium">Over</th>
                      <th className="py-2 pr-3 font-medium">Outcome</th>
                      <th className="py-2 pr-3 font-medium">Source</th>
                      <th className="py-2 font-medium">Commentary</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#1E2C45]/60">
                    {matchBalls.map((b) => (
                      <tr key={`${b.matchId}-${b.seq}`}>
                        <td className="py-2 pr-3 font-mono-num text-[#38BDF8]">{b.seq}</td>
                        <td className="py-2 pr-3 font-mono-num text-slate-300">{b.over}.{b.ball}</td>
                        <td className="py-2 pr-3 font-mono-num text-white">
                          {b.runs}r{b.wickets ? ' W' : ''}
                        </td>
                        <td className="py-2 pr-3 text-slate-300">{b.commentarySource}</td>
                        <td className="py-2 text-slate-200 max-w-md truncate">
                          {b.aiCommentary || b.commentary}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )
          ) : recordTab === 'predictions' ? (
            predictions.length === 0 ? (
              <EmptyState title="No predictions" description="No fan predictions have been submitted yet." />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-[#1E2C45] text-slate-400">
                      <th className="py-2 pr-3 font-medium">Match</th>
                      <th className="py-2 pr-3 font-medium">Inn / Over</th>
                      <th className="py-2 pr-3 font-medium">Bucket</th>
                      <th className="py-2 pr-3 font-medium">Status</th>
                      <th className="py-2 font-medium text-right">Points</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#1E2C45]/60">
                    {predictions.map((p) => (
                      <tr key={p.id}>
                        <td className="py-2 pr-3 font-mono-num text-[#38BDF8]">{p.matchId}</td>
                        <td className="py-2 pr-3 font-mono-num text-slate-300">
                          {p.innings} / {p.over}
                        </td>
                        <td className="py-2 pr-3 text-white">{p.bucket}</td>
                        <td className="py-2 pr-3 capitalize text-slate-300">{p.status}</td>
                        <td className="py-2 text-right font-mono-num text-[#22C55E]">{p.points}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )
          ) : recordTab === 'chat' ? (
            chatMessages.length === 0 ? (
              <EmptyState title="No chat records" description="No fan chat messages are stored yet." />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-[#1E2C45] text-slate-400">
                      <th className="py-2 pr-3 font-medium">Match</th>
                      <th className="py-2 pr-3 font-medium">Username</th>
                      <th className="py-2 pr-3 font-medium">Status</th>
                      <th className="py-2 pr-3 font-medium">Message</th>
                      <th className="py-2 font-medium text-right">Created</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#1E2C45]/60">
                    {chatMessages.map((msg) => (
                      <tr key={msg.id}>
                        <td className="py-2 pr-3 font-mono-num text-[#38BDF8]">{msg.matchId}</td>
                        <td className="py-2 pr-3 text-white">{msg.username}</td>
                        <td className="py-2 pr-3 capitalize text-slate-300">{msg.moderationStatus}</td>
                        <td className="py-2 pr-3 text-slate-200 max-w-md truncate">{msg.text}</td>
                        <td className="py-2 text-right text-slate-400 whitespace-nowrap">
                          {formatTimestamp(msg.createdAt)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )
          ) : recordTab === 'summaries' ? (
            summaries.length === 0 ? (
              <EmptyState title="No innings summaries" description="Summaries are generated when an innings concludes." />
            ) : (
              <div className="space-y-3">
                {summaries.map((sum) => (
                  <div
                    key={`${sum.matchId}-${sum.innings}`}
                    className="rounded-xl bg-[#080E1A] border border-[#1E2C45] p-4 text-xs space-y-1.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-white">
                        {sum.matchId} · Innings {sum.innings} ({sum.battingTeam} {sum.runs}/{sum.wickets} in {sum.overs})
                      </span>
                      <span className="font-mono-num text-[#38BDF8]">{sum.source}</span>
                    </div>
                    <p className="text-slate-300">{sum.summary}</p>
                  </div>
                ))}
              </div>
            )
          ) : (
            <div className="space-y-4">
              {commentaryCounts && (
                <div className="grid grid-cols-3 gap-3 text-xs">
                  <div className="rounded-xl bg-[#080E1A] border border-[#1E2C45] p-3">
                    <div className="text-slate-400">AI</div>
                    <div className="font-mono-num text-xl font-bold text-[#22C55E]">{commentaryCounts.ai}</div>
                  </div>
                  <div className="rounded-xl bg-[#080E1A] border border-[#1E2C45] p-3">
                    <div className="text-slate-400">Fallback</div>
                    <div className="font-mono-num text-xl font-bold text-amber-300">{commentaryCounts.fallback}</div>
                  </div>
                  <div className="rounded-xl bg-[#080E1A] border border-[#1E2C45] p-3">
                    <div className="text-slate-400">Pending</div>
                    <div className="font-mono-num text-xl font-bold text-slate-300">{commentaryCounts.pending}</div>
                  </div>
                </div>
              )}
              {commentaryBalls.length === 0 ? (
                <EmptyState title="No commentary records" description="Deliveries will appear here once generated." />
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-[#1E2C45] text-slate-400">
                        <th className="py-2 pr-3 font-medium">Match / Seq</th>
                        <th className="py-2 pr-3 font-medium">Source</th>
                        <th className="py-2 font-medium">Line</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#1E2C45]/60">
                      {commentaryBalls.map((b) => (
                        <tr key={`${b.matchId}-${b.seq}`}>
                          <td className="py-2 pr-3 font-mono-num text-[#38BDF8]">
                            {b.matchId} #{b.seq}
                          </td>
                          <td className="py-2 pr-3 text-slate-300">{b.commentarySource}</td>
                          <td className="py-2 text-slate-200 max-w-lg truncate">
                            {b.aiCommentary || b.commentary}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </section>
      )}

      {/* SYSTEM ACTIVITY / AUDIT LOGS TAB */}
      {activeTab === 'activity' && (
        <section className="rounded-2xl bg-[#0D1524] border border-[#1E2C45] p-6 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-lg font-semibold text-white">Security &amp; Admin Audit Logs</h2>
              <p className="text-xs text-slate-400">
                Tracks admin logins and simulator operations with sensitive credentials automatically excluded.
              </p>
            </div>
            <select
              value={auditFilter}
              onChange={(e) => setAuditFilter(e.target.value)}
              aria-label="Filter audit logs by action"
              className="rounded-lg bg-[#080E1A] border border-[#1E2C45] px-3 py-2 text-xs text-slate-200 focus:outline-none focus:ring-2 focus:ring-[#22C55E]"
            >
              <option value="">All actions</option>
              <option value="admin_login">admin_login</option>
              <option value="simulator_start">simulator_start</option>
              <option value="simulator_stop">simulator_stop</option>
              <option value="simulator_step">simulator_step</option>
              <option value="simulator_restart">simulator_restart</option>
            </select>
          </div>

          {auditLoading ? (
            <LoadingSkeleton rows={4} label="Loading audit logs" />
          ) : auditError ? (
            <ErrorState
              title="Unable to load audit logs"
              description={auditError}
              onRetry={() => void loadAuditView(auditFilter)}
            />
          ) : auditLogs.length === 0 ? (
            <EmptyState
              title="No matching audit events"
              description="No administrator actions have been logged for the current filter."
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-[#1E2C45] text-slate-400">
                    <th className="py-2 pr-4 font-medium">Action</th>
                    <th className="py-2 pr-4 font-medium">Admin ID</th>
                    <th className="py-2 pr-4 font-medium">Target</th>
                    <th className="py-2 pr-4 font-medium">Metadata</th>
                    <th className="py-2 font-medium text-right">Timestamp</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#1E2C45]/60">
                  {auditLogs.map((entry) => (
                    <tr key={entry.id}>
                      <td className="py-2.5 pr-4 font-mono-num text-[#22C55E]">{entry.action}</td>
                      <td className="py-2.5 pr-4 font-mono-num text-slate-300">{entry.adminId}</td>
                      <td className="py-2.5 pr-4 text-slate-200">{entry.target}</td>
                      <td className="py-2.5 pr-4 text-slate-400 max-w-xs truncate">
                        {formatMetadata(entry.metadata)}
                      </td>
                      <td className="py-2.5 text-slate-400 text-right whitespace-nowrap">
                        {formatTimestamp(entry.timestamp)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}
    </div>
  );
}

function StatCard({
  label,
  value,
  icon,
}: {
  label: string;
  value: number;
  icon: React.ReactNode;
}) {
  return (
    <div className="rounded-2xl bg-[#0D1524] border border-[#1E2C45] p-5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs text-slate-400 truncate">{label}</span>
        {icon}
      </div>
      <div className="mt-2 font-mono-num text-3xl font-bold text-white">{value}</div>
    </div>
  );
}
