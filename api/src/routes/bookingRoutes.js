import { Router } from 'express';
import * as bookingController from '../controllers/bookingController.js';
import { authenticate, requireRole } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { createBookingSchema, idParamSchema, markOutcomeSchema } from '../validators/schemas.js';

const router = Router();

router.use(authenticate);

router.get('/my', requireRole('student'), asyncHandler(bookingController.listMyBookings));
router.post(
  '/',
  requireRole('student'),
  validate({ body: createBookingSchema }),
  asyncHandler(bookingController.createBooking),
);
router.delete(
  '/:id',
  requireRole('student'),
  validate({ params: idParamSchema }),
  asyncHandler(bookingController.cancelBooking),
);
router.patch(
  '/:id/outcome',
  requireRole('counsellor'),
  validate({ params: idParamSchema, body: markOutcomeSchema }),
  asyncHandler(bookingController.markOutcome),
);

export default router;
