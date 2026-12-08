import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import mongoose from 'mongoose';
import { connectDb, disconnectDb } from '../src/config/db.js';
import { env } from '../src/config/env.js';
import { AuditLog } from '../src/models/AuditLog.js';
import { Booking } from '../src/models/Booking.js';
import { IdempotencyRecord } from '../src/models/IdempotencyRecord.js';
import { RefreshToken } from '../src/models/RefreshToken.js';
import { Slot } from '../src/models/Slot.js';
import { User } from '../src/models/User.js';
import { WaitlistEntry } from '../src/models/WaitlistEntry.js';

function createRng(seed = 20260822) {
  let state = seed >>> 0;
  return () => {
    state = (1664525 * state + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

export async function seedDatabase({ silent = false } = {}) {
  const rng = createRng(424242);

  await Promise.all([
    User.deleteMany({}),
    Slot.deleteMany({}),
    Booking.deleteMany({}),
    WaitlistEntry.deleteMany({}),
    RefreshToken.deleteMany({}),
    IdempotencyRecord.deleteMany({}),
    AuditLog.collection.deleteMany({}),
  ]);

  const [adminHash, counsellorHash, studentHash] = await Promise.all([
    bcrypt.hash('AdminPass123!', 12),
    bcrypt.hash('Counsellor123!', 12),
    bcrypt.hash('Student123!', 12),
  ]);

  const specialties = [
    'Career Guidance',
    'Academic Advising',
    'Interview Prep',
    'Higher Studies',
    'Placement Coaching',
  ];

  const userDocs = [
    {
      _id: new mongoose.Types.ObjectId(),
      name: 'Institute Admin',
      email: 'admin@slotsync.local',
      passwordHash: adminHash,
      role: 'admin',
    },
  ];

  const counsellors = [];
  for (let i = 1; i <= 5; i += 1) {
    const doc = {
      _id: new mongoose.Types.ObjectId(),
      name: `Counsellor ${i}`,
      email: `counsellor${i}@slotsync.local`,
      passwordHash: counsellorHash,
      role: 'counsellor',
      specialty: specialties[i - 1],
    };
    counsellors.push(doc);
    userDocs.push(doc);
  }

  const students = [];
  for (let i = 1; i <= 200; i += 1) {
    const doc = {
      _id: new mongoose.Types.ObjectId(),
      name: `Student ${i}`,
      email: `student${i}@slotsync.local`,
      passwordHash: studentHash,
      role: 'student',
    };
    students.push(doc);
    userDocs.push(doc);
  }

  await User.insertMany(userDocs);

  const now = new Date();
  const baseMidnightUtc = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 4, 0, 0, 0),
  );

  // 300 slots: 5 counsellors * 60 slots each across -14 to +14 days (non-overlapping)
  const slotDocs = [];
  const slotTopics = [
    '1:1 Career Roadmap',
    'Resume & Portfolio Review',
    'Mock Technical Interview',
    'Internship Readiness Check-in',
    'Project Feedback Session',
  ];

  for (let cIdx = 0; cIdx < counsellors.length; cIdx += 1) {
    const counsellor = counsellors[cIdx];
    let slotCounter = 0;

    for (let dayOffset = -14; dayOffset <= 14 && slotCounter < 60; dayOffset += 1) {
      // 2 or 3 non-overlapping 45-minute slots per day (60 slots per counsellor = 300 total)
      const slotsPerDay = dayOffset === 0 || dayOffset === 1 ? 3 : 2;
      for (let k = 0; k < slotsPerDay && slotCounter < 60; k += 1) {
        const startsAt = new Date(
          baseMidnightUtc.getTime() +
            dayOffset * 24 * 60 * 60 * 1000 +
            k * 2 * 60 * 60 * 1000 +
            cIdx * 5 * 60 * 1000,
        );
        const endsAt = new Date(startsAt.getTime() + 45 * 60 * 1000);
        // Deterministic mix of capacities (15..25), ensuring ~5,800 seats total across 300 slots
        const capacity = 16 + ((slotCounter + cIdx) % 9);

        slotDocs.push({
          _id: new mongoose.Types.ObjectId(),
          counsellor: counsellor._id,
          title: `${slotTopics[(slotCounter + cIdx) % slotTopics.length]} #${slotCounter + 1}`,
          description: `Counselling session led by ${counsellor.name}`,
          startsAt,
          endsAt,
          capacity,
          bookedCount: 0,
          version: 1,
        });
        slotCounter += 1;
      }
    }
  }

  // Group slots into time windows so students never get overlapping active bookings
  const bookingDocs = [];
  const waitlistDocs = [];
  const studentBusyIntervals = new Map();
  for (const s of students) {
    studentBusyIntervals.set(s._id.toString(), []);
  }

  function hasOverlap(studentIdStr, startMs, endMs) {
    const list = studentBusyIntervals.get(studentIdStr);
    for (const [a, b] of list) {
      if (a < endMs && b > startMs) return true;
    }
    return false;
  }

  // Target ~5,000 bookings and ~800 waitlist entries
  const leadOffsetsMinutes = [25, 120, 480, 2100];
  let totalBookingsTarget = 5000;
  let totalWaitlistTarget = 800;

  for (let sIdx = 0; sIdx < slotDocs.length; sIdx += 1) {
    const slot = slotDocs[sIdx];
    const startMs = slot.startsAt.getTime();
    const endMs = slot.endsAt.getTime();
    const isPast = startMs < now.getTime();

    // Fill ~100 slots completely so they can carry waitlist entries
    const shouldFill = sIdx % 3 !== 0;
    const activeTarget = shouldFill
      ? slot.capacity
      : Math.max(4, Math.floor(slot.capacity * (0.55 + rng() * 0.35)));

    const usedStudents = new Set();
    let activeCount = 0;

    let attempts = 0;
    const startStudentIdx = Math.floor(rng() * students.length);

    while (activeCount < activeTarget && bookingDocs.length < totalBookingsTarget && attempts < students.length) {
      const student = students[(startStudentIdx + attempts) % students.length];
      attempts += 1;
      const stId = student._id.toString();
      if (usedStudents.has(stId)) continue;
      if (hasOverlap(stId, startMs, endMs)) continue;

      usedStudents.add(stId);
      studentBusyIntervals.get(stId).push([startMs, endMs]);
      activeCount += 1;

      const leadMins = leadOffsetsMinutes[(bookingDocs.length + attempts) % leadOffsetsMinutes.length] + Math.floor(rng() * 30);
      const createdAt = new Date(startMs - leadMins * 60 * 1000);

      let status = 'booked';
      let outcomeMarkedAt = null;
      if (isPast) {
        const roll = rng();
        if (roll < 0.78) {
          status = 'attended';
          outcomeMarkedAt = new Date(endMs + 15 * 60 * 1000);
        } else {
          status = 'no_show';
          outcomeMarkedAt = new Date(endMs + 15 * 60 * 1000);
        }
      }

      bookingDocs.push({
        _id: new mongoose.Types.ObjectId(),
        slot: slot._id,
        student: student._id,
        counsellor: slot.counsellor,
        slotStart: slot.startsAt,
        slotEnd: slot.endsAt,
        status,
        outcomeMarkedAt,
        promotedFromWaitlist: false,
        createdAt,
        updatedAt: createdAt,
      });
    }

    slot.bookedCount = activeCount;

    // Add 1-2 cancelled bookings on some slots so analytics cancellation % is realistic
    const extraCancelled = sIdx % 2 === 0 ? 2 : 1;
    for (let c = 0; c < extraCancelled && bookingDocs.length < totalBookingsTarget; c += 1) {
      const student = students[(startStudentIdx + attempts + c) % students.length];
      const stId = student._id.toString();
      if (usedStudents.has(stId)) continue;
      usedStudents.add(stId);

      const leadMins = leadOffsetsMinutes[(bookingDocs.length + c) % leadOffsetsMinutes.length];
      const createdAt = new Date(startMs - leadMins * 60 * 1000);
      const cancelledAt = new Date(startMs - 3 * 60 * 60 * 1000);

      bookingDocs.push({
        _id: new mongoose.Types.ObjectId(),
        slot: slot._id,
        student: student._id,
        counsellor: slot.counsellor,
        slotStart: slot.startsAt,
        slotEnd: slot.endsAt,
        status: 'cancelled',
        cancelledAt,
        promotedFromWaitlist: false,
        createdAt,
        updatedAt: cancelledAt,
      });
    }

    // Add waitlist entries on full slots
    if (slot.bookedCount === slot.capacity && waitlistDocs.length < totalWaitlistTarget) {
      const wantWaitlist = Math.min(5, totalWaitlistTarget - waitlistDocs.length);
      let added = 0;
      let wAttempt = 0;
      while (added < wantWaitlist && wAttempt < students.length) {
        const student = students[(startStudentIdx + attempts + 10 + wAttempt) % students.length];
        wAttempt += 1;
        const stId = student._id.toString();
        if (usedStudents.has(stId)) continue;
        usedStudents.add(stId);
        added += 1;

        const wCreated = new Date(startMs - (60 + added * 10) * 60 * 1000);
        waitlistDocs.push({
          _id: new mongoose.Types.ObjectId(),
          slot: slot._id,
          student: student._id,
          status: 'waiting',
          createdAt: wCreated,
          updatedAt: wCreated,
        });
      }
    }
  }

  // Top up remaining bookings up to ~5,000 if needed with cancelled historical entries or non-full slots
  let safety = 0;
  while (bookingDocs.length < totalBookingsTarget && safety < 2000) {
    const slot = slotDocs[safety % slotDocs.length];
    const student = students[(safety * 7 + 3) % students.length];
    safety += 1;

    if (slot.bookedCount < slot.capacity) {
      const stId = student._id.toString();
      const startMs = slot.startsAt.getTime();
      const endMs = slot.endsAt.getTime();
      if (!hasOverlap(stId, startMs, endMs)) {
        const alreadyInSlot = bookingDocs.some(
          (b) => b.slot.equals(slot._id) && b.student.equals(student._id),
        );
        if (!alreadyInSlot) {
          studentBusyIntervals.get(stId).push([startMs, endMs]);
          slot.bookedCount += 1;
          const createdAt = new Date(startMs - 300 * 60 * 1000);
          bookingDocs.push({
            _id: new mongoose.Types.ObjectId(),
            slot: slot._id,
            student: student._id,
            counsellor: slot.counsellor,
            slotStart: slot.startsAt,
            slotEnd: slot.endsAt,
            status: startMs < now.getTime() ? 'attended' : 'booked',
            createdAt,
            updatedAt: createdAt,
          });
        }
      }
    }
  }

  await Slot.insertMany(slotDocs);
  await Booking.collection.insertMany(bookingDocs);
  if (waitlistDocs.length > 0) {
    await WaitlistEntry.collection.insertMany(waitlistDocs);
  }

  await AuditLog.create({
    actor: userDocs[0]._id,
    action: 'SEED_COMPLETED',
    entityType: 'User',
    entityId: userDocs[0]._id,
    reason: 'Initial dataset seeded',
    metadata: {
      users: userDocs.length,
      slots: slotDocs.length,
      bookings: bookingDocs.length,
      waitlistEntries: waitlistDocs.length,
    },
  });

  const summary = {
    admin: 1,
    counsellors: counsellors.length,
    students: students.length,
    slots: slotDocs.length,
    bookings: bookingDocs.length,
    waitlistEntries: waitlistDocs.length,
    runId: crypto.randomUUID(),
  };

  if (!silent) {
    console.log('Seed complete:', JSON.stringify(summary, null, 2));
  }
  return { summary, counsellors, students, slotDocs };
}

const isCli = process.argv[1] && import.meta.url.endsWith(process.argv[1].replace(/\\/g, '/'));
if (isCli || process.argv[1]?.endsWith('seed.js')) {
  connectDb(env.mongoUri)
    .then(() => seedDatabase())
    .then(() => disconnectDb())
    .then(() => process.exit(0))
    .catch((err) => {
      console.error('Seed failed:', err);
      process.exit(1);
    });
}
