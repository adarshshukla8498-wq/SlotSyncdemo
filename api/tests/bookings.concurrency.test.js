import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { Booking } from '../src/models/Booking.js';
import { Slot } from '../src/models/Slot.js';
import {
  app,
  clearTestDb,
  createTestSlot,
  createUserWithToken,
  startTestDb,
  stopTestDb,
} from './setup.js';

describe('Booking Capacity, Concurrency, Overlap, Window & Idempotency', () => {
  beforeAll(startTestDb);
  beforeEach(clearTestDb);
  afterAll(stopTestDb);

  it('5. 40 concurrent bookings on a 5-seat slot -> exactly 5 confirmed, 35 x 409', async () => {
    const { user: counsellor } = await createUserWithToken({ role: 'counsellor' });
    const slot = await createTestSlot({ counsellorId: counsellor._id, capacity: 5 });

    const students = await Promise.all(
      Array.from({ length: 40 }, () => createUserWithToken({ role: 'student' })),
    );

    const responses = await Promise.all(
      students.map(({ token }) =>
        request(app)
          .post('/api/bookings')
          .set('Authorization', `Bearer ${token}`)
          .send({ slotId: slot._id.toString() }),
      ),
    );

    const created = responses.filter((r) => r.status === 201);
    const fullConflicts = responses.filter((r) => r.status === 409);

    expect(created).toHaveLength(5);
    expect(fullConflicts).toHaveLength(35);
    for (const conflict of fullConflicts) {
      expect(conflict.body.error.code).toBe('SLOT_FULL');
    }

    const totalBookings = await Booking.countDocuments({ slot: slot._id, status: 'booked' });
    expect(totalBookings).toBe(5);

    const refreshedSlot = await Slot.findById(slot._id);
    expect(refreshedSlot.bookedCount).toBe(5);
  });

  it('6. booking a full slot returns 409 with documented error code SLOT_FULL', async () => {
    const { user: counsellor } = await createUserWithToken({ role: 'counsellor' });
    const slot = await createTestSlot({ counsellorId: counsellor._id, capacity: 1, bookedCount: 1 });
    const { token: studentToken } = await createUserWithToken({ role: 'student' });

    const res = await request(app)
      .post('/api/bookings')
      .set('Authorization', `Bearer ${studentToken}`)
      .send({ slotId: slot._id.toString() });

    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('SLOT_FULL');
  });

  it('7. overlapping booking for the same student returns 409', async () => {
    const { user: counsellorA } = await createUserWithToken({ role: 'counsellor' });
    const { user: counsellorB } = await createUserWithToken({ role: 'counsellor' });
    const { token: studentToken } = await createUserWithToken({ role: 'student' });

    const slotA = await createTestSlot({
      counsellorId: counsellorA._id,
      offsetMinutesFromNow: 240,
      durationMinutes: 60,
      capacity: 5,
    });
    const slotB = await createTestSlot({
      counsellorId: counsellorB._id,
      offsetMinutesFromNow: 270,
      durationMinutes: 60,
      capacity: 5,
    });

    const first = await request(app)
      .post('/api/bookings')
      .set('Authorization', `Bearer ${studentToken}`)
      .send({ slotId: slotA._id.toString() });
    expect(first.status).toBe(201);

    const second = await request(app)
      .post('/api/bookings')
      .set('Authorization', `Bearer ${studentToken}`)
      .send({ slotId: slotB._id.toString() });
    expect(second.status).toBe(409);
    expect(second.body.error.code).toBe('BOOKING_OVERLAP');
  });

  it('duplicate active booking for the same student and slot is rejected with 409 by DB unique index', async () => {
    const { user: counsellor } = await createUserWithToken({ role: 'counsellor' });
    const { token: studentToken } = await createUserWithToken({ role: 'student' });
    const slot = await createTestSlot({ counsellorId: counsellor._id, capacity: 5 });

    const first = await request(app)
      .post('/api/bookings')
      .set('Authorization', `Bearer ${studentToken}`)
      .send({ slotId: slot._id.toString() });
    expect(first.status).toBe(201);

    const dupe = await request(app)
      .post('/api/bookings')
      .set('Authorization', `Bearer ${studentToken}`)
      .send({ slotId: slot._id.toString() });
    expect(dupe.status).toBe(409);
    expect(dupe.body.error.code).toBe('DUPLICATE_BOOKING');

    const refreshedSlot = await Slot.findById(slot._id);
    expect(refreshedSlot.bookedCount).toBe(1);
  });

  it('8. booking a slot starting in 20 minutes returns 422', async () => {
    const { user: counsellor } = await createUserWithToken({ role: 'counsellor' });
    const { token: studentToken } = await createUserWithToken({ role: 'student' });
    const soonSlot = await createTestSlot({
      counsellorId: counsellor._id,
      offsetMinutesFromNow: 20,
      capacity: 5,
    });

    const res = await request(app)
      .post('/api/bookings')
      .set('Authorization', `Bearer ${studentToken}`)
      .send({ slotId: soonSlot._id.toString() });

    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('BOOKING_WINDOW_CLOSED');
  });

  it('P1: Idempotency-Key deduplicates two simultaneous retries cleanly', async () => {
    const { user: counsellor } = await createUserWithToken({ role: 'counsellor' });
    const { user: student, token: studentToken } = await createUserWithToken({ role: 'student' });
    const slot = await createTestSlot({ counsellorId: counsellor._id, capacity: 5 });
    const idemKey = 'idem-concurrent-retry-001';

    const [res1, res2] = await Promise.all([
      request(app)
        .post('/api/bookings')
        .set('Authorization', `Bearer ${studentToken}`)
        .set('Idempotency-Key', idemKey)
        .send({ slotId: slot._id.toString() }),
      request(app)
        .post('/api/bookings')
        .set('Authorization', `Bearer ${studentToken}`)
        .set('Idempotency-Key', idemKey)
        .send({ slotId: slot._id.toString() }),
    ]);

    expect(res1.status).toBe(201);
    expect(res2.status).toBe(201);
    expect(res1.body.data.booking._id).toBe(res2.body.data.booking._id);

    const count = await Booking.countDocuments({ slot: slot._id, student: student._id });
    expect(count).toBe(1);

    const updatedSlot = await Slot.findById(slot._id);
    expect(updatedSlot.bookedCount).toBe(1);
  });
});
