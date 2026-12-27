import { isDatabaseConnected } from '../config/database';
import { env } from '../config/env';
import {
  AdminAuditAction,
  AdminAuditLog,
  AdminAuditLogDto,
  IAdminAuditLog,
} from '../models/AdminAuditLog';
import { AppError } from '../utils/errors';

const SENSITIVE_KEY_PATTERN =
  /(pass(word|wd)?|secret|token|jwt|api[-_]?key|authorization|cookie|credential|hash|private[-_]?key)/i;

const MAX_METADATA_STRING_LENGTH = 240;
const MAX_METADATA_DEPTH = 3;

function sanitizeMetadataValue(value: unknown, depth = 0): unknown {
  if (depth > MAX_METADATA_DEPTH) {
    return '[truncated]';
  }
  if (value === null || value === undefined) {
    return value;
  }
  if (typeof value === 'boolean' || typeof value === 'number') {
    return Number.isFinite(value) || typeof value === 'boolean' ? value : undefined;
  }
  if (typeof value === 'string') {
    // eslint-disable-next-line no-control-regex
    const cleaned = value.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim();
    return cleaned.length > MAX_METADATA_STRING_LENGTH
      ? `${cleaned.slice(0, MAX_METADATA_STRING_LENGTH)}...`
      : cleaned;
  }
  if (value instanceof Date) {
    return value.toISOString();
  }
  if (Array.isArray(value)) {
    return value.slice(0, 20).map((item) => sanitizeMetadataValue(item, depth + 1));
  }
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
      if (SENSITIVE_KEY_PATTERN.test(key)) {
        out[key] = '[redacted]';
        continue;
      }
      if (key.startsWith('$') || key.includes('.') || key === '__proto__') {
        continue;
      }
      out[key] = sanitizeMetadataValue(entry, depth + 1);
    }
    return out;
  }
  return undefined;
}

export function sanitizeAuditMetadata(
  metadata?: Record<string, unknown>
): Record<string, unknown> | undefined {
  if (!metadata || typeof metadata !== 'object' || Array.isArray(metadata)) {
    return undefined;
  }
  const sanitized = sanitizeMetadataValue(metadata, 0);
  if (!sanitized || typeof sanitized !== 'object' || Array.isArray(sanitized)) {
    return undefined;
  }
  const entries = Object.entries(sanitized as Record<string, unknown>);
  return entries.length > 0 ? Object.fromEntries(entries) : undefined;
}

export function toAdminAuditLogDto(entry: IAdminAuditLog): AdminAuditLogDto {
  const safeMeta = sanitizeAuditMetadata(entry.metadata);
  return {
    id: entry.id,
    adminId: entry.adminId,
    action: entry.action,
    target: entry.target,
    ...(safeMeta ? { metadata: safeMeta } : {}),
    timestamp:
      entry.timestamp instanceof Date ? entry.timestamp.toISOString() : String(entry.timestamp),
  };
}

export interface CreateAuditLogInput {
  adminId: string;
  action: AdminAuditAction | string;
  target: string;
  metadata?: Record<string, unknown>;
  timestamp?: Date;
}

export interface ListAuditLogsFilter {
  limit?: number;
  action?: string;
}

export interface AdminAuditRepository {
  create(entry: CreateAuditLogInput): Promise<IAdminAuditLog>;
  list(filter: ListAuditLogsFilter): Promise<IAdminAuditLog[]>;
  countAll(): Promise<number>;
}

function mapDoc(doc: {
  _id: unknown;
  adminId: string;
  action: string;
  target: string;
  metadata?: Record<string, unknown>;
  timestamp: Date;
}): IAdminAuditLog {
  return {
    id: String(doc._id),
    adminId: doc.adminId,
    action: doc.action,
    target: doc.target,
    metadata:
      doc.metadata && typeof doc.metadata === 'object'
        ? (doc.metadata as Record<string, unknown>)
        : undefined,
    timestamp: doc.timestamp,
  };
}

export class MongoAdminAuditRepository implements AdminAuditRepository {
  private ensureConnected(): void {
    if (!isDatabaseConnected()) {
      throw new AppError(
        'Database connection is not configured. Set MONGODB_URI on the server.',
        503,
        'DATABASE_UNAVAILABLE'
      );
    }
  }

  async create(entry: CreateAuditLogInput): Promise<IAdminAuditLog> {
    this.ensureConnected();
    const created = await AdminAuditLog.create({
      adminId: entry.adminId,
      action: entry.action,
      target: entry.target,
      metadata: entry.metadata,
      timestamp: entry.timestamp ?? new Date(),
    });
    return mapDoc(created);
  }

  async list(filter: ListAuditLogsFilter): Promise<IAdminAuditLog[]> {
    this.ensureConnected();
    const safeLimit = Math.min(100, Math.max(1, filter.limit ?? 30));
    const query: Record<string, unknown> = {};
    if (filter.action && /^[a-z0-9_-]{1,80}$/i.test(filter.action)) {
      query.action = filter.action;
    }

    const docs = await AdminAuditLog.find(query)
      .sort({ timestamp: -1 })
      .limit(safeLimit)
      .lean()
      .exec();

    return docs.map((doc) => mapDoc(doc));
  }

  async countAll(): Promise<number> {
    this.ensureConnected();
    return AdminAuditLog.countDocuments().exec();
  }
}

export class AdminAuditService {
  constructor(private readonly repository: AdminAuditRepository) {}

  /**
   * Persists an audit entry with sensitive keys automatically redacted.
   * Failures are swallowed gracefully so audit storage issues never break auth/gameplay,
   * while remaining observable in non-production logs.
   */
  async record(entry: CreateAuditLogInput): Promise<AdminAuditLogDto | null> {
    const safeEntry: CreateAuditLogInput = {
      adminId: String(entry.adminId).trim().slice(0, 120) || 'unknown',
      action: String(entry.action).trim().slice(0, 80) || 'admin_action',
      target: String(entry.target).trim().slice(0, 120) || 'system',
      metadata: sanitizeAuditMetadata(entry.metadata),
      timestamp: entry.timestamp ?? new Date(),
    };

    try {
      const saved = await this.repository.create(safeEntry);
      return toAdminAuditLogDto(saved);
    } catch (error) {
      if (!env.isProduction) {
        console.warn(
          '[audit] Failed to persist audit event:',
          error instanceof Error ? error.message : 'unknown error'
        );
      }
      return null;
    }
  }

  async listLogs(filter: ListAuditLogsFilter = {}): Promise<AdminAuditLogDto[]> {
    const logs = await this.repository.list(filter);
    return logs.map(toAdminAuditLogDto);
  }

  async countLogs(): Promise<number> {
    return this.repository.countAll();
  }
}

export const adminAuditRepository = new MongoAdminAuditRepository();
export const adminAuditService = new AdminAuditService(adminAuditRepository);
