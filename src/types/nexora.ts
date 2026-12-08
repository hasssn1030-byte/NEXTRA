export type UserRole = 'student' | 'teacher' | 'parent' | 'admin';

export type Language = 'en' | 'ar';

export type AdminSubRole =
  | 'Super Admin'
  | 'Website Manager'
  | 'Student App Manager'
  | 'Teacher App Manager'
  | 'Parent App Manager'
  | 'User Manager'
  | 'Teacher Verification Officer'
  | 'Booking Manager'
  | 'Content Manager'
  | 'Support Manager'
  | 'Finance Viewer'
  | 'Finance Operator'
  | 'Settlement Approver'
  | 'Payout Reviewer'
  | 'Auditor';

export type LedgerBucket =
  | 'pending'
  | 'available'
  | 'held'
  | 'in_settlement'
  | 'paid'
  | 'reversed';

export type PayoutStatus =
  | 'pending'
  | 'processing'
  | 'verification_required'
  | 'paid'
  | 'failed'
  | 'partial'
  | 'reversed'
  | 'rejected';

export interface AuthUser {
  id: number;
  email: string;
  phone: string;
  role: UserRole;
  subRole?: string | null;
  permissions?: string[];
  fullName: string;
  avatarUrl: string;
  status: string;
  mfaEnabled: boolean;
  preferredLang: Language;
  whatsappVerified: boolean;
  whatsappConsent: boolean;
  whatsappDailySummary: boolean;
  whatsappDailyTime: string;
  quietHoursStart: string | null;
  quietHoursEnd: string | null;
  studentCode?: string | null;
  stageId?: number | null;
  gradeId?: number | null;
  bio?: string | null;
  address?: string | null;
  qualifications?: string | null;
  experienceYears?: number | null;
  languages?: string | null;
  introVideoUrl?: string | null;
  individualRate?: number | null;
  groupRate?: number | null;
  lessonDurationMin?: number | null;
  minRateLimit?: number | null;
  maxRateLimit?: number | null;
  verificationStatus?: string | null;
  messagingRestricted?: boolean;
  studentWalletBalance?: number;
  pointsBalance?: number;
  referralCode?: string | null;
  manualBalanceAdjustment?: number;
}

export interface Stage {
  id: number;
  nameEn: string;
  nameAr: string;
  descriptionEn: string;
  descriptionAr: string;
  imageUrl: string;
  sortOrder: number;
  active: boolean;
}

export interface Grade {
  id: number;
  stageId: number;
  nameEn: string;
  nameAr: string;
  sortOrder: number;
}

export interface Subject {
  id: number;
  nameEn: string;
  nameAr: string;
  category: string;
  descriptionEn: string;
  descriptionAr: string;
  iconName: string;
  active: boolean;
}

export interface CmsSection {
  id: string;
  type: 'hero' | 'stages' | 'subjects' | 'features' | 'how_it_works' | 'about' | 'testimonials' | 'faq' | 'contact' | 'custom_banner';
  visible: boolean;
  titleEn: string;
  titleAr: string;
  subtitleEn: string;
  subtitleAr: string;
  ctaLabelEn?: string;
  ctaLabelAr?: string;
  ctaLink?: string;
  imageUrl?: string;
  bgColor?: string;
  textColor?: string;
  cardBgColor?: string;
  borderRadius?: string;
  items?: Array<{
    id: string;
    titleEn: string;
    titleAr: string;
    descEn: string;
    descAr: string;
    metaEn?: string;
    metaAr?: string;
    icon?: string;
  }>;
}

export interface CmsPageData {
  id: number;
  target: 'public_website' | 'student_app' | 'teacher_app' | 'parent_app';
  slug: string;
  titleEn: string;
  titleAr: string;
  status: 'draft' | 'published' | 'scheduled';
  version: number;
  theme: {
    navyColor: string;
    primaryColor: string;
    greenColor: string;
    bgColor: string;
    fontSizeScale: 'sm' | 'md' | 'lg';
    cardRadius: 'md' | 'lg' | 'xl';
  };
  sections: CmsSection[];
  updatedAt: string;
  publishedAt?: string | null;
}

export interface FeatureFlag {
  key: string;
  labelEn: string;
  labelAr: string;
  enabled: boolean;
  maintenanceMsgEn: string;
  maintenanceMsgAr: string;
}
