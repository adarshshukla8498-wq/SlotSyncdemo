import { AppError } from '../utils/AppError.js';
import { verifyAccessToken } from '../utils/tokens.js';

export function authenticate(req, _res, next) {
  const authHeader = req.headers.authorization;
  let token = null;

  if (typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
    token = authHeader.slice(7).trim();
  } else if (req.path === '/stream' && typeof req.query.token === 'string') {
    token = req.query.token.trim();
  }

  if (!token) {
    return next(new AppError(401, 'UNAUTHENTICATED', 'Authentication token is required'));
  }

  try {
    const payload = verifyAccessToken(token);
    req.user = {
      id: payload.sub,
      role: payload.role,
      email: payload.email,
      name: payload.name,
    };
    return next();
  } catch (err) {
    return next(err);
  }
}

export function requireRole(...allowedRoles) {
  return function roleGuard(req, _res, next) {
    if (!req.user) {
      return next(new AppError(401, 'UNAUTHENTICATED', 'Authentication is required'));
    }
    if (!allowedRoles.includes(req.user.role)) {
      return next(new AppError(403, 'FORBIDDEN', 'You do not have permission to access this resource'));
    }
    return next();
  };
}
