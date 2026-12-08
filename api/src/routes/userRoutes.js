import { Router } from 'express';
import * as userController from '../controllers/userController.js';
import { authenticate, requireRole } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { createCounsellorSchema } from '../validators/schemas.js';

const router = Router();

router.use(authenticate);

router.get('/counsellors', asyncHandler(userController.listCounsellors));
router.post(
  '/counsellors',
  requireRole('admin'),
  validate({ body: createCounsellorSchema }),
  asyncHandler(userController.createCounsellor),
);

export default router;
