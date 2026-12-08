import { z } from 'zod';

const objectIdSchema = z.string().regex(/^[0-9a-fA-F]{24}$/, 'Must be a valid ObjectId');
const isoWithOffsetSchema = z
  .string()
  .datetime({ offset: true, message: 'Must be ISO-8601 timestamp with explicit offset (e.g. Z or +05:30)' });

export const idParamSchema = z.object({
  id: objectIdSchema,
});

export const registerSchema = z.object({
  name: z.string().trim().min(2).max(120),
  email: z.string().trim().email().toLowerCase(),
  password: z.string().min(8).max(128),
});

export const loginSchema = z.object({
  email: z.string().trim().email().toLowerCase(),
  password: z.string().min(1).max(128),
});

export const createCounsellorSchema = z.object({
  name: z.string().trim().min(2).max(120),
  email: z.string().trim().email().toLowerCase(),
  password: z.string().min(8).max(128),
  specialty: z.string().trim().min(2).max(120).optional(),
});

export const createSlotSchema = z
  .object({
    counsellorId: objectIdSchema,
    title: z.string().trim().min(2).max(160),
    description: z.string().trim().max(500).optional().default(''),
    startsAt: isoWithOffsetSchema,
    endsAt: isoWithOffsetSchema,
    capacity: z.number().int().min(1).max(500),
  })
  .refine((data) => new Date(data.endsAt) > new Date(data.startsAt), {
    message: 'endsAt must be strictly after startsAt',
    path: ['endsAt'],
  });

export const updateSlotSchema = z
  .object({
    version: z.number().int().min(1),
    title: z.string().trim().min(2).max(160).optional(),
    description: z.string().trim().max(500).optional(),
    startsAt: isoWithOffsetSchema.optional(),
    endsAt: isoWithOffsetSchema.optional(),
    capacity: z.number().int().min(1).max(500).optional(),
  })
  .refine(
    (data) => {
      if (data.startsAt && data.endsAt) {
        return new Date(data.endsAt) > new Date(data.startsAt);
      }
      return true;
    },
    {
      message: 'endsAt must be strictly after startsAt',
      path: ['endsAt'],
    },
  );

export const listSlotsQuerySchema = z.object({
  from: isoWithOffsetSchema.optional(),
  to: isoWithOffsetSchema.optional(),
  counsellorId: objectIdSchema.optional(),
  cursor: z.string().max(256).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional().default(20),
});

export const createBookingSchema = z.object({
  slotId: objectIdSchema,
});

export const joinWaitlistSchema = z.object({
  slotId: objectIdSchema,
});

export const markOutcomeSchema = z.object({
  status: z.enum(['attended', 'no_show']),
});

export const listAuditQuerySchema = z.object({
  entity: z.enum(['Booking', 'Slot', 'WaitlistEntry', 'User']).optional(),
  id: objectIdSchema.optional(),
  cursor: z.string().max(256).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional().default(25),
});
