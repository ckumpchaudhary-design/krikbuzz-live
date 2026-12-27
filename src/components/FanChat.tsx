import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertCircle,
  Clock,
  Loader2,
  RefreshCw,
  Send,
  ShieldAlert,
  WifiOff,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { WsConnectionStatus } from '../hooks/useMatchWebSocket';
import {
  ChatApiError,
  ChatMessageDto,
  fetchMatchChat,
  sendMatchChatMessage,
} from '../services/chatApi';

const MAX_MESSAGE_LENGTH = 500;
const NEAR_BOTTOM_THRESHOLD_PX = 96;

interface FanChatProps {
  matchId: string | null;
  backendConnected: boolean;
  wsStatus: WsConnectionStatus;
  liveMessages: ChatMessageDto[];
  onMessageAccepted?: (message: ChatMessageDto) => void;
  roomLabel?: string;
}

type FeedbackState =
  | { kind: 'validation' | 'error'; text: string }
  | { kind: 'moderation'; text: string }
  | { kind: 'rate_limit'; text: string };

function formatTimestamp(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return '';
  }
  return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function mergeAndSortMessages(
  history: ChatMessageDto[],
  live: ChatMessageDto[]
): ChatMessageDto[] {
  const byId = new Map<string, ChatMessageDto>();
  for (const msg of history) {
    byId.set(msg.id, msg);
  }
  for (const msg of live) {
    byId.set(msg.id, msg);
  }
  return Array.from(byId.values()).sort((a, b) => {
    const timeDiff = new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
    if (timeDiff !== 0) return timeDiff;
    return a.id.localeCompare(b.id);
  });
}

export function FanChat({
  matchId,
  backendConnected,
  wsStatus,
  liveMessages,
  onMessageAccepted,
  roomLabel = 'Match Lounge',
}: FanChatProps) {
  const { user, isAuthenticated, isAdmin } = useAuth();

  const [historyMessages, setHistoryMessages] = useState<ChatMessageDto[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [historyError, setHistoryError] = useState<string | null>(null);

  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [feedback, setFeedback] = useState<FeedbackState | null>(null);

  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const shouldStickToBottomRef = useRef(true);
  const prevWsStatusRef = useRef<WsConnectionStatus>(wsStatus);
  const prevMessageCountRef = useRef(0);

  const messages = useMemo(
    () => mergeAndSortMessages(historyMessages, liveMessages),
    [historyMessages, liveMessages]
  );

  const scrollToBottom = useCallback((behavior: ScrollBehavior = 'smooth') => {
    const el = scrollContainerRef.current;
    if (!el) return;
    el.scrollTo({ top: el.scrollHeight, behavior });
  }, []);

  const loadHistory = useCallback(
    async (targetMatchId: string, opts?: { silent?: boolean }) => {
      if (!opts?.silent) {
        setLoading(true);
      }
      setHistoryError(null);
      try {
        const page = await fetchMatchChat(targetMatchId, { limit: 50 });
        setHistoryMessages((prev) =>
          opts?.silent ? mergeAndSortMessages(prev, page.messages) : page.messages
        );
        setHasMore(page.hasMore);
        setNextCursor(page.nextCursor);
        if (!opts?.silent) {
          shouldStickToBottomRef.current = true;
        }
      } catch (err) {
        if (!opts?.silent) {
          setHistoryError(
            err instanceof Error ? err.message : 'Unable to load chat history.'
          );
        }
      } finally {
        if (!opts?.silent) {
          setLoading(false);
        }
      }
    },
    []
  );

  // Reset and load latest history whenever the active match changes
  useEffect(() => {
    setHistoryMessages([]);
    setHasMore(false);
    setNextCursor(null);
    setHistoryError(null);
    setFeedback(null);
    prevMessageCountRef.current = 0;
    shouldStickToBottomRef.current = true;

    if (!backendConnected || !matchId) {
      setLoading(false);
      return;
    }

    void loadHistory(matchId);
  }, [backendConnected, matchId, loadHistory]);

  // Recover missed chat history whenever WebSocket reconnects
  useEffect(() => {
    const previous = prevWsStatusRef.current;
    prevWsStatusRef.current = wsStatus;
    if (
      backendConnected &&
      matchId &&
      wsStatus === 'connected' &&
      (previous === 'reconnecting' || previous === 'disconnected')
    ) {
      void loadHistory(matchId, { silent: true });
    }
  }, [backendConnected, matchId, wsStatus, loadHistory]);

  // Auto-scroll when new messages arrive if user is near the bottom
  useEffect(() => {
    if (messages.length > prevMessageCountRef.current && shouldStickToBottomRef.current) {
      const behavior: ScrollBehavior = prevMessageCountRef.current === 0 ? 'auto' : 'smooth';
      scrollToBottom(behavior);
    }
    prevMessageCountRef.current = messages.length;
  }, [messages.length, scrollToBottom]);

  const handleScroll = () => {
    const el = scrollContainerRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    shouldStickToBottomRef.current = distanceFromBottom <= NEAR_BOTTOM_THRESHOLD_PX;
  };

  const handleLoadOlder = async () => {
    if (!backendConnected || !matchId || !nextCursor || loadingOlder) return;
    const el = scrollContainerRef.current;
    const prevScrollHeight = el?.scrollHeight ?? 0;
    setLoadingOlder(true);
    try {
      const page = await fetchMatchChat(matchId, { limit: 50, before: nextCursor });
      shouldStickToBottomRef.current = false;
      setHistoryMessages((prev) => mergeAndSortMessages(page.messages, prev));
      setHasMore(page.hasMore);
      setNextCursor(page.nextCursor);
      if (el) {
        requestAnimationFrame(() => {
          el.scrollTop = el.scrollHeight - prevScrollHeight;
        });
      }
    } catch (err) {
      setFeedback({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Unable to load older messages.',
      });
    } finally {
      setLoadingOlder(false);
    }
  };

  const handleSend = async (event: FormEvent) => {
    event.preventDefault();
    if (!backendConnected || !matchId || !isAuthenticated || isAdmin || sending) {
      return;
    }

    const cleaned = draft.trim();
    if (!cleaned) {
      setFeedback({ kind: 'validation', text: 'Enter a message before sending.' });
      return;
    }
    if (cleaned.length > MAX_MESSAGE_LENGTH) {
      setFeedback({
        kind: 'validation',
        text: `Message must be ${MAX_MESSAGE_LENGTH} characters or fewer.`,
      });
      return;
    }

    setSending(true);
    setFeedback(null);
    shouldStickToBottomRef.current = true;

    try {
      const created = await sendMatchChatMessage(matchId, cleaned);
      setHistoryMessages((prev) => mergeAndSortMessages(prev, [created]));
      onMessageAccepted?.(created);
      setDraft('');
      scrollToBottom('smooth');
    } catch (err) {
      if (err instanceof ChatApiError) {
        if (err.status === 422 || err.code === 'MESSAGE_MODERATED') {
          setFeedback({
            kind: 'moderation',
            text: err.message || 'Message blocked by AI moderation.',
          });
        } else if (err.status === 429 || err.code === 'CHAT_RATE_LIMITED') {
          setFeedback({
            kind: 'rate_limit',
            text:
              err.message ||
              'You are sending messages too fast. Please wait a few seconds.',
          });
        } else {
          setFeedback({ kind: 'error', text: err.message });
        }
      } else {
        setFeedback({
          kind: 'error',
          text: err instanceof Error ? err.message : 'Unable to send message.',
        });
      }
    } finally {
      setSending(false);
    }
  };

  const canCompose = backendConnected && Boolean(matchId) && isAuthenticated && !isAdmin;
  const charsRemaining = MAX_MESSAGE_LENGTH - draft.length;

  return (
    <section
      className="rounded-2xl bg-[#0D1524] border border-[#1E2C45] flex flex-col h-[500px]"
      aria-label="Fan Chat"
    >
      {/* Header */}
      <div className="px-5 py-4 border-b border-[#1E2C45] flex items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-base font-semibold text-white">Fan Chat</h2>
          <p className="text-xs text-slate-400 truncate">
            {roomLabel} · AI moderated
          </p>
        </div>
        <span
          className={`text-xs font-medium shrink-0 ${
            !backendConnected
              ? 'text-slate-400'
              : wsStatus === 'connected'
                ? 'text-[#22C55E]'
                : wsStatus === 'reconnecting'
                  ? 'text-amber-300'
                  : 'text-slate-400'
          }`}
        >
          {!backendConnected
            ? 'Offline'
            : wsStatus === 'connected'
              ? 'Live'
              : wsStatus === 'reconnecting'
                ? 'Syncing'
                : 'Paused'}
        </span>
      </div>

      {/* Message list */}
      <div
        ref={scrollContainerRef}
        onScroll={handleScroll}
        className="flex-1 overflow-y-auto px-4 py-4 space-y-3"
        aria-live="polite"
        aria-label="Chat message history"
      >
        {!backendConnected || !matchId ? (
          <div className="h-full flex flex-col items-center justify-center text-center px-4 gap-2">
            <WifiOff className="w-6 h-6 text-slate-500" aria-hidden="true" />
            <p className="text-sm font-medium text-slate-200">
              Live chat requires the connected backend & MongoDB
            </p>
            <p className="text-xs text-slate-400 max-w-xs">
              No sample messages are displayed. Start the Express server with MONGODB_URI and GEMINI_API_KEY configured to join the match lounge.
            </p>
          </div>
        ) : loading ? (
          <div className="h-full flex flex-col items-center justify-center gap-2 text-slate-400">
            <Loader2 className="w-5 h-5 animate-spin text-[#22C55E]" aria-hidden="true" />
            <span className="text-xs">Loading chat messages…</span>
          </div>
        ) : historyError ? (
          <div className="h-full flex flex-col items-center justify-center text-center px-4 gap-3">
            <AlertCircle className="w-6 h-6 text-red-400" aria-hidden="true" />
            <p className="text-xs text-red-300">{historyError}</p>
            <button
              type="button"
              onClick={() => void loadHistory(matchId)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#283955] text-xs font-medium text-slate-200 hover:border-[#22C55E] hover:text-white transition-colors cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
              Retry
            </button>
          </div>
        ) : (
          <>
            {hasMore && (
              <div className="flex justify-center pb-1">
                <button
                  type="button"
                  disabled={loadingOlder}
                  onClick={() => void handleLoadOlder()}
                  className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg border border-[#1E2C45] text-[11px] font-medium text-slate-300 hover:border-[#38BDF8]/60 hover:text-white disabled:opacity-50 transition-colors cursor-pointer"
                >
                  {loadingOlder && (
                    <Loader2 className="w-3 h-3 animate-spin" aria-hidden="true" />
                  )}
                  Load older messages
                </button>
              </div>
            )}

            {messages.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center text-center px-4 gap-1.5">
                <p className="text-sm font-medium text-slate-200">No messages yet</p>
                <p className="text-xs text-slate-400">
                  Be the first fan to react to the live action.
                </p>
              </div>
            ) : (
              messages.map((msg) => {
                const isSelf = Boolean(user && msg.username === user.name);
                return (
                  <div
                    key={msg.id}
                    className={`flex flex-col ${isSelf ? 'items-end' : 'items-start'}`}
                  >
                    <div className="flex items-center gap-2 text-[11px] text-slate-400 mb-1 px-1">
                      <span
                        className={
                          isSelf
                            ? 'text-[#22C55E] font-medium'
                            : 'text-slate-300 font-medium'
                        }
                      >
                        {msg.username}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{formatTimestamp(msg.createdAt)}</span>
                    </div>
                    <div
                      className={`max-w-[85%] rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed break-words whitespace-pre-wrap ${
                        isSelf
                          ? 'bg-[#22C55E]/15 border border-[#22C55E]/35 text-slate-100 rounded-br-md'
                          : 'bg-[#121D31] border border-[#1E2C45] text-slate-200 rounded-bl-md'
                      }`}
                    >
                      {msg.text}
                    </div>
                  </div>
                );
              })
            )}
          </>
        )}
      </div>

      {/* Input / Auth Gate area */}
      <form onSubmit={(e) => void handleSend(e)} className="p-3 border-t border-[#1E2C45] space-y-2">
        {feedback && (
          <div
            role="alert"
            className={`flex items-start gap-2 rounded-lg px-2.5 py-2 text-xs border ${
              feedback.kind === 'moderation'
                ? 'bg-amber-500/10 border-amber-500/35 text-amber-200'
                : feedback.kind === 'rate_limit'
                  ? 'bg-[#38BDF8]/10 border-[#38BDF8]/35 text-[#7DD3FC]'
                  : 'bg-red-500/10 border-red-500/35 text-red-300'
            }`}
          >
            {feedback.kind === 'moderation' ? (
              <ShieldAlert className="w-3.5 h-3.5 shrink-0 mt-0.5" aria-hidden="true" />
            ) : feedback.kind === 'rate_limit' ? (
              <Clock className="w-3.5 h-3.5 shrink-0 mt-0.5" aria-hidden="true" />
            ) : (
              <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" aria-hidden="true" />
            )}
            <span className="leading-snug">{feedback.text}</span>
          </div>
        )}

        {backendConnected && !isAuthenticated && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[#060B14] border border-[#1E2C45] px-3 py-2 text-xs text-slate-300">
            <span>Sign in as a fan to post messages.</span>
            <div className="flex items-center gap-2">
              <Link
                to="/login"
                className="text-[#38BDF8] font-medium hover:underline"
              >
                Login
              </Link>
              <span className="text-slate-600" aria-hidden="true">·</span>
              <Link
                to="/signup"
                className="text-[#22C55E] font-semibold hover:underline"
              >
                Sign Up
              </Link>
            </div>
          </div>
        )}

        {backendConnected && isAuthenticated && isAdmin && (
          <p className="rounded-xl bg-amber-500/10 border border-amber-500/30 px-3 py-2 text-xs text-amber-200">
            Admin accounts can view Fan Chat. Only fan accounts can post messages.
          </p>
        )}

        <div className="flex items-center gap-2">
          <label htmlFor="fan-chat-input" className="sr-only">
            Write a fan chat message (maximum 500 characters)
          </label>
          <input
            id="fan-chat-input"
            type="text"
            value={draft}
            disabled={!canCompose || sending}
            maxLength={MAX_MESSAGE_LENGTH}
            onChange={(e) => {
              setDraft(e.target.value);
              if (feedback) setFeedback(null);
            }}
            placeholder={
              !backendConnected
                ? 'Connect backend to chat...'
                : !isAuthenticated
                  ? 'Sign in to join the conversation...'
                  : isAdmin
                    ? 'Fan accounts only...'
                    : 'Share your take on the match...'
            }
            className="flex-1 min-w-0 rounded-xl bg-[#060B14] border border-[#1E2C45] px-3.5 py-2.5 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-[#22C55E] focus:ring-1 focus:ring-[#22C55E] disabled:opacity-60 disabled:cursor-not-allowed"
          />
          <button
            type="submit"
            disabled={!canCompose || sending || !draft.trim()}
            className="h-10 px-4 rounded-xl bg-[#22C55E] text-[#052E16] text-sm font-semibold hover:bg-[#16A34A] hover:text-white transition-colors inline-flex items-center gap-1.5 shrink-0 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
            aria-label="Send chat message"
          >
            {sending ? (
              <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
            ) : (
              <Send className="w-4 h-4" aria-hidden="true" />
            )}
            <span className="hidden sm:inline">{sending ? 'Checking' : 'Send'}</span>
          </button>
        </div>

        {canCompose && draft.length >= 400 && (
          <div className="flex justify-end px-1">
            <span
              className={`text-[11px] font-mono-num ${
                charsRemaining <= 20 ? 'text-amber-300' : 'text-slate-400'
              }`}
            >
              {charsRemaining} left
            </span>
          </div>
        )}
      </form>
    </section>
  );
}
