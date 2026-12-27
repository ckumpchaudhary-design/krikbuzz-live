import { FormEvent, useEffect, useRef, useState } from 'react';
import { AlertCircle, Loader2, MessageSquareText, Send, Sparkles, X } from 'lucide-react';
import { askMatchBackend } from '../services/aiApi';
import { CricketMatch, MatchAssistantMessage } from '../types/cricket';

interface AskTheMatchWidgetProps {
  match: CricketMatch;
}

const MATCH_QUESTION_SUGGESTIONS = [
  'Who is the top scorer?',
  'What is the current score?',
  'What is the current run rate?',
  'How many wickets have fallen?',
  'What happened in the last over?',
] as const;

function buildWelcomeMessage(match: CricketMatch): MatchAssistantMessage {
  const isBackend = match.dataSource === 'backend';
  return {
    id: `welcome-${match.id}`,
    role: 'assistant',
    text: isBackend
      ? `Ask anything about ${match.teams[0].shortName} vs ${match.teams[1].shortName}. Answers are generated strictly from verified MongoDB match data.`
      : `Ask the Match answers questions from verified match data once the backend, MongoDB, and Gemini AI are connected.`,
    timestamp: isBackend ? 'Live AI' : 'Offline',
    sourceNote: isBackend ? 'Verified match data · Gemini AI' : 'No fabricated AI answers shown',
  };
}

export function AskTheMatchWidget({ match }: AskTheMatchWidgetProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [input, setInput] = useState('');
  const [isThinking, setIsThinking] = useState(false);
  const endRef = useRef<HTMLDivElement | null>(null);
  const [messages, setMessages] = useState<MatchAssistantMessage[]>([buildWelcomeMessage(match)]);

  const isBackendConnected = match.dataSource === 'backend';

  useEffect(() => {
    setMessages([buildWelcomeMessage(match)]);
    setInput('');
    setIsThinking(false);
    // Reset thread only when switching matches or connection mode
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [match.id, match.dataSource]);

  useEffect(() => {
    if (isOpen) {
      endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
    }
  }, [messages, isThinking, isOpen]);

  const submitQuestion = async (rawQuestion: string) => {
    const question = rawQuestion.trim();
    if (!question || isThinking) return;

    const userMessage: MatchAssistantMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      text: question,
      timestamp: 'Now',
    };
    setMessages((prev) => [...prev, userMessage]);
    setInput('');

    if (!isBackendConnected) {
      setMessages((prev) => [
        ...prev,
        {
          id: `e-${Date.now() + 1}`,
          role: 'assistant',
          text: 'Ask the Match AI is currently unavailable because the backend server or MongoDB database is not connected.',
          timestamp: 'Offline',
          sourceNote: 'Connect backend with MONGODB_URI and GEMINI_API_KEY',
          isError: true,
        },
      ]);
      return;
    }

    setIsThinking(true);
    try {
      const response = await askMatchBackend(match.id, question);
      setMessages((prev) => [
        ...prev,
        {
          id: `a-${Date.now() + 1}`,
          role: 'assistant',
          text: response.answer,
          timestamp: new Date(response.generatedAt).toLocaleTimeString([], {
            hour: '2-digit',
            minute: '2-digit',
          }),
          sourceNote: `Verified match data · ${response.model}`,
        },
      ]);
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        {
          id: `e-${Date.now() + 1}`,
          role: 'assistant',
          text:
            err instanceof Error
              ? err.message
              : 'Unable to get an answer right now. Please try again shortly.',
          timestamp: 'Error',
          sourceNote: 'Request failed',
          isError: true,
        },
      ]);
    } finally {
      setIsThinking(false);
    }
  };

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    void submitQuestion(input);
  };

  return (
    <>
      {/* Floating trigger button: compact icon on mobile, full label on desktop */}
      {!isOpen && (
        <button
          type="button"
          onClick={() => setIsOpen(true)}
          className="fixed bottom-[70px] md:bottom-6 right-4 md:right-6 z-50 w-12 h-12 sm:w-auto sm:px-5 rounded-full bg-[#22C55E] text-[#052E16] font-semibold text-sm shadow-lg shadow-black/45 hover:bg-[#16A34A] hover:text-white transition-all flex items-center justify-center gap-2 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
          aria-label="Open Ask the Match assistant"
        >
          <MessageSquareText className="w-5 h-5 sm:w-4 sm:h-4 shrink-0" aria-hidden="true" />
          <span className="hidden sm:inline whitespace-nowrap">Ask the Match</span>
        </button>
      )}

      {/* Slide-up chat panel */}
      {isOpen && (
        <section
          role="dialog"
          aria-label="Ask the Match"
          className="fixed bottom-[68px] md:bottom-6 right-3 md:right-6 left-3 md:left-auto md:w-[400px] max-h-[580px] h-[76vh] z-50 rounded-2xl bg-[#0D1524] border border-[#1E2C45] shadow-2xl shadow-black/60 flex flex-col overflow-hidden"
        >
          {/* Header */}
          <div className="px-5 py-4 border-b border-[#1E2C45] flex items-center justify-between gap-3 bg-[#060B14]/70">
            <div className="min-w-0">
              <h2 className="text-base font-semibold text-white flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-[#22C55E] shrink-0" aria-hidden="true" />
                Ask the Match
              </h2>
              <p className="text-xs text-slate-400 truncate">
                {match.teams[0].shortName} vs {match.teams[1].shortName} ·{' '}
                {isBackendConnected ? 'Live Match AI' : 'Backend Unavailable'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setIsOpen(false)}
              className="w-9 h-9 rounded-lg border border-[#1E2C45] flex items-center justify-center text-slate-300 hover:bg-[#121D31] hover:text-white transition-colors shrink-0 cursor-pointer"
              aria-label="Close Ask the Match"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Suggested cricket questions */}
          <div className="px-3 py-2.5 border-b border-[#1E2C45]/70 flex items-center gap-1.5 overflow-x-auto shrink-0">
            {MATCH_QUESTION_SUGGESTIONS.map((prompt) => (
              <button
                key={prompt}
                type="button"
                disabled={isThinking}
                onClick={() => void submitQuestion(prompt)}
                className="shrink-0 whitespace-nowrap text-xs px-2.5 py-1.5 rounded-lg bg-[#121D31] border border-[#1E2C45] text-[#38BDF8] hover:border-[#38BDF8]/60 hover:text-white disabled:opacity-50 transition-colors cursor-pointer"
              >
                {prompt}
              </button>
            ))}
          </div>

          {/* Messages */}
          <div className="flex-1 overflow-y-auto px-4 py-4 space-y-3" aria-live="polite">
            {messages.map((msg) => (
              <div
                key={msg.id}
                className={`flex flex-col ${msg.role === 'user' ? 'items-end' : 'items-start'}`}
              >
                <div
                  className={`max-w-[90%] rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed ${
                    msg.role === 'user'
                      ? 'bg-[#38BDF8]/20 border border-[#38BDF8]/40 text-white rounded-br-md'
                      : msg.isError
                        ? 'bg-red-500/10 border border-red-500/35 text-red-200 rounded-bl-md flex items-start gap-2'
                        : 'bg-[#121D31] border border-[#1E2C45] text-slate-200 rounded-bl-md'
                  }`}
                >
                  {msg.isError && (
                    <AlertCircle className="w-4 h-4 text-red-300 shrink-0 mt-0.5" aria-hidden="true" />
                  )}
                  <span>{msg.text}</span>
                </div>
                {msg.sourceNote && (
                  <span className="mt-1 px-1 text-[11px] text-slate-500">
                    {msg.sourceNote}
                  </span>
                )}
              </div>
            ))}
            {isThinking && (
              <div
                role="status"
                className="inline-flex items-center gap-2 text-xs text-slate-400 px-2 py-1"
              >
                <Loader2 className="w-3.5 h-3.5 animate-spin text-[#22C55E]" aria-hidden="true" />
                Checking verified match data...
              </div>
            )}
            <div ref={endRef} />
          </div>

          {/* Input */}
          <form onSubmit={handleSubmit} className="p-3 border-t border-[#1E2C45] bg-[#060B14]/50">
            <div className="flex items-center gap-2">
              <label htmlFor="ask-match-input" className="sr-only">
                Ask a question about the match
              </label>
              <input
                id="ask-match-input"
                type="text"
                maxLength={400}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder="Ask about scorer, run rate, wickets..."
                className="flex-1 min-w-0 rounded-xl bg-[#060B14] border border-[#1E2C45] px-3.5 py-2.5 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-[#22C55E] focus:ring-1 focus:ring-[#22C55E]"
              />
              <button
                type="submit"
                disabled={!input.trim() || isThinking}
                className="w-10 h-10 rounded-xl bg-[#22C55E] text-[#052E16] hover:bg-[#16A34A] hover:text-white disabled:opacity-40 disabled:cursor-not-allowed transition-colors flex items-center justify-center shrink-0 cursor-pointer"
                aria-label="Ask match question"
              >
                {isThinking ? (
                  <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                ) : (
                  <Send className="w-4 h-4" aria-hidden="true" />
                )}
              </button>
            </div>
          </form>
        </section>
      )}
    </>
  );
}
