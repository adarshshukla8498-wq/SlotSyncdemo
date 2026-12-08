import mongoose from 'mongoose';
import { AuditLog } from '../models/AuditLog.js';
import { AppError } from '../utils/AppError.js';

function decodeCursor(cursor) {
  if (!cursor) return null;
  try {
    const parsed = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
    if (!parsed.occurredAt || !parsed.id || !mongoose.Types.ObjectId.isValid(parsed.id)) {
      throw new Error('Malformed cursor');
    }
    return {
      occurredAt: new Date(parsed.occurredAt),
      id: new mongoose.Types.ObjectId(parsed.id),
    };
  } catch {
    throw new AppError(400, 'INVALID_CURSOR', 'Invalid pagination cursor');
  }
}

function encodeCursor(doc) {
  return Buffer.from(
    JSON.stringify({
      occurredAt: doc.occurredAt.toISOString(),
      id: doc._id.toString(),
    }),
    'utf8',
  ).toString('base64url');
}

export async function recordAudit(
  { actor, action, entityType, entityId, reason, metadata = {}, occurredAt = new Date() },
  session = null,
) {
  const [entry] = await AuditLog.create(
    [
      {
        actor,
        action,
        entityType,
        entityId,
        reason,
        metadata,
        occurredAt,
      },
    ],
    session ? { session } : undefined,
  );
  return entry;
}

export async function listAuditLogs({ entity, id, cursor, limit = 25 }) {
  const filter = {};
  if (entity) filter.entityType = entity;
  if (id) filter.entityId = new mongoose.Types.ObjectId(id);

  const decoded = decodeCursor(cursor);
  if (decoded) {
    filter.$or = [
      { occurredAt: { $lt: decoded.occurredAt } },
      { occurredAt: decoded.occurredAt, _id: { $lt: decoded.id } },
    ];
  }

  const rows = await AuditLog.find(filter)
    .sort({ occurredAt: -1, _id: -1 })
    .limit(limit + 1)
    .populate('actor', 'name email role')
    .lean();

  const hasMore = rows.length > limit;
  const items = hasMore ? rows.slice(0, limit) : rows;
  const nextCursor = hasMore ? encodeCursor(items[items.length - 1]) : null;

  return { items, nextCursor, hasMore };
}
