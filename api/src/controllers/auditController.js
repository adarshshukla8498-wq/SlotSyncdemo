import * as auditService from '../services/auditService.js';

export async function listAuditLogs(req, res) {
  const { items, nextCursor, hasMore } = await auditService.listAuditLogs(req.query);
  res.status(200).json({
    success: true,
    data: { logs: items },
    meta: { nextCursor, hasMore },
  });
}
