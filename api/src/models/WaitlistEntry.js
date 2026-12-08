import mongoose from 'mongoose';

const waitlistEntrySchema = new mongoose.Schema(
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
    status: {
      type: String,
      enum: ['waiting', 'promoted', 'cancelled', 'expired'],
      default: 'waiting',
      required: true,
    },
    promotedAt: {
      type: Date,
      default: null,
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

// One active waiting entry per student per slot
waitlistEntrySchema.index(
  { slot: 1, student: 1 },
  {
    unique: true,
    partialFilterExpression: { status: 'waiting' },
  },
);

// FIFO promotion order
waitlistEntrySchema.index({ slot: 1, status: 1, createdAt: 1, _id: 1 });
waitlistEntrySchema.index({ student: 1, status: 1, createdAt: -1 });

export const WaitlistEntry = mongoose.model('WaitlistEntry', waitlistEntrySchema);
