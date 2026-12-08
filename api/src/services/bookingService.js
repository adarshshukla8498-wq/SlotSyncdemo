import crypto from 'node:crypto';
import mongoose from 'mongoose';
import { Booking } from '../models/Booking.js';
import { IdempotencyRecord } from '../models/IdempotencyRecord.js';
import { Slot } from '../models/Slot.js';
import { WaitlistEntry } from '../models/WaitlistEntry.js';
import { AppError } from '../utils/AppError.js';
import { broadcastSlotUpdate } from '../utils/sse.js';
import { recordAudit } from './auditService.js';
import { applyBookingTransition } from './bookingStateMachine.js';

const BOOKING_CUTOFF_MS = 30 * 60 * 1000;
const CANCELLATION_CUTOFF_MS = 2 * 60 * 60 * 1000;

function hashRequestBody(payload) {
  return crypto.createHash('sha256').update(JSON.stringify(payload)).digest('hex');
}

export async function createBooking({ studentId, slotId, idempotencyKey }) {
  const requestHash = hashRequestBody({ slotId });
  const session = await mongoose.startSession();
  let result;
  let updatedSlotForBroadcast = null;

  try {
    await session.withTransaction(async () => {
      if (idempotencyKey) {
        const existingRecord = await IdempotencyRecord.findOne({
          key: idempotencyKey,
          student: studentId,
        }).session(session);

        if (existingRecord) {
          if (existingRecord.requestHash !== requestHash) {
            throw new AppError(
              422,
              'IDEMPOTENCY_KEY_CONFLICT',
              'Idempotency-Key cannot be reused with a different request payload',
            );
          }
          result = {
            statusCode: existingRecord.statusCode,
            body: existingRecord.responseBody,
            replayed: true,
          };
          return;
        }
      }

      const slot = await Slot.findById(slotId).session(session);
      if (!slot) {
        throw new AppError(404, 'SLOT_NOT_FOUND', 'Slot not found');
      }

      const now = new Date();
      if (slot.startsAt.getTime() - now.getTime() < BOOKING_CUTOFF_MS) {
        throw new AppError(
          422,
          'BOOKING_WINDOW_CLOSED',
          'Bookings are closed within 30 minutes of slot start time',
        );
      }

      // Check time overlap against student's other active bookings using the ESR compound index
      const overlap = await Booking.findOne({
        student: studentId,
        status: 'booked',
        slot: { $ne: slot._id },
        slotStart: { $lt: slot.endsAt },
        slotEnd: { $gt: slot.startsAt },
      }).session(session);

      if (overlap) {
        throw new AppError(
          409,
          'BOOKING_OVERLAP',
          'You already hold an active booking whose time overlaps this slot',
        );
      }

      // Atomic capacity check & increment inside the transaction
      const updatedSlot = await Slot.findOneAndUpdate(
        {
          _id: slot._id,
          $expr: { $lt: ['$bookedCount', '$capacity'] },
        },
        { $inc: { bookedCount: 1 } },
        { new: true, session },
      );

      if (!updatedSlot) {
        throw new AppError(409, 'SLOT_FULL', 'This slot is already at full capacity');
      }

      // Unique partial index { slot: 1, student: 1 } enforces no duplicate active booking at the DB layer
      const [booking] = await Booking.create(
        [
          {
            slot: updatedSlot._id,
            student: studentId,
            counsellor: updatedSlot.counsellor,
            slotStart: updatedSlot.startsAt,
            slotEnd: updatedSlot.endsAt,
            status: 'booked',
            promotedFromWaitlist: false,
          },
        ],
        { session },
      );

      // If student was waiting on this slot, clear waiting entry cleanly
      await WaitlistEntry.updateOne(
        { slot: updatedSlot._id, student: studentId, status: 'waiting' },
        { $set: { status: 'cancelled' } },
        { session },
      );

      await recordAudit(
        {
          actor: studentId,
          action: 'BOOKING_CREATED',
          entityType: 'Booking',
          entityId: booking._id,
          reason: 'Student confirmed slot booking',
          metadata: { slotId: updatedSlot._id },
          occurredAt: now,
        },
        session,
      );

      const responseBody = {
        success: true,
        data: {
          booking: booking.toJSON(),
          slot: {
            _id: updatedSlot._id,
            capacity: updatedSlot.capacity,
            bookedCount: updatedSlot.bookedCount,
            seatsLeft: Math.max(0, updatedSlot.capacity - updatedSlot.bookedCount),
          },
        },
      };

      if (idempotencyKey) {
        await IdempotencyRecord.create(
          [
            {
              key: idempotencyKey,
              student: studentId,
              method: 'POST',
              path: '/api/bookings',
              requestHash,
              statusCode: 201,
              responseBody,
            },
          ],
          { session },
        );
      }

      updatedSlotForBroadcast = updatedSlot;
      result = { statusCode: 201, body: responseBody, replayed: false };
    });
  } catch (err) {
    // Handle concurrent idempotency race if duplicate key surfaced on idempotency_records
    if (idempotencyKey && err?.code === 11000 && err?.keyPattern?.key && err?.keyPattern?.student) {
      const saved = await IdempotencyRecord.findOne({ key: idempotencyKey, student: studentId });
      if (saved) {
        if (saved.requestHash !== requestHash) {
          throw new AppError(
            422,
            'IDEMPOTENCY_KEY_CONFLICT',
            'Idempotency-Key cannot be reused with a different request payload',
          );
        }
        return { statusCode: saved.statusCode, body: saved.responseBody, replayed: true };
      }
    }
    throw err;
  } finally {
    await session.endSession();
  }

  if (updatedSlotForBroadcast) {
    broadcastSlotUpdate(updatedSlotForBroadcast);
  }

  return result;
}

export async function cancelBooking({ bookingId, studentId }) {
  const session = await mongoose.startSession();
  let cancelledBooking;
  let promotedBooking = null;
  let updatedSlotForBroadcast = null;

  try {
    await session.withTransaction(async () => {
      const booking = await Booking.findById(bookingId).session(session);
      if (!booking) {
        throw new AppError(404, 'BOOKING_NOT_FOUND', 'Booking not found');
      }

      if (booking.student.toString() !== studentId) {
        throw new AppError(403, 'FORBIDDEN', 'You can only cancel your own bookings');
      }

      const slot = await Slot.findById(booking.slot).session(session);
      if (!slot) {
        throw new AppError(404, 'SLOT_NOT_FOUND', 'Associated slot not found');
      }

      const now = new Date();
      if (slot.startsAt.getTime() - now.getTime() < CANCELLATION_CUTOFF_MS) {
        throw new AppError(
          422,
          'CANCELLATION_CUTOFF_PASSED',
          'Bookings cannot be cancelled less than 2 hours before slot start',
        );
      }

      cancelledBooking = await applyBookingTransition(
        Booking,
        booking,
        'cancelled',
        { cancelledAt: now },
        session,
      );

      let workingSlot = await Slot.findOneAndUpdate(
        { _id: slot._id, bookedCount: { $gt: 0 } },
        { $inc: { bookedCount: -1 } },
        { new: true, session },
      );

      if (!workingSlot) {
        throw new AppError(409, 'BOOKING_COUNT_INVARIANT', 'Slot bookedCount could not be decremented');
      }

      await recordAudit(
        {
          actor: studentId,
          action: 'BOOKING_CANCELLED',
          entityType: 'Booking',
          entityId: cancelledBooking._id,
          reason: 'Student cancelled confirmed booking outside 2-hour cutoff',
          metadata: { slotId: slot._id },
          occurredAt: now,
        },
        session,
      );

      // Atomically promote earliest eligible waitlist entry (FIFO)
      while (true) {
        const candidate = await WaitlistEntry.findOneAndUpdate(
          { slot: slot._id, status: 'waiting' },
          { $set: { status: 'promoted', promotedAt: now } },
          { sort: { createdAt: 1, _id: 1 }, new: true, session },
        );

        if (!candidate) {
          break;
        }

        const hasConflict = await Booking.findOne({
          student: candidate.student,
          status: 'booked',
          slotStart: { $lt: slot.endsAt },
          slotEnd: { $gt: slot.startsAt },
        }).session(session);

        if (hasConflict) {
          await WaitlistEntry.updateOne(
            { _id: candidate._id },
            { $set: { status: 'expired' } },
            { session },
          );
          await recordAudit(
            {
              actor: studentId,
              action: 'WAITLIST_SKIPPED',
              entityType: 'WaitlistEntry',
              entityId: candidate._id,
              reason: 'Waitlist entry skipped due to overlapping active booking or existing slot booking',
              metadata: { slotId: slot._id, studentId: candidate.student },
              occurredAt: now,
            },
            session,
          );
          continue;
        }

        const rebookedSlot = await Slot.findOneAndUpdate(
          {
            _id: slot._id,
            $expr: { $lt: ['$bookedCount', '$capacity'] },
          },
          { $inc: { bookedCount: 1 } },
          { new: true, session },
        );

        if (!rebookedSlot) {
          throw new AppError(409, 'SLOT_FULL', 'Cannot promote waitlist entry beyond slot capacity');
        }

        const [newBooking] = await Booking.create(
          [
            {
              slot: slot._id,
              student: candidate.student,
              counsellor: slot.counsellor,
              slotStart: slot.startsAt,
              slotEnd: slot.endsAt,
              status: 'booked',
              promotedFromWaitlist: true,
            },
          ],
          { session },
        );

        await recordAudit(
          {
            actor: studentId,
            action: 'WAITLIST_PROMOTED',
            entityType: 'WaitlistEntry',
            entityId: candidate._id,
            reason: 'Automatically promoted earliest waitlist entry after booking cancellation',
            metadata: {
              slotId: slot._id,
              cancelledBookingId: cancelledBooking._id,
              promotedBookingId: newBooking._id,
              promotedStudentId: candidate.student,
            },
            occurredAt: now,
          },
          session,
        );

        workingSlot = rebookedSlot;
        promotedBooking = newBooking;
        break;
      }

      updatedSlotForBroadcast = workingSlot;
    });
  } finally {
    await session.endSession();
  }

  if (updatedSlotForBroadcast) {
    broadcastSlotUpdate(updatedSlotForBroadcast);
  }

  return {
    cancelledBooking: cancelledBooking.toJSON(),
    promotedBooking: promotedBooking ? promotedBooking.toJSON() : null,
    slot: {
      _id: updatedSlotForBroadcast._id,
      capacity: updatedSlotForBroadcast.capacity,
      bookedCount: updatedSlotForBroadcast.bookedCount,
      seatsLeft: Math.max(0, updatedSlotForBroadcast.capacity - updatedSlotForBroadcast.bookedCount),
    },
  };
}

export async function markBookingOutcome({ bookingId, counsellorId, status }) {
  const session = await mongoose.startSession();
  let updated;

  try {
    await session.withTransaction(async () => {
      const booking = await Booking.findById(bookingId).session(session);
      if (!booking) {
        throw new AppError(404, 'BOOKING_NOT_FOUND', 'Booking not found');
      }

      if (booking.counsellor.toString() !== counsellorId) {
        throw new AppError(
          403,
          'FORBIDDEN',
          'Counsellors may only mark attendance outcomes on their own slots',
        );
      }

      const now = new Date();
      updated = await applyBookingTransition(
        Booking,
        booking,
        status,
        { outcomeMarkedAt: now },
        session,
      );

      await recordAudit(
        {
          actor: counsellorId,
          action: 'OUTCOME_MARKED',
          entityType: 'Booking',
          entityId: updated._id,
          reason: `Counsellor marked booking outcome as ${status}`,
          metadata: { previousStatus: booking.status, nextStatus: status, slotId: updated.slot },
          occurredAt: now,
        },
        session,
      );
    });
  } finally {
    await session.endSession();
  }

  return updated.toJSON();
}

export async function listMyBookingsAndWaitlist(studentId) {
  const [bookings, waitlist] = await Promise.all([
    Booking.find({ student: studentId })
      .sort({ slotStart: -1, createdAt: -1 })
      .populate({
        path: 'slot',
        select: 'title startsAt endsAt capacity bookedCount counsellor',
        populate: { path: 'counsellor', select: 'name email specialty' },
      })
      .lean(),
    WaitlistEntry.find({ student: studentId, status: 'waiting' })
      .sort({ createdAt: -1 })
      .populate({
        path: 'slot',
        select: 'title startsAt endsAt capacity bookedCount counsellor',
        populate: { path: 'counsellor', select: 'name email specialty' },
      })
      .lean(),
  ]);

  return { bookings, waitlist };
}
