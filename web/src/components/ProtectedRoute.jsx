import { useSelector } from 'react-redux';
import { Navigate } from 'react-router-dom';

export function getHomePathForRole(role) {
  switch (role) {
    case 'admin':
      return '/admin';
    case 'counsellor':
      return '/counsellor';
    case 'student':
      return '/student';
    default:
      return '/login';
  }
}

export function ProtectedRoute({ allowedRoles, children }) {
  const { user, accessToken, bootstrapped } = useSelector((state) => state.auth);

  if (!bootstrapped) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 dark:bg-slate-950">
        <div className="text-sm text-slate-500 dark:text-slate-400">Restoring session...</div>
      </div>
    );
  }

  if (!user || !accessToken) {
    return <Navigate to="/login" replace />;
  }

  if (allowedRoles && !allowedRoles.includes(user.role)) {
    return <Navigate to={getHomePathForRole(user.role)} replace />;
  }

  return children;
}
