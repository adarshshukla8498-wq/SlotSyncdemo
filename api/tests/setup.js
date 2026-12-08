process.env.NODE_ENV = 'test';
process.env.LOGIN_RATE_LIMIT_MAX = '1000';

import bcrypt from 'bcryptjs';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import mongoose from 'mongoose';
import { createApp } from '../src/app.js';
import { AuditLog } from '../src/models/AuditLog.js';
import { Booking } from '../src/models/Booking.js';
import { IdempotencyRecord } from '../src/models/IdempotencyRecord.js';
import { RefreshToken } from '../src/models/RefreshToken.js';
import { Slot } from '../src/models/Slot.js';
import { User } from '../src/models/User.js';
import { WaitlistEntry } from '../src/models/WaitlistEntry.js';
import { signAccessToken } from '../src/utils/tokens.js';

let replSet;
export const app = createApp();

export async function startTestDb() {
  replSet = await MongoMemoryReplSet.create({
    replSet: { count: 1, storageEngine: 'wiredTiger' },
  });
  await mongoose.connect(replSet.getUri(), {
    autoIndex: true,
    serverSelectionTimeoutMS: 15000,
  });
  await Promise.all([
    User.syncIndexes(),
    Slot.syncIndexes(),
    Booking.syncIndexes(),
    WaitlistEntry.syncIndexes(),
    AuditLog.syncIndexes(),
    RefreshToken.syncIndexes(),
    IdempotencyRecord.syncIndexes(),
  ]);
}

export async function clearTestDb() {
  await Promise.all([
    User.deleteMany({}),
    Slot.deleteMany({}),
    Booking.deleteMany({}),
    WaitlistEntry.deleteMany({}),
    RefreshToken.deleteMany({}),
    IdempotencyRecord.deleteMany({}),
    AuditLog.collection.deleteMany({}),
  ]);
}

export async function stopTestDb() {
  await mongoose.disconnect();
  if (replSet) {
    await replSet.stop();
  }
}

let cachedHash = null;
export async function getTestPasswordHash() {
  if (!cachedHash) {
    cachedHash = await bcrypt.hash('TestPass123!', 12);
  }
  return cachedHash;
}

export async function createUserWithToken({
  name = 'Test User',
  email,
  role = 'student',
  specialty,
} = {}) {
  const passwordHash = await getTestPasswordHash();
  const uniqueEmail =
    email || `${role}-${Date.now()}-${Math.random().toString(16).slice(2)}@slotsync.test`;

  const user = await User.create({
    name,
    email: uniqueEmail,
    passwordHash,
    role,
    specialty,
  });

  const token = signAccessToken(user);
  return { user, token };
}

export async function createTestSlot({
  counsellorId,
  title = 'Test Counselling Slot',
  offsetMinutesFromNow = 240,
  durationMinutes = 45,
  capacity = 5,
  bookedCount = 0,
} = {}) {
  const startsAt = new Date(Date.now() + offsetMinutesFromNow * 60 * 1000);
  const endsAt = new Date(startsAt.getTime() + durationMinutes * 60 * 1000);
  return Slot.create({
    counsellor: counsellorId,
    title,
    startsAt,
    endsAt,
    capacity,
    bookedCount,
    version: 1,
  });
}
