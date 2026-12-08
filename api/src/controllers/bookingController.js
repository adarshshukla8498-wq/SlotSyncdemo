import * as bookingService from '../services/bookingService.js';

export async function createBooking(req, res) {
  const rawKey = req.get('Idempotency-Key');
  const idempotencyKey = rawKey && rawKey.trim().length > 0 ? rawKey.trim() : undefined;

  const result = await bookingService.createBooking({
    studentId: req.user.id,
    slotId: req.body.slotId,
    idempotencyKey,
  });

  if (result.replayed) {
    res.setHeader('Idempotent-Replayed', 'true');
  }

  res.status(result.statusCode).json(result.body);
}

export async function cancelBooking(req, res) {
  const data = await bookingService.cancelBooking({
    bookingId: req.params.id,
    studentId: req.user.id,
  });
  res.status(200).json({
    success: true,
    data,
  });
}

export async function markOutcome(req, res) {
  const booking = await bookingService.markBookingOutcome({
    bookingId: req.params.id,
    counsellorId: req.user.id,
    status: req.body.status,
  });
  res.status(200).json({
    success: true,
    data: { booking },
  });
}

export async function listMyBookings(req, res) {
  const data = await bookingService.listMyBookingsAndWaitlist(req.user.id);
  res.status(200).json({
    success: true,
    data,
  });
}
