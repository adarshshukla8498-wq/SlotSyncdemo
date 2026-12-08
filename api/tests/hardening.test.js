import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { AuditLog } from '../src/models/AuditLog.js';
import {
  app,
  clearTestDb,
  createTestSlot,
  createUserWithToken,
  startTestDb,
  stopTestDb,
} from './setup.js';

describe('P1 Hardening: Append-only AuditLog, Optimistic Slot Edits, Cursor Pagination & Error Mapping', () => {
  beforeAll(startTestDb);
  beforeEach(clearTestDb);
  afterAll(stopTestDb);

  it('AuditLog rejects updates and deletes at the model layer', async () => {
    const { user: admin } = await createUserWithToken({ role: 'admin' });
    const entry = await AuditLog.create({
      actor: admin._id,
      action: 'SLOT_CREATED',
      entityType: 'User',
      entityId: admin._id,
      reason: 'Model immutability test',
    });

    await expect(
      AuditLog.updateOne({ _id: entry._id }, { $set: { reason: 'tampered' } }),
    ).rejects.toThrow(/append-only/i);

    await expect(
      AuditLog.findOneAndUpdate({ _id: entry._id }, { $set: { reason: 'tampered' } }),
    ).rejects.toThrow(/append-only/i);

    await expect(AuditLog.deleteOne({ _id: entry._id })).rejects.toThrow(/append-only/i);
    await expect(AuditLog.deleteMany({})).rejects.toThrow(/append-only/i);

    entry.reason = 'mutated';
    await expect(entry.save()).rejects.toThrow(/append-only/i);
  });

  it('PATCH /api/slots/:id enforces optimistic concurrency version and capacity >= bookedCount', async () => {
    const { token: adminToken } = await createUserWithToken({ role: 'admin' });
    const { user: counsellor } = await createUserWithToken({ role: 'counsellor' });
    const slot = await createTestSlot({
      counsellorId: counsellor._id,
      capacity: 5,
      bookedCount: 3,
    });

    // Valid edit increments version from 1 -> 2
    const okRes = await request(app)
      .patch(`/api/slots/${slot._id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ version: 1, capacity: 4 });
    expect(okRes.status).toBe(200);
    expect(okRes.body.data.slot.version).toBe(2);

    // Stale version 1 -> 409
    const staleRes = await request(app)
      .patch(`/api/slots/${slot._id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ version: 1, title: 'Stale Title' });
    expect(staleRes.status).toBe(409);
    expect(staleRes.body.error.code).toBe('VERSION_CONFLICT');

    // Capacity below bookedCount (3) -> 422
    const belowBooked = await request(app)
      .patch(`/api/slots/${slot._id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ version: 2, capacity: 2 });
    expect(belowBooked.status).toBe(422);
    expect(belowBooked.body.error.code).toBe('CAPACITY_BELOW_BOOKED');
  });

  it('GET /api/slots cursor pagination walks all pages without duplicates', async () => {
    const { token: studentToken } = await createUserWithToken({ role: 'student' });
    const { user: counsellor } = await createUserWithToken({ role: 'counsellor' });

    for (let i = 0; i < 5; i += 1) {
      await createTestSlot({
        counsellorId: counsellor._id,
        title: `Cursor Slot ${i + 1}`,
        offsetMinutesFromNow: 120 + i * 60,
        durationMinutes: 45,
      });
    }

    const page1 = await request(app)
      .get('/api/slots?limit=2')
      .set('Authorization', `Bearer ${studentToken}`);
    expect(page1.status).toBe(200);
    expect(page1.body.data.slots).toHaveLength(2);
    expect(page1.body.meta.hasMore).toBe(true);
    expect(page1.body.meta.nextCursor).toBeTruthy();

    const page2 = await request(app)
      .get(`/api/slots?limit=2&cursor=${encodeURIComponent(page1.body.meta.nextCursor)}`)
      .set('Authorization', `Bearer ${studentToken}`);
    expect(page2.status).toBe(200);
    expect(page2.body.data.slots).toHaveLength(2);
    expect(page2.body.meta.hasMore).toBe(true);

    const page3 = await request(app)
      .get(`/api/slots?limit=2&cursor=${encodeURIComponent(page2.body.meta.nextCursor)}`)
      .set('Authorization', `Bearer ${studentToken}`);
    expect(page3.status).toBe(200);
    expect(page3.body.data.slots).toHaveLength(1);
    expect(page3.body.meta.hasMore).toBe(false);

    const ids = [
      ...page1.body.data.slots,
      ...page2.body.data.slots,
      ...page3.body.data.slots,
    ].map((s) => s._id);
    expect(new Set(ids).size).toBe(5);
  });

  it('rejects naive timestamps without offset (422) and invalid JWT (401)', async () => {
    const { token: adminToken } = await createUserWithToken({ role: 'admin' });
    const { user: counsellor } = await createUserWithToken({ role: 'counsellor' });

    const badTimeRes = await request(app)
      .post('/api/slots')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        counsellorId: counsellor._id.toString(),
        title: 'Naive Time Slot',
        startsAt: '2026-12-20T10:00:00',
        endsAt: '2026-12-20T10:45:00',
        capacity: 5,
      });
    expect(badTimeRes.status).toBe(422);
    expect(badTimeRes.body.error.code).toBe('VALIDATION_ERROR');

    const badJwtRes = await request(app)
      .get('/api/auth/me')
      .set('Authorization', 'Bearer not-a-valid-jwt');
    expect(badJwtRes.status).toBe(401);
  });
});
