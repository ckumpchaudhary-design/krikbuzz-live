import { Link } from 'react-router-dom';
import { ChevronRight } from 'lucide-react';
import { CricketMatch } from '../types/cricket';
import { TeamBadge } from './TeamBadge';

interface MatchCardProps {
  match: CricketMatch;
}

export function MatchCard({ match }: MatchCardProps) {
  const isLive = match.status === 'live';
  const isCompleted = match.status === 'completed';

  return (
    <Link
      to={`/matches/${match.id}`}
      className="group block rounded-2xl bg-[#0D1524] border border-[#1E2C45] hover:border-[#38BDF8]/50 p-5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#22C55E]"
    >
      <div className="flex items-center justify-between gap-3 text-xs text-slate-400">
        <span className="truncate">
          {match.format} · {match.matchLabel} · {match.city}
        </span>
        <span
          className={`shrink-0 font-medium ${
            isLive
              ? 'text-[#22C55E]'
              : isCompleted
                ? 'text-slate-300'
                : 'text-[#38BDF8]'
          }`}
        >
          {isLive ? 'Live Preview' : isCompleted ? 'Result' : 'Upcoming'}
        </span>
      </div>

      <div className="mt-4 space-y-3">
        {match.teams.map((team) => {
          const hasScore = team.score !== undefined;
          return (
            <div key={team.id} className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <TeamBadge
                  shortName={team.shortName}
                  primaryColor={team.primaryColor}
                  secondaryColor={team.secondaryColor}
                  size="sm"
                />
                <span className="text-sm font-semibold text-white truncate">
                  {team.name}
                </span>
              </div>
              <div className="text-right font-mono-num shrink-0">
                {hasScore ? (
                  <div className="flex items-baseline gap-1.5 justify-end">
                    <span className="text-base font-semibold text-white">
                      {team.score}/{team.wickets}
                    </span>
                    <span className="text-xs text-slate-400">({team.overs})</span>
                  </div>
                ) : (
                  <span className="text-xs text-slate-500">Yet to bat</span>
                )}
              </div>
            </div>
          );
        })}
      </div>

      <div className="mt-4 pt-3 border-t border-[#1E2C45]/80 flex items-center justify-between gap-3 text-xs">
        <span className="text-slate-300 truncate">{match.statusSummary}</span>
        <span className="inline-flex items-center gap-1 text-[#38BDF8] font-medium shrink-0 group-hover:translate-x-0.5 transition-transform">
          Details
          <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
        </span>
      </div>
    </Link>
  );
}
