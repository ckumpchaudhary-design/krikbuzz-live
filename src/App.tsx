/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useState } from 'react';
import { BrowserRouter, Link, Route, Routes } from 'react-router-dom';
import { AuthProvider } from './context/AuthContext';
import { Navbar } from './components/Navbar';
import { BackendConfigNotice } from './components/BackendConfigNotice';
import { Footer } from './components/Footer';
import { ProtectedRoute } from './components/ProtectedRoute';
import { AskTheMatchWidget } from './components/AskTheMatchWidget';
import { HomePage } from './pages/HomePage';
import { MatchesPage } from './pages/MatchesPage';
import { PredictionsPage } from './pages/PredictionsPage';
import { LeaderboardPage } from './pages/LeaderboardPage';
import { LoginPage } from './pages/LoginPage';
import { SignupPage } from './pages/SignupPage';
import { AdminDashboardPage } from './pages/AdminDashboardPage';
import { PREVIEW_MATCHES } from './data/previewData';
import { CricketMatch } from './types/cricket';

function NotFoundPage() {
  return (
    <div className="max-w-xl mx-auto px-4 py-24 text-center">
      <h1 className="font-display text-6xl font-bold text-white">404</h1>
      <p className="mt-3 text-base text-slate-400">
        That page isn’t on the fixtures list.
      </p>
      <Link
        to="/"
        className="mt-6 inline-flex items-center justify-center px-5 py-2.5 rounded-lg bg-[#22C55E] text-[#052E16] text-sm font-semibold hover:bg-[#16A34A] hover:text-white transition-colors"
      >
        Back to Home
      </Link>
    </div>
  );
}

export default function App() {
  const [activeMatch, setActiveMatch] = useState<CricketMatch>(PREVIEW_MATCHES[0]);

  const handleSelectActiveMatch = useCallback((match: CricketMatch) => {
    setActiveMatch(match);
  }, []);

  return (
    <AuthProvider>
      <BrowserRouter>
        <div className="min-h-screen flex flex-col bg-[#060B14] text-slate-100">
          <Navbar />
          <BackendConfigNotice />
          <main className="flex-1">
            <Routes>
              <Route path="/" element={<HomePage />} />
              <Route
                path="/matches"
                element={<MatchesPage onSelectActiveMatch={handleSelectActiveMatch} />}
              />
              <Route
                path="/matches/:matchId"
                element={<MatchesPage onSelectActiveMatch={handleSelectActiveMatch} />}
              />
              <Route path="/predictions" element={<PredictionsPage />} />
              <Route path="/leaderboard" element={<LeaderboardPage />} />
              <Route path="/login" element={<LoginPage />} />
              <Route path="/signup" element={<SignupPage />} />
              <Route
                path="/admin"
                element={
                  <ProtectedRoute requireAdmin>
                    <AdminDashboardPage />
                  </ProtectedRoute>
                }
              />
              <Route path="*" element={<NotFoundPage />} />
            </Routes>
          </main>
          <Footer />
          <AskTheMatchWidget match={activeMatch} />
        </div>
      </BrowserRouter>
    </AuthProvider>
  );
}
