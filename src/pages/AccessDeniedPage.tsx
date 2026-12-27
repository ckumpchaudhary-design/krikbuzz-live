import { Link } from 'react-router-dom';
import { ShieldAlert } from 'lucide-react';

interface AccessDeniedPageProps {
  email?: string;
  role?: string;
}

export function AccessDeniedPage({ email, role }: AccessDeniedPageProps) {
  return (
    <div className="max-w-xl mx-auto px-4 py-16">
      <div className="rounded-2xl bg-[#0D1524] border border-red-500/35 p-8 text-center">
        <div className="mx-auto mb-4 w-12 h-12 rounded-xl bg-red-500/10 border border-red-500/25 flex items-center justify-center text-red-400">
          <ShieldAlert className="w-6 h-6" aria-hidden="true" />
        </div>
        <h1 className="font-display text-3xl font-bold text-white">Access Denied</h1>
        <p className="mt-2 text-sm text-slate-400">
          {email ? (
            <>
              Signed in as <span className="text-slate-200">{email}</span>
              {role ? ` (${role})` : ''}. Administrator privileges are required to view the Admin
              Control Room.
            </>
          ) : (
            'Administrator privileges are required to view this section.'
          )}
        </p>
        <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
          <Link
            to="/"
            className="inline-flex items-center justify-center px-5 py-2.5 rounded-lg bg-[#22C55E] text-[#052E16] text-sm font-semibold hover:bg-[#16A34A] hover:text-white transition-colors"
          >
            Return to Home
          </Link>
          <Link
            to="/matches"
            className="inline-flex items-center justify-center px-5 py-2.5 rounded-lg border border-[#1E2C45] text-sm font-medium text-slate-200 hover:border-slate-400 transition-colors"
          >
            Live Matches
          </Link>
        </div>
      </div>
    </div>
  );
}
