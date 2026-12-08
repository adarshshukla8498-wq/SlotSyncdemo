import { Router } from 'express';
import * as slotController from '../controllers/slotController.js';
import { authenticate, requireRole } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import {
  createSlotSchema,
  idParamSchema,
  listSlotsQuerySchema,
  updateSlotSchema,
} from '../validators/schemas.js';

const router = Router();

router.use(authenticate);

router.get('/stream', slotController.streamSlots);
router.get('/', validate({ query: listSlotsQuerySchema }), asyncHandler(slotController.listSlots));
router.post(
  '/',
  requireRole('admin'),
  validate({ body: createSlotSchema }),
  asyncHandler(slotController.createSlot),
);
router.patch(
  '/:id',
  requireRole('admin'),
  validate({ params: idParamSchema, body: updateSlotSchema }),
  asyncHandler(slotController.updateSlot),
);
router.get(
  '/:id/roster',
  requireRole('admin', 'counsellor'),
  validate({ params: idParamSchema }),
  asyncHandler(slotController.getSlotRoster),
);

export default router;
