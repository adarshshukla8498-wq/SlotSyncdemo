import mongoose from 'mongoose';

export const BOOKING_STATUSES = ['booked', 'attended', 'no_show', 'cancelled'];
export const ACTIVE_BOOKING_STATUSES = ['booked', 'attended', 'no_show'];

const bookingSchema = new mongoose.Schema(
  {
    slot: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Slot',
      required: true,
    },
    student: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    counsellor: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    slotStart: {
      type: Date,
      required: true,
    },
    slotEnd: {
      type: Date,
      required: true,
    },
    status: {
      type: String,
      enum: BOOKING_STATUSES,
      default: 'booked',
      required: true,
    },
    cancelledAt: {
      type: Date,
      default: null,
    },
    outcomeMarkedAt: {
      type: Date,
      default: null,
    },
    promotedFromWaitlist: {
      type: Boolean,
      default: false,
    },
  },
  {
    timestamps: true,
    toJSON: {
      transform(_doc, ret) {
        delete ret.__v;
        return ret;
      },
    },
  },
);

// Prevent duplicate active bookings for the same student and slot at the DB level
bookingSchema.index(
  { slot: 1, student: 1 },
  {
    unique: true,
    partialFilterExpression: { status: { $in: ACTIVE_BOOKING_STATUSES } },
  },
);

// ESR compound index for student overlap detection: student (E), status (E), slotStart (R), slotEnd (R)
bookingSchema.index({ student: 1, status: 1, slotStart: 1, slotEnd: 1 });
bookingSchema.index({ slot: 1, status: 1 });

export const Booking = mongoose.model('Booking', bookingSchema);
