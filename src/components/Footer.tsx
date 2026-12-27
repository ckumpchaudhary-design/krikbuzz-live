import { Link } from 'react-router-dom';

export function Footer() {
  return (
    <footer className="border-t border-[#1E2C45] bg-[#060B14] pb-20 md:pb-8">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-6">
        <div>
          <span className="font-display text-xl font-bold tracking-tight text-white">
            Krikbuzz <span className="text-[#22C55E]">Live</span>
          </span>
          <p className="mt-1 text-xs text-slate-400 max-w-md">
            Frontend preview using sample cricket match data. Ready to connect to a Node.js API, MongoDB database, WebSocket stream, and Gemini AI backend.
          </p>
        </div>

        <nav className="flex flex-wrap items-center gap-x-6 gap-y-2 text-xs text-slate-400" aria-label="Footer navigation">
          <Link to="/" className="hover:text-white transition-colors whitespace-nowrap">
            Home
          </Link>
          <Link to="/matches" className="hover:text-white transition-colors whitespace-nowrap">
            Match Centre
          </Link>
          <Link to="/predictions" className="hover:text-white transition-colors whitespace-nowrap">
            Predictions
          </Link>
          <Link to="/leaderboard" className="hover:text-white transition-colors whitespace-nowrap">
            Leaderboard
          </Link>
          <Link to="/login" className="hover:text-white transition-colors whitespace-nowrap">
            Login
          </Link>
        </nav>
      </div>
    </footer>
  );
}
