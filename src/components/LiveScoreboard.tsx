import { useEffect, useRef, useState } from 'react';
import { CricketMatch } from '../types/cricket';
import { HERO_ASSETS } from '../data/previewData';
import { calculateEconomy, calculateRunRate, calculateStrikeRate } from '../utils/cricketMath';
import { TeamBadge } from './TeamBadge';

export function getBallBadgeClass(ball: string): string {
  const value = ball.trim().toUpperCase();
  if (value === 'W') return 'bg-red-500/20 text-red-300 border-red-500/40';
  if (value === '6') return 'bg-[#22C55E]/20 text-[#4ADE80] border-[#22C55E]/40';
  if (value === '4') return 'bg-[#38BDF8]/20 text-[#7DD3FC] border-[#38BDF8]/40';
  if (value === 'WD' || value.startsWith('NB')) {
    return 'bg-amber-500/20 text-amber-300 border-amber-500/40';
  }
  if (value === '0' || value === '•') return 'bg-[#121D31] text-slate-400 border-[#1E2C45]';
  return 'bg-[#121D31] text-slate-100 border-[#283955]';
}

export function LiveScoreboard({ match }: { match: CricketMatch }) {
  const battingTeam =
    match.teams.find((t) => t.id === match.battingTeamId) ?? match.teams[1];
  const bowlingTeam =
    match.teams.find((t) => t.id === match.bowlingTeamId) ?? match.teams[0];
  const activeInnings =
    match.innings?.find((inn) => inn.teamId === battingTeam.id) ??
    match.innings?.[match.innings.length - 1];

  const currentBatters = activeInnings?.batting.filter((b) => b.isNotOut) ?? [];
  const currentBowler = activeInnings?.bowling.find((b) => b.isCurrent);
  const runRate =
    match.currentRunRate ??
    calculateRunRate(battingTeam.score ?? 0, battingTeam.overs ?? '0.0');

  const isBackendLive = match.dataSource === 'backend' && match.status === 'live';
  const scoreSignature = `${match.id}:${battingTeam.score ?? ''}/${battingTeam.wickets ?? ''}:${battingTeam.overs ?? ''}`;
  const prevScoreRef = useRef<string | null>(null);
  const [scorePulsing, setScorePulsing] = useState(false);

  useEffect(() => {
    if (prevScoreRef.current !== null && prevScoreRef.current !== scoreSignature) {
      setScorePulsing(true);
      const timer = window.setTimeout(() => setScorePulsing(false), 450);
      prevScoreRef.current = scoreSignature;
      return () => window.clearTimeout(timer);
    }
    prevScoreRef.current = scoreSignature;
    return undefined;
  }, [scoreSignature]);

  const showDirectCrease =
    currentBatters.length === 0 &&
    !currentBowler &&
    Boolean(match.striker || match.nonStriker || match.currentBowler);

  return (
    <section
      className="relative rounded-2xl overflow-hidden border border-[#1E2C45] bg-[#0D1524]"
      aria-label="Live Match Scoreboard"
    >
      {/* Subtle cinematic pitch backdrop with strong contrast scrim */}
      <img
        src={HERO_ASSETS.pitchCloseup}
        alt=""
        aria-hidden="true"
        referrerPolicy="no-referrer"
        className="absolute inset-0 w-full h-full object-cover opacity-20 pointer-events-none"
      />
      <div className="absolute inset-0 bg-gradient-to-br from-[#060B14]/95 via-[#0D1524]/90 to-[#060B14]/95 pointer-events-none" />

      <div className="relative p-5 sm:p-7 lg:p-8">
        {/* Top match metadata line */}
        <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-slate-300 border-b border-[#1E2C45] pb-4">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 font-semibold text-[#22C55E]">
              {isBackendLive && (
                <span
                  className="w-2 h-2 rounded-full bg-[#22C55E] animate-pulse"
                  aria-hidden="true"
                />
              )}
              {match.status === 'live'
                ? match.dataSource === 'backend'
                  ? 'Live Match Feed'
                  : 'Sample Live Preview'
                : match.status === 'completed'
                  ? 'Final Result'
                  : 'Upcoming Fixture'}
            </span>
            <span aria-hidden="true" className="text-slate-600">·</span>
            <span>{match.series}</span>
            <span aria-hidden="true" className="text-slate-600">·</span>
            <span>{match.venue}</span>
          </div>
          <span className="text-slate-400 font-mono-num">{match.startTimeLabel}</span>
        </div>

        {/* Main scoreboard split */}
        <div className="mt-6 grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
          <div className="lg:col-span-7 flex flex-col sm:flex-row sm:items-center justify-between gap-6">
            <div className="space-y-4">
              {/* Batting team main score */}
              <div className="flex items-center gap-4">
                <TeamBadge
                  shortName={battingTeam.shortName}
                  primaryColor={battingTeam.primaryColor}
                  secondaryColor={battingTeam.secondaryColor}
                  size="lg"
                />
                <div>
                  <div className="text-xs text-[#22C55E] font-medium">
                    Batting · {battingTeam.name}
                  </div>
                  <div className="flex items-baseline gap-2.5 mt-0.5">
                    <span
                      className={`inline-block font-display text-5xl sm:text-6xl font-extrabold tracking-tight tabular-nums leading-none origin-left transition-transform transition-colors duration-300 ${
                        scorePulsing ? 'scale-[1.04] text-[#4ADE80]' : 'scale-100 text-white'
                      }`}
                    >
                      {battingTeam.score !== undefined
                        ? `${battingTeam.score}/${battingTeam.wickets}`
                        : '—'}
                    </span>
                    {battingTeam.overs && (
                      <span className="font-mono-num text-lg text-slate-300">
                        {battingTeam.overs} ov
                      </span>
                    )}
                  </div>
                </div>
              </div>

              {/* Bowling team summary */}
              <div className="flex items-center gap-3 pl-1 text-sm text-slate-300">
                <TeamBadge
                  shortName={bowlingTeam.shortName}
                  primaryColor={bowlingTeam.primaryColor}
                  secondaryColor={bowlingTeam.secondaryColor}
                  size="sm"
                />
                <span>{bowlingTeam.name}</span>
                {bowlingTeam.score !== undefined ? (
                  <span className="font-mono-num text-white font-semibold">
                    {bowlingTeam.score}/{bowlingTeam.wickets}{' '}
                    <span className="text-slate-400 font-normal">({bowlingTeam.overs})</span>
                  </span>
                ) : (
                  <span className="text-slate-500">Bowling</span>
                )}
              </div>
            </div>

            <div className="sm:text-right">
              <p
                className={`text-base sm:text-lg font-semibold ${
                  match.status === 'completed' ? 'text-[#4ADE80]' : 'text-white'
                }`}
              >
                {match.resultSummary && match.status === 'completed'
                  ? match.resultSummary
                  : match.statusSummary}
              </p>
              {match.target && (
                <p className="mt-1 text-xs text-slate-400 font-mono-num">
                  Target {match.target}
                </p>
              )}
              {match.recentBalls && match.recentBalls.length > 0 && (
                <div className="mt-4 flex flex-wrap sm:justify-end items-center gap-2">
                  <span className="text-xs text-slate-400 mr-1">Recent</span>
                  {match.recentBalls.map((ball, idx) => (
                    <span
                      key={`${ball}-${idx}`}
                      className={`min-w-8 h-8 px-1.5 rounded-full border font-mono-num text-xs font-semibold flex items-center justify-center whitespace-nowrap ${getBallBadgeClass(
                        ball
                      )}`}
                      aria-label={`Ball result ${ball === 'W' ? 'wicket' : ball === '0' ? 'dot ball' : ball}`}
                    >
                      {ball === '0' ? '•' : ball}
                    </span>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Right metric column */}
          <div className="lg:col-span-5 grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-2 gap-4 pt-4 lg:pt-0 lg:pl-6 border-t lg:border-t-0 lg:border-l border-[#1E2C45]">
            <div>
              <div className="text-xs text-slate-400">Run Rate</div>
              <div className="mt-1 font-mono-num text-2xl font-semibold text-white">
                {runRate.toFixed(2)}
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-400">Required Rate</div>
              <div className="mt-1 font-mono-num text-2xl font-semibold text-[#38BDF8]">
                {match.requiredRunRate !== undefined
                  ? match.requiredRunRate.toFixed(2)
                  : '—'}
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-400">Partnership</div>
              <div className="mt-1 font-mono-num text-lg font-semibold text-white">
                {match.partnership
                  ? `${match.partnership.runs} (${match.partnership.balls})`
                  : '—'}
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-400">Last 5 Overs</div>
              <div className="mt-1 font-mono-num text-sm font-medium text-slate-200">
                {match.lastFiveOvers ?? (match.lastSeq !== undefined ? `Ball #${match.lastSeq}` : '—')}
              </div>
            </div>
          </div>
        </div>

        {/* Active crease: Current batsmen & bowler (from full scorecard OR direct backend fields) */}
        {(currentBatters.length > 0 || currentBowler) && (
          <div className="mt-7 pt-5 border-t border-[#1E2C45] grid grid-cols-1 md:grid-cols-2 gap-6">
            <div>
              <h2 className="text-xs font-medium text-slate-400 mb-3">
                Current Batsmen
              </h2>
              <div className="space-y-2.5">
                {currentBatters.map((batter) => (
                  <div
                    key={batter.playerId}
                    className="flex items-center justify-between gap-4 text-sm"
                  >
                    <span className="font-medium text-white truncate">
                      {batter.name}
                      {batter.isStriker && (
                        <span className="text-[#22C55E] ml-1" aria-label="on strike">
                          *
                        </span>
                      )}
                    </span>
                    <div className="flex items-center gap-4 font-mono-num shrink-0 text-xs sm:text-sm">
                      <span className="text-white font-semibold">
                        {batter.runs}{' '}
                        <span className="text-slate-400 font-normal">({batter.balls})</span>
                      </span>
                      <span className="text-slate-400 hidden sm:inline">
                        {batter.fours}x4 · {batter.sixes}x6
                      </span>
                      <span className="text-[#38BDF8] w-14 text-right">
                        SR {calculateStrikeRate(batter.runs, batter.balls).toFixed(0)}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {currentBowler && (
              <div>
                <h2 className="text-xs font-medium text-slate-400 mb-3">
                  Current Bowler
                </h2>
                <div className="flex items-center justify-between gap-4 text-sm">
                  <span className="font-medium text-white truncate">
                    {currentBowler.name}
                  </span>
                  <div className="flex items-center gap-4 font-mono-num shrink-0 text-xs sm:text-sm">
                    <span className="text-white font-semibold">
                      {currentBowler.wickets}/{currentBowler.runs}
                    </span>
                    <span className="text-slate-400">{currentBowler.overs} ov</span>
                    <span className="text-[#38BDF8] w-16 text-right">
                      EC {calculateEconomy(currentBowler.runs, currentBowler.overs).toFixed(2)}
                    </span>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {showDirectCrease && (
          <div className="mt-7 pt-5 border-t border-[#1E2C45] grid grid-cols-1 md:grid-cols-2 gap-6">
            <div>
              <h2 className="text-xs font-medium text-slate-400 mb-3">
                Current Batsmen
              </h2>
              <div className="space-y-2 text-sm">
                {match.striker && (
                  <div className="flex items-center justify-between gap-3">
                    <span className="font-medium text-white truncate">
                      {match.striker}
                      <span className="text-[#22C55E] ml-1" aria-label="on strike">*</span>
                    </span>
                    <span className="text-xs text-[#22C55E] shrink-0">On strike</span>
                  </div>
                )}
                {match.nonStriker && (
                  <div className="flex items-center justify-between gap-3">
                    <span className="font-medium text-slate-300 truncate">{match.nonStriker}</span>
                    <span className="text-xs text-slate-500 shrink-0">Non-striker</span>
                  </div>
                )}
              </div>
            </div>

            {match.currentBowler && (
              <div>
                <h2 className="text-xs font-medium text-slate-400 mb-3">
                  Current Bowler
                </h2>
                <div className="flex items-center justify-between gap-3 text-sm">
                  <span className="font-medium text-white truncate">{match.currentBowler}</span>
                  <span className="text-xs text-[#38BDF8] shrink-0">{bowlingTeam.name}</span>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </section>
  );
}

