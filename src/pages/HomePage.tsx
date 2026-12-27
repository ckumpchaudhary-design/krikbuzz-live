import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Flame, Trophy } from 'lucide-react';
import { HERO_ASSETS } from '../data/previewData';
import { loadMatchesWithSource, MatchesLoadResult } from '../services/matchService';
import { CricketMatch } from '../types/cricket';
import { MatchCard } from '../components/MatchCard';
import { TeamBadge } from '../components/TeamBadge';
import { EmptyState, ErrorState, LoadingSkeleton } from '../components/StateViews';
import { getBallBadgeClass } from '../components/LiveScoreboard';

export function HomePage() {
  const [matches, setMatches] = useState<CricketMatch[]>([]);
  const [sourceInfo, setSourceInfo] = useState<Omit<MatchesLoadResult, 'matches'> | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadMatches = async () => {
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
    } catch {
      setError('Could not load matches from the backend API right now.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadMatches();
  }, []);

  const featured = matches.find((m) => m.isFeatured) ?? matches[0];
  const recentResults = matches.filter((m) => m.status === 'completed');
  const upcomingMatches = matches.filter((m) => m.status === 'upcoming');
  const otherLive = matches.filter((m) => m.status === 'live' && m.id !== featured?.id);

  return (
    <div className="space-y-14 pb-20 md:pb-16">
      {/* Cinematic Hero + Featured Live Match Preview */}
      <section className="relative overflow-hidden border-b border-[#1E2C45]">
        <img
          src={HERO_ASSETS.stadiumWide}
          alt="Cricket stadium under floodlights at night"
          referrerPolicy="no-referrer"
          className="absolute inset-0 w-full h-full object-cover object-center opacity-35"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-[#060B14] via-[#060B14]/80 to-[#060B14]/65" />

        <div className="relative max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12 lg:py-16">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-stretch">
            {/* Editorial Headline Column */}
            <div className="lg:col-span-5 flex flex-col justify-center">
              <p className="text-xs font-medium text-[#22C55E] tracking-wide">
                {sourceInfo?.source === 'backend'
                  ? 'Connected Backend Feed · Live API'
                  : sourceInfo?.backendHealthy
                    ? 'Backend Healthy · Sample Match Preview'
                    : 'Sample Match Preview · Broadcast Interface'}
              </p>
              <h1 className="mt-3 font-display text-5xl sm:text-6xl font-extrabold text-white leading-[0.98] tracking-tight text-balance">
                Every Over. Every Call. Built for Match Night.
              </h1>
              <p className="mt-4 text-base text-slate-300 leading-relaxed max-w-lg">
                Track ball-by-ball commentary, deep scorecards, next-over predictions, and fan discussions in a focused dark match centre ready for live data feeds.
              </p>

              <div className="mt-7 flex flex-wrap items-center gap-3">
                <Link
                  to={featured ? `/matches/${featured.id}` : '/matches'}
                  className="inline-flex items-center gap-2 px-6 py-3 rounded-lg bg-[#22C55E] text-[#052E16] text-sm font-semibold hover:bg-[#16A34A] hover:text-white transition-colors whitespace-nowrap"
                >
                  Open Match Centre
                  <ArrowRight className="w-4 h-4" aria-hidden="true" />
                </Link>
                <Link
                  to="/predictions"
                  className="inline-flex items-center gap-2 px-5 py-3 rounded-lg border border-[#1E2C45] bg-[#0D1524]/80 text-slate-100 text-sm font-medium hover:border-[#38BDF8]/60 hover:text-white transition-colors whitespace-nowrap"
                >
                  Make Over Prediction
                </Link>
              </div>
            </div>

            {/* Featured Live Match Card */}
            <div className="lg:col-span-7 flex flex-col">
              {loading ? (
                <div className="flex-1 rounded-2xl bg-[#0D1524]/90 border border-[#1E2C45] p-6">
                  <LoadingSkeleton rows={3} label="Loading featured match" />
                </div>
              ) : error || !featured ? (
                <ErrorState
                  title="Featured match unavailable"
                  description={error ?? 'No featured preview match found.'}
                  onRetry={() => void loadMatches()}
                />
              ) : (
                <article
                  className="flex-1 rounded-2xl bg-[#0D1524]/92 backdrop-blur-md border border-[#1E2C45] p-6 sm:p-7 flex flex-col justify-between"
                  aria-label="Featured live match preview"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 pb-4 border-b border-[#1E2C45]">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
                      <span className="inline-flex items-center gap-1.5 font-semibold text-[#22C55E] whitespace-nowrap shrink-0">
                        <span className="w-2 h-2 rounded-full bg-[#22C55E] shrink-0" aria-hidden="true" />
                        Live Preview
                      </span>
                      <span className="text-slate-600" aria-hidden="true">·</span>
                      <span className="text-slate-300 whitespace-nowrap">{featured.matchLabel}</span>
                      <span className="text-slate-600 hidden sm:inline" aria-hidden="true">·</span>
                      <span className="text-slate-400">{featured.venue}</span>
                    </div>
                    <span className="text-xs font-mono-num text-slate-400">
                      {featured.startTimeLabel}
                    </span>
                  </div>

                  {/* Teams & Scores */}
                  <div className="my-6 space-y-5">
                    {featured.teams.map((team) => {
                      const isBatting = team.id === featured.battingTeamId;
                      return (
                        <div
                          key={team.id}
                          className="flex items-center justify-between gap-4"
                        >
                          <div className="flex items-center gap-4 min-w-0">
                            <TeamBadge
                              shortName={team.shortName}
                              primaryColor={team.primaryColor}
                              secondaryColor={team.secondaryColor}
                              size="lg"
                            />
                            <div className="min-w-0">
                              <div className="flex items-center gap-2">
                                <span className="text-lg sm:text-xl font-semibold text-white truncate">
                                  {team.name}
                                </span>
                                {isBatting && (
                                  <span className="text-xs font-medium text-[#22C55E]">
                                    Batting
                                  </span>
                                )}
                              </div>
                              <p className="text-xs text-slate-400">{team.shortName}</p>
                            </div>
                          </div>

                          <div className="text-right font-mono-num shrink-0">
                            <div className="font-display text-4xl sm:text-5xl font-bold text-white leading-none tracking-tight">
                              {team.score}/{team.wickets}
                            </div>
                            <div className="mt-1 text-xs text-slate-400">
                              {team.overs} overs
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {/* Status + Recent Balls */}
                  <div className="pt-4 border-t border-[#1E2C45] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    <div>
                      <p className="text-sm font-semibold text-white">
                        {featured.statusSummary}
                      </p>
                      <p className="mt-0.5 text-xs text-slate-400 font-mono-num">
                        CRR {featured.currentRunRate?.toFixed(2)} · RRR {featured.requiredRunRate?.toFixed(2)}
                      </p>
                    </div>

                    {featured.recentBalls && (
                      <div className="flex items-center gap-1.5">
                        {featured.recentBalls.map((ball, idx) => (
                          <span
                            key={`${ball}-${idx}`}
                            className={`w-7 h-7 rounded-full border font-mono-num text-[11px] font-semibold flex items-center justify-center ${getBallBadgeClass(
                              ball
                            )}`}
                          >
                            {ball === '0' ? '•' : ball}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                </article>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* Main Content Container */}
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-14">
        {/* Also Live in Preview */}
        {otherLive.length > 0 && (
          <section aria-labelledby="also-live-heading">
            <div className="flex items-center justify-between mb-5">
              <h2 id="also-live-heading" className="text-xl font-semibold text-white">
                Also in Match Centre
              </h2>
              <Link
                to="/matches"
                className="text-sm text-[#38BDF8] hover:text-white transition-colors font-medium whitespace-nowrap"
              >
                All matches
              </Link>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              {otherLive.map((match) => (
                <MatchCard key={match.id} match={match} />
              ))}
              {featured && (
                <MatchCard key={`${featured.id}-secondary`} match={featured} />
              )}
            </div>
          </section>
        )}

        {/* Recent Match Results */}
        <section aria-labelledby="recent-results-heading">
          <div className="flex items-center justify-between mb-5">
            <div>
              <h2 id="recent-results-heading" className="text-2xl font-semibold text-white">
                Recent Match Results
              </h2>
              <p className="text-sm text-slate-400 mt-1">
                Completed sample fixtures from international series.
              </p>
            </div>
            <Link
              to="/matches"
              className="text-sm text-[#38BDF8] hover:text-white transition-colors font-medium whitespace-nowrap"
            >
              View all
            </Link>
          </div>

          {loading ? (
            <LoadingSkeleton rows={2} />
          ) : recentResults.length === 0 ? (
            <EmptyState
              title="No recent results"
              description="Completed match summaries will appear here once fixtures finish."
            />
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              {recentResults.map((match) => (
                <MatchCard key={match.id} match={match} />
              ))}
            </div>
          )}
        </section>

        {/* Upcoming Matches */}
        <section aria-labelledby="upcoming-matches-heading">
          <div className="flex items-center justify-between mb-5">
            <div>
              <h2 id="upcoming-matches-heading" className="text-2xl font-semibold text-white">
                Upcoming Matches
              </h2>
              <p className="text-sm text-slate-400 mt-1">
                Scheduled fixtures across T20I, ODI, and Test formats.
              </p>
            </div>
          </div>

          {loading ? (
            <LoadingSkeleton rows={3} />
          ) : upcomingMatches.length === 0 ? (
            <EmptyState
              title="No upcoming fixtures"
              description="Scheduled matches will appear here when published."
            />
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
              {upcomingMatches.map((match) => (
                <MatchCard key={match.id} match={match} />
              ))}
            </div>
          )}
        </section>

        {/* Predictions & Leaderboard Callout */}
        <section className="relative rounded-2xl overflow-hidden border border-[#1E2C45] bg-[#0D1524]">
          <div className="grid grid-cols-1 lg:grid-cols-12 items-stretch">
            <div className="lg:col-span-7 p-7 sm:p-10 flex flex-col justify-center">
              <h2 className="font-display text-3xl sm:text-4xl font-bold text-white tracking-tight text-balance">
                Call the Next Over. Climb the Leaderboard.
              </h2>
              <p className="mt-3 text-sm sm:text-base text-slate-300 max-w-xl leading-relaxed">
                Pick whether the upcoming over yields 0-5, 6-10, or 11+ runs before the ball locks. Compare your reads against fellow fans on the preview leaderboard.
              </p>
              <div className="mt-6 flex flex-wrap items-center gap-3">
                <Link
                  to="/predictions"
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-[#22C55E] text-[#052E16] text-sm font-semibold hover:bg-[#16A34A] hover:text-white transition-colors"
                >
                  <Flame className="w-4 h-4" aria-hidden="true" />
                  Open Predictions
                </Link>
                <Link
                  to="/leaderboard"
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg border border-[#1E2C45] text-slate-200 text-sm font-medium hover:border-[#38BDF8]/60 hover:text-white transition-colors"
                >
                  <Trophy className="w-4 h-4" aria-hidden="true" />
                  View Rankings
                </Link>
              </div>
            </div>
            <div className="lg:col-span-5 relative min-h-[220px]">
              <img
                src={HERO_ASSETS.batterAction}
                alt="Cricket batter playing a cover drive under night stadium floodlights"
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover"
              />
              <div className="absolute inset-0 bg-gradient-to-r from-[#0D1524] via-transparent to-transparent hidden lg:block" />
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
