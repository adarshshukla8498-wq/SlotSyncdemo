import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { AuditLog } from '../src/models/AuditLog.js';
import { Booking } from '../src/models/Booking.js';
import { Slot } from '../src/models/Slot.js';
import { WaitlistEntry } from '../src/models/WaitlistEntry.js';
import {
  app,
  clearTestDb,
  createTestSlot,
  createUserWithToken,
  startTestDb,
  stopTestDb,
} from './setup.js';

describe('Cancellation, Waitlist Promotion & Booking State Machine', () => {
  beforeAll(startTestDb);
  beforeEach(clearTestDb);
  afterAll(stopTestDb);

  it('9. cancel inside the 2-hour cutoff returns 422', async () => {
    const { user: counsellor } = await createUserWithToken({ role: 'counsellor' });
    const { user: student, token: studentToken } = await createUserWithToken({ role: 'student' });

    const slot = await createTestSlot({
      counsellorId: counsellor._id,
      offsetMinutesFromNow: 90,
      capacity: 3,
      bookedCount: 1,
    });

    const booking = await Booking.create({
      slot: slot._id,
      student: student._id,
      counsellor: counsellor._id,
      slotStart: slot.startsAt,
      slotEnd: slot.endsAt,
      status: 'booked',
    });

    const res = await request(app)
      .delete(`/api/bookings/${booking._id}`)
      .set('Authorization', `Bearer ${studentToken}`);

    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('CANCELLATION_CUTOFF_PASSED');
  });

  it('10. cancel outside cutoff promotes earliest waitlist entry exactly once and logs AuditLog', async () => {
    const { user: counsellor } = await createUserWithToken({ role: 'counsellor' });
    const { token: student1Token } = await createUserWithToken({ role: 'student' });
    const { user: student2, token: student2Token } = await createUserWithToken({ role: 'student' });
    const { token: student3Token } = await createUserWithToken({ role: 'student' });

    const slot = await createTestSlot({
      counsellorId: counsellor._id,
      offsetMinutesFromNow: 300,
      capacity: 1,
    });

    const bookRes = await request(app)
      .post('/api/bookings')
      .set('Authorization', `Bearer ${student1Token}`)
      .send({ slotId: slot._id.toString() });
    expect(bookRes.status).toBe(201);
    const bookingId = bookRes.body.data.booking._id;

    // Student 2 joins waitlist first, then Student 3
    const w2 = await request(app)
      .post('/api/waitlist')
      .set('Authorization', `Bearer ${student2Token}`)
      .send({ slotId: slot._id.toString() });
    expect(w2.status).toBe(201);

    // Idempotent waitlist retry by student 2
    const w2Retry = await request(app)
      .post('/api/waitlist')
      .set('Authorization', `Bearer ${student2Token}`)
      .send({ slotId: slot._id.toString() });
    expect(w2Retry.status).toBe(201);
    expect(w2Retry.body.data.waitlistEntry._id).toBe(w2.body.data.waitlistEntry._id);

    const w3 = await request(app)
      .post('/api/waitlist')
      .set('Authorization', `Bearer ${student3Token}`)
      .send({ slotId: slot._id.toString() });
    expect(w3.status).toBe(201);

    // Student 1 cancels -> Student 2 must be promoted, Student 3 stays waiting
    const cancelRes = await request(app)
      .delete(`/api/bookings/${bookingId}`)
      .set('Authorization', `Bearer ${student1Token}`);
    expect(cancelRes.status).toBe(200);
    expect(cancelRes.body.data.promotedBooking.student).toBe(student2._id.toString());

    const activeBookings = await Booking.find({ slot: slot._id, status: 'booked' });
    expect(activeBookings).toHaveLength(1);
    expect(activeBookings[0].student.toString()).toBe(student2._id.toString());
    expect(activeBookings[0].promotedFromWaitlist).toBe(true);

    const s3Waitlist = await WaitlistEntry.findById(w3.body.data.waitlistEntry._id);
    expect(s3Waitlist.status).toBe('waiting');

    const auditRecord = await AuditLog.findOne({ action: 'WAITLIST_PROMOTED' });
    expect(auditRecord).toBeTruthy();
    expect(auditRecord.entityId.toString()).toBe(w2.body.data.waitlistEntry._id);
  });

  it('simultaneous cancellations promote distinct waitlist entries in FIFO order without exceeding capacity', async () => {
    const { user: counsellor } = await createUserWithToken({ role: 'counsellor' });
    const { token: s1Token } = await createUserWithToken({ role: 'student' });
    const { token: s2Token } = await createUserWithToken({ role: 'student' });
    const { user: w1User, token: w1Token } = await createUserWithToken({ role: 'student' });
    const { user: w2User, token: w2Token } = await createUserWithToken({ role: 'student' });

    const slot = await createTestSlot({
      counsellorId: counsellor._id,
      offsetMinutesFromNow: 360,
      capacity: 2,
    });

    const b1 = await request(app)
      .post('/api/bookings')
      .set('Authorization', `Bearer ${s1Token}`)
      .send({ slotId: slot._id.toString() });
    const b2 = await request(app)
      .post('/api/bookings')
      .set('Authorization', `Bearer ${s2Token}`)
      .send({ slotId: slot._id.toString() });

    await request(app)
      .post('/api/waitlist')
      .set('Authorization', `Bearer ${w1Token}`)
      .send({ slotId: slot._id.toString() });
    await request(app)
      .post('/api/waitlist')
      .set('Authorization', `Bearer ${w2Token}`)
      .send({ slotId: slot._id.toString() });

    const [c1, c2] = await Promise.all([
      request(app)
        .delete(`/api/bookings/${b1.body.data.booking._id}`)
        .set('Authorization', `Bearer ${s1Token}`),
      request(app)
        .delete(`/api/bookings/${b2.body.data.booking._id}`)
        .set('Authorization', `Bearer ${s2Token}`),
    ]);

    expect(c1.status).toBe(200);
    expect(c2.status).toBe(200);

    const active = await Booking.find({ slot: slot._id, status: 'booked' });
    expect(active).toHaveLength(2);
    const promotedStudentIds = active.map((b) => b.student.toString()).sort();
    expect(promotedStudentIds).toEqual([w1User._id.toString(), w2User._id.toString()].sort());

    const latestSlot = await Slot.findById(slot._id);
    expect(latestSlot.bookedCount).toBe(2);
  });

  it('11. illegal status transition (cancelled -> attended) is rejected with 422', async () => {
    const { user: counsellor, token: counsellorToken } = await createUserWithToken({ role: 'counsellor' });
    const { user: student } = await createUserWithToken({ role: 'student' });

    const slot = await createTestSlot({ counsellorId: counsellor._id, capacity: 4 });
    const cancelledBooking = await Booking.create({
      slot: slot._id,
      student: student._id,
      counsellor: counsellor._id,
      slotStart: slot.startsAt,
      slotEnd: slot.endsAt,
      status: 'cancelled',
      cancelledAt: new Date(),
    });

    const res = await request(app)
      .patch(`/api/bookings/${cancelledBooking._id}/outcome`)
      .set('Authorization', `Bearer ${counsellorToken}`)
      .send({ status: 'attended' });

    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('INVALID_STATUS_TRANSITION');
  });
});
