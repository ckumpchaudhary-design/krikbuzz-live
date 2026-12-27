import http from 'http';
import { createApp } from './app';
import {
  connectDatabase,
  disconnectDatabase,
  isDatabaseConnected,
  onDatabaseReconnect,
} from './config/database';
import { env } from './config/env';
import { aiCommentaryService } from './services/aiCommentaryService';
import { ballSimulator } from './services/ballSimulator';
import { chatService } from './services/chatService';
import { matchRepository } from './services/matchRepository';
import { predictionService } from './services/predictionService';
import { RedisEventBridge } from './services/redisBridge';
import { MatchWebSocketHub } from './services/wsHub';

const SHUTDOWN_TIMEOUT_MS = 10_000;

async function bootstrap(): Promise<void> {
  await connectDatabase();

  ballSimulator.setPredictionService(predictionService);
  ballSimulator.setAiCommentaryService(aiCommentaryService);

  const redisBridge = new RedisEventBridge(env.redisUrl, env.redisChannel);
  if (env.redisUrl) {
    await redisBridge.connect();
  }

  const ensureSimulatorStarted = async (): Promise<void> => {
    if (!isDatabaseConnected() || ballSimulator.isRunning()) return;
    try {
      await ballSimulator.start();
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      console.error(`[simulator] Failed to auto-start demo simulator: ${message}`);
    }
  };

  if (isDatabaseConnected()) {
    await ensureSimulatorStarted();
  } else {
    console.warn(
      '[simulator] MongoDB is not connected; automatic demo ball simulator is paused until database connectivity is configured.'
    );
  }

  // Safely start the single simulator loop if MongoDB reconnects later
  onDatabaseReconnect(() => {
    void ensureSimulatorStarted();
  });

  const app = createApp();
  const server = http.createServer(app);

  const wsHub = new MatchWebSocketHub({
    server,
    matchRepository,
    simulator: ballSimulator,
    chatService,
    aiCommentaryService,
    bridge: redisBridge,
    allowedOrigins: [...env.corsOrigins],
    path: env.wsPath,
    maxConnections: env.wsMaxConnections,
    maxConnectionsPerIp: env.wsMaxConnectionsPerIp,
    heartbeatMs: env.wsHeartbeatMs,
  });

  server.listen(env.port, '0.0.0.0', () => {
    console.log(
      `[server] Krikbuzz Live API listening on port ${env.port} (${env.nodeEnv})`
    );
    console.log(`[ws] WebSocket stream mounted at ${env.wsPath}?matchId=demo&since=0`);
  });

  let shuttingDown = false;
  const shutdown = async (signal: string, exitCode = 0): Promise<void> => {
    if (shuttingDown) return;
    shuttingDown = true;

    console.log(`[server] Received ${signal}. Shutting down gracefully...`);
    const forceTimer = setTimeout(() => {
      console.error('[server] Graceful shutdown timed out; exiting.');
      process.exit(1);
    }, SHUTDOWN_TIMEOUT_MS);
    forceTimer.unref?.();

    ballSimulator.stop();
    try {
      await wsHub.close();
      await redisBridge.close();
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      console.error(`[server] Cleanup error during shutdown: ${message}`);
    }

    server.close(async () => {
      try {
        await disconnectDatabase();
      } finally {
        clearTimeout(forceTimer);
        process.exit(exitCode);
      }
    });
  };

  process.on('SIGINT', () => {
    void shutdown('SIGINT', 0);
  });
  process.on('SIGTERM', () => {
    void shutdown('SIGTERM', 0);
  });
  process.on('unhandledRejection', (reason: unknown) => {
    const message = reason instanceof Error ? reason.message : String(reason);
    console.error(`[process] Unhandled promise rejection: ${message}`);
  });
  process.on('uncaughtException', (error: Error) => {
    console.error(`[process] Uncaught exception: ${error.name}: ${error.message}`);
    void shutdown('uncaughtException', 1);
  });
}

void bootstrap();
