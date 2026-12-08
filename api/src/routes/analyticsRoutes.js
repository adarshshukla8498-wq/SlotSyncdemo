import { Router } from 'express';
import * as analyticsController from '../controllers/analyticsController.js';
import { authenticate, requireRole } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { idParamSchema } from '../validators/schemas.js';

const router = Router();

router.use(authenticate);

router.get(
  '/institute',
  requireRole('admin'),
  asyncHandler(analyticsController.getInstituteAnalytics),
);
router.get(
  '/counsellor/:id',
  requireRole('admin', 'counsellor'),
  validate({ params: idParamSchema }),
  asyncHandler(analyticsController.getCounsellorAnalytics),
);

export default router;
