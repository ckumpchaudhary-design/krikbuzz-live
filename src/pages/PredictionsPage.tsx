import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle2, Lock, Unlock, Wifi, WifiOff } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useMatchWebSocket } from '../hooks/useMatchWebSocket';
import { loadMatchesWithSource, MatchesLoadResult } from '../services/matchService';
import {
  BackendPredictionDto,
  fetchMyPredictions,
  fetchPredictionState,
  MatchOverStateDto,
  PredictionBucket,
  submitMatchPrediction,
  UserPredictionStatsDto,
} from '../services/predictionApi';
import { CricketMatch } from '../types/cricket';
import { EmptyState, ErrorState, LoadingSkeleton } from '../components/StateViews';

const BUCKET_OPTIONS: ReadonlyArray<{
  id: PredictionBucket;
  label: string;
  description: string;
}> = [
  { id: '0-5', label: '0-5 Runs', description: 'Quiet over or wicket pressure' },
  { id: '6-10', label: '6-10 Runs', description: 'Steady rotation and a boundary' },
  { id: '11+', label: '11+ Runs', description: 'Attacking over with big hits' },
];

export function PredictionsPage() {
  const { user, isAuthenticated, isAdmin } = useAuth();

  const [matches, setMatches] = useState<CricketMatch[]>([]);
  const [sourceInfo, setSourceInfo] = useState<Omit<MatchesLoadResult, 'matches'> | null>(null);
  const [selectedMatchId, setSelectedMatchId] = useState<string>('demo');

  const [overState, setOverState] = useState<MatchOverStateDto | null>(null);
  const [myPredictions, setMyPredictions] = useState<BackendPredictionDto[]>([]);
  const [userStats, setUserStats] = useState<UserPredictionStatsDto | null>(null);

  const [selectedBucket, setSelectedBucket] = useState<PredictionBucket | null>(null);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ kind: 'success' | 'error'; text: string } | null>(
    null
  );

  const refreshMatchAndPredictions = useCallback(
    async (matchId: string, authenticated: boolean) => {
      try {
        const state = await fetchPredictionState(matchId);
        setOverState(state);

        if (authenticated) {
          const mine = await fetchMyPredictions(matchId);
          setMyPredictions(mine.predictions);
          setUserStats(mine.stats);
          setOverState(mine.overState);
        } else {
          setMyPredictions([]);
          setUserStats(null);
        }
        setError(null);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to load prediction state.');
      }
    },
    []
  );

  const loadInitial = useCallback(async () => {
    setLoading(true);
    setError(null);
    setFeedback(null);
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
        await refreshMatchAndPredictions(target.id, isAuthenticated);
      } else {
        setOverState(null);
        setMyPredictions([]);
        setUserStats(null);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load predictions.');
    } finally {
      setLoading(false);
    }
  }, [isAuthenticated, refreshMatchAndPredictions]);

  useEffect(() => {
    void loadInitial();
  }, [loadInitial]);

  const activeBackendMatchId = sourceInfo?.source === 'backend' ? selectedMatchId : null;

  const { status: wsStatus } = useMatchWebSocket({
    matchId: activeBackendMatchId,
    enabled: Boolean(activeBackendMatchId),
    onBall: () => {
      if (activeBackendMatchId) {
        void refreshMatchAndPredictions(activeBackendMatchId, isAuthenticated);
      }
    },
    onMatchUpdate: () => {
      if (activeBackendMatchId) {
        void refreshMatchAndPredictions(activeBackendMatchId, isAuthenticated);
      }
    },
    onPredictionsLocked: () => {
      if (activeBackendMatchId) {
        void refreshMatchAndPredictions(activeBackendMatchId, isAuthenticated);
      }
    },
    onLeaderboard: (payload) => {
      if (activeBackendMatchId) {
        void refreshMatchAndPredictions(activeBackendMatchId, isAuthenticated);
        setFeedback({
          kind: 'success',
          text: `Over ${payload.over} settled (${payload.actualRuns} runs · ${payload.actualBucket}). Leaderboard updated!`,
        });
      }
    },
  });

  const handleMatchChange = async (nextMatchId: string) => {
    setSelectedMatchId(nextMatchId);
    setSelectedBucket(null);
    setFeedback(null);
    if (sourceInfo?.source === 'backend') {
      await refreshMatchAndPredictions(nextMatchId, isAuthenticated);
    }
  };

  const targetOver = overState?.upcomingOver ?? null;
  const targetInnings = overState?.innings ?? 1;
  const existingPrediction =
    targetOver !== null
      ? myPredictions.find((p) => p.innings === targetInnings && p.over === targetOver)
      : undefined;

  const handleSubmit = async () => {
    if (!activeBackendMatchId || !overState || targetOver === null) return;
    if (!selectedBucket) {
      setFeedback({
        kind: 'error',
        text: 'Select one of the three run bands (0-5, 6-10, or 11+) before submitting.',
      });
      return;
    }

    setSubmitting(true);
    setFeedback(null);
    try {
      const created = await submitMatchPrediction(activeBackendMatchId, {
        innings: overState.innings,
        over: targetOver,
        bucket: selectedBucket,
      });
      setMyPredictions((prev) => [created, ...prev]);
      setSelectedBucket(null);
      setFeedback({
        kind: 'success',
        text: `Prediction submitted: ${created.bucket} runs for Innings ${created.innings}, Over ${created.over}. It locks automatically when the over begins.`,
      });
      await refreshMatchAndPredictions(activeBackendMatchId, isAuthenticated);
    } catch (err) {
      setFeedback({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Unable to submit prediction.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const activeMatch = matches.find((m) => m.id === selectedMatchId) ?? matches[0];
  const isLockedOrDone = !overState || overState.status === 'completed' || targetOver === null;
  const cannotPredictRole = isAuthenticated && isAdmin;
  const selectionDisabled =
    !isAuthenticated ||
    cannotPredictRole ||
    isLockedOrDone ||
    Boolean(existingPrediction) ||
    submitting;

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 sm:py-10 pb-24 md:pb-16 space-y-8">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="font-display text-4xl sm:text-5xl font-bold text-white tracking-tight">
              Next Over Predictions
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
            Predict total runs (including extras) in the upcoming over. Picks cannot be edited once submitted.
          </p>
        </div>

        {/* Exact Scoring Rules Legend */}
        <div className="flex items-center gap-5 text-xs text-slate-300 border border-[#1E2C45] bg-[#0D1524] rounded-xl px-4 py-3 shrink-0">
          <div>
            <span className="text-slate-400 block">Exact</span>
            <span className="font-mono-num text-[#22C55E] font-semibold">10 pts</span>
          </div>
          <div className="h-7 w-px bg-[#1E2C45]" aria-hidden="true" />
          <div>
            <span className="text-slate-400 block">Adjacent</span>
            <span className="font-mono-num text-[#38BDF8] font-semibold">3 pts</span>
          </div>
          <div className="h-7 w-px bg-[#1E2C45]" aria-hidden="true" />
          <div>
            <span className="text-slate-400 block">Miss</span>
            <span className="font-mono-num text-slate-300 font-semibold">0 pts</span>
          </div>
        </div>
      </div>

      {/* Logged-in user real DB prediction stats */}
      {isAuthenticated && user && sourceInfo?.source === 'backend' && userStats && (
        <section
          aria-label="Your prediction statistics"
          className="grid grid-cols-2 sm:grid-cols-4 gap-4"
        >
          <div className="rounded-xl bg-[#0D1524] border border-[#1E2C45] p-4">
            <div className="text-xs text-slate-400">Total Points</div>
            <div className="mt-1 font-mono-num text-2xl font-bold text-[#22C55E]">
              {userStats.totalPoints}
            </div>
          </div>
          <div className="rounded-xl bg-[#0D1524] border border-[#1E2C45] p-4">
            <div className="text-xs text-slate-400">Predictions</div>
            <div className="mt-1 font-mono-num text-2xl font-bold text-white">
              {userStats.totalPredictions}
            </div>
          </div>
          <div className="rounded-xl bg-[#0D1524] border border-[#1E2C45] p-4">
            <div className="text-xs text-slate-400">Correct Picks</div>
            <div className="mt-1 font-mono-num text-2xl font-bold text-[#38BDF8]">
              {userStats.correctPredictions}
            </div>
          </div>
          <div className="rounded-xl bg-[#0D1524] border border-[#1E2C45] p-4">
            <div className="text-xs text-slate-400">Current Rank</div>
            <div className="mt-1 font-mono-num text-2xl font-bold text-white">
              {userStats.rank !== null ? `#${userStats.rank}` : '—'}
            </div>
          </div>
        </section>
      )}

      {loading ? (
        <LoadingSkeleton rows={4} label="Loading prediction state" />
      ) : sourceInfo?.source !== 'backend' ? (
        <EmptyState
          title="Live predictions require the connected backend & MongoDB"
          description="Backend API is currently unavailable. No sample predictions are displayed — start the Express backend with MONGODB_URI configured so fan predictions and points persist reliably in MongoDB."
          actionLabel="Retry connection"
          onAction={() => void loadInitial()}
        />
      ) : error ? (
        <ErrorState
          title="Predictions unavailable"
          description={error}
          onRetry={() => void loadInitial()}
        />
      ) : (
        <>
          {/* Active Prediction Card */}
          <section
            className="rounded-2xl bg-[#0D1524] border border-[#1E2C45] p-6 sm:p-8"
            aria-label="Upcoming over prediction"
          >
            <div className="flex flex-wrap items-start justify-between gap-4 pb-5 border-b border-[#1E2C45]">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400">
                  <span className="font-semibold text-[#38BDF8]">
                    {activeMatch
                      ? `${activeMatch.teams[0].name} vs ${activeMatch.teams[1].name}`
                      : selectedMatchId}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>Innings {targetInnings}</span>
                  {overState && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>
                        Current Over {overState.currentOver} ({overState.ballsBowledInCurrentOver}/6 balls)
                      </span>
                    </>
                  )}
                </div>

                <h2 className="text-2xl font-semibold text-white">
                  {targetOver !== null
                    ? `Predict runs in Over ${targetOver}`
                    : 'No upcoming over available'}
                </h2>

                {overState && overState.status === 'live' && targetOver !== null && (
                  <p className="text-xs text-slate-400">
                    {overState.hasCurrentOverStarted
                      ? `Over ${overState.currentOver} is in progress (locked) · Over ${targetOver} locks after ${overState.ballsRemainingInCurrentOver} more legal ball${overState.ballsRemainingInCurrentOver === 1 ? '' : 's'} when it starts.`
                      : `Over ${targetOver} has not started yet — submit before the first delivery is bowled.`}
                  </p>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-3">
                {matches.length > 1 && (
                  <select
                    aria-label="Select match for predictions"
                    value={selectedMatchId}
                    onChange={(e) => void handleMatchChange(e.target.value)}
                    className="rounded-lg bg-[#060B14] border border-[#1E2C45] px-3 py-2 text-xs text-white focus:outline-none focus:border-[#22C55E]"
                  >
                    {matches.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.teams[0].shortName} vs {m.teams[1].shortName} ({m.id})
                      </option>
                    ))}
                  </select>
                )}

                <span
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border ${
                    existingPrediction || isLockedOrDone
                      ? 'bg-amber-500/10 border-amber-500/35 text-amber-300'
                      : 'bg-[#22C55E]/10 border-[#22C55E]/35 text-[#4ADE80]'
                  }`}
                >
                  {existingPrediction ? (
                    <>
                      <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                      Submitted
                    </>
                  ) : isLockedOrDone ? (
                    <>
                      <Lock className="w-3.5 h-3.5" aria-hidden="true" />
                      Locked
                    </>
                  ) : (
                    <>
                      <Unlock className="w-3.5 h-3.5" aria-hidden="true" />
                      Open
                    </>
                  )}
                </span>
              </div>
            </div>

            {!isAuthenticated && (
              <div className="mt-5 rounded-xl border border-[#38BDF8]/30 bg-[#38BDF8]/10 px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-sm text-slate-200">
                <span>Sign in with a fan account to submit over predictions and climb the live leaderboard.</span>
                <div className="flex items-center gap-2">
                  <Link
                    to="/login"
                    className="px-3.5 py-1.5 rounded-lg border border-[#38BDF8]/50 text-xs font-medium text-white hover:bg-[#38BDF8]/20"
                  >
                    Login
                  </Link>
                  <Link
                    to="/signup"
                    className="px-3.5 py-1.5 rounded-lg bg-[#22C55E] text-[#052E16] text-xs font-semibold hover:bg-[#16A34A] hover:text-white"
                  >
                    Sign Up
                  </Link>
                </div>
              </div>
            )}

            {cannotPredictRole && (
              <div className="mt-5 rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-xs text-amber-200">
                Admin accounts manage simulations and cannot submit fan predictions. Sign in with a fan account to play.
              </div>
            )}

            {/* 3 Prediction Cards */}
            <div className="mt-6 grid grid-cols-1 md:grid-cols-3 gap-4">
              {BUCKET_OPTIONS.map((option) => {
                const activePick = existingPrediction?.bucket ?? selectedBucket;
                const isSelected = activePick === option.id;

                return (
                  <button
                    key={option.id}
                    type="button"
                    disabled={selectionDisabled}
                    onClick={() => {
                      setSelectedBucket(option.id);
                      setFeedback(null);
                    }}
                    aria-pressed={isSelected}
                    className={`text-left rounded-xl p-5 border transition-all ${
                      isSelected
                        ? 'bg-[#22C55E]/12 border-[#22C55E] ring-1 ring-[#22C55E]'
                        : 'bg-[#121D31] border-[#1E2C45] hover:border-[#38BDF8]/60'
                    } ${selectionDisabled ? 'cursor-default opacity-85' : 'cursor-pointer'}`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-display text-3xl font-bold text-white tabular-nums">
                        {option.label}
                      </span>
                      <span className="text-xs font-semibold text-[#22C55E]">
                        {existingPrediction?.bucket === option.id
                          ? 'Your pick'
                          : isSelected
                            ? 'Selected'
                            : '10 pts'}
                      </span>
                    </div>
                    <p className="mt-1.5 text-xs text-slate-300">{option.description}</p>
                  </button>
                );
              })}
            </div>

            {feedback && (
              <p
                role="status"
                className={`mt-4 text-sm ${
                  feedback.kind === 'success' ? 'text-[#4ADE80]' : 'text-red-300'
                }`}
              >
                {feedback.text}
              </p>
            )}

            <div className="mt-6 pt-5 border-t border-[#1E2C45] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <p className="text-xs text-slate-400">
                {existingPrediction
                  ? `Already submitted ${existingPrediction.bucket} for Innings ${existingPrediction.innings}, Over ${existingPrediction.over} (${existingPrediction.status}).`
                  : 'Predictions lock permanently when the target over starts.'}
              </p>

              <button
                type="button"
                disabled={selectionDisabled || !selectedBucket}
                onClick={() => void handleSubmit()}
                className="inline-flex items-center justify-center gap-2 px-6 py-2.5 rounded-lg bg-[#22C55E] text-[#052E16] text-sm font-semibold hover:bg-[#16A34A] hover:text-white transition-colors disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
              >
                <Lock className="w-4 h-4" aria-hidden="true" />
                {submitting
                  ? 'Submitting…'
                  : existingPrediction
                    ? 'Prediction Submitted'
                    : 'Submit Prediction'}
              </button>
            </div>
          </section>

          {/* My Submitted Predictions History */}
          {isAuthenticated && (
            <section className="space-y-4" aria-labelledby="my-predictions-heading">
              <h2 id="my-predictions-heading" className="text-xl font-semibold text-white">
                Your Match Predictions
              </h2>
              {myPredictions.length === 0 ? (
                <EmptyState
                  title="No predictions submitted yet"
                  description="Pick a run bucket for the upcoming over above to start earning points."
                />
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                  {myPredictions.map((pred) => (
                    <article
                      key={pred.id}
                      className="rounded-xl bg-[#0D1524] border border-[#1E2C45] p-5 space-y-3"
                    >
                      <div className="flex items-center justify-between text-xs">
                        <span className="text-slate-400">
                          Innings {pred.innings} · Over {pred.over}
                        </span>
                        <span
                          className={`font-semibold capitalize ${
                            pred.status === 'scored'
                              ? 'text-[#22C55E]'
                              : pred.status === 'locked'
                                ? 'text-amber-300'
                                : 'text-[#38BDF8]'
                          }`}
                        >
                          {pred.status}
                        </span>
                      </div>

                      <div className="flex items-baseline justify-between">
                        <span className="font-display text-2xl font-bold text-white">
                          {pred.bucket} Runs
                        </span>
                        {pred.status === 'scored' && (
                          <span className="font-mono-num text-sm font-semibold text-[#22C55E]">
                            +{pred.points} pts
                          </span>
                        )}
                      </div>

                      {pred.status === 'scored' && pred.actualRuns !== undefined && (
                        <p className="text-xs text-slate-400">
                          Actual over total:{' '}
                          <strong className="text-white font-mono-num">
                            {pred.actualRuns} runs
                          </strong>
                        </p>
                      )}
                    </article>
                  ))}
                </div>
              )}
            </section>
          )}
        </>
      )}
    </div>
  );
}
