import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { Booking } from '../src/models/Booking.js';
import {
  app,
  clearTestDb,
  createTestSlot,
  createUserWithToken,
  startTestDb,
  stopTestDb,
} from './setup.js';

describe('Auth, RBAC & Refresh Token Rotation', () => {
  beforeAll(startTestDb);
  beforeEach(clearTestDb);
  afterAll(stopTestDb);

  it('1. login with wrong password returns 401', async () => {
    await createUserWithToken({
      email: 'alice@slotsync.test',
      role: 'student',
    });

    const res = await request(app).post('/api/auth/login').send({
      email: 'alice@slotsync.test',
      password: 'WrongPassword999!',
    });

    expect(res.status).toBe(401);
    expect(res.body.success).toBe(false);
    expect(res.body.error.code).toBe('INVALID_CREDENTIALS');
  });

  it('2. unauthenticated request returns 401', async () => {
    const res = await request(app).get('/api/slots');
    expect(res.status).toBe(401);
    expect(res.body.success).toBe(false);
  });

  it('3. student hitting a counsellor-only route returns 403', async () => {
    const { token: studentToken } = await createUserWithToken({ role: 'student' });
    const fakeBookingId = '507f1f77bcf86cd799439011';

    const res = await request(app)
      .patch(`/api/bookings/${fakeBookingId}/outcome`)
      .set('Authorization', `Bearer ${studentToken}`)
      .send({ status: 'attended' });

    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('FORBIDDEN');
  });

  it("4. counsellor marking an outcome on another counsellor's slot returns 403", async () => {
    const { user: counsellorA } = await createUserWithToken({ role: 'counsellor' });
    const { token: counsellorBToken } = await createUserWithToken({ role: 'counsellor' });
    const { user: student } = await createUserWithToken({ role: 'student' });

    const slot = await createTestSlot({ counsellorId: counsellorA._id, capacity: 5, bookedCount: 1 });
    const booking = await Booking.create({
      slot: slot._id,
      student: student._id,
      counsellor: counsellorA._id,
      slotStart: slot.startsAt,
      slotEnd: slot.endsAt,
      status: 'booked',
    });

    const res = await request(app)
      .patch(`/api/bookings/${booking._id}/outcome`)
      .set('Authorization', `Bearer ${counsellorBToken}`)
      .send({ status: 'attended' });

    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('FORBIDDEN');
  });

  it('P1: refresh token rotation invalidates old token and revokes family on reuse', async () => {
    const registerRes = await request(app).post('/api/auth/register').send({
      name: 'Refresh Student',
      email: 'refresh@slotsync.test',
      password: 'Password123!',
    });
    expect(registerRes.status).toBe(201);

    const initialCookie = registerRes.headers['set-cookie']?.[0];
    expect(initialCookie).toBeTruthy();

    // First legitimate refresh succeeds and rotates cookie
    const refresh1 = await request(app).post('/api/auth/refresh').set('Cookie', initialCookie);
    expect(refresh1.status).toBe(200);
    expect(refresh1.body.data.accessToken).toBeTruthy();
    const rotatedCookie = refresh1.headers['set-cookie']?.[0];
    expect(rotatedCookie).toBeTruthy();
    expect(rotatedCookie).not.toBe(initialCookie);

    // Replay of the already-used initial cookie must trigger family revocation -> 401
    const replayRes = await request(app).post('/api/auth/refresh').set('Cookie', initialCookie);
    expect(replayRes.status).toBe(401);
    expect(replayRes.body.error.code).toBe('REFRESH_TOKEN_REUSED');

    // Subsequent use of the rotated cookie must ALSO fail because entire family was revoked
    const revokedRes = await request(app).post('/api/auth/refresh').set('Cookie', rotatedCookie);
    expect(revokedRes.status).toBe(401);
  });

  it('P1: logout invalidates the refresh token session', async () => {
    const reg = await request(app).post('/api/auth/register').send({
      name: 'Logout Student',
      email: 'logout@slotsync.test',
      password: 'Password123!',
    });
    const cookie = reg.headers['set-cookie']?.[0];
    const accessToken = reg.body.data.accessToken;

    const logoutRes = await request(app)
      .post('/api/auth/logout')
      .set('Authorization', `Bearer ${accessToken}`)
      .set('Cookie', cookie);
    expect(logoutRes.status).toBe(200);

    const refreshAfterLogout = await request(app).post('/api/auth/refresh').set('Cookie', cookie);
    expect(refreshAfterLogout.status).toBe(401);
  });
});
