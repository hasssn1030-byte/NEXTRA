export type SupportSessionStatus = 'ai_active' | 'waiting_human' | 'human_active' | 'closed';

export interface SupportChatSessionRecord {
  id: number;
  sessionKey: string;
  userId: number | null;
  visitorName: string;
  visitorRole: string;
  lang: 'en' | 'ar';
  status: SupportSessionStatus;
  handoffReason: string;
  assignedAdminId: number | null;
  assignedAdminName: string;
  humanJoinedAt: string | null;
  lastMessageAt: string;
  createdAt: string;
}

export interface SupportChatMessageRecord {
  id: number;
  sessionId: number;
  senderType: 'user' | 'ai' | 'admin' | 'system';
  senderName: string;
  body: string;
  createdAt: string;
}

const HUMAN_INTENT_PATTERNS: RegExp[] = [
  // Arabic explicit requests for human support / admin / customer service
  /(?:خدم[هة]\s*ال?عملاء(?:\s*ال?بشري[هة])?|موظف(?:\s*(?:دعم|بشري|خدمة))?|شخص\s*(?:حقيقي|بشري)|انسان|إنسان|بشري|مس[ؤو]ول(?:\s*المنص[هة])?|الدعم\s*(?:البشري|المباشر|الفني\s*البشري)|اكلم\s*(?:حد|موظف|مس[ؤو]ول|بني\s*ادم)|تحدث\s*مع\s*(?:موظف|مس[ؤو]ول|إنسان|انسان|شخص)|اريد\s*(?:موظف|خدمة\s*عملاء|الدعم|مس[ؤو]ول)|عايز\s*(?:اكلم|اتكلم\s*مع)\s*(?:حد|موظف|مس[ؤو]ول|خدمة\s*عملاء)|تحويل(?:ي)?\s*(?:ل|إلى|الى)\s*(?:موظف|الدعم|مس[ؤو]ول|البشري))/i,
  // English explicit requests for human agent / customer service
  /(?:human\s*(?:agent|support|representative|rep|staff|person)?|real\s*person|live\s*(?:agent|support|chat|person)|customer\s*(?:service|support)\s*(?:agent|rep)?|speak\s*(?:to|with)\s*(?:a\s*)?(?:human|person|agent|admin|manager|staff|someone)|talk\s*(?:to|with)\s*(?:a\s*)?(?:human|person|agent|admin|staff)|connect\s*(?:me\s*)?(?:to|with)\s*(?:an?\s*)?(?:agent|human|admin|support)|transfer\s*(?:me\s*)?to\s*(?:a\s*)?(?:human|agent|staff))/i,
];

/**
 * Detects whether a user's message explicitly requests a human customer service
 * agent or platform administrator.
 */
export function detectHumanSupportIntent(text: string): boolean {
  const trimmed = (text || '').trim();
  if (!trimmed) return false;
  return HUMAN_INTENT_PATTERNS.some((re) => re.test(trimmed));
}

/**
 * Parses Gemini reply for `[HANDOFF_REQUIRED]` escalation markers.
 */
export function parseSupportAiResponse(rawText: string): {
  cleanReply: string;
  handoffRequested: boolean;
} {
  const trimmed = (rawText || '').trim();
  const handoffRequested = /\[HANDOFF_REQUIRED\]|\[ESCALATE\]/i.test(trimmed);
  const cleanReply = trimmed
    .replace(/\[HANDOFF_REQUIRED\]/gi, '')
    .replace(/\[ESCALATE\]/gi, '')
    .trim();
  return { cleanReply, handoffRequested };
}

export function getSupportChatStatusLabel(status: SupportSessionStatus, lang: 'en' | 'ar'): string {
  if (lang === 'ar') {
    switch (status) {
      case 'ai_active':
        return 'مساعد الذكاء الاصطناعي متصل';
      case 'waiting_human':
        return 'بانتظار دخول مسؤول خدمة العملاء';
      case 'human_active':
        return 'متصل مع خدمة العملاء المباشرة';
      case 'closed':
        return 'محادثة مغلقة';
      default:
        return 'الدعم الذكي';
    }
  }
  switch (status) {
    case 'ai_active':
      return 'AI Assistant Active';
    case 'waiting_human':
      return 'Waiting for Human Support';
    case 'human_active':
      return 'Connected to Live Support';
    case 'closed':
      return 'Closed Conversation';
    default:
      return 'Smart Support';
  }
}
