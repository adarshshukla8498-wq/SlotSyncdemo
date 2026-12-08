import { env } from '../config/env.js';
import * as authService from '../services/authService.js';

const REFRESH_COOKIE_NAME = 'slotsync_refresh';

function setRefreshCookie(res, token) {
  res.cookie(REFRESH_COOKIE_NAME, token, {
    httpOnly: true,
    secure: env.cookieSecure,
    sameSite: 'strict',
    path: '/api/auth',
    maxAge: env.refreshTokenTtlDays * 24 * 60 * 60 * 1000,
  });
}

function clearRefreshCookie(res) {
  res.clearCookie(REFRESH_COOKIE_NAME, {
    httpOnly: true,
    secure: env.cookieSecure,
    sameSite: 'strict',
    path: '/api/auth',
  });
}

export async function register(req, res) {
  const { user, accessToken, refreshToken } = await authService.registerStudent(req.body);
  setRefreshCookie(res, refreshToken);
  res.status(201).json({
    success: true,
    data: { user, accessToken },
  });
}

export async function login(req, res) {
  const { user, accessToken, refreshToken } = await authService.loginUser(req.body);
  setRefreshCookie(res, refreshToken);
  res.status(200).json({
    success: true,
    data: { user, accessToken },
  });
}

export async function refresh(req, res) {
  const rawToken = req.cookies?.[REFRESH_COOKIE_NAME];
  try {
    const { user, accessToken, refreshToken } = await authService.rotateRefreshToken(rawToken);
    setRefreshCookie(res, refreshToken);
    res.status(200).json({
      success: true,
      data: { user, accessToken },
    });
  } catch (err) {
    clearRefreshCookie(res);
    throw err;
  }
}

export async function logout(req, res) {
  const rawToken = req.cookies?.[REFRESH_COOKIE_NAME];
  await authService.logoutSession(rawToken);
  clearRefreshCookie(res);
  res.status(200).json({
    success: true,
    data: { loggedOut: true },
  });
}

export async function me(req, res) {
  const user = await authService.getUserById(req.user.id);
  res.status(200).json({
    success: true,
    data: { user },
  });
}
