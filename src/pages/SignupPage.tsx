import { FormEvent, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { AlertCircle, CheckCircle2, Eye, EyeOff, Loader2 } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { validateSignupForm } from '../utils/cricketMath';

export function SignupPage() {
  const { signup } = useAuth();
  const navigate = useNavigate();

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errors, setErrors] = useState<{ name?: string; email?: string; password?: string }>({});
  const [serverError, setServerError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const result = validateSignupForm(name, email, password);
    setErrors(result.errors);
    setServerError(null);
    setSuccessMessage(null);

    if (!result.isValid) {
      return;
    }

    setSubmitting(true);
    try {
      const user = await signup(name.trim(), email.trim(), password);
      setSuccessMessage(`Account created for ${user.name}! Redirecting...`);
      setTimeout(() => {
        navigate('/', { replace: true });
      }, 450);
    } catch (error) {
      setServerError(
        error instanceof Error ? error.message : 'Signup failed. Please try again.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-[calc(100vh-140px)] flex items-center justify-center px-4 py-12 pb-24 md:pb-12">
      <div className="w-full max-w-md rounded-2xl bg-[#0D1524] border border-[#1E2C45] p-7 sm:p-8">
        <div>
          <h1 className="font-display text-4xl font-bold text-white tracking-tight">
            Create your account
          </h1>
          <p className="mt-1.5 text-sm text-slate-400">
            Join predictions, climb the leaderboard, and save your favorite teams.
          </p>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} noValidate className="mt-7 space-y-5">
          <div>
            <label htmlFor="signup-name" className="block text-sm font-medium text-slate-200 mb-1.5">
              Full name
            </label>
            <input
              id="signup-name"
              name="name"
              type="text"
              autoComplete="name"
              disabled={submitting}
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                if (errors.name) setErrors((prev) => ({ ...prev, name: undefined }));
              }}
              aria-invalid={Boolean(errors.name)}
              aria-describedby={errors.name ? 'signup-name-error' : undefined}
              placeholder="e.g. Rohan Desai"
              className={`w-full rounded-xl bg-[#060B14] border px-4 py-3 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:ring-1 disabled:opacity-60 ${
                errors.name
                  ? 'border-red-500 focus:border-red-500 focus:ring-red-500'
                  : 'border-[#1E2C45] focus:border-[#22C55E] focus:ring-[#22C55E]'
              }`}
            />
            {errors.name && (
              <p id="signup-name-error" className="mt-1.5 text-xs text-red-400" role="alert">
                {errors.name}
              </p>
            )}
          </div>

          <div>
            <label htmlFor="signup-email" className="block text-sm font-medium text-slate-200 mb-1.5">
              Email address
            </label>
            <input
              id="signup-email"
              name="email"
              type="email"
              autoComplete="email"
              disabled={submitting}
              value={email}
              onChange={(e) => {
                setEmail(e.target.value);
                if (errors.email) setErrors((prev) => ({ ...prev, email: undefined }));
              }}
              aria-invalid={Boolean(errors.email)}
              aria-describedby={errors.email ? 'signup-email-error' : undefined}
              placeholder="name@example.com"
              className={`w-full rounded-xl bg-[#060B14] border px-4 py-3 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:ring-1 disabled:opacity-60 ${
                errors.email
                  ? 'border-red-500 focus:border-red-500 focus:ring-red-500'
                  : 'border-[#1E2C45] focus:border-[#22C55E] focus:ring-[#22C55E]'
              }`}
            />
            {errors.email && (
              <p id="signup-email-error" className="mt-1.5 text-xs text-red-400" role="alert">
                {errors.email}
              </p>
            )}
          </div>

          <div>
            <label htmlFor="signup-password" className="block text-sm font-medium text-slate-200 mb-1.5">
              Password
            </label>
            <div className="relative">
              <input
                id="signup-password"
                name="password"
                type={showPassword ? 'text' : 'password'}
                autoComplete="new-password"
                disabled={submitting}
                value={password}
                onChange={(e) => {
                  setPassword(e.target.value);
                  if (errors.password) setErrors((prev) => ({ ...prev, password: undefined }));
                }}
                aria-invalid={Boolean(errors.password)}
                aria-describedby={errors.password ? 'signup-password-error' : 'signup-password-hint'}
                placeholder="Minimum 8 characters"
                className={`w-full rounded-xl bg-[#060B14] border px-4 py-3 pr-11 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:ring-1 disabled:opacity-60 ${
                  errors.password
                    ? 'border-red-500 focus:border-red-500 focus:ring-red-500'
                    : 'border-[#1E2C45] focus:border-[#22C55E] focus:ring-[#22C55E]'
                }`}
              />
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                className="absolute right-2 top-1/2 -translate-y-1/2 w-8 h-8 flex items-center justify-center rounded-lg text-slate-400 hover:text-white cursor-pointer"
                aria-label={showPassword ? 'Hide password' : 'Show password'}
              >
                {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
            {errors.password ? (
              <p id="signup-password-error" className="mt-1.5 text-xs text-red-400" role="alert">
                {errors.password}
              </p>
            ) : (
              <p id="signup-password-hint" className="mt-1.5 text-xs text-slate-500">
                Use at least 8 characters. All public accounts start as fan members.
              </p>
            )}
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="w-full py-3 rounded-xl bg-[#22C55E] text-[#052E16] text-sm font-semibold hover:bg-[#16A34A] hover:text-white transition-colors cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed inline-flex items-center justify-center gap-2"
          >
            {submitting && <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />}
            {submitting ? 'Creating account...' : 'Sign Up'}
          </button>
        </form>

        {serverError && (
          <div
            role="alert"
            className="mt-5 rounded-xl bg-red-500/10 border border-red-500/35 p-3.5 flex items-start gap-2.5 text-xs text-red-200 leading-relaxed"
          >
            <AlertCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" aria-hidden="true" />
            <span>{serverError}</span>
          </div>
        )}

        {successMessage && (
          <div
            role="status"
            className="mt-5 rounded-xl bg-[#22C55E]/10 border border-[#22C55E]/35 p-3.5 flex items-start gap-2.5 text-xs text-[#BBF7D0] leading-relaxed"
          >
            <CheckCircle2 className="w-4 h-4 text-[#22C55E] shrink-0 mt-0.5" aria-hidden="true" />
            <span>{successMessage}</span>
          </div>
        )}

        <p className="mt-6 text-center text-sm text-slate-400">
          Already have an account?{' '}
          <Link to="/login" className="text-[#38BDF8] hover:text-white font-medium">
            Login
          </Link>
        </p>
      </div>
    </div>
  );
}
