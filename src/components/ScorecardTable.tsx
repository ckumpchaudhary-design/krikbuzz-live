import { useState } from 'react';
import { InningsScorecard } from '../types/cricket';
import { calculateEconomy, calculateStrikeRate } from '../utils/cricketMath';
import { EmptyState } from './StateViews';

export function ScorecardTable({ innings }: { innings?: InningsScorecard[] }) {
  const [activeIndex, setActiveIndex] = useState(innings && innings.length > 1 ? 1 : 0);

  if (!innings || innings.length === 0) {
    return (
      <EmptyState
        title="Scorecard not published"
        description="Full batting and bowling tables will appear here once the match begins."
      />
    );
  }

  const current = innings[activeIndex] ?? innings[0];

  return (
    <div className="space-y-6">
      {/* Innings selector */}
      <div className="flex flex-wrap items-center gap-2" role="tablist" aria-label="Select innings scorecard">
        {innings.map((inn, index) => {
          const active = index === activeIndex;
          return (
            <button
              key={inn.teamId}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setActiveIndex(index)}
              className={`px-4 py-2 rounded-lg text-sm font-medium transition-colors cursor-pointer whitespace-nowrap ${
                active
                  ? 'bg-[#22C55E] text-[#052E16] font-semibold'
                  : 'bg-[#121D31] text-slate-300 hover:text-white border border-[#1E2C45]'
              }`}
            >
              {inn.teamName} {inn.runs}/{inn.wickets} ({inn.overs})
            </button>
          );
        })}
      </div>

      {/* Batting Table */}
      <div>
        <h3 className="text-sm font-semibold text-white mb-3">Batting</h3>
        <div className="overflow-x-auto rounded-xl border border-[#1E2C45]">
          <table className="w-full text-left border-collapse min-w-[540px]">
            <thead>
              <tr className="bg-[#121D31]/80 text-xs text-slate-400 border-b border-[#1E2C45]">
                <th className="py-2.5 px-4 font-medium">Batter</th>
                <th className="py-2.5 px-3 font-medium">Dismissal</th>
                <th className="py-2.5 px-3 font-medium text-right">R</th>
                <th className="py-2.5 px-3 font-medium text-right">B</th>
                <th className="py-2.5 px-3 font-medium text-right">4s</th>
                <th className="py-2.5 px-3 font-medium text-right">6s</th>
                <th className="py-2.5 px-4 font-medium text-right">SR</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1E2C45]/70 text-sm">
              {current.batting.map((batter) => (
                <tr key={batter.playerId} className="hover:bg-[#121D31]/40 transition-colors">
                  <td className="py-2.5 px-4 font-medium text-white whitespace-nowrap">
                    {batter.name}
                    {batter.isNotOut && <span className="text-[#22C55E] ml-1">*</span>}
                  </td>
                  <td className="py-2.5 px-3 text-xs text-slate-400 whitespace-nowrap">
                    {batter.dismissal}
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono-num font-semibold text-white">
                    {batter.runs}
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono-num text-slate-300">
                    {batter.balls}
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono-num text-slate-300">
                    {batter.fours}
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono-num text-slate-300">
                    {batter.sixes}
                  </td>
                  <td className="py-2.5 px-4 text-right font-mono-num text-[#38BDF8]">
                    {calculateStrikeRate(batter.runs, batter.balls).toFixed(1)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400 px-1">
          <span>
            Extras: <strong className="text-slate-200 font-mono-num">{current.extras.total}</strong>{' '}
            (w {current.extras.wides}, nb {current.extras.noBalls}, b {current.extras.byes}, lb {current.extras.legByes})
          </span>
          <span className="font-mono-num text-slate-200">
            Total: {current.runs}/{current.wickets} ({current.overs} ov)
          </span>
        </div>
      </div>

      {/* Bowling Table */}
      <div>
        <h3 className="text-sm font-semibold text-white mb-3">Bowling</h3>
        <div className="overflow-x-auto rounded-xl border border-[#1E2C45]">
          <table className="w-full text-left border-collapse min-w-[480px]">
            <thead>
              <tr className="bg-[#121D31]/80 text-xs text-slate-400 border-b border-[#1E2C45]">
                <th className="py-2.5 px-4 font-medium">Bowler</th>
                <th className="py-2.5 px-3 font-medium text-right">O</th>
                <th className="py-2.5 px-3 font-medium text-right">M</th>
                <th className="py-2.5 px-3 font-medium text-right">R</th>
                <th className="py-2.5 px-3 font-medium text-right">W</th>
                <th className="py-2.5 px-4 font-medium text-right">Econ</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1E2C45]/70 text-sm">
              {current.bowling.map((bowler) => (
                <tr key={bowler.playerId} className="hover:bg-[#121D31]/40 transition-colors">
                  <td className="py-2.5 px-4 font-medium text-white whitespace-nowrap">
                    {bowler.name}
                    {bowler.isCurrent && (
                      <span className="ml-2 text-xs text-[#22C55E] font-normal">
                        · bowling
                      </span>
                    )}
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono-num text-slate-300">
                    {bowler.overs}
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono-num text-slate-300">
                    {bowler.maidens}
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono-num text-slate-300">
                    {bowler.runs}
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono-num font-semibold text-white">
                    {bowler.wickets}
                  </td>
                  <td className="py-2.5 px-4 text-right font-mono-num text-[#38BDF8]">
                    {calculateEconomy(bowler.runs, bowler.overs).toFixed(2)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {current.fallOfWickets.length > 0 && (
        <div className="pt-2 border-t border-[#1E2C45]/70">
          <h3 className="text-xs font-medium text-slate-400 mb-2">Fall of Wickets</h3>
          <p className="text-xs text-slate-300 leading-relaxed font-mono-num">
            {current.fallOfWickets.join('  ·  ')}
          </p>
        </div>
      )}
    </div>
  );
}
