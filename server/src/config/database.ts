import { setTimeout as delay } from 'node:timers/promises';
import mongoose from 'mongoose';
import { env } from './env';

let listenersRegistered = false;
const reconnectHandlers = new Set<() => void>();

export function onDatabaseReconnect(handler: () => void): () => void {
  reconnectHandlers.add(handler);
  return () => {
    reconnectHandlers.delete(handler);
  };
}

function sanitizeDbErrorMessage(message: string): string {
  return message
    .replace(/mongodb(?:\+srv)?:\/\/[^\s'"]+/gi, 'mongodb://[redacted]')
    .replace(/:[^@\s/]+@/g, ':[redacted]@');
}

function registerConnectionListeners(): void {
  if (listenersRegistered) return;
  listenersRegistered = true;

  mongoose.connection.on('disconnected', () => {
    console.warn('[database] MongoDB connection lost. Waiting for driver reconnect...');
  });

  mongoose.connection.on('reconnected', () => {
    console.log('[database] MongoDB connection restored.');
    for (const handler of reconnectHandlers) {
      try {
        handler();
      } catch {
        // Ignore handler failures during reconnect notifications
      }
    }
  });

  mongoose.connection.on('error', (error: Error) => {
    // Never log raw connection strings or credentials
    console.error(
      `[database] MongoDB error: ${error.name}: ${sanitizeDbErrorMessage(error.message)}`
    );
  });
}

export async function connectDatabase(retries = 2, retryDelayMs = 2000): Promise<boolean> {
  if (!env.mongoUri) {
    console.warn(
      '[database] MONGODB_URI is not set. Server will run without an active MongoDB connection.'
    );
    return false;
  }

  registerConnectionListeners();
  mongoose.set('strictQuery', true);

  for (let attempt = 1; attempt <= retries + 1; attempt += 1) {
    try {
      await mongoose.connect(env.mongoUri, {
        serverSelectionTimeoutMS: 5000,
        socketTimeoutMS: 45_000,
        heartbeatFrequencyMS: 10_000,
        maxPoolSize: 20,
      });
      console.log('[database] Connected to MongoDB successfully');
      return true;
    } catch (error) {
      const errName = error instanceof Error ? error.name : 'Error';
      const rawMessage = error instanceof Error ? error.message : 'Unknown connection error';
      console.error(
        `[database] Connection attempt ${attempt}/${retries + 1} failed (${errName}): ${sanitizeDbErrorMessage(rawMessage)}`
      );
      if (attempt <= retries) {
        await delay(retryDelayMs);
      }
    }
  }

  return false;
}

export async function disconnectDatabase(): Promise<void> {
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
    console.log('[database] Disconnected from MongoDB');
  }
}

export function isDatabaseConnected(): boolean {
  return mongoose.connection.readyState === 1;
}
