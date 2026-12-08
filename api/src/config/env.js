import dotenv from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, '../../../.env') });
dotenv.config();

const nodeEnv = process.env.NODE_ENV || 'development';
const isProd = nodeEnv === 'production';

function requireEnv(name, devFallback) {
  const value = process.env[name];
  if (value && value.trim().length > 0) {
    return value.trim();
  }
  if (isProd) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return devFallback;
}

export const env = {
  nodeEnv,
  isProd,
  port: Number.parseInt(process.env.PORT || '4000', 10),
  corsOrigin: process.env.CORS_ORIGIN || 'http://localhost:5173',
  mongoUri: requireEnv('MONGO_URI', 'mongodb://127.0.0.1:27017/slotsync?replicaSet=rs0'),
  jwtAccessSecret: requireEnv('JWT_ACCESS_SECRET', 'dev-only-access-secret-do-not-use-in-prod-32chars'),
  jwtRefreshSecret: requireEnv('JWT_REFRESH_SECRET', 'dev-only-refresh-secret-do-not-use-in-prod-32chars'),
  jwtAccessExpiresIn: process.env.JWT_ACCESS_EXPIRES_IN || '15m',
  refreshTokenTtlDays: Number.parseInt(process.env.REFRESH_TOKEN_TTL_DAYS || '7', 10),
  cookieSecure:
    process.env.COOKIE_SECURE !== undefined
      ? process.env.COOKIE_SECURE === 'true'
      : isProd,
  loginRateLimitMax: Number.parseInt(
    process.env.LOGIN_RATE_LIMIT_MAX || '5',
    10,
  ),
};
