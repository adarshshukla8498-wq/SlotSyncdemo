import { useEffect } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { getHomePathForRole, ProtectedRoute } from './components/ProtectedRoute';
import { AdminDashboard } from './features/admin/AdminDashboard';
import { clearCredentials, setBootstrapped, setCredentials } from './features/auth/authSlice';
import { LoginPage } from './features/auth/LoginPage';
import { RegisterPage } from './features/auth/RegisterPage';
import { CounsellorDashboard } from './features/counsellor/CounsellorDashboard';
import { StudentDashboard } from './features/student/StudentDashboard';

const SESSION_RESTORE_TIMEOUT_MS = 30_000;

function RootRedirect() {
  const { user, accessToken, bootstrapped } = useSelector((state) => state.auth);
  if (!bootstrapped) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 dark:bg-slate-950">
        <div className="text-sm text-slate-500">Loading SlotSync...</div>
      </div>
    );
  }
  if (!user || !accessToken) {
    return <Navigate to="/login" replace />;
  }
  return <Navigate to={getHomePathForRole(user.role)} replace />;
}

export default function App() {
  const dispatch = useDispatch();

  useEffect(() => {
    const savedTheme = localStorage.getItem('slotsync_theme');
    if (savedTheme === 'dark') {
      document.documentElement.classList.add('dark');
    }

    const base = import.meta.env.VITE_API_BASE_URL || '/api';
    let cancelled = false;
    const controller = new window.AbortController();
    const timeoutId = window.setTimeout(
      () => controller.abort(),
      SESSION_RESTORE_TIMEOUT_MS,
    );

    window
      .fetch(`${base}/auth/refresh`, {
        method: 'POST',
        credentials: 'include',
        signal: controller.signal,
      })
      .then((res) => (res.ok ? res.json() : null))
      .then((json) => {
        if (cancelled) return;
        if (json?.success && json?.data?.accessToken) {
          dispatch(setCredentials(json.data));
        } else {
          dispatch(clearCredentials());
        }
      })
      .catch(() => {
        if (!cancelled) dispatch(clearCredentials());
      })
      .finally(() => {
        window.clearTimeout(timeoutId);
        if (!cancelled) dispatch(setBootstrapped());
      });

    return () => {
      cancelled = true;
      window.clearTimeout(timeoutId);
      controller.abort();
    };
  }, [dispatch]);

  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<RootRedirect />} />
        <Route path="/login" element={<LoginPage />} />
        <Route path="/register" element={<RegisterPage />} />
        <Route
          path="/student"
          element={
            <ProtectedRoute allowedRoles={['student']}>
              <StudentDashboard />
            </ProtectedRoute>
          }
        />
        <Route
          path="/counsellor"
          element={
            <ProtectedRoute allowedRoles={['counsellor']}>
              <CounsellorDashboard />
            </ProtectedRoute>
          }
        />
        <Route
          path="/admin"
          element={
            <ProtectedRoute allowedRoles={['admin']}>
              <AdminDashboard />
            </ProtectedRoute>
          }
        />
        <Route path="*" element={<RootRedirect />} />
      </Routes>
    </BrowserRouter>
  );
}
