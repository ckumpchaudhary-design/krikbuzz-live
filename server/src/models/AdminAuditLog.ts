import mongoose, { Document, Model, Schema } from 'mongoose';

export type AdminAuditAction =
  | 'admin_login'
  | 'simulator_start'
  | 'simulator_stop'
  | 'simulator_step'
  | 'simulator_restart'
  | 'admin_match_operation'
  | 'security_config_change'
  | 'security_access_event';

export interface IAdminAuditLog {
  id: string;
  adminId: string;
  action: AdminAuditAction | string;
  target: string;
  metadata?: Record<string, unknown>;
  timestamp: Date;
}

export interface AdminAuditLogDto {
  id: string;
  adminId: string;
  action: string;
  target: string;
  metadata?: Record<string, unknown>;
  timestamp: string;
}

export interface IAdminAuditLogDocument extends Omit<IAdminAuditLog, 'id'>, Document {}

const adminAuditLogSchema = new Schema<IAdminAuditLogDocument>(
  {
    adminId: {
      type: String,
      required: true,
      trim: true,
      maxlength: 120,
      index: true,
    },
    action: {
      type: String,
      required: true,
      trim: true,
      maxlength: 80,
      index: true,
    },
    target: {
      type: String,
      required: true,
      trim: true,
      maxlength: 120,
    },
    metadata: {
      type: Schema.Types.Mixed,
      default: undefined,
    },
    timestamp: {
      type: Date,
      default: Date.now,
      required: true,
      immutable: true,
      index: true,
    },
  },
  {
    versionKey: false,
    toJSON: {
      transform: (_doc, ret: Record<string, unknown>) => {
        ret.id = String(ret._id);
        delete ret._id;
        return ret;
      },
    },
  }
);

adminAuditLogSchema.index({ timestamp: -1 });
adminAuditLogSchema.index({ adminId: 1, timestamp: -1 });
adminAuditLogSchema.index({ action: 1, timestamp: -1 });

export const AdminAuditLog: Model<IAdminAuditLogDocument> =
  (mongoose.models.AdminAuditLog as Model<IAdminAuditLogDocument>) ||
  mongoose.model<IAdminAuditLogDocument>('AdminAuditLog', adminAuditLogSchema);
