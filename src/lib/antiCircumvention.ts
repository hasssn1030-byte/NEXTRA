export type ViolationCategory =
  | 'phone_number'
  | 'email_address'
  | 'social_app_handle'
  | 'external_link'
  | 'off_platform_solicitation';

export type ViolationSeverity = 'low' | 'medium' | 'high' | 'critical';

export interface OffPlatformDetectionOptions {
  allowEducationalUrls?: boolean;
}

export interface OffPlatformDetectionResult {
  blocked: boolean;
  severity: ViolationSeverity;
  categories: ViolationCategory[];
  maskedExcerpt: string;
  reasonEn: string;
  reasonAr: string;
}

const ARABIC_INDIC_MAP: Record<string, string> = {
  '٠': '0',
  '١': '1',
  '٢': '2',
  '٣': '3',
  '٤': '4',
  '٥': '5',
  '٦': '6',
  '٧': '7',
  '٨': '8',
  '٩': '9',
  '۰': '0',
  '۱': '1',
  '۲': '2',
  '۳': '3',
  '۴': '4',
  '۵': '5',
  '۶': '6',
  '۷': '7',
  '۸': '8',
  '۹': '9',
};

const SPOKEN_DIGIT_WORDS = new Set([
  'zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'oh',
  'صفر', 'واحد', 'وحد', 'واحده', 'اتنين', 'اثنين', 'تلاته', 'تلاتة', 'ثلاثه', 'ثلاثة',
  'اربعه', 'اربعة', 'أربعة', 'أربعه', 'خمسه', 'خمسة', 'سته', 'ستة', 'سبعه', 'سبعة',
  'تمانيه', 'تمانية', 'ثمانيه', 'ثمانية', 'تسعه', 'تسعة', 'عشرة', 'عشره',
]);

export function normalizeTextForScan(raw: string): string {
  if (!raw) return '';
  let normalized = '';
  for (const ch of raw) {
    normalized += ARABIC_INDIC_MAP[ch] ?? ch;
  }
  // Remove invisible / formatting / tatweel characters used to evade filters
  return normalized.replace(/[\u200B-\u200F\u202A-\u202E\uFEFF\u0640]/g, '').trim();
}

function stripSafePlatformRefs(text: string): string {
  return text
    .replace(/\b(?:NX|BK|PM-ORD|PM-TX|PM-LIVE|WDR|WDRP|SET|PAY|RFD|TKT|RCPT)-[A-Z0-9-]{3,}\b/gi, ' ')
    .replace(/\b(?:19|20)\d{2}[-/](?:0?[1-9]|1[0-2])[-/](?:0?[1-9]|[12]\d|3[01])\b/g, ' ');
}

function detectPhoneNumber(normalized: string): boolean {
  const cleaned = stripSafePlatformRefs(normalized);

  // Explicit phone patterns (Egyptian mobile, international +xx / 00xx, tel:)
  if (/(?:^|[^\d])(?:\+?20|0020)?0?1[0125](?:[\s._\-()*]*\d){8}(?:$|[^\d])/.test(cleaned)) {
    return true;
  }
  if (/(?:\+|00)\d(?:[\s._\-()*]*\d){6,14}/.test(cleaned)) {
    return true;
  }

  // Detect any run of digits separated only by punctuation/spaces/emojis totaling 8..15 digits
  const collapsedRuns = cleaned.match(/\d(?:[\s._\-()*/|•·,:;]*\d){7,14}/g) || [];
  for (const run of collapsedRuns) {
    const digitsOnly = run.replace(/\D/g, '');
    if (digitsOnly.length >= 8 && digitsOnly.length <= 15) {
      return true;
    }
  }

  // Detect spoken digits (e.g. "صفر واحد صفر واحد اتنين تلاتة أربعة")
  const tokens = cleaned
    .toLowerCase()
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .split(/[\s,،.;:|/\-_]+/)
    .filter(Boolean);

  let spokenStreak = 0;
  for (const tok of tokens) {
    if (SPOKEN_DIGIT_WORDS.has(tok) || /^\d{1,3}$/.test(tok)) {
      spokenStreak += 1;
      if (spokenStreak >= 5) return true;
    } else {
      spokenStreak = 0;
    }
  }

  return false;
}

function detectEmailAddress(normalized: string): boolean {
  if (/[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/i.test(normalized)) {
    return true;
  }
  if (
    /[a-z0-9._%+-]+\s*(?:\[at\]|\(at\)|at|@|أت)\s*[a-z0-9.-]+\s*(?:\[dot\]|\(dot\)|dot|\.|دوت)\s*(?:com|net|org|edu|eg|io|co)\b/i.test(
      normalized
    )
  ) {
    return true;
  }
  if (/\b(?:gmail|yahoo|hotmail|outlook|icloud|protonmail)\b/i.test(normalized) && /(@|\bat\b|\bdot\b|\.com)/i.test(normalized)) {
    return true;
  }
  return false;
}

const OFF_PLATFORM_DOMAINS_REGEX =
  /(?:https?:\/\/)?(?:www\.)?(?:wa\.me|api\.whatsapp\.com|whatsapp\.com|t\.me|telegram\.me|telegram\.org|discord\.gg|discord\.com|zoom\.us|meet\.google\.com|teams\.microsoft\.com|skype\.com|m\.me|fb\.com|facebook\.com|instagram\.com|instagr\.am|snapchat\.com|tiktok\.com|twitter\.com|x\.com|linktr\.ee|bit\.ly|tinyurl\.com)(?:\/|\b)/i;

function detectExternalLinks(normalized: string, allowEducationalUrls: boolean): boolean {
  if (/\b(?:mailto:|tel:|whatsapp:|tg:|skype:)/i.test(normalized)) {
    return true;
  }
  if (OFF_PLATFORM_DOMAINS_REGEX.test(normalized)) {
    return true;
  }
  if (!allowEducationalUrls) {
    if (/(?:https?:\/\/|www\.)[^\s]+/i.test(normalized)) {
      return true;
    }
    if (/\b[a-z0-9-]{2,}\.(?:com|net|org|me|io|ly|gg|app|site|xyz|online|link|tk|co)\b/i.test(normalized)) {
      return true;
    }
  }
  return false;
}

function detectSocialOrMessagingApps(normalized: string): boolean {
  const arNormalized = normalized.replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه');
  const enRegex =
    /\b(?:whatsapp|whats\s*app|watsapp|whts|telegram|tele\s*gram|insta(?:gram)?|facebook|fb\b|messenger|snap(?:chat)?|tiktok|tik\s*tok|discord|viber|skype|wechat|signal|google\s*meet|zoom\s*(?:link|id|meeting)?)\b/i;
  const arRegex =
    /(?:واتس\s*اب|واتساب|الواتس|واتس|تيليجرام|تليجرام|تلجرام|انستجرام|انستقرام|انستا|فيسبوك|فيس\s*بوك|الفيس|ماسنجر|سناب\s*شات|سناب|تيك\s*توك|ديسكورد|فايبر|سكايب|سيجنال|جوجل\s*ميت|رابط\s*زوم|برنامج\s*زوم)/;

  if (enRegex.test(normalized) || arRegex.test(arNormalized)) {
    return true;
  }

  // @username handles (exclude emails already checked & short tokens)
  if (/(?:^|\s)@[a-z0-9_.-]{3,32}\b/i.test(normalized)) {
    return true;
  }

  return false;
}

function detectSolicitation(normalized: string): boolean {
  const arNormalized = normalized.replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه');
  const arPhrases = [
    /خارج\s*(?:الموقع|المنصه|التطبيق|البرنامج)/,
    /بر[اه]\s*(?:الموقع|المنصه|التطبيق|البرنامج)/,
    /(?:ابعت|ارسل|هات|اعطيني|اديني|اكتبلي).{0,20}(?:رقمك|تليفونك|موبايلك|حسابك|الايميل|بريدك|يوزر|لينك)/,
    /(?:رقمي|تليفوني|موبايلي)\s*(?:هو|:|=)/,
    /كلمني\s*(?:خاص|بر[اه]|تليفون|موبايل|واتس)/,
    /نتواصل\s*(?:خاص|بر[اه]|خارج)/,
    /(?:حول|ادفع|الدفع|التحويل)\s*(?:بر[اه]|خارج|مباشر|فودافون\s*كاش|انستاباي|instapay)/,
  ];
  const enPhrases = [
    /\b(?:outside|off)\s*(?:the\s*)?(?:platform|website|site|app)\b/i,
    /\b(?:send|give|share|drop)\s*(?:me\s*)?(?:your\s*)?(?:number|phone|whatsapp|insta|email|contact|handle|socials?)\b/i,
    /\b(?:my\s+(?:phone|number|cell|mobile)\s+(?:is|:))\b/i,
    /\b(?:call|text|message|dm|reach|contact|add)\s+me\s+(?:at|on|directly|privately)\b/i,
    /\b(?:pay|transfer|send\s+money)\s+(?:directly|outside|via\s+instapay)\b/i,
  ];

  return arPhrases.some((rx) => rx.test(arNormalized)) || enPhrases.some((rx) => rx.test(normalized));
}

export function maskSensitiveExcerpt(raw: string, maxLen = 140): string {
  const normalized = normalizeTextForScan(raw);
  if (!normalized) return '';
  let masked = normalized
    .replace(/([a-z0-9._%+-]{1,2})[a-z0-9._%+-]*@([a-z0-9.-]+\.[a-z]{2,})/gi, '$1***@$2')
    .replace(/(\+?\d[\d\s\-._()]{5,}\d)/g, (match) => {
      const digits = match.replace(/\D/g, '');
      if (digits.length < 7) return match;
      return `${digits.slice(0, 3)}****${digits.slice(-2)}`;
    })
    .replace(/@([a-z0-9_.-]{3,})/gi, '@***')
    .replace(/(https?:\/\/[^\s]+)/gi, '[BLOCKED_LINK]');

  if (masked.length > maxLen) {
    masked = `${masked.slice(0, maxLen - 1)}…`;
  }
  return masked;
}

export function detectOffPlatformContact(
  input: string,
  options: OffPlatformDetectionOptions = {}
): OffPlatformDetectionResult {
  const normalized = normalizeTextForScan(input);
  if (!normalized) {
    return {
      blocked: false,
      severity: 'low',
      categories: [],
      maskedExcerpt: '',
      reasonEn: '',
      reasonAr: '',
    };
  }

  const categories: ViolationCategory[] = [];
  if (detectPhoneNumber(normalized)) categories.push('phone_number');
  if (detectEmailAddress(normalized)) categories.push('email_address');
  if (detectExternalLinks(normalized, Boolean(options.allowEducationalUrls))) categories.push('external_link');
  if (detectSocialOrMessagingApps(normalized)) categories.push('social_app_handle');
  if (detectSolicitation(normalized)) categories.push('off_platform_solicitation');

  if (categories.length === 0) {
    return {
      blocked: false,
      severity: 'low',
      categories: [],
      maskedExcerpt: '',
      reasonEn: '',
      reasonAr: '',
    };
  }

  const severity: ViolationSeverity =
    categories.includes('off_platform_solicitation') || categories.length >= 2
      ? 'critical'
      : categories.includes('phone_number') || categories.includes('external_link')
        ? 'high'
        : 'medium';

  return {
    blocked: true,
    severity,
    categories,
    maskedExcerpt: maskSensitiveExcerpt(input),
    reasonEn:
      'Blocked by NEXORA Security Monitor: sharing phone numbers, emails, social handles, external links, or requesting off-platform communication is strictly prohibited.',
    reasonAr:
      'تم الحظر بواسطة نظام الأمان والمراقبة: يُمنع منعاً باتاً مشاركة أرقام الهواتف أو البريد الإلكتروني أو حسابات التواصل أو الروابط الخارجية أو طلب التواصل خارج المنصة.',
  };
}
