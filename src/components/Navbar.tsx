import { useState } from 'react';
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom';
import {
  Flame,
  Home,
  LogOut,
  Menu,
  Radio,
  ShieldCheck,
  Trophy,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';

const NAV_ITEMS = [
  { to: '/', label: 'Home', icon: Home, end: true },
  { to: '/matches', label: 'Matches', icon: Radio, end: false },
  { to: '/predictions', label: 'Predictions', icon: Flame, end: false },
  { to: '/leaderboard', label: 'Leaderboard', icon: Trophy, end: false },
] as const;

export function Navbar() {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const location = useLocation();
  const navigate = useNavigate();
  const { user, isAuthenticated, isAdmin, logout } = useAuth();

  const handleLogout = async () => {
    await logout();
    setMobileMenuOpen(false);
    navigate('/');
  };

  return (
    <>
      <header className="sticky top-0 z-40 h-14 md:h-16 bg-[#060B14]/90 backdrop-blur-md border-b border-[#1E2C45]">
        <div className="max-w-7xl mx-auto h-full px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-6">
          {/* Zone 1: Brand wordmark */}
          <Link
            to="/"
            className="flex items-center gap-2 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#22C55E] rounded-md"
            aria-label="Krikbuzz Live home"
          >
            <svg
              width="24"
              height="24"
              viewBox="0 0 24 24"
              fill="none"
              aria-hidden="true"
              className="shrink-0"
            >
              <rect x="2" y="2" width="20" height="20" rx="6" fill="#22C55E" fillOpacity="0.14" stroke="#22C55E" strokeWidth="1.5" />
              <path d="M8 17V7M12 17V9M16 17V7" stroke="#22C55E" strokeWidth="1.75" strokeLinecap="round" />
              <path d="M7.5 7H16.5" stroke="#38BDF8" strokeWidth="1.75" strokeLinecap="round" />
            </svg>
            <span className="font-display text-2xl font-bold tracking-tight text-white">
              Krikbuzz <span className="text-[#22C55E]">Live</span>
            </span>
          </Link>

          {/* Zone 2: Primary navigation links */}
          <nav className="hidden md:flex items-center gap-7" aria-label="Primary navigation">
            {NAV_ITEMS.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                className={({ isActive }) =>
                  `relative py-1 text-sm font-medium whitespace-nowrap shrink-0 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#22C55E] rounded ${
                    isActive
                      ? 'text-white after:content-[""] after:absolute after:left-0 after:right-0 after:-bottom-[18px] after:h-[2px] after:bg-[#22C55E]'
                      : 'text-slate-400 hover:text-white'
                  }`
                }
              >
                {item.label}
              </NavLink>
            ))}
            {isAdmin && (
              <NavLink
                to="/admin"
                className={({ isActive }) =>
                  `relative py-1 text-sm font-medium whitespace-nowrap shrink-0 transition-colors inline-flex items-center gap-1.5 ${
                    isActive
                      ? 'text-[#22C55E] after:content-[""] after:absolute after:left-0 after:right-0 after:-bottom-[18px] after:h-[2px] after:bg-[#22C55E]'
                      : 'text-slate-300 hover:text-white'
                  }`
                }
              >
                <ShieldCheck className="w-4 h-4" aria-hidden="true" />
                Admin
              </NavLink>
            )}
          </nav>

          {/* Zone 3: Auth actions (desktop) + Mobile menu button */}
          <div className="flex items-center gap-3 shrink-0">
            <div className="hidden md:flex items-center gap-3">
              {isAuthenticated && user ? (
                <>
                  <span className="text-sm text-slate-300 whitespace-nowrap max-w-[140px] truncate">
                    {user.name}
                  </span>
                  <button
                    type="button"
                    onClick={() => void handleLogout()}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-[#1E2C45] text-sm font-medium text-slate-200 hover:border-red-500/50 hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <LogOut className="w-4 h-4" aria-hidden="true" />
                    Logout
                  </button>
                </>
              ) : (
                <>
                  <Link
                    to="/login"
                    className="px-3.5 py-2 text-sm font-medium text-slate-300 hover:text-white transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#38BDF8] rounded-lg"
                  >
                    Login
                  </Link>
                  <Link
                    to="/signup"
                    className="px-4 py-2 rounded-lg bg-[#22C55E] text-[#052E16] text-sm font-semibold hover:bg-[#16A34A] hover:text-white transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#22C55E] focus-visible:ring-offset-2 focus-visible:ring-offset-[#060B14]"
                  >
                    Sign Up
                  </Link>
                </>
              )}
            </div>

            <button
              type="button"
              onClick={() => setMobileMenuOpen((prev) => !prev)}
              className="md:hidden w-10 h-10 flex items-center justify-center rounded-lg border border-[#1E2C45] text-slate-200 hover:bg-[#121D31] transition-colors cursor-pointer"
              aria-expanded={mobileMenuOpen}
              aria-label={mobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
            >
              {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
          </div>
        </div>

        {/* Mobile dropdown menu */}
        {mobileMenuOpen && (
          <div className="md:hidden bg-[#0D1524] border-b border-[#1E2C45] px-4 py-4 shadow-2xl">
            <nav className="flex flex-col gap-1" aria-label="Mobile navigation drawer">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = item.end
                  ? location.pathname === item.to
                  : location.pathname.startsWith(item.to);
                return (
                  <Link
                    key={item.to}
                    to={item.to}
                    onClick={() => setMobileMenuOpen(false)}
                    className={`flex items-center gap-3 px-3 py-3 rounded-lg text-sm font-medium transition-colors ${
                      active
                        ? 'bg-[#22C55E]/10 text-[#22C55E]'
                        : 'text-slate-300 hover:bg-[#121D31] hover:text-white'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                    {item.label}
                  </Link>
                );
              })}
              {isAdmin && (
                <Link
                  to="/admin"
                  onClick={() => setMobileMenuOpen(false)}
                  className="flex items-center gap-3 px-3 py-3 rounded-lg text-sm font-medium text-[#22C55E] hover:bg-[#121D31]"
                >
                  <ShieldCheck className="w-4 h-4 shrink-0" aria-hidden="true" />
                  Admin Dashboard
                </Link>
              )}
            </nav>
            <div className="mt-4 pt-4 border-t border-[#1E2C45]">
              {isAuthenticated && user ? (
                <div className="space-y-3">
                  <div className="text-xs text-slate-400 px-1">
                    Signed in as <strong className="text-white">{user.name}</strong> ({user.role})
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleLogout()}
                    className="w-full flex items-center justify-center gap-2 py-2.5 rounded-lg border border-[#1E2C45] text-sm font-medium text-slate-200 hover:bg-[#121D31]"
                  >
                    <LogOut className="w-4 h-4" aria-hidden="true" />
                    Logout
                  </button>
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-3">
                  <Link
                    to="/login"
                    onClick={() => setMobileMenuOpen(false)}
                    className="flex items-center justify-center py-2.5 rounded-lg border border-[#1E2C45] text-sm font-medium text-slate-200 hover:bg-[#121D31]"
                  >
                    Login
                  </Link>
                  <Link
                    to="/signup"
                    onClick={() => setMobileMenuOpen(false)}
                    className="flex items-center justify-center py-2.5 rounded-lg bg-[#22C55E] text-[#052E16] text-sm font-semibold hover:bg-[#16A34A] hover:text-white"
                  >
                    Sign Up
                  </Link>
                </div>
              )}
            </div>
          </div>
        )}
      </header>

      {/* Mobile bottom tab bar */}
      <nav
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 h-14 bg-[#060B14]/95 backdrop-blur-md border-t border-[#1E2C45] grid grid-cols-4"
        aria-label="Mobile bottom navigation"
      >
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          return (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              className={({ isActive }) =>
                `flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium transition-colors ${
                  isActive ? 'text-[#22C55E]' : 'text-slate-400 hover:text-slate-200'
                }`
              }
            >
              <Icon className="w-4 h-4" aria-hidden="true" />
              <span className="truncate">{item.label}</span>
            </NavLink>
          );
        })}
      </nav>
    </>
  );
}
