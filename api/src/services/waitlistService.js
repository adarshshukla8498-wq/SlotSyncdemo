import { ACTIVE_BOOKING_STATUSES, Booking } from '../models/Booking.js';
import { Slot } from '../models/Slot.js';
import { WaitlistEntry } from '../models/WaitlistEntry.js';
import { AppError } from '../utils/AppError.js';

const BOOKING_CUTOFF_MS = 30 * 60 * 1000;

export async function joinWaitlist({ slotId, studentId }) {
  const slot = await Slot.findById(slotId).lean();
  if (!slot) {
    throw new AppError(404, 'SLOT_NOT_FOUND', 'Slot not found');
  }

  const now = new Date();
  if (slot.startsAt.getTime() - now.getTime() < BOOKING_CUTOFF_MS) {
    throw new AppError(
      422,
      'BOOKING_WINDOW_CLOSED',
      'Waitlist closes 30 minutes before slot start time',
    );
  }

  const existingBooking = await Booking.findOne({
    slot: slotId,
    student: studentId,
    status: { $in: ACTIVE_BOOKING_STATUSES },
  }).lean();

  if (existingBooking) {
    throw new AppError(409, 'DUPLICATE_BOOKING', 'You already hold an active booking for this slot');
  }

  if (slot.bookedCount < slot.capacity) {
    throw new AppError(
      409,
      'SLOT_NOT_FULL',
      'Seats are still available on this slot; please book directly',
    );
  }

  try {
    const entry = await WaitlistEntry.findOneAndUpdate(
      { slot: slotId, student: studentId, status: 'waiting' },
      { $setOnInsert: { slot: slotId, student: studentId, status: 'waiting' } },
      { upsert: true, new: true, setDefaultsOnInsert: true },
    );
    return entry.toJSON();
  } catch (err) {
    if (err?.code === 11000) {
      const existing = await WaitlistEntry.findOne({
        slot: slotId,
        student: studentId,
        status: 'waiting',
      });
      if (existing) return existing.toJSON();
    }
    throw err;
  }
}
