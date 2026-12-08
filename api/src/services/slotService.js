import mongoose from 'mongoose';
import { Booking, ACTIVE_BOOKING_STATUSES } from '../models/Booking.js';
import { Slot } from '../models/Slot.js';
import { User } from '../models/User.js';
import { WaitlistEntry } from '../models/WaitlistEntry.js';
import { AppError } from '../utils/AppError.js';
import { broadcastSlotUpdate } from '../utils/sse.js';
import { recordAudit } from './auditService.js';

function decodeCursor(cursor) {
  if (!cursor) return null;
  try {
    const parsed = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
    if (!parsed.startsAt || !parsed.id || !mongoose.Types.ObjectId.isValid(parsed.id)) {
      throw new Error('Malformed cursor');
    }
    const startsAt = new Date(parsed.startsAt);
    if (Number.isNaN(startsAt.getTime())) {
      throw new Error('Invalid cursor date');
    }
    return {
      startsAt,
      id: new mongoose.Types.ObjectId(parsed.id),
    };
  } catch {
    throw new AppError(400, 'INVALID_CURSOR', 'Invalid pagination cursor');
  }
}

function encodeCursor(slot) {
  return Buffer.from(
    JSON.stringify({
      startsAt: slot.startsAt.toISOString(),
      id: slot._id.toString(),
    }),
    'utf8',
  ).toString('base64url');
}

export async function createSlot({ counsellorId, title, description, startsAt, endsAt, capacity, actorId }) {
  const counsellor = await User.findOne({ _id: counsellorId, role: 'counsellor' }).lean();
  if (!counsellor) {
    throw new AppError(404, 'COUNSELLOR_NOT_FOUND', 'Counsellor not found');
  }

  const start = new Date(startsAt);
  const end = new Date(endsAt);
  if (end <= start) {
    throw new AppError(422, 'INVALID_TIME_RANGE', 'endsAt must be strictly after startsAt');
  }

  const session = await mongoose.startSession();
  let createdSlot;

  try {
    await session.withTransaction(async () => {
      const overlap = await Slot.findOne({
        counsellor: counsellorId,
        startsAt: { $lt: end },
        endsAt: { $gt: start },
      }).session(session);

      if (overlap) {
        throw new AppError(
          409,
          'COUNSELLOR_SLOT_OVERLAP',
          'Counsellor already has a slot overlapping this time range',
        );
      }

      const [slot] = await Slot.create(
        [
          {
            counsellor: counsellorId,
            title,
            description,
            startsAt: start,
            endsAt: end,
            capacity,
            bookedCount: 0,
            version: 1,
          },
        ],
        { session },
      );

      await recordAudit(
        {
          actor: actorId,
          action: 'SLOT_CREATED',
          entityType: 'Slot',
          entityId: slot._id,
          reason: 'Admin created counselling slot',
          metadata: { counsellorId, capacity, startsAt: start.toISOString(), endsAt: end.toISOString() },
        },
        session,
      );

      createdSlot = slot;
    });
  } finally {
    await session.endSession();
  }

  await createdSlot.populate('counsellor', 'name email specialty');
  broadcastSlotUpdate(createdSlot);
  return createdSlot.toJSON();
}

export async function updateSlot({ slotId, version, title, description, startsAt, endsAt, capacity, actorId }) {
  const session = await mongoose.startSession();
  let updatedSlot;

  try {
    await session.withTransaction(async () => {
      const current = await Slot.findById(slotId).session(session);
      if (!current) {
        throw new AppError(404, 'SLOT_NOT_FOUND', 'Slot not found');
      }

      if (capacity !== undefined && capacity < current.bookedCount) {
        throw new AppError(
          422,
          'CAPACITY_BELOW_BOOKED',
          `Cannot reduce capacity (${capacity}) below confirmed bookings (${current.bookedCount})`,
        );
      }

      const nextStartsAt = startsAt ? new Date(startsAt) : current.startsAt;
      const nextEndsAt = endsAt ? new Date(endsAt) : current.endsAt;
      if (nextEndsAt <= nextStartsAt) {
        throw new AppError(422, 'INVALID_TIME_RANGE', 'endsAt must be strictly after startsAt');
      }

      const timesChanged =
        nextStartsAt.getTime() !== current.startsAt.getTime() ||
        nextEndsAt.getTime() !== current.endsAt.getTime();

      if (timesChanged) {
        const overlap = await Slot.findOne({
          _id: { $ne: current._id },
          counsellor: current.counsellor,
          startsAt: { $lt: nextEndsAt },
          endsAt: { $gt: nextStartsAt },
        }).session(session);

        if (overlap) {
          throw new AppError(
            409,
            'COUNSELLOR_SLOT_OVERLAP',
            'Counsellor already has an overlapping slot in the updated time range',
          );
        }
      }

      const setFields = {};
      if (title !== undefined) setFields.title = title;
      if (description !== undefined) setFields.description = description;
      if (startsAt !== undefined) setFields.startsAt = nextStartsAt;
      if (endsAt !== undefined) setFields.endsAt = nextEndsAt;
      if (capacity !== undefined) setFields.capacity = capacity;

      const nextCapacity = capacity !== undefined ? capacity : current.capacity;

      updatedSlot = await Slot.findOneAndUpdate(
        {
          _id: slotId,
          version,
          bookedCount: { $lte: nextCapacity },
        },
        {
          $set: setFields,
          $inc: { version: 1 },
        },
        { new: true, session },
      );

      if (!updatedSlot) {
        const latest = await Slot.findById(slotId).session(session);
        if (!latest) {
          throw new AppError(404, 'SLOT_NOT_FOUND', 'Slot not found');
        }
        if (latest.version !== version) {
          throw new AppError(
            409,
            'VERSION_CONFLICT',
            'Slot was modified by another request; reload and retry with latest version',
          );
        }
        throw new AppError(
          422,
          'CAPACITY_BELOW_BOOKED',
          'Capacity cannot be less than confirmed bookings',
        );
      }

      if (timesChanged) {
        await Booking.updateMany(
          { slot: slotId, status: { $in: ACTIVE_BOOKING_STATUSES } },
          { $set: { slotStart: nextStartsAt, slotEnd: nextEndsAt } },
          { session },
        );
      }

      await recordAudit(
        {
          actor: actorId,
          action: 'SLOT_UPDATED',
          entityType: 'Slot',
          entityId: updatedSlot._id,
          reason: 'Admin updated slot configuration',
          metadata: { previousVersion: version, newVersion: updatedSlot.version, changes: setFields },
        },
        session,
      );
    });
  } finally {
    await session.endSession();
  }

  await updatedSlot.populate('counsellor', 'name email specialty');
  broadcastSlotUpdate(updatedSlot);
  return updatedSlot.toJSON();
}

export async function listSlots({ from, to, counsellorId, cursor, limit = 20 }) {
  const andConditions = [];

  if (from || to) {
    const range = {};
    if (from) range.$gte = new Date(from);
    if (to) range.$lte = new Date(to);
    andConditions.push({ startsAt: range });
  }

  if (counsellorId) {
    andConditions.push({ counsellor: new mongoose.Types.ObjectId(counsellorId) });
  }

  const decoded = decodeCursor(cursor);
  if (decoded) {
    andConditions.push({
      $or: [
        { startsAt: { $gt: decoded.startsAt } },
        { startsAt: decoded.startsAt, _id: { $gt: decoded.id } },
      ],
    });
  }

  const filter = andConditions.length > 0 ? { $and: andConditions } : {};

  const rows = await Slot.find(filter)
    .sort({ startsAt: 1, _id: 1 })
    .limit(limit + 1)
    .populate('counsellor', 'name email specialty')
    .lean();

  const hasMore = rows.length > limit;
  const page = hasMore ? rows.slice(0, limit) : rows;
  const items = page.map((slot) => ({
    ...slot,
    seatsLeft: Math.max(0, slot.capacity - slot.bookedCount),
  }));

  const nextCursor = hasMore ? encodeCursor(page[page.length - 1]) : null;
  return { items, nextCursor, hasMore };
}

export async function getSlotRoster({ slotId, actor }) {
  const slot = await Slot.findById(slotId).populate('counsellor', 'name email specialty').lean();
  if (!slot) {
    throw new AppError(404, 'SLOT_NOT_FOUND', 'Slot not found');
  }

  if (actor.role === 'counsellor' && slot.counsellor._id.toString() !== actor.id) {
    throw new AppError(403, 'FORBIDDEN', 'Counsellors can only view rosters for their own slots');
  }

  const [bookings, waitlist] = await Promise.all([
    Booking.find({ slot: slotId })
      .sort({ createdAt: 1 })
      .populate('student', 'name email')
      .lean(),
    WaitlistEntry.find({ slot: slotId, status: 'waiting' })
      .sort({ createdAt: 1, _id: 1 })
      .populate('student', 'name email')
      .lean(),
  ]);

  return {
    slot: {
      ...slot,
      seatsLeft: Math.max(0, slot.capacity - slot.bookedCount),
    },
    bookings,
    waitlist,
  };
}
