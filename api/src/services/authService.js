import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import { env } from '../config/env.js';
import { RefreshToken } from '../models/RefreshToken.js';
import { User } from '../models/User.js';
import { AppError } from '../utils/AppError.js';
import { generateRefreshToken, hashToken, signAccessToken } from '../utils/tokens.js';

const BCRYPT_COST = 12;
const DUMMY_HASH = '$2a$12$CwTycUXWue0Thq9StjUM0uJ8uW7M2d8B/J3n9z5J1U9xG5U2L8K6O';

async function issueTokenPair(user, familyId = crypto.randomUUID()) {
  const accessToken = signAccessToken(user);
  const rawRefreshToken = generateRefreshToken();
  const tokenHash = hashToken(rawRefreshToken);
  const expiresAt = new Date(Date.now() + env.refreshTokenTtlDays * 24 * 60 * 60 * 1000);

  await RefreshToken.create({
    user: user._id,
    tokenHash,
    familyId,
    expiresAt,
  });

  return { accessToken, refreshToken: rawRefreshToken };
}

export async function registerStudent({ name, email, password }) {
  const passwordHash = await bcrypt.hash(password, BCRYPT_COST);

  let user;
  try {
    user = await User.create({
      name,
      email,
      passwordHash,
      role: 'student',
    });
  } catch (err) {
    if (err?.code === 11000) {
      throw new AppError(409, 'EMAIL_TAKEN', 'An account with this email already exists');
    }
    throw err;
  }

  const tokens = await issueTokenPair(user);
  return { user: user.toJSON(), ...tokens };
}

export async function createCounsellor({ name, email, password, specialty }) {
  const passwordHash = await bcrypt.hash(password, BCRYPT_COST);

  try {
    const user = await User.create({
      name,
      email,
      passwordHash,
      role: 'counsellor',
      specialty,
    });
    return user.toJSON();
  } catch (err) {
    if (err?.code === 11000) {
      throw new AppError(409, 'EMAIL_TAKEN', 'An account with this email already exists');
    }
    throw err;
  }
}

export async function loginUser({ email, password }) {
  const user = await User.findOne({ email }).select('+passwordHash');
  const hashToCheck = user ? user.passwordHash : DUMMY_HASH;
  const matches = await bcrypt.compare(password, hashToCheck);

  if (!user || !matches) {
    throw new AppError(401, 'INVALID_CREDENTIALS', 'Invalid email or password');
  }

  const tokens = await issueTokenPair(user);
  return { user: user.toJSON(), ...tokens };
}

export async function rotateRefreshToken(rawToken) {
  if (!rawToken) {
    throw new AppError(401, 'UNAUTHENTICATED', 'Refresh token is required');
  }

  const tokenHash = hashToken(rawToken);
  const existing = await RefreshToken.findOne({ tokenHash });

  if (!existing) {
    throw new AppError(401, 'INVALID_REFRESH_TOKEN', 'Refresh token is invalid');
  }

  const now = new Date();
  if (existing.usedAt || existing.revokedAt) {
    await RefreshToken.updateMany(
      { familyId: existing.familyId, revokedAt: null },
      { $set: { revokedAt: now } },
    );
    throw new AppError(401, 'REFRESH_TOKEN_REUSED', 'Refresh token reuse detected; session revoked');
  }

  if (existing.expiresAt <= now) {
    throw new AppError(401, 'REFRESH_TOKEN_EXPIRED', 'Refresh token has expired');
  }

  const nextRawToken = generateRefreshToken();
  const nextHash = hashToken(nextRawToken);

  const consumed = await RefreshToken.findOneAndUpdate(
    { _id: existing._id, usedAt: null, revokedAt: null },
    { $set: { usedAt: now, replacedByHash: nextHash } },
    { new: true },
  );

  if (!consumed) {
    await RefreshToken.updateMany(
      { familyId: existing.familyId, revokedAt: null },
      { $set: { revokedAt: now } },
    );
    throw new AppError(401, 'REFRESH_TOKEN_REUSED', 'Refresh token reuse detected; session revoked');
  }

  const user = await User.findById(existing.user);
  if (!user) {
    throw new AppError(401, 'UNAUTHENTICATED', 'User account no longer exists');
  }

  const expiresAt = new Date(now.getTime() + env.refreshTokenTtlDays * 24 * 60 * 60 * 1000);
  await RefreshToken.create({
    user: user._id,
    tokenHash: nextHash,
    familyId: existing.familyId,
    expiresAt,
  });

  const accessToken = signAccessToken(user);
  return { user: user.toJSON(), accessToken, refreshToken: nextRawToken };
}

export async function logoutSession(rawToken) {
  if (!rawToken) return;
  const tokenHash = hashToken(rawToken);
  const existing = await RefreshToken.findOne({ tokenHash });
  if (existing) {
    await RefreshToken.updateMany(
      { familyId: existing.familyId, revokedAt: null },
      { $set: { revokedAt: new Date() } },
    );
  }
}

export async function getUserById(userId) {
  const user = await User.findById(userId);
  if (!user) {
    throw new AppError(401, 'UNAUTHENTICATED', 'User not found');
  }
  return user.toJSON();
}

export async function listCounsellors() {
  return User.find({ role: 'counsellor' }).sort({ name: 1 }).lean();
}
