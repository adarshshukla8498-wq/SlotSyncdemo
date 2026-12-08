import { useState } from 'react';
import { useDispatch } from 'react-redux';
import { Link, useNavigate } from 'react-router-dom';
import { getHomePathForRole } from '../../components/ProtectedRoute';
import { ThemeToggle } from '../../components/ThemeToggle';
import { useLoginMutation } from '../api/slotsyncApi';
import { setCredentials } from './authSlice';

export function LoginPage() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [login, { isLoading }] = useLoginMutation();
  const dispatch = useDispatch();
  const navigate = useNavigate();

  async function handleSubmit(e) {
    e.preventDefault();
    setErrorMsg('');
    try {
      const res = await login({ email, password }).unwrap();
      dispatch(setCredentials(res.data));
      navigate(getHomePathForRole(res.data.user.role), { replace: true });
    } catch (err) {
      setErrorMsg(err?.data?.error?.message || 'Unable to sign in. Check your credentials.');
    }
  }

  return (
    <div className="flex min-h-screen flex-col justify-center bg-slate-50 px-4 py-10 dark:bg-slate-950">
      <div className="mx-auto w-full max-w-md rounded-lg border border-slate-200 bg-white p-6 shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <div className="mb-6 flex items-center justify-between">
          <div>
            <h1 className="text-xl font-semibold tracking-tight">Sign in to SlotSync</h1>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Counselling session scheduling &amp; waitlist portal
            </p>
          </div>
          <ThemeToggle />
        </div>

        {errorMsg && (
          <div
            role="alert"
            className="mb-4 rounded-md border border-rose-300 bg-rose-50 px-3 py-2 text-xs text-rose-800 dark:border-rose-900 dark:bg-rose-950/60 dark:text-rose-200"
          >
            {errorMsg}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label htmlFor="email" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              Email
            </label>
            <input
              id="email"
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm focus:border-emerald-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950"
              placeholder="student1@slotsync.local"
            />
          </div>

          <div>
            <label htmlFor="password" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              Password
            </label>
            <input
              id="password"
              type="password"
              required
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm focus:border-emerald-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950"
              placeholder="••••••••"
            />
          </div>

          <button
            type="submit"
            disabled={isLoading}
            className="w-full rounded-md bg-emerald-700 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-800 disabled:opacity-50"
          >
            {isLoading ? 'Signing in...' : 'Sign in'}
          </button>
        </form>

        <p className="mt-4 text-center text-xs text-slate-500 dark:text-slate-400">
          New student?{' '}
          <Link to="/register" className="font-medium text-emerald-700 hover:underline dark:text-emerald-400">
            Create an account
          </Link>
        </p>

        <div className="mt-6 rounded-md border border-slate-200 bg-slate-50 p-3 text-[11px] text-slate-600 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-400">
          <div className="font-semibold text-slate-700 dark:text-slate-300">Seeded Accounts (after npm run seed)</div>
          <ul className="mt-1 space-y-0.5 font-mono">
            <li>Admin: admin@slotsync.local / AdminPass123!</li>
            <li>Counsellor: counsellor1@slotsync.local / Counsellor123!</li>
            <li>Student: student1@slotsync.local / Student123!</li>
          </ul>
        </div>
      </div>
    </div>
  );
}
