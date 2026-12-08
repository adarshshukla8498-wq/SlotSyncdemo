import mongoose from 'mongoose';

const auditLogSchema = new mongoose.Schema(
  {
    actor: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    action: {
      type: String,
      required: true,
      trim: true,
    },
    entityType: {
      type: String,
      enum: ['Booking', 'Slot', 'WaitlistEntry', 'User'],
      required: true,
    },
    entityId: {
      type: mongoose.Schema.Types.ObjectId,
      required: true,
    },
    reason: {
      type: String,
      required: true,
      trim: true,
    },
    metadata: {
      type: mongoose.Schema.Types.Mixed,
      default: {},
    },
    occurredAt: {
      type: Date,
      required: true,
      default: () => new Date(),
    },
  },
  {
    timestamps: false,
    toJSON: {
      transform(_doc, ret) {
        delete ret.__v;
        return ret;
      },
    },
  },
);

auditLogSchema.index({ entityType: 1, entityId: 1, occurredAt: -1, _id: -1 });
auditLogSchema.index({ occurredAt: -1, _id: -1 });

function rejectMutation(operation) {
  return function blockAppendOnlyMutation() {
    throw new Error(`AuditLog is append-only; ${operation} is forbidden`);
  };
}

const blockedQueryOps = [
  'updateOne',
  'updateMany',
  'findOneAndUpdate',
  'replaceOne',
  'findOneAndReplace',
  'deleteOne',
  'deleteMany',
  'findOneAndDelete',
];

for (const op of blockedQueryOps) {
  auditLogSchema.pre(op, rejectMutation(op));
}

auditLogSchema.pre('save', function blockExistingSave(next) {
  if (!this.isNew) {
    return next(new Error('AuditLog is append-only; updating existing records is forbidden'));
  }
  return next();
});

auditLogSchema.pre('deleteOne', { document: true, query: false }, rejectMutation('document.deleteOne'));

export const AuditLog = mongoose.model('AuditLog', auditLogSchema);
