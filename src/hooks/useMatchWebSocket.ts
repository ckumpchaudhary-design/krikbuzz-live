import { useEffect, useRef, useState } from 'react';
import { InningsSummaryDto } from '../services/aiApi';
import { resolveWebSocketUrl } from '../services/apiConfig';
import { ChatMessageDto } from '../services/chatApi';
import { BackendBallDto, BackendMatchDto } from '../services/matchService';
import { LiveLeaderboardEntryDto } from '../services/predictionApi';

export type WsConnectionStatus = 'connected' | 'reconnecting' | 'disconnected';

interface WsBallPayload extends BackendBallDto {
  type: 'ball';
  match?: BackendMatchDto;
}

interface WsMatchPayload {
  type: 'match';
  matchId: string;
  resetSequence?: boolean;
  match: BackendMatchDto;
}

interface WsConnectedPayload {
  type: 'connected';
  matchId: string;
  since: number;
  lastSeq: number;
  replayedCount: number;
  match: BackendMatchDto | null;
}

export interface WsLeaderboardPayload {
  type: 'leaderboard';
  matchId: string;
  innings: number;
  over: number;
  actualRuns: number;
  actualBucket: string;
  scoredCount: number;
  leaderboard: LiveLeaderboardEntryDto[];
  updatedAt: string;
}

export interface WsPredictionsLockedPayload {
  type: 'predictions_locked';
  matchId: string;
  innings: number;
  over: number;
  lockedCount: number;
}

export interface WsChatMessagePayload {
  type: 'chat_message';
  message: ChatMessageDto;
}

export interface WsCommentaryPayload {
  type: 'commentary';
  matchId: string;
  seq: number;
  innings: number;
  over: number;
  ball: number;
  commentary: string;
  source: 'ai' | 'fallback';
  generatedAt: string;
}

export interface WsInningsSummaryPayload extends InningsSummaryDto {
  type: 'innings_summary';
}

interface UseMatchWebSocketOptions {
  matchId: string | null;
  enabled: boolean;
  onBall?: (ball: BackendBallDto, matchSnapshot?: BackendMatchDto) => void;
  onMatchUpdate?: (match: BackendMatchDto, resetSequence?: boolean) => void;
  onLeaderboard?: (payload: WsLeaderboardPayload) => void;
  onPredictionsLocked?: (payload: WsPredictionsLockedPayload) => void;
  onChatMessage?: (message: ChatMessageDto) => void;
  onCommentary?: (payload: WsCommentaryPayload) => void;
  onInningsSummary?: (payload: WsInningsSummaryPayload) => void;
}

export interface UseMatchWebSocketResult {
  status: WsConnectionStatus;
  lastSeq: number;
  resetSequence: (nextSeq?: number) => void;
}

const MIN_RECONNECT_DELAY_MS = 1000;
const MAX_RECONNECT_DELAY_MS = 10_000;
const CLIENT_PING_INTERVAL_MS = 25_000;

/**
 * Connects to `/ws?matchId=<id>&since=<seq>` with automatic exponential backoff
 * reconnection, monotonic sequence tracking, duplicate filtering, and clean teardown.
 */
export function useMatchWebSocket({
  matchId,
  enabled,
  onBall,
  onMatchUpdate,
  onLeaderboard,
  onPredictionsLocked,
  onChatMessage,
  onCommentary,
  onInningsSummary,
}: UseMatchWebSocketOptions): UseMatchWebSocketResult {
  const [status, setStatus] = useState<WsConnectionStatus>('disconnected');
  const [lastSeq, setLastSeq] = useState<number>(0);

  const lastSeqRef = useRef<number>(0);
  const activeCycleRef = useRef<number | undefined>(undefined);
  const onBallRef = useRef(onBall);
  const onMatchUpdateRef = useRef(onMatchUpdate);
  const onLeaderboardRef = useRef(onLeaderboard);
  const onPredictionsLockedRef = useRef(onPredictionsLocked);
  const onChatMessageRef = useRef(onChatMessage);
  const onCommentaryRef = useRef(onCommentary);
  const onInningsSummaryRef = useRef(onInningsSummary);

  useEffect(() => {
    onBallRef.current = onBall;
  }, [onBall]);

  useEffect(() => {
    onMatchUpdateRef.current = onMatchUpdate;
  }, [onMatchUpdate]);

  useEffect(() => {
    onLeaderboardRef.current = onLeaderboard;
  }, [onLeaderboard]);

  useEffect(() => {
    onPredictionsLockedRef.current = onPredictionsLocked;
  }, [onPredictionsLocked]);

  useEffect(() => {
    onChatMessageRef.current = onChatMessage;
  }, [onChatMessage]);

  useEffect(() => {
    onCommentaryRef.current = onCommentary;
  }, [onCommentary]);

  useEffect(() => {
    onInningsSummaryRef.current = onInningsSummary;
  }, [onInningsSummary]);

  const resetSequence = (nextSeq = 0) => {
    lastSeqRef.current = Math.max(0, nextSeq);
    setLastSeq(lastSeqRef.current);
  };

  useEffect(() => {
    if (!enabled || !matchId) {
      setStatus('disconnected');
      lastSeqRef.current = 0;
      activeCycleRef.current = undefined;
      setLastSeq(0);
      return undefined;
    }

    let disposed = false;
    let socket: WebSocket | null = null;
    let reconnectTimer: number | null = null;
    let pingTimer: number | null = null;
    let attempt = 0;

    // Fresh match subscription starts from seq 0
    lastSeqRef.current = 0;
    activeCycleRef.current = undefined;
    setLastSeq(0);

    const clearTimers = () => {
      if (reconnectTimer !== null) {
        window.clearTimeout(reconnectTimer);
        reconnectTimer = null;
      }
      if (pingTimer !== null) {
        window.clearInterval(pingTimer);
        pingTimer = null;
      }
    };

    const scheduleReconnect = () => {
      if (disposed) return;
      const delay = Math.min(
        MAX_RECONNECT_DELAY_MS,
        MIN_RECONNECT_DELAY_MS * Math.pow(1.6, attempt)
      );
      attempt += 1;
      setStatus('reconnecting');
      reconnectTimer = window.setTimeout(() => {
        connect();
      }, delay);
    };

    const connect = () => {
      if (disposed) return;
      clearTimers();

      const wsUrl = resolveWebSocketUrl(matchId, lastSeqRef.current);
      if (!wsUrl) {
        setStatus('disconnected');
        return;
      }
      setStatus('reconnecting');

      try {
        socket = new WebSocket(wsUrl);
      } catch {
        scheduleReconnect();
        return;
      }

      socket.onopen = () => {
        if (disposed) return;
        attempt = 0;
        setStatus('connected');

        pingTimer = window.setInterval(() => {
          if (socket && socket.readyState === WebSocket.OPEN) {
            socket.send(JSON.stringify({ type: 'ping' }));
          }
        }, CLIENT_PING_INTERVAL_MS);
      };

      socket.onmessage = (event) => {
        if (disposed) return;
        try {
          const payload = JSON.parse(String(event.data)) as
            | WsBallPayload
            | WsMatchPayload
            | WsConnectedPayload
            | WsLeaderboardPayload
            | WsPredictionsLockedPayload
            | WsChatMessagePayload
            | WsCommentaryPayload
            | WsInningsSummaryPayload
            | { type: 'pong' | 'error' };

          if (payload.type === 'commentary') {
            if (typeof payload.seq === 'number' && typeof payload.commentary === 'string') {
              onCommentaryRef.current?.(payload);
            }
            return;
          }

          if (payload.type === 'innings_summary') {
            if (typeof payload.innings === 'number' && typeof payload.summary === 'string') {
              onInningsSummaryRef.current?.(payload);
            }
            return;
          }

          if (payload.type === 'chat_message') {
            if (payload.message && typeof payload.message.id === 'string') {
              onChatMessageRef.current?.(payload.message);
            }
            return;
          }

          if (payload.type === 'leaderboard') {
            onLeaderboardRef.current?.(payload);
            return;
          }

          if (payload.type === 'predictions_locked') {
            onPredictionsLockedRef.current?.(payload);
            return;
          }

          if (payload.type === 'connected') {
            if (payload.match) {
              const incomingCycle = payload.match.cycleNumber;
              const cycleChanged =
                activeCycleRef.current !== undefined &&
                incomingCycle !== undefined &&
                incomingCycle !== activeCycleRef.current;

              if (cycleChanged) {
                lastSeqRef.current = 0;
                setLastSeq(0);
              }
              activeCycleRef.current = incomingCycle;
              onMatchUpdateRef.current?.(payload.match, cycleChanged);
            }
            if (payload.lastSeq > lastSeqRef.current) {
              lastSeqRef.current = payload.lastSeq;
              setLastSeq(payload.lastSeq);
            }
            return;
          }

          if (payload.type === 'match') {
            const incomingCycle = payload.match.cycleNumber;
            const cycleChanged =
              Boolean(payload.resetSequence) ||
              (activeCycleRef.current !== undefined &&
                incomingCycle !== undefined &&
                incomingCycle !== activeCycleRef.current);

            if (cycleChanged) {
              lastSeqRef.current = 0;
              setLastSeq(0);
            }
            activeCycleRef.current = incomingCycle;
            onMatchUpdateRef.current?.(payload.match, cycleChanged);
            return;
          }

          if (payload.type === 'ball') {
            const incomingCycle = payload.match?.cycleNumber;
            if (
              activeCycleRef.current !== undefined &&
              incomingCycle !== undefined &&
              incomingCycle !== activeCycleRef.current
            ) {
              activeCycleRef.current = incomingCycle;
              lastSeqRef.current = 0;
              setLastSeq(0);
              if (payload.match) {
                onMatchUpdateRef.current?.(payload.match, true);
              }
            }

            // Strictly ignore duplicate or out-of-order deliveries
            if (payload.seq <= lastSeqRef.current) {
              return;
            }

            lastSeqRef.current = payload.seq;
            setLastSeq(payload.seq);
            onBallRef.current?.(payload, payload.match);
          }
        } catch {
          // Ignore malformed JSON frames
        }
      };

      socket.onerror = () => {
        // onclose will trigger reconnection cleanly
      };

      socket.onclose = () => {
        clearTimers();
        if (disposed) {
          setStatus('disconnected');
          return;
        }
        scheduleReconnect();
      };
    };

    connect();

    return () => {
      disposed = true;
      clearTimers();
      if (socket) {
        socket.onopen = null;
        socket.onmessage = null;
        socket.onerror = null;
        socket.onclose = null;
        if (socket.readyState === WebSocket.OPEN || socket.readyState === WebSocket.CONNECTING) {
          socket.close(1000, 'Leaving match centre');
        }
      }
      setStatus('disconnected');
    };
  }, [matchId, enabled]);

  return { status, lastSeq, resetSequence };
}
