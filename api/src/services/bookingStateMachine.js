import { AppError } from '../utils/AppError.js';

const ALLOWED_TRANSITIONS = Object.freeze({
  booked: new Set(['attended', 'no_show', 'cancelled']),
  attended: new Set(),
  no_show: new Set(),
  cancelled: new Set(),
});

export function assertBookingTransition(currentStatus, nextStatus) {
  const allowed = ALLOWED_TRANSITIONS[currentStatus];
  if (!allowed || !allowed.has(nextStatus)) {
    throw new AppError(
      422,
      'INVALID_STATUS_TRANSITION',
      `Cannot transition booking from '${currentStatus}' to '${nextStatus}'`,
    );
  }
}

export async function applyBookingTransition(BookingModel, booking, nextStatus, extraSet = {}, session = null) {
  assertBookingTransition(booking.status, nextStatus);

  const updated = await BookingModel.findOneAndUpdate(
    { _id: booking._id, status: booking.status },
    { $set: { status: nextStatus, ...extraSet } },
    { new: true, session },
  );

  if (!updated) {
    throw new AppError(
      422,
      'INVALID_STATUS_TRANSITION',
      'Booking status changed concurrently; transition rejected',
    );
  }

  return updated;
}
