import { useDispatch, useSelector } from 'react-redux';
import { useNavigate } from 'react-router-dom';
import { slotsyncApi, useLogoutMutation } from '../features/api/slotsyncApi';
import { clearCredentials } from '../features/auth/authSlice';
import { ThemeToggle } from './ThemeToggle';

export function Layout({ title, children }) {
  const user = useSelector((state) => state.auth.user);
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const [logout, { isLoading }] = useLogoutMutation();

  async function handleLogout() {
    try {
      await logout().unwrap();
    } catch {
      // Clear client state even if refresh cookie already expired
    }
    dispatch(clearCredentials());
    dispatch(slotsyncApi.util.resetApiState());
    navigate('/login', { replace: true });
  }

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      <header className="sticky top-0 z-20 border-b border-slate-200 bg-white/95 backdrop-blur dark:border-slate-800 dark:bg-slate-900/95">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-3">
            <span className="inline-flex h-8 w-8 items-center justify-center rounded-md bg-emerald-700 text-sm font-bold text-white">
              SS
            </span>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-base font-semibold tracking-tight">SlotSync</span>
                {user && (
                  <span className="rounded bg-slate-100 px-2 py-0.5 text-[11px] font-medium uppercase tracking-wide text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                    {user.role}
                  </span>
                )}
              </div>
              {title && <p className="text-xs text-slate-500 dark:text-slate-400">{title}</p>}
            </div>
          </div>

          <div className="flex items-center gap-2 sm:gap-3">
            <ThemeToggle />
            {user && (
              <>
                <div className="hidden text-right sm:block">
                  <div className="text-xs font-medium">{user.name}</div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">{user.email}</div>
                </div>
                <button
                  type="button"
                  onClick={handleLogout}
                  disabled={isLoading}
                  className="rounded-md bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-50 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-slate-200"
                >
                  {isLoading ? 'Signing out...' : 'Sign out'}
                </button>
              </>
            )}
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6">{children}</main>
    </div>
  );
}
