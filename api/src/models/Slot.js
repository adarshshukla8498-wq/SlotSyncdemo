import mongoose from 'mongoose';

const slotSchema = new mongoose.Schema(
  {
    counsellor: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    title: {
      type: String,
      required: true,
      trim: true,
      minlength: 2,
      maxlength: 160,
    },
    description: {
      type: String,
      trim: true,
      maxlength: 500,
      default: '',
    },
    startsAt: {
      type: Date,
      required: true,
    },
    endsAt: {
      type: Date,
      required: true,
      validate: {
        validator(value) {
          return this.startsAt && value > this.startsAt;
        },
        message: 'endsAt must be strictly after startsAt',
      },
    },
    capacity: {
      type: Number,
      required: true,
      min: 1,
      max: 500,
      validate: {
        validator: Number.isInteger,
        message: 'capacity must be an integer',
      },
    },
    bookedCount: {
      type: Number,
      required: true,
      default: 0,
      min: 0,
      validate: {
        validator: Number.isInteger,
        message: 'bookedCount must be an integer',
      },
    },
    version: {
      type: Number,
      required: true,
      default: 1,
      min: 1,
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

slotSchema.index({ counsellor: 1, startsAt: 1, endsAt: 1 });
slotSchema.index({ startsAt: 1, _id: 1 });

export const Slot = mongoose.model('Slot', slotSchema);
