import React, { useEffect, useRef, useState } from 'react';
import {
  Bot,
  Headset,
  MessageCircleHeart,
  Send,
  Sparkles,
  UserCheck,
  X,
  RotateCcw,
} from 'lucide-react';
import { useApp } from '../contexts/AppContext';
import { apiFetch, getAuthToken } from '../lib/api';
import {
  getSupportChatStatusLabel,
  type SupportChatMessageRecord,
  type SupportChatSessionRecord,
} from '../lib/supportChat';

const STORAGE_KEY = 'nexora_support_session_key';

export function SupportChatWidget() {
  const { user, lang } = useApp();
  const isAr = lang === 'ar';

  const [open, setOpen] = useState(false);
  const [session, setSession] = useState<SupportChatSessionRecord | null>(null);
  const [messages, setMessages] = useState<SupportChatMessageRecord[]>([]);
  const [input, setInput] = useState('');
  const [loadingSession, setLoadingSession] = useState(false);
  const [sending, setSending] = useState(false);
  const [requestingHandoff, setRequestingHandoff] = useState(false);
  const [errorText, setErrorText] = useState<string | null>(null);
  const [unreadBadge, setUnreadBadge] = useState(0);

  const listEndRef = useRef<HTMLDivElement | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const openRef = useRef(open);
  openRef.current = open;

  const initOrResumeSession = async (forceNew = false) => {
    setLoadingSession(true);
    setErrorText(null);
    try {
      const existingKey = forceNew ? '' : localStorage.getItem(STORAGE_KEY) || '';
      const data = await apiFetch<{
        session?: SupportChatSessionRecord;
        messages?: SupportChatMessageRecord[];
      }>('/api/support-chat/session', {
        method: 'POST',
        body: JSON.stringify({ sessionKey: existingKey, lang }),
      });
      if (!data?.session?.sessionKey) {
        throw new Error(isAr ? 'تعذر بدء محادثة الدعم الذكي.' : 'Unable to initialize support chat.');
      }
      localStorage.setItem(STORAGE_KEY, data.session.sessionKey);
      setSession(data.session);
      setMessages(Array.isArray(data.messages) ? data.messages : []);
    } catch (err) {
      setErrorText(
        err instanceof Error
          ? err.message
          : isAr
            ? 'تعذر بدء محادثة الدعم الذكي.'
            : 'Unable to initialize support chat.'
      );
    } finally {
      setLoadingSession(false);
    }
  };

  // Allow any button across the site (e.g. Contact Team) to open the animated chat widget
  useEffect(() => {
    const handler = () => {
      setOpen(true);
      setUnreadBadge(0);
    };
    window.addEventListener('nexora:open-support-chat', handler);
    return () => window.removeEventListener('nexora:open-support-chat', handler);
  }, []);

  // Initialize session when widget opens, or reset if authenticated user changes
  useEffect(() => {
    const currentUserId = user?.id ?? null;
    if (session && session.userId !== null && session.userId !== currentUserId) {
      setSession(null);
      setMessages([]);
      localStorage.removeItem(STORAGE_KEY);
      if (open) {
        void initOrResumeSession(true);
      }
      return;
    }
    if (open && !session) {
      void initOrResumeSession(false);
    }
  }, [open, user?.id]);

  // Real-time WebSocket subscription for human admin entry and live replies
  useEffect(() => {
    if (!session?.sessionKey) return;

    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const token = getAuthToken() || '';
    const ws = new WebSocket(
      `${proto}//${window.location.host}/ws/support?mode=visitor&sessionKey=${encodeURIComponent(session.sessionKey)}&token=${encodeURIComponent(token)}`
    );
    wsRef.current = ws;

    ws.onmessage = (ev) => {
      try {
        const data = JSON.parse(String(ev.data)) as {
          type: string;
          message?: SupportChatMessageRecord;
          session?: SupportChatSessionRecord;
        };
        if (data.session) {
          setSession(data.session);
        }
        if (data.type === 'support:message' && data.message) {
          const incoming = data.message;
          setMessages((prev) => {
            const safePrev = Array.isArray(prev) ? prev : [];
            return safePrev.some((m) => m.id === incoming.id) ? safePrev : [...safePrev, incoming];
          });
          if (!openRef.current && (incoming.senderType === 'admin' || incoming.senderType === 'system')) {
            setUnreadBadge((n) => n + 1);
          }
        }
      } catch {
        // Ignore malformed socket frames
      }
    };

    return () => {
      ws.close();
      wsRef.current = null;
    };
  }, [session?.sessionKey, user?.id]);

  useEffect(() => {
    if (open) {
      listEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages, open, sending]);

  const sendMessage = async (textOverride?: string) => {
    const text = (textOverride ?? input).trim();
    if (!text || sending) return;
    setErrorText(null);
    setSending(true);
    if (!textOverride) setInput('');

    try {
      let activeKey = session?.sessionKey || '';
      if (!activeKey) {
        const created = await apiFetch<{
          session?: SupportChatSessionRecord;
          messages?: SupportChatMessageRecord[];
        }>('/api/support-chat/session', {
          method: 'POST',
          body: JSON.stringify({ sessionKey: localStorage.getItem(STORAGE_KEY) || '', lang }),
        });
        if (!created?.session?.sessionKey) {
          throw new Error(isAr ? 'تعذر إنشاء محادثة الدعم.' : 'Unable to start support session.');
        }
        activeKey = created.session.sessionKey;
        localStorage.setItem(STORAGE_KEY, activeKey);
        setSession(created.session);
        setMessages(Array.isArray(created.messages) ? created.messages : []);
      }

      const res = await apiFetch<{
        session?: SupportChatSessionRecord;
        messages?: SupportChatMessageRecord[];
        handoffTriggered?: boolean;
      }>('/api/support-chat/message', {
        method: 'POST',
        body: JSON.stringify({
          sessionKey: activeKey,
          message: text,
          lang,
        }),
      });
      if (res?.session) {
        setSession(res.session);
      }
      if (Array.isArray(res?.messages)) {
        setMessages(res.messages);
      }
    } catch (err) {
      setErrorText(
        err instanceof Error
          ? err.message
          : isAr
            ? 'تعذر إرسال الرسالة حالياً.'
            : 'Unable to send message right now.'
      );
    } finally {
      setSending(false);
    }
  };

  const requestHumanAgent = async () => {
    if (!session?.sessionKey || requestingHandoff) return;
    setErrorText(null);
    setRequestingHandoff(true);
    try {
      const res = await apiFetch<{
        session?: SupportChatSessionRecord;
        messages?: SupportChatMessageRecord[];
      }>('/api/support-chat/handoff', {
        method: 'POST',
        body: JSON.stringify({
          sessionKey: session.sessionKey,
          reason: isAr ? 'طلب التحدث مع موظف خدمة عملاء بشري' : 'Requested live human customer support specialist',
          lang,
        }),
      });
      if (res?.session) {
        setSession(res.session);
      }
      if (Array.isArray(res?.messages)) {
        setMessages(res.messages);
      }
    } catch (err) {
      setErrorText(
        err instanceof Error
          ? err.message
          : isAr
            ? 'تعذر إرسال طلب خدمة العملاء.'
            : 'Failed to request human support.'
      );
    } finally {
      setRequestingHandoff(false);
    }
  };

  const safeMessages = Array.isArray(messages) ? messages : [];

  const quickChips = isAr
    ? ['كيف أحجز حصة؟', 'ما طرق الدفع المتاحة؟', 'أريد التحدث مع خدمة عملاء بشرية']
    : ['How do I book a lesson?', 'What payment methods work?', 'Speak to a human agent'];

  return (
    <div className="fixed bottom-24 md:bottom-6 end-4 sm:end-6 z-50 flex flex-col items-end gap-3 pointer-events-none">
      {/* Chat Drawer */}
      {open && (
        <div
          className="animate-nexora-drawer pointer-events-auto w-[calc(100vw-2rem)] sm:w-[395px] h-[520px] max-h-[78vh] bg-white rounded-[24px] shadow-2xl border border-slate-200 flex flex-col overflow-hidden"
          data-testid="support-chat-drawer"
        >
            {/* Header */}
            <div className="bg-gradient-to-l from-[#102A4E] via-[#173D6A] to-[#2B80EB] text-white px-4 py-3.5 flex items-center justify-between gap-2 shrink-0">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-10 h-10 rounded-2xl bg-white/15 border border-white/20 flex items-center justify-center shrink-0">
                  {session?.status === 'human_active' ? (
                    <Headset className="w-5 h-5 text-emerald-300" />
                  ) : (
                    <Bot className="w-5 h-5 text-cyan-200" />
                  )}
                </div>
                <div className="min-w-0">
                  <p className="text-sm font-extrabold truncate">
                    {isAr ? 'فريق دعم نيكسورا الذكي' : 'NEXORA Smart Support'}
                  </p>
                  <div className="flex items-center gap-1.5 text-[11px] text-blue-100">
                    <span
                      className={`w-2 h-2 rounded-full shrink-0 ${
                        session?.status === 'human_active'
                          ? 'bg-emerald-400 animate-pulse'
                          : session?.status === 'waiting_human'
                            ? 'bg-amber-300 animate-pulse'
                            : 'bg-cyan-300'
                      }`}
                    />
                    <span className="truncate">
                      {session
                        ? session.status === 'human_active' && session.assignedAdminName
                          ? isAr
                            ? `متصل مع: ${session.assignedAdminName}`
                            : `Connected: ${session.assignedAdminName}`
                          : getSupportChatStatusLabel(session.status, lang)
                        : isAr
                          ? 'الرد الفوري بالذكاء الاصطناعي'
                          : 'AI Instant Assistance'}
                    </span>
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  title={isAr ? 'محادثة جديدة' : 'New Conversation'}
                  onClick={() => void initOrResumeSession(true)}
                  className="p-1.5 rounded-lg hover:bg-white/15 text-blue-100 hover:text-white transition-colors"
                >
                  <RotateCcw className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  aria-label={isAr ? 'إغلاق الدردشة' : 'Close chat'}
                  onClick={() => setOpen(false)}
                  className="p-1.5 rounded-lg hover:bg-white/15 text-white transition-colors"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Human Customer Service Quick Escalation Bar */}
            {session?.status === 'ai_active' && (
              <div className="px-3.5 py-2 bg-[#F4F8FF] border-b border-slate-200 flex items-center justify-between gap-2 shrink-0">
                <span className="text-[11px] text-slate-600">
                  {isAr ? 'تحتاج مساعدة من فريقنا مباشرة؟' : 'Need direct human assistance?'}
                </span>
                <button
                  type="button"
                  data-testid="support-chat-human-btn"
                  disabled={requestingHandoff}
                  onClick={() => void requestHumanAgent()}
                  className="px-2.5 py-1.5 rounded-xl bg-[#102A4E] hover:bg-[#173D6A] text-white text-[11px] font-bold inline-flex items-center gap-1.5 shrink-0 disabled:opacity-50 cursor-pointer"
                >
                  <Headset className="w-3.5 h-3.5" />
                  <span>{isAr ? 'طلب خدمة عملاء بشرية' : 'Human Support'}</span>
                </button>
              </div>
            )}

            {session?.status === 'waiting_human' && (
              <div className="px-3.5 py-2 bg-amber-50 border-b border-amber-200 flex items-center gap-2 text-[11px] text-amber-900 font-semibold shrink-0">
                <span className="w-2 h-2 rounded-full bg-amber-500 animate-ping shrink-0" />
                <span>
                  {isAr
                    ? 'تم إرسال إشعار لمسؤول المنصة وسيدخل إلى المحادثة خلال لحظات...'
                    : 'Administrator notified — a live human support specialist will enter shortly...'}
                </span>
              </div>
            )}

            {/* Messages Thread */}
            <div className="flex-1 overflow-y-auto p-3.5 space-y-3 bg-[#F8FAFC]">
              {loadingSession ? (
                <div className="py-12 text-center text-xs text-slate-400">
                  {isAr ? 'جارٍ تهيئة المحادثة الذكية...' : 'Initializing smart support...'}
                </div>
              ) : (
                safeMessages.map((m) => {
                  if (m.senderType === 'system') {
                    return (
                      <div key={m.id} className="flex justify-center">
                        <div className="max-w-[92%] px-3 py-2 rounded-xl bg-amber-50 border border-amber-200/80 text-[11px] text-amber-900 font-medium text-center">
                          {m.body}
                        </div>
                      </div>
                    );
                  }
                  const isUser = m.senderType === 'user';
                  const isAdmin = m.senderType === 'admin';
                  return (
                    <div key={m.id} className={`flex flex-col ${isUser ? 'items-end' : 'items-start'}`}>
                      {!isUser && (
                        <span className="text-[10px] font-bold text-slate-500 mb-1 px-1 inline-flex items-center gap-1">
                          {isAdmin ? (
                            <UserCheck className="w-3 h-3 text-[#059669]" />
                          ) : (
                            <Sparkles className="w-3 h-3 text-[#2B80EB]" />
                          )}
                          <span>{m.senderName}</span>
                        </span>
                      )}
                      <div
                        className={`max-w-[85%] px-3.5 py-2.5 rounded-2xl text-xs sm:text-[13px] leading-relaxed whitespace-pre-wrap ${
                          isUser
                            ? 'bg-[#2B80EB] text-white rounded-be-sm'
                            : isAdmin
                              ? 'bg-emerald-50 border border-emerald-200 text-[#102A4E] rounded-bs-sm'
                              : 'bg-white border border-slate-200 text-[#102A4E] shadow-2xs rounded-bs-sm'
                        }`}
                      >
                        {m.body}
                      </div>
                    </div>
                  );
                })
              )}

              {sending && (
                <div className="flex items-start">
                  <div className="px-3.5 py-2.5 rounded-2xl bg-white border border-slate-200 text-xs text-slate-500 inline-flex items-center gap-2">
                    <span className="flex gap-1">
                      <span className="w-1.5 h-1.5 rounded-full bg-[#2B80EB] animate-bounce" />
                      <span className="w-1.5 h-1.5 rounded-full bg-[#2B80EB] animate-bounce [animation-delay:120ms]" />
                      <span className="w-1.5 h-1.5 rounded-full bg-[#2B80EB] animate-bounce [animation-delay:240ms]" />
                    </span>
                    <span>{isAr ? 'جارٍ المعالجة...' : 'Typing...'}</span>
                  </div>
                </div>
              )}

              {/* Quick Suggestions on fresh session */}
              {!loadingSession && safeMessages.length <= 1 && session?.status === 'ai_active' && (
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {quickChips.map((chip) => (
                    <button
                      key={chip}
                      type="button"
                      onClick={() => void sendMessage(chip)}
                      className="px-2.5 py-1.5 rounded-xl bg-white hover:bg-blue-50 border border-blue-200 text-[11px] font-semibold text-[#173D6A] transition-colors cursor-pointer"
                    >
                      {chip}
                    </button>
                  ))}
                </div>
              )}

              <div ref={listEndRef} />
            </div>

            {errorText && (
              <div
                role="alert"
                className="px-3.5 py-2 bg-red-50 border-t border-red-200 text-[11px] text-red-700 font-semibold flex flex-wrap items-center justify-between gap-2"
              >
                <span>{errorText}</span>
                {session?.status === 'ai_active' && (
                  <button
                    type="button"
                    onClick={() => void requestHumanAgent()}
                    className="underline text-[#102A4E] font-bold"
                  >
                    {isAr ? 'تحويل لخدمة العملاء' : 'Contact Human'}
                  </button>
                )}
              </div>
            )}

            {/* Input Form */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void sendMessage();
              }}
              className="p-3 bg-white border-t border-slate-200 flex items-center gap-2 shrink-0"
            >
              <input
                type="text"
                data-testid="support-chat-input"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder={
                  session?.status === 'human_active'
                    ? isAr
                      ? 'تحدث مباشرة مع مسؤول خدمة العملاء...'
                      : 'Message human support live...'
                    : isAr
                      ? 'اسأل المساعد الذكي أو اطلب خدمة عملاء...'
                      : 'Ask AI or request human support...'
                }
                className="flex-1 px-3.5 py-2.5 rounded-xl border border-slate-200 bg-[#F8FAFC] focus:bg-white focus:outline-none focus:border-[#2B80EB] text-xs sm:text-sm"
              />
              <button
                type="submit"
                data-testid="support-chat-send"
                disabled={sending || !input.trim()}
                aria-label={isAr ? 'إرسال الرسالة' : 'Send message'}
                className="p-2.5 rounded-xl bg-[#2B80EB] hover:bg-[#1E6CD6] text-white disabled:opacity-50 transition-colors cursor-pointer shrink-0"
              >
                <Send className="w-4 h-4" />
              </button>
            </form>
          </div>
      )}

      {/* Animated Floating Launcher Button */}
      <div className="relative pointer-events-auto">
        {!open && (
          <span
            aria-hidden="true"
            className="absolute inset-0 rounded-full bg-[#2B80EB]/35 animate-ping pointer-events-none"
          />
        )}
        <button
          type="button"
          data-testid="support-chat-launcher"
          aria-label={isAr ? 'التواصل الذكي مع فريق المنصة' : 'Open NEXORA Smart Support Chat'}
          onClick={() => {
            setOpen((prev) => {
              const next = !prev;
              if (next) setUnreadBadge(0);
              return next;
            });
          }}
          className={`relative group flex items-center gap-2.5 px-4 py-3.5 rounded-full bg-gradient-to-r from-[#102A4E] via-[#1B56B5] to-[#2B80EB] text-white shadow-xl shadow-blue-900/30 border border-white/25 cursor-pointer transition-transform duration-200 hover:scale-105 active:scale-95 hover:[animation-play-state:paused] ${
            open ? '' : 'animate-nexora-float'
          }`}
        >
          <span className="relative flex items-center justify-center w-6 h-6">
            {open ? (
              <X className="w-5 h-5" />
            ) : (
              <>
                <MessageCircleHeart className="w-6 h-6" />
                <Sparkles className="w-3 h-3 text-amber-300 absolute -top-1 -end-1 animate-pulse" />
              </>
            )}
          </span>
          <span className="hidden sm:inline text-xs font-extrabold whitespace-nowrap">
            {open
              ? isAr
                ? 'إغلاق الدعم'
                : 'Close Support'
              : isAr
                ? 'تواصل ذكي مع فريق المنصة'
                : 'Smart Team Support'}
          </span>
          {unreadBadge > 0 && !open && (
            <span className="absolute -top-1.5 -start-1.5 min-w-[20px] h-5 px-1 rounded-full bg-red-500 text-white text-[10px] font-bold flex items-center justify-center border-2 border-white">
              {unreadBadge}
            </span>
          )}
        </button>
      </div>
    </div>
  );
}
