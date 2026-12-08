import { Router } from 'express';
import * as waitlistController from '../controllers/waitlistController.js';
import { authenticate, requireRole } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { joinWaitlistSchema } from '../validators/schemas.js';

const router = Router();

router.use(authenticate);

router.post(
  '/',
  requireRole('student'),
  validate({ body: joinWaitlistSchema }),
  asyncHandler(waitlistController.joinWaitlist),
);

export default router;
