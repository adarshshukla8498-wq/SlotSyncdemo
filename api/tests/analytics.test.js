import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { Booking } from '../src/models/Booking.js';
import { Slot } from '../src/models/Slot.js';
import {
  app,
  clearTestDb,
  createUserWithToken,
  startTestDb,
  stopTestDb,
} from './setup.js';

describe('Analytics Single-Pipeline Aggregation', () => {
  beforeAll(startTestDb);
  beforeEach(clearTestDb);
  afterAll(stopTestDb);

  it('12. analytics returns accurate utilisation %, lead time buckets, and IST day bucketing', async () => {
    const { user: counsellor, token: counsellorToken } = await createUserWithToken({ role: 'counsellor' });
    const { user: otherCounsellor } = await createUserWithToken({ role: 'counsellor' });
    const { user: s1 } = await createUserWithToken({ role: 'student' });
    const { user: s2 } = await createUserWithToken({ role: 'student' });
    const { user: s3 } = await createUserWithToken({ role: 'student' });
    const { user: s4 } = await createUserWithToken({ role: 'student' });

    // Create a recent slot at 19:00 UTC yesterday (which is 00:30 IST today!)
    const now = new Date();
    const yesterday1900Utc = new Date(
      Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - 1, 19, 0, 0, 0),
    );
    const slot1End = new Date(yesterday1900Utc.getTime() + 45 * 60 * 1000);

    const slot2Start = new Date(yesterday1900Utc.getTime() + 2 * 60 * 60 * 1000);
    const slot2End = new Date(slot2Start.getTime() + 45 * 60 * 1000);

    // Total offered seats = 4 + 4 = 8
    const slot1 = await Slot.create({
      counsellor: counsellor._id,
      title: 'Evening UTC / Midnight IST Slot',
      startsAt: yesterday1900Utc,
      endsAt: slot1End,
      capacity: 4,
      bookedCount: 2,
    });
    const slot2 = await Slot.create({
      counsellor: counsellor._id,
      title: 'Second Slot',
      startsAt: slot2Start,
      endsAt: slot2End,
      capacity: 4,
      bookedCount: 1,
    });

    // 3 confirmed bookings (2 attended, 1 no_show) + 1 cancelled = 4 total bookings
    // Utilisation = 3 / 8 = 37.5%, no-show = 1 / 4 = 25%, cancellation = 1 / 4 = 25%
    await Booking.collection.insertMany([
      {
        slot: slot1._id,
        student: s1._id,
        counsellor: counsellor._id,
        slotStart: slot1.startsAt,
        slotEnd: slot1.endsAt,
        status: 'attended',
        createdAt: new Date(slot1.startsAt.getTime() - 30 * 60 * 1000), // 30m -> 0-59
        updatedAt: new Date(),
      },
      {
        slot: slot1._id,
        student: s2._id,
        counsellor: counsellor._id,
        slotStart: slot1.startsAt,
        slotEnd: slot1.endsAt,
        status: 'no_show',
        createdAt: new Date(slot1.startsAt.getTime() - 120 * 60 * 1000), // 120m -> 60-239
        updatedAt: new Date(),
      },
      {
        slot: slot2._id,
        student: s3._id,
        counsellor: counsellor._id,
        slotStart: slot2.startsAt,
        slotEnd: slot2.endsAt,
        status: 'booked',
        createdAt: new Date(slot2.startsAt.getTime() - 1500 * 60 * 1000), // 1500m -> 1440+
        updatedAt: new Date(),
      },
      {
        slot: slot2._id,
        student: s4._id,
        counsellor: counsellor._id,
        slotStart: slot2.startsAt,
        slotEnd: slot2.endsAt,
        status: 'cancelled',
        createdAt: new Date(slot2.startsAt.getTime() - 300 * 60 * 1000),
        updatedAt: new Date(),
      },
    ]);

    const res = await request(app)
      .get(`/api/analytics/counsellor/${counsellor._id}`)
      .set('Authorization', `Bearer ${counsellorToken}`);

    expect(res.status).toBe(200);
    expect(res.body.data.totalSlots).toBe(2);
    expect(res.body.data.offeredSeats).toBe(8);
    expect(res.body.data.totalConfirmedBookings).toBe(3);
    expect(res.body.data.utilisationPct).toBe(37.5);
    expect(res.body.data.noShowPct).toBe(25);
    expect(res.body.data.cancellationPct).toBe(25);
    expect(res.body.data.avgLeadTimeMinutes).toBe(550);

    expect(res.body.data.leadTimeBuckets).toEqual([
      { range: '0-59', count: 1 },
      { range: '60-239', count: 1 },
      { range: '240-1439', count: 0 },
      { range: '1440+', count: 1 },
    ]);

    // 19:00 UTC yesterday MUST be bucketed under today's date in Asia/Kolkata (+05:30)
    const expectedIstDate = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Kolkata',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(yesterday1900Utc);

    expect(res.body.data.dailySeriesIST[0].dateIST).toBe(expectedIstDate);

    // Counsellor accessing another counsellor's analytics -> 403
    const forbidden = await request(app)
      .get(`/api/analytics/counsellor/${otherCounsellor._id}`)
      .set('Authorization', `Bearer ${counsellorToken}`);
    expect(forbidden.status).toBe(403);
  });
});
