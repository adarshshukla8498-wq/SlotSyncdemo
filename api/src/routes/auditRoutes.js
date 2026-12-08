import { Router } from 'express';
import * as auditController from '../controllers/auditController.js';
import { authenticate, requireRole } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { listAuditQuerySchema } from '../validators/schemas.js';

const router = Router();

router.use(authenticate, requireRole('admin'));

router.get('/', validate({ query: listAuditQuerySchema }), asyncHandler(auditController.listAuditLogs));

export default router;
