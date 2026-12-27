import { CommentaryBall } from '../types/cricket';
import { getBallBadgeClass } from './LiveScoreboard';
import { EmptyState } from './StateViews';

export function CommentaryList({ commentary }: { commentary?: CommentaryBall[] }) {
  if (!commentary || commentary.length === 0) {
    return (
      <EmptyState
        title="No commentary available yet"
        description="Ball-by-ball commentary appears here once innings data is loaded from the feed or match preview."
      />
    );
  }

  return (
    <div className="divide-y divide-[#1E2C45]/80">
      {commentary.map((ball) => (
        <article
          key={ball.id}
          className="py-4 flex items-start gap-4 hover:bg-[#121D31]/40 px-2 rounded-lg transition-colors"
        >
          <div className="w-12 shrink-0 flex flex-col items-center gap-1.5">
            <span className="font-mono-num text-xs text-slate-400">
              {ball.overLabel}
            </span>
            <span
              className={`min-w-8 h-8 px-1.5 rounded-full border font-mono-num text-xs font-semibold flex items-center justify-center whitespace-nowrap ${getBallBadgeClass(
                ball.outcomeBadge
              )}`}
            >
              {ball.outcomeBadge}
            </span>
          </div>

          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400">
              <span className="font-semibold text-slate-200">
                {ball.bowler} to {ball.batter}
              </span>
              {ball.isExtra && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="text-amber-300 font-medium">
                    {ball.extraType === 'no-ball' ? 'No-ball' : 'Wide'}
                  </span>
                </>
              )}
              {ball.isWicket && ball.dismissalType && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="text-red-300 font-medium capitalize">
                    {ball.dismissalType}
                  </span>
                </>
              )}
              <span aria-hidden="true">·</span>
              <span>{ball.timestamp}</span>
              {ball.commentarySource === 'ai' && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="text-[#22C55E] font-medium">AI</span>
                </>
              )}
              {ball.commentarySource === 'fallback' && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="text-slate-500 font-medium">Standard</span>
                </>
              )}
            </div>
            <p
              className={`mt-1.5 text-sm leading-relaxed ${
                ball.isWicket
                  ? 'text-red-200'
                  : ball.isSix
                    ? 'text-[#BBF7D0]'
                    : ball.isFour
                      ? 'text-[#BAE6FD]'
                      : ball.isExtra
                        ? 'text-amber-100'
                        : 'text-slate-300'
              }`}
            >
              {ball.text}
            </p>
          </div>
        </article>
      ))}
    </div>
  );
}
