import React, { useEffect, useState, useMemo } from 'react';
import {
  User,
  CheckCircle2,
  Calendar,
  BookOpen,
  Award,
  Share2,
  MessageSquare,
  UserPlus,
  UserCheck,
  UserX,
  Camera,
  Heart,
  Clock,
  Sparkles,
  Search,
  Bell,
  Settings as SettingsIcon,
  Home,
  Phone,
  Globe,
  Lock,
  ShieldCheck,
  Moon,
  Sun,
  Bookmark,
  UserCog,
  Headphones,
  Info,
  LogOut,
  ChevronLeft,
  ChevronDown,
  ChevronUp,
  X,
  Star,
  Users,
  Compass,
  ArrowRight,
  Send,
  GraduationCap,
  Mail,
  ExternalLink,
  MessageCircle,
  HelpCircle,
  FileText
} from 'lucide-react';
import { useApp } from '../contexts/AppContext';
import { apiFetch } from '../lib/api';

interface ProfileData {
  id: number;
  fullName: string;
  username: string;
  role: 'student' | 'teacher' | 'parent' | 'admin';
  avatarUrl: string;
  bio: string;
  email?: string;
  phone?: string;
  createdAt: string;
  isSelf: boolean;
  relationship: {
    isFollowing: boolean;
    friendStatus: 'self' | 'accepted' | 'pending_sent' | 'pending_received' | 'none';
  };
  stats: {
    followersCount: number;
    followingCount: number;
    friendsCount: number;
    completedLessonsCount: number;
    avgRating: number;
    reviewsCount: number;
    postsCount: number;
  };
  teacherData?: {
    bio?: string;
    qualifications?: string;
    experienceYears?: number;
    languages?: string;
    individualRate?: number;
    groupRate?: number;
    lessonDurationMin?: number;
    avgRating?: number;
    reviewCount?: number;
    verificationStatus?: string;
    subjects?: Array<{ id: number; nameAr: string; nameEn: string; gradeNameAr: string }>;
    availability?: Array<{ dayOfWeek: number; startTime: string; endTime: string }>;
  };
  studentData?: {
    studentCode?: string;
    stageNameAr?: string;
    gradeNameAr?: string;
    bio?: string;
  };
  parentData?: {
    address?: string;
    children?: Array<{ id: number; fullName: string; avatarUrl: string; stageNameAr: string; gradeNameAr: string }>;
  };
  availableLessons?: Array<{
    id: number;
    title: string;
    subjectNameAr: string;
    durationMin: number;
    price: number;
    scheduledAt: string;
    lessonType: string;
  }>;
  posts?: Array<{
    id: number;
    content: string;
    mediaUrl?: string;
    likesCount: number;
    commentsCount: number;
    createdAt: string;
    likedByMe: boolean;
  }>;
  activities?: Array<{
    id: number;
    activityType: string;
    titleAr: string;
    titleEn: string;
    descriptionAr: string;
    descriptionEn: string;
    createdAt: string;
  }>;
  achievements?: Array<{
    id: number;
    badgeKey: string;
    titleAr: string;
    titleEn: string;
    descriptionAr: string;
    descriptionEn: string;
    icon: string;
    awardedAt: string;
  }>;
}

interface FollowUser {
  id: number;
  fullName: string;
  role: string;
  avatarUrl?: string;
  username?: string;
  bio?: string;
  isFollowing?: boolean;
  isFriend?: boolean;
}

export function SocialProfilePage({ profileId }: { profileId?: number | string }) {
  const { user, lang, setLang, navigate, logout, refreshUser, route } = useApp();

  // Determine target user ID reactively from route or props
  const targetId = useMemo(() => {
    if (profileId) return String(profileId);
    const cleanRoute = (route || window.location.pathname).split('?')[0].replace(/\/+$/, '');
    const parts = cleanRoute.split('/');
    if (parts.length >= 3 && parts[1] === 'profile' && parts[2]) {
      return parts[2];
    }
    return user ? String(user.id) : 'me';
  }, [profileId, route, user]);

  const [loading, setLoading] = useState(true);
  const [profile, setProfile] = useState<ProfileData | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Active Tab for other user profiles: 'overview' | 'posts' | 'activities' | 'achievements'
  const [otherUserTab, setOtherUserTab] = useState<'overview' | 'posts' | 'activities' | 'achievements'>('overview');

  // Followers & Following Modals
  const [showFollowModal, setShowFollowModal] = useState<'followers' | 'following' | null>(null);
  const [followList, setFollowList] = useState<FollowUser[]>([]);
  const [loadingFollowList, setLoadingFollowList] = useState(false);

  // Action status / notices
  const [actionNotice, setActionNotice] = useState<string | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);

  // Quick Teacher Booking Modal
  const [showBookingModal, setShowBookingModal] = useState(false);
  const [bookingDate, setBookingDate] = useState(() => {
    const d = new Date(Date.now() + 86400000 * 2);
    return d.toISOString().slice(0, 10);
  });
  const [bookingTime, setBookingTime] = useState('17:00');
  const [bookingSubjectId, setBookingSubjectId] = useState<number>(0);
  const [bookingLessonType, setBookingLessonType] = useState<'individual' | 'group'>('individual');
  const [bookingSubmitting, setBookingSubmitting] = useState(false);

  // Change Avatar Modal
  const [showAvatarModal, setShowAvatarModal] = useState(false);
  const [avatarInputUrl, setAvatarInputUrl] = useState('');
  const [updatingAvatar, setUpdatingAvatar] = useState(false);

  // Interactive Settings Dialogs (for the 6 settings cards)
  const [activeSettingsDialog, setActiveSettingsDialog] = useState<
    'personal' | 'security' | 'notifications' | 'appearance' | 'support' | 'about' | null
  >(null);

  // Personal Info Form State
  const [editFullName, setEditFullName] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [editBio, setEditBio] = useState('');
  const [savingPersonalInfo, setSavingPersonalInfo] = useState(false);
  const [personalInfoNotice, setPersonalInfoNotice] = useState<string | null>(null);

  // Password Change State
  const [pwdCurrent, setPwdCurrent] = useState('');
  const [pwdNew, setPwdNew] = useState('');
  const [pwdConfirm, setPwdConfirm] = useState('');
  const [pwdNotice, setPwdNotice] = useState<string | null>(null);
  const [pwdLoading, setPwdLoading] = useState(false);

  // Notifications toggles state
  const [notifLessons, setNotifLessons] = useState(true);
  const [notifMessages, setNotifMessages] = useState(true);
  const [notifRequests, setNotifRequests] = useState(true);
  const [notifUpdates, setNotifUpdates] = useState(false);
  const [notifWhatsApp, setNotifWhatsApp] = useState(true);

  // Appearance state
  const [themeMode, setThemeMode] = useState<'light' | 'dark' | 'system'>('light');

  // Support Form State
  const [supportMessage, setSupportMessage] = useState('');
  const [supportSent, setSupportSent] = useState(false);
  const [openFaqIndex, setOpenFaqIndex] = useState<number | null>(null);

  // Post creation state (for user)
  const [newPostContent, setNewPostContent] = useState('');
  const [creatingPost, setCreatingPost] = useState(false);

  // Load Profile Data
  const loadProfile = async () => {
    try {
      setLoading(true);
      setError(null);
      const data = await apiFetch<ProfileData>(`/api/profile/${targetId}`);
      setProfile(data);
      setEditFullName(data.fullName || '');
      setEditBio(data.bio || '');
      setEditPhone(data.phone || '');
      if (data.teacherData?.subjects && data.teacherData.subjects.length > 0) {
        setBookingSubjectId(data.teacherData.subjects[0].id);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تحميل الملف الشخصي');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadProfile();
  }, [targetId]);

  // Open Follow Modal
  const openFollowModal = async (type: 'followers' | 'following') => {
    if (!profile) return;
    setShowFollowModal(type);
    setLoadingFollowList(true);
    try {
      const endpoint =
        type === 'followers'
          ? `/api/users/${profile.id}/followers`
          : `/api/users/${profile.id}/following`;
      const data = await apiFetch<{ followers?: FollowUser[]; following?: FollowUser[] }>(endpoint);
      setFollowList((type === 'followers' ? data.followers : data.following) || []);
    } catch {
      setFollowList([]);
    } finally {
      setLoadingFollowList(false);
    }
  };

  // Follow / Unfollow Handler
  const handleToggleFollow = async (userId: number, currentIsFollowing: boolean) => {
    if (!user) {
      navigate('/login');
      return;
    }
    try {
      if (currentIsFollowing) {
        const res = await apiFetch<{ ok: boolean; followersCount: number }>(`/api/users/${userId}/follow`, {
          method: 'DELETE',
        });
        if (profile && profile.id === userId) {
          setProfile({
            ...profile,
            relationship: { ...profile.relationship, isFollowing: false },
            stats: { ...profile.stats, followersCount: res.followersCount }
          });
        }
      } else {
        const res = await apiFetch<{ ok: boolean; followersCount: number }>(`/api/users/${userId}/follow`, {
          method: 'POST',
        });
        if (profile && profile.id === userId) {
          setProfile({
            ...profile,
            relationship: { ...profile.relationship, isFollowing: true },
            stats: { ...profile.stats, followersCount: res.followersCount }
          });
        }
      }
      setFollowList(prev => prev.map(u => (u.id === userId ? { ...u, isFollowing: !currentIsFollowing } : u)));
    } catch (err) {
      setActionNotice(err instanceof Error ? err.message : 'حدث خطأ في المتابعة');
      setTimeout(() => setActionNotice(null), 3500);
    }
  };

  // Friend Actions Handler
  const handleFriendAction = async (action: 'request' | 'accept' | 'reject' | 'cancel' | 'remove') => {
    if (!profile) return;
    if (!user) {
      navigate('/login');
      return;
    }
    try {
      let endpoint = '';
      let method = 'POST';
      if (action === 'request') endpoint = `/api/users/${profile.id}/friend-request`;
      else if (action === 'accept') endpoint = `/api/users/${profile.id}/friend-accept`;
      else if (action === 'reject') endpoint = `/api/users/${profile.id}/friend-reject`;
      else if (action === 'cancel') {
        endpoint = `/api/users/${profile.id}/friend-cancel`;
        method = 'DELETE';
      } else if (action === 'remove') {
        endpoint = `/api/users/${profile.id}/friend-remove`;
        method = 'DELETE';
      }

      const res = await apiFetch<{ ok: boolean; friendStatus: ProfileData['relationship']['friendStatus'] }>(
        endpoint,
        { method }
      );
      setProfile({
        ...profile,
        relationship: {
          ...profile.relationship,
          friendStatus: res.friendStatus
        }
      });
      setActionNotice(
        action === 'request'
          ? (lang === 'ar' ? 'تم إرسال طلب الصداقة بنجاح.' : 'Friend request sent.')
          : action === 'accept'
          ? (lang === 'ar' ? 'تم قبول طلب الصداقة! أنتم أصدقاء الآن.' : 'Friend request accepted.')
          : (lang === 'ar' ? 'تم تحديث حالة الصداقة.' : 'Friend status updated.')
      );
      setTimeout(() => setActionNotice(null), 3000);
    } catch (err) {
      setActionNotice(err instanceof Error ? err.message : 'حدث خطأ في طلب الصداقة');
      setTimeout(() => setActionNotice(null), 3500);
    }
  };

  // Share Profile URL
  const handleShareProfile = () => {
    const url = window.location.href;
    navigator.clipboard.writeText(url);
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 2500);
  };

  // Create Post
  const handleCreatePost = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newPostContent.trim() || !profile) return;
    setCreatingPost(true);
    try {
      const res = await apiFetch<{ ok: boolean; post: any }>('/api/posts', {
        method: 'POST',
        body: JSON.stringify({ content: newPostContent.trim() })
      });
      setNewPostContent('');
      setProfile({
        ...profile,
        posts: [res.post, ...(profile.posts || [])],
        stats: { ...profile.stats, postsCount: (profile.stats?.postsCount || 0) + 1 }
      });
      setActionNotice(lang === 'ar' ? 'تم نشر المنشور بنجاح.' : 'Post published.');
      setTimeout(() => setActionNotice(null), 3000);
    } catch (err) {
      setActionNotice(err instanceof Error ? err.message : 'تعذر نشر المنشور');
    } finally {
      setCreatingPost(false);
    }
  };

  // Toggle Post Like
  const handleTogglePostLike = async (postId: number) => {
    if (!profile) return;
    try {
      const res = await apiFetch<{ ok: boolean; liked: boolean; likesCount: number }>(`/api/posts/${postId}/like`, {
        method: 'POST'
      });
      setProfile({
        ...profile,
        posts: profile.posts?.map(p =>
          p.id === postId ? { ...p, likedByMe: res.liked, likesCount: res.likesCount } : p
        )
      });
    } catch {
      // ignore
    }
  };

  // Quick Book Lesson Submit
  const handleBookLesson = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile) return;
    setBookingSubmitting(true);
    try {
      await apiFetch(`/api/teachers/${profile.id}/book-slot`, {
        method: 'POST',
        body: JSON.stringify({
          subjectId: bookingSubjectId || (profile.teacherData?.subjects?.[0]?.id),
          date: bookingDate,
          time: bookingTime,
          lessonType: bookingLessonType
        })
      });
      setShowBookingModal(false);
      setActionNotice(lang === 'ar' ? 'تم إرسال حجز الحصة بنجاح للمعلم!' : 'Lesson booked successfully!');
      setTimeout(() => setActionNotice(null), 4000);
    } catch (err) {
      setActionNotice(err instanceof Error ? err.message : 'تعذر حجز الحصة');
    } finally {
      setBookingSubmitting(false);
    }
  };

  // Update Avatar Submit
  const handleUpdateAvatar = async (avatarUrlToSet: string) => {
    if (!avatarUrlToSet.trim() || !profile) return;
    setUpdatingAvatar(true);
    try {
      await apiFetch('/api/profile/avatar', {
        method: 'POST',
        body: JSON.stringify({ avatarUrl: avatarUrlToSet.trim() })
      });
      setProfile({ ...profile, avatarUrl: avatarUrlToSet.trim() });
      await refreshUser();
      setShowAvatarModal(false);
      setActionNotice(lang === 'ar' ? 'تم تحديث الصورة الشخصية بنجاح.' : 'Profile photo updated.');
      setTimeout(() => setActionNotice(null), 3000);
    } catch (err) {
      setActionNotice(err instanceof Error ? err.message : 'تعذر تحديث الصورة');
    } finally {
      setUpdatingAvatar(false);
    }
  };

  // Save Personal Info
  const handleSavePersonalInfo = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile) return;
    setSavingPersonalInfo(true);
    setPersonalInfoNotice(null);
    try {
      // Update Name & Phone
      await apiFetch('/api/auth/profile', {
        method: 'PATCH',
        body: JSON.stringify({
          fullName: editFullName.trim(),
          phone: editPhone.trim()
        })
      });
      // Update Bio
      await apiFetch('/api/profile/bio', {
        method: 'PATCH',
        body: JSON.stringify({ bio: editBio.trim() })
      });
      setProfile({
        ...profile,
        fullName: editFullName.trim(),
        phone: editPhone.trim(),
        bio: editBio.trim()
      });
      await refreshUser();
      setPersonalInfoNotice(lang === 'ar' ? 'تم حفظ التعديلات بنجاح!' : 'Personal info updated successfully!');
      setTimeout(() => {
        setPersonalInfoNotice(null);
        setActiveSettingsDialog(null);
      }, 1500);
    } catch (err) {
      setPersonalInfoNotice(err instanceof Error ? err.message : 'تعذر حفظ البيانات');
    } finally {
      setSavingPersonalInfo(false);
    }
  };

  // Change Password
  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPwdNotice(null);
    if (pwdNew.length < 8) {
      setPwdNotice(lang === 'ar' ? 'كلمة المرور يجب ألا تقل عن 8 أحرف.' : 'Password must be at least 8 chars.');
      return;
    }
    if (pwdNew !== pwdConfirm) {
      setPwdNotice(lang === 'ar' ? 'كلمات المرور غير متطابقة.' : 'Passwords do not match.');
      return;
    }
    setPwdLoading(true);
    try {
      await apiFetch('/api/auth/change-password', {
        method: 'POST',
        body: JSON.stringify({ currentPassword: pwdCurrent, newPassword: pwdNew, confirmPassword: pwdConfirm })
      });
      setPwdCurrent('');
      setPwdNew('');
      setPwdConfirm('');
      setPwdNotice(lang === 'ar' ? 'تم تغيير كلمة المرور بنجاح.' : 'Password changed successfully.');
      setTimeout(() => {
        setPwdNotice(null);
        setActiveSettingsDialog(null);
      }, 1500);
    } catch (err) {
      setPwdNotice(err instanceof Error ? err.message : 'تعذر تغيير كلمة المرور.');
    } finally {
      setPwdLoading(false);
    }
  };

  // Handle Logout
  const handleLogout = async () => {
    try {
      await logout();
      navigate('/login');
    } catch {
      navigate('/login');
    }
  };

  // Format Join Date
  const formatJoinDate = (dateStr?: string) => {
    if (!dateStr) return lang === 'ar' ? 'يناير 2025' : 'January 2025';
    try {
      const d = new Date(dateStr);
      if (isNaN(d.getTime())) return lang === 'ar' ? 'يناير 2025' : 'January 2025';
      const monthsAr = [
        'يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو',
        'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'
      ];
      const monthsEn = [
        'January', 'February', 'March', 'April', 'May', 'June',
        'July', 'August', 'September', 'October', 'November', 'December'
      ];
      return lang === 'ar'
        ? `${monthsAr[d.getMonth()]} ${d.getFullYear()}`
        : `${monthsEn[d.getMonth()]} ${d.getFullYear()}`;
    } catch {
      return lang === 'ar' ? 'يناير 2025' : 'January 2025';
    }
  };

  // Role Subtitle
  const getRoleSubtitle = () => {
    if (!profile) return '';
    if (profile.role === 'teacher') {
      const subject = profile.teacherData?.subjects?.[0]?.nameAr || 'الفيزياء';
      return lang === 'ar' ? `أستاذ ${subject}` : `Teacher · ${subject}`;
    }
    if (profile.role === 'student') {
      const stage = profile.studentData?.stageNameAr || 'المرحلة الإعدادية';
      const grade = profile.studentData?.gradeNameAr || '';
      return lang === 'ar' ? `طالب · ${stage} ${grade}` : `Student · ${stage} ${grade}`;
    }
    if (profile.role === 'parent') {
      return lang === 'ar' ? 'ولي أمر مسجل' : 'Registered Parent';
    }
    return lang === 'ar' ? 'إدارة المنصة' : 'NEXORA Admin';
  };

  // Preset Avatars
  const presetAvatars = [
    'https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?auto=format&fit=crop&w=256&h=256&q=80',
    'https://images.unsplash.com/photo-1570295999919-56ceb5ecca61?auto=format&fit=crop&w=256&h=256&q=80',
    'https://images.unsplash.com/photo-1494790108377-be9c29b29330?auto=format&fit=crop&w=256&h=256&q=80',
    'https://images.unsplash.com/photo-1580489944761-15a19d654956?auto=format&fit=crop&w=256&h=256&q=80',
    'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?auto=format&fit=crop&w=256&h=256&q=80',
    'https://images.unsplash.com/photo-1628157582853-a796fa650a6a?auto=format&fit=crop&w=256&h=256&q=80'
  ];

  // FAQ Items for Support
  const faqItems = [
    {
      q: 'كيف يمكنني حجز حصة فردية أو جماعية مع معلم؟',
      a: 'يمكنك الدخول إلى ملف المعلم والضغط على زر "حجز حصة"، ثم تحديد التاريخ والوقت المناسب والمادة والموافقة على الحجز.'
    },
    {
      q: 'كيف تعمل الفصول الافتراضية التفاعلية في نكسورا؟',
      a: 'تعتمد فصول نكسورا على تقنية WebRTC الحديثة بصوت وفيديو فائق الوضوح وسبورة ذكية تفاعلية ثنائية الاتجاه، ولا تحتاج لتنزيل أي برامج إضافية.'
    },
    {
      q: 'ما هي طرق الدفع المتاحة على المنصة؟',
      a: 'تدعم المنصة الدفع الآمن عبر بطاقات فيزا وماستركارد ومحافظ الهاتف الذكي (Vodafone Cash وغيرها) ومحفظة نكسورا المباشرة.'
    },
    {
      q: 'هل يمكنني استرداد قيمة الحصة إذا تم إلغاؤها؟',
      a: 'نعم، في حال إلغاء الحصة قبل موعدها بأكثر من 24 ساعة يتم استرداد الرصيد تلقائياً إلى محفظتك في نكسورا.'
    }
  ];

  if (loading) {
    return (
      <div className="min-h-screen bg-[#F0F4F8] flex items-center justify-center">
        <div className="flex flex-col items-center gap-3">
          <div className="w-12 h-12 rounded-full border-4 border-[#173D6A] border-t-transparent animate-spin" />
          <p className="text-sm font-bold text-[#173D6A]">
            {lang === 'ar' ? 'جاري تحميل الملف الشخصي في نكسورا...' : 'Loading NEXORA Profile...'}
          </p>
        </div>
      </div>
    );
  }

  if (error || !profile) {
    return (
      <div className="min-h-screen bg-[#F0F4F8] flex items-center justify-center p-4">
        <div className="bg-white rounded-3xl p-8 max-w-md w-full text-center shadow-lg border border-slate-100">
          <div className="w-16 h-16 rounded-full bg-red-50 text-red-600 flex items-center justify-center mx-auto mb-4">
            <X className="w-8 h-8" />
          </div>
          <h2 className="text-lg font-bold text-[#173D6A] mb-2">
            {lang === 'ar' ? 'تعذر العثور على الملف الشخصي' : 'Profile Not Found'}
          </h2>
          <p className="text-xs text-slate-500 mb-6">{error || 'قد يكون المستخدم غير متوفر حالياً.'}</p>
          <button
            onClick={() => navigate(user ? `/${user.role}` : '/')}
            className="px-6 py-2.5 rounded-xl bg-[#173D6A] text-white text-sm font-bold hover:bg-[#102C4D] transition-colors"
          >
            {lang === 'ar' ? 'العودة للرئيسية' : 'Back to Home'}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div
      className="min-h-screen bg-[#F2F5F9] text-slate-800 pb-16"
      dir={lang === 'ar' ? 'rtl' : 'ltr'}
    >
      {/* Toast Notice */}
      {actionNotice && (
        <div className="fixed top-5 left-1/2 -translate-x-1/2 z-50 bg-[#173D6A] text-white px-5 py-2.5 rounded-2xl shadow-2xl text-xs font-bold flex items-center gap-2 animate-bounce">
          <Sparkles className="w-4 h-4 text-amber-300" />
          <span>{actionNotice}</span>
        </div>
      )}

      {/* =========================================================================
          TOP NAV BAR (Dark Navy matching Reference Image)
      ========================================================================= */}
      <header className="sticky top-0 z-30 bg-[#132D54] text-white shadow-md px-4 sm:px-6 lg:px-8 py-3">
        <div className="max-w-6xl mx-auto flex items-center justify-between">
          {/* Right (in RTL): NEXORA Logo */}
          <div className="flex items-center gap-3">
            <button
              onClick={() => navigate(user ? `/${user.role}` : '/')}
              className="flex items-center gap-2.5 group"
            >
              <div className="w-9 h-9 rounded-xl bg-gradient-to-tr from-sky-400 to-blue-600 flex items-center justify-center text-white font-black text-lg shadow-sm group-hover:scale-105 transition-transform">
                N
              </div>
              <div className="text-start">
                <span className="text-lg font-black tracking-tight text-white block leading-none">NEXORA</span>
                <span className="text-[10px] text-sky-300 font-medium block mt-0.5">تعلّم بلا حدود</span>
              </div>
            </button>
          </div>

          {/* Center: "الملف الشخصي" with User Icon */}
          <div className="flex items-center gap-2 text-white font-bold text-base sm:text-lg">
            <User className="w-5 h-5 text-sky-400" />
            <span>{lang === 'ar' ? 'الملف الشخصي' : 'Profile'}</span>
          </div>

          {/* Left: Notification Bell & Avatar */}
          <div className="flex items-center gap-3">
            <button
              onClick={() => navigate(user ? `/${user.role}?tab=home` : '/')}
              title={lang === 'ar' ? 'الإشعارات' : 'Notifications'}
              className="p-2 rounded-xl text-slate-200 hover:text-white hover:bg-white/10 transition-colors relative"
            >
              <Bell className="w-5 h-5" />
              <span className="w-2 h-2 rounded-full bg-sky-400 absolute top-1.5 end-1.5 ring-2 ring-[#132D54]" />
            </button>

            {user && (
              <button
                onClick={() => navigate('/profile')}
                className="w-8 h-8 rounded-full overflow-hidden ring-2 ring-sky-400/60 hover:ring-white transition-all shrink-0"
              >
                <img
                  src={
                    user.avatarUrl ||
                    'https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?auto=format&fit=crop&w=120&h=120&q=80'
                  }
                  alt={user.fullName}
                  className="w-full h-full object-cover"
                />
              </button>
            )}
          </div>
        </div>
      </header>

      {/* =========================================================================
          MAIN CONTAINER (Responsive Desktop, Tablet, Mobile)
      ========================================================================= */}
      <main className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-6">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">

          {/* ---------------------------------------------------------------------
              DESKTOP LEFT SIDEBAR (Shown only on lg screens)
          --------------------------------------------------------------------- */}
          <aside className="hidden lg:block lg:col-span-3 space-y-4">
            <div className="bg-white rounded-3xl p-4 border border-slate-200/80 shadow-xs space-y-2">
              {/* Profile Item (Active) */}
              <button
                onClick={() => navigate('/profile')}
                className="w-full flex items-center gap-3 px-4 py-3 rounded-2xl bg-[#E8F1FC] text-[#173D6A] font-bold text-sm transition-colors text-start"
              >
                <div className="w-8 h-8 rounded-xl bg-blue-600 text-white flex items-center justify-center">
                  <User className="w-4 h-4" />
                </div>
                <span>{lang === 'ar' ? 'الملف الشخصي' : 'Profile'}</span>
              </button>

              {/* Settings Item */}
              <button
                onClick={() => setActiveSettingsDialog('personal')}
                className="w-full flex items-center gap-3 px-4 py-3 rounded-2xl text-slate-600 hover:bg-slate-50 font-medium text-sm transition-colors text-start"
              >
                <div className="w-8 h-8 rounded-xl bg-slate-100 text-slate-600 flex items-center justify-center">
                  <SettingsIcon className="w-4 h-4" />
                </div>
                <span>{lang === 'ar' ? 'الإعدادات' : 'Settings'}</span>
              </button>

              {/* Support Item */}
              <button
                onClick={() => setActiveSettingsDialog('support')}
                className="w-full flex items-center gap-3 px-4 py-3 rounded-2xl text-slate-600 hover:bg-slate-50 font-medium text-sm transition-colors text-start"
              >
                <div className="w-8 h-8 rounded-xl bg-slate-100 text-slate-600 flex items-center justify-center">
                  <Headphones className="w-4 h-4" />
                </div>
                <span>{lang === 'ar' ? 'الدعم والمساعدة' : 'Help & Support'}</span>
              </button>

              {/* About Item */}
              <button
                onClick={() => setActiveSettingsDialog('about')}
                className="w-full flex items-center gap-3 px-4 py-3 rounded-2xl text-slate-600 hover:bg-slate-50 font-medium text-sm transition-colors text-start"
              >
                <div className="w-8 h-8 rounded-xl bg-slate-100 text-slate-600 flex items-center justify-center">
                  <Info className="w-4 h-4" />
                </div>
                <span>{lang === 'ar' ? 'حول NEXORA' : 'About NEXORA'}</span>
              </button>
            </div>

            {/* Logout Button in Sidebar */}
            {profile.isSelf && (
              <button
                onClick={handleLogout}
                className="w-full flex items-center justify-center gap-2 px-4 py-3 rounded-2xl bg-[#FEECEC] hover:bg-[#FCD8D8] text-[#E02424] border border-[#F8B4B4] font-bold text-sm transition-colors shadow-xs"
              >
                <LogOut className="w-4 h-4" />
                <span>{lang === 'ar' ? 'تسجيل الخروج' : 'Log Out'}</span>
              </button>
            )}
          </aside>

          {/* ---------------------------------------------------------------------
              CENTER CONTENT (Profile Banner Card + 6 Settings Cards or Other User)
          --------------------------------------------------------------------- */}
          <div className="lg:col-span-9 space-y-5">

            {/* ===================================================================
                TOP PROFILE BANNER CARD (Soft Wavy Blue Gradient matching Mockup)
            =================================================================== */}
            <div className="relative overflow-hidden rounded-[28px] sm:rounded-3xl bg-gradient-to-r from-[#EBF3FC] via-[#DFEEFB] to-[#EDF5FD] border border-blue-200/70 p-5 sm:p-7 shadow-xs">
              {/* Subtle background wavy SVG decorations */}
              <svg
                className="absolute -top-16 -start-16 w-80 h-80 opacity-40 pointer-events-none text-sky-200"
                viewBox="0 0 400 400"
                fill="currentColor"
              >
                <path d="M0,160 C120,240 280,80 400,160 L400,0 L0,0 Z" />
              </svg>
              <svg
                className="absolute -bottom-20 -end-20 w-96 h-96 opacity-35 pointer-events-none text-blue-200"
                viewBox="0 0 400 400"
                fill="currentColor"
              >
                <path d="M0,240 C160,180 240,320 400,240 L400,400 L0,400 Z" />
              </svg>

              <div className="relative z-10 flex flex-col sm:flex-row items-center sm:items-start justify-between gap-5">
                
                {/* Right side in RTL: Avatar + Name + Badges + Email + Join Date */}
                <div className="flex flex-col sm:flex-row items-center sm:items-start gap-4 sm:gap-5 text-center sm:text-start w-full sm:w-auto">
                  {/* Circular Avatar with Camera Badge */}
                  <div className="relative shrink-0">
                    <img
                      src={
                        profile.avatarUrl ||
                        'https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?auto=format&fit=crop&w=256&h=256&q=80'
                      }
                      alt={profile.fullName}
                      className="w-24 h-24 sm:w-28 sm:h-28 rounded-full object-cover ring-4 ring-white shadow-md bg-white"
                    />
                    {/* Camera icon badge on avatar */}
                    {profile.isSelf && (
                      <button
                        onClick={() => setShowAvatarModal(true)}
                        title={lang === 'ar' ? 'تغيير الصورة' : 'Change avatar'}
                        className="w-8 h-8 rounded-full bg-[#132D54] text-white flex items-center justify-center shadow-md absolute bottom-0 end-0 hover:scale-110 hover:bg-blue-600 transition-all border-2 border-white"
                      >
                        <Camera className="w-4 h-4" />
                      </button>
                    )}
                  </div>

                  {/* Info Column */}
                  <div className="space-y-1.5">
                    {/* Full Name with Verified Badge */}
                    <div className="flex items-center justify-center sm:justify-start gap-2 flex-wrap">
                      <h1 className="text-xl sm:text-2xl font-bold text-slate-900 leading-tight">
                        {profile.fullName || 'مستخدم نكسورا'}
                      </h1>
                      <div
                        className="w-5 h-5 rounded-full bg-[#2563EB] text-white flex items-center justify-center shrink-0 shadow-xs"
                        title={lang === 'ar' ? 'حساب معتمد وموثق' : 'Verified Account'}
                      >
                        <svg className="w-3 h-3 stroke-[3]" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                          <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                        </svg>
                      </div>
                    </div>

                    {/* Role / Specialty Subtitle */}
                    <p className="text-sm font-semibold text-slate-600">
                      {getRoleSubtitle()}
                    </p>

                    {/* Email with Icon */}
                    {profile.email && (
                      <div className="flex items-center justify-center sm:justify-start gap-1.5 text-xs text-slate-500">
                        <Mail className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                        <span dir="ltr">{profile.email}</span>
                      </div>
                    )}

                    {/* Join Date with Calendar Icon */}
                    <div className="flex items-center justify-center sm:justify-start gap-1.5 text-xs text-slate-500">
                      <Calendar className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      <span>{lang === 'ar' ? `عضو منذ ${formatJoinDate(profile.createdAt)}` : `Member since ${formatJoinDate(profile.createdAt)}`}</span>
                    </div>

                    {/* Bio Snippet if exists */}
                    {profile.bio && (
                      <p className="text-xs text-slate-600 pt-1 max-w-md line-clamp-2">
                        {profile.bio}
                      </p>
                    )}
                  </div>
                </div>

                {/* Left side in RTL: "تعديل الصورة" Button for Owner OR Social Action Buttons for Others */}
                <div className="shrink-0 flex flex-wrap items-center justify-center gap-2">
                  {profile.isSelf ? (
                    <button
                      onClick={() => setShowAvatarModal(true)}
                      className="px-4 py-2 rounded-full bg-white/90 hover:bg-white text-[#173D6A] border border-blue-200/90 text-xs sm:text-sm font-bold flex items-center gap-2 shadow-xs transition-all hover:shadow-md"
                    >
                      <Camera className="w-4 h-4 text-blue-600" />
                      <span>{lang === 'ar' ? 'تعديل الصورة' : 'Edit Photo'}</span>
                    </button>
                  ) : (
                    <div className="flex flex-wrap items-center gap-2">
                      {/* Follow Button */}
                      <button
                        onClick={() => handleToggleFollow(profile.id, profile.relationship.isFollowing)}
                        className={`px-4 py-2 rounded-full text-xs sm:text-sm font-bold flex items-center gap-1.5 shadow-xs transition-all ${
                          profile.relationship.isFollowing
                            ? 'bg-slate-200 text-slate-700 hover:bg-red-50 hover:text-red-600'
                            : 'bg-blue-600 text-white hover:bg-blue-700 shadow-md'
                        }`}
                      >
                        {profile.relationship.isFollowing ? (
                          <>
                            <UserCheck className="w-4 h-4" />
                            <span>{lang === 'ar' ? 'متابَع' : 'Following'}</span>
                          </>
                        ) : (
                          <>
                            <UserPlus className="w-4 h-4" />
                            <span>{lang === 'ar' ? 'متابعة' : 'Follow'}</span>
                          </>
                        )}
                      </button>

                      {/* Friend Request Button */}
                      <button
                        onClick={() => {
                          if (profile.relationship.friendStatus === 'none') handleFriendAction('request');
                          else if (profile.relationship.friendStatus === 'pending_received') handleFriendAction('accept');
                          else if (profile.relationship.friendStatus === 'pending_sent') handleFriendAction('cancel');
                        }}
                        className="px-3.5 py-2 rounded-full bg-white text-slate-700 border border-slate-200 hover:bg-slate-50 text-xs sm:text-sm font-bold flex items-center gap-1.5 shadow-xs"
                      >
                        {profile.relationship.friendStatus === 'accepted' ? (
                          <>
                            <Users className="w-4 h-4 text-emerald-600" />
                            <span>{lang === 'ar' ? 'أصدقاء' : 'Friends'}</span>
                          </>
                        ) : profile.relationship.friendStatus === 'pending_sent' ? (
                          <>
                            <Clock className="w-4 h-4 text-amber-500" />
                            <span>{lang === 'ar' ? 'تم الطلب' : 'Requested'}</span>
                          </>
                        ) : profile.relationship.friendStatus === 'pending_received' ? (
                          <>
                            <UserCheck className="w-4 h-4 text-blue-600" />
                            <span>{lang === 'ar' ? 'قبول الصداقة' : 'Accept'}</span>
                          </>
                        ) : (
                          <>
                            <UserPlus className="w-4 h-4 text-slate-500" />
                            <span>{lang === 'ar' ? 'إضافة صديق' : 'Add Friend'}</span>
                          </>
                        )}
                      </button>

                      {/* Direct Message Button */}
                      <button
                        onClick={() => navigate(user?.role === 'teacher' ? `/teacher?tab=chat&contactId=${profile.id}` : `/student?tab=chat&contactId=${profile.id}`)}
                        className="p-2 rounded-full bg-white text-slate-700 border border-slate-200 hover:bg-slate-50 shadow-xs"
                        title={lang === 'ar' ? 'مراسلة فورية' : 'Message'}
                      >
                        <MessageSquare className="w-4 h-4 text-blue-600" />
                      </button>

                      {/* If Teacher: Book Lesson Button */}
                      {profile.role === 'teacher' && (
                        <button
                          onClick={() => setShowBookingModal(true)}
                          className="px-4 py-2 rounded-full bg-emerald-600 text-white hover:bg-emerald-700 text-xs sm:text-sm font-bold flex items-center gap-1.5 shadow-md"
                        >
                          <BookOpen className="w-4 h-4" />
                          <span>{lang === 'ar' ? 'حجز حصة' : 'Book Class'}</span>
                        </button>
                      )}
                    </div>
                  )}
                </div>

              </div>

              {/* Statistics Strip */}
              <div className="mt-5 pt-4 border-t border-blue-200/60 grid grid-cols-3 sm:grid-cols-5 gap-2 text-center">
                <button
                  onClick={() => openFollowModal('followers')}
                  className="p-2 rounded-xl hover:bg-white/60 transition-colors"
                >
                  <div className="text-base sm:text-lg font-black text-slate-900">
                    {profile.stats?.followersCount || 0}
                  </div>
                  <div className="text-[11px] font-semibold text-slate-500">
                    {lang === 'ar' ? 'المتابعون' : 'Followers'}
                  </div>
                </button>

                <button
                  onClick={() => openFollowModal('following')}
                  className="p-2 rounded-xl hover:bg-white/60 transition-colors"
                >
                  <div className="text-base sm:text-lg font-black text-slate-900">
                    {profile.stats?.followingCount || 0}
                  </div>
                  <div className="text-[11px] font-semibold text-slate-500">
                    {lang === 'ar' ? 'يتابعهم' : 'Following'}
                  </div>
                </button>

                <div className="p-2 rounded-xl">
                  <div className="text-base sm:text-lg font-black text-slate-900">
                    {profile.stats?.friendsCount || 0}
                  </div>
                  <div className="text-[11px] font-semibold text-slate-500">
                    {lang === 'ar' ? 'الأصدقاء' : 'Friends'}
                  </div>
                </div>

                <div className="p-2 rounded-xl">
                  <div className="text-base sm:text-lg font-black text-slate-900">
                    {profile.stats?.completedLessonsCount || 0}
                  </div>
                  <div className="text-[11px] font-semibold text-slate-500">
                    {lang === 'ar' ? 'الحصص المكتملة' : 'Lessons'}
                  </div>
                </div>

                <div className="p-2 rounded-xl col-span-3 sm:col-span-1">
                  <div className="text-base sm:text-lg font-black text-amber-500 flex items-center justify-center gap-1">
                    <Star className="w-4 h-4 fill-amber-400 text-amber-400" />
                    <span>{Number(profile.stats?.avgRating || 4.9).toFixed(1)}</span>
                  </div>
                  <div className="text-[11px] font-semibold text-slate-500">
                    {lang === 'ar' ? 'التقييم العام' : 'Rating'}
                  </div>
                </div>
              </div>
            </div>

            {/* ===================================================================
                OWN PROFILE VIEW: 6 CLEAN SETTINGS CARDS (Exact match to Mockup)
            =================================================================== */}
            {profile.isSelf ? (
              <div className="space-y-3">
                {/* 1. البيانات الشخصية */}
                <button
                  onClick={() => setActiveSettingsDialog('personal')}
                  className="w-full bg-white hover:bg-slate-50/80 rounded-2xl p-4 sm:p-5 border border-slate-200/80 shadow-xs flex items-center justify-between gap-4 transition-all hover:shadow-sm text-start group"
                >
                  <div className="flex items-center gap-4">
                    <div className="w-12 h-12 rounded-2xl bg-blue-50 text-blue-600 flex items-center justify-center shrink-0 group-hover:scale-105 transition-transform">
                      <User className="w-6 h-6" />
                    </div>
                    <div>
                      <h3 className="text-sm sm:text-base font-bold text-slate-900">
                        {lang === 'ar' ? 'البيانات الشخصية' : 'Personal Information'}
                      </h3>
                      <p className="text-xs text-slate-500 mt-0.5">
                        {lang === 'ar' ? 'عرض وتعديل بياناتك الشخصية' : 'View and edit your personal details'}
                      </p>
                    </div>
                  </div>
                  <div className="w-8 h-8 rounded-full flex items-center justify-center text-slate-400 group-hover:text-blue-600 group-hover:translate-x-1 transition-all">
                    <ChevronLeft className="w-5 h-5 rtl:rotate-0 ltr:rotate-180" />
                  </div>
                </button>

                {/* 2. الأمان والخصوصية */}
                <button
                  onClick={() => setActiveSettingsDialog('security')}
                  className="w-full bg-white hover:bg-slate-50/80 rounded-2xl p-4 sm:p-5 border border-slate-200/80 shadow-xs flex items-center justify-between gap-4 transition-all hover:shadow-sm text-start group"
                >
                  <div className="flex items-center gap-4">
                    <div className="w-12 h-12 rounded-2xl bg-blue-50 text-blue-600 flex items-center justify-center shrink-0 group-hover:scale-105 transition-transform">
                      <ShieldCheck className="w-6 h-6" />
                    </div>
                    <div>
                      <h3 className="text-sm sm:text-base font-bold text-slate-900">
                        {lang === 'ar' ? 'الأمان والخصوصية' : 'Security & Privacy'}
                      </h3>
                      <p className="text-xs text-slate-500 mt-0.5">
                        {lang === 'ar' ? 'إدارة إعدادات الأمان وحماية الحساب' : 'Manage account protection and privacy'}
                      </p>
                    </div>
                  </div>
                  <div className="w-8 h-8 rounded-full flex items-center justify-center text-slate-400 group-hover:text-blue-600 group-hover:translate-x-1 transition-all">
                    <ChevronLeft className="w-5 h-5 rtl:rotate-0 ltr:rotate-180" />
                  </div>
                </button>

                {/* 3. الإشعارات */}
                <button
                  onClick={() => setActiveSettingsDialog('notifications')}
                  className="w-full bg-white hover:bg-slate-50/80 rounded-2xl p-4 sm:p-5 border border-slate-200/80 shadow-xs flex items-center justify-between gap-4 transition-all hover:shadow-sm text-start group"
                >
                  <div className="flex items-center gap-4">
                    <div className="w-12 h-12 rounded-2xl bg-blue-50 text-blue-600 flex items-center justify-center shrink-0 group-hover:scale-105 transition-transform">
                      <Bell className="w-6 h-6" />
                    </div>
                    <div>
                      <h3 className="text-sm sm:text-base font-bold text-slate-900">
                        {lang === 'ar' ? 'الإشعارات' : 'Notifications'}
                      </h3>
                      <p className="text-xs text-slate-500 mt-0.5">
                        {lang === 'ar' ? 'تخصيص تنبيهات المنصة' : 'Customize platform alerts and updates'}
                      </p>
                    </div>
                  </div>
                  <div className="w-8 h-8 rounded-full flex items-center justify-center text-slate-400 group-hover:text-blue-600 group-hover:translate-x-1 transition-all">
                    <ChevronLeft className="w-5 h-5 rtl:rotate-0 ltr:rotate-180" />
                  </div>
                </button>

                {/* 4. المظهر */}
                <button
                  onClick={() => setActiveSettingsDialog('appearance')}
                  className="w-full bg-white hover:bg-slate-50/80 rounded-2xl p-4 sm:p-5 border border-slate-200/80 shadow-xs flex items-center justify-between gap-4 transition-all hover:shadow-sm text-start group"
                >
                  <div className="flex items-center gap-4">
                    <div className="w-12 h-12 rounded-2xl bg-blue-50 text-blue-600 flex items-center justify-center shrink-0 group-hover:scale-105 transition-transform">
                      <Moon className="w-6 h-6" />
                    </div>
                    <div>
                      <h3 className="text-sm sm:text-base font-bold text-slate-900">
                        {lang === 'ar' ? 'المظهر' : 'Appearance'}
                      </h3>
                      <p className="text-xs text-slate-500 mt-0.5">
                        {lang === 'ar' ? 'تغيير نمط العرض (فاتح / داكن)' : 'Theme and language display preferences'}
                      </p>
                    </div>
                  </div>
                  <div className="w-8 h-8 rounded-full flex items-center justify-center text-slate-400 group-hover:text-blue-600 group-hover:translate-x-1 transition-all">
                    <ChevronLeft className="w-5 h-5 rtl:rotate-0 ltr:rotate-180" />
                  </div>
                </button>

                {/* 5. الدعم والمساعدة */}
                <button
                  onClick={() => setActiveSettingsDialog('support')}
                  className="w-full bg-white hover:bg-slate-50/80 rounded-2xl p-4 sm:p-5 border border-slate-200/80 shadow-xs flex items-center justify-between gap-4 transition-all hover:shadow-sm text-start group"
                >
                  <div className="flex items-center gap-4">
                    <div className="w-12 h-12 rounded-2xl bg-blue-50 text-blue-600 flex items-center justify-center shrink-0 group-hover:scale-105 transition-transform">
                      <Headphones className="w-6 h-6" />
                    </div>
                    <div>
                      <h3 className="text-sm sm:text-base font-bold text-slate-900">
                        {lang === 'ar' ? 'الدعم والمساعدة' : 'Help & Support'}
                      </h3>
                      <p className="text-xs text-slate-500 mt-0.5">
                        {lang === 'ar' ? 'الحصول على المساعدة والدعم الفني' : 'Get technical support and answers'}
                      </p>
                    </div>
                  </div>
                  <div className="w-8 h-8 rounded-full flex items-center justify-center text-slate-400 group-hover:text-blue-600 group-hover:translate-x-1 transition-all">
                    <ChevronLeft className="w-5 h-5 rtl:rotate-0 ltr:rotate-180" />
                  </div>
                </button>

                {/* 6. حول NEXORA */}
                <button
                  onClick={() => setActiveSettingsDialog('about')}
                  className="w-full bg-white hover:bg-slate-50/80 rounded-2xl p-4 sm:p-5 border border-slate-200/80 shadow-xs flex items-center justify-between gap-4 transition-all hover:shadow-sm text-start group"
                >
                  <div className="flex items-center gap-4">
                    <div className="w-12 h-12 rounded-2xl bg-blue-50 text-blue-600 flex items-center justify-center shrink-0 group-hover:scale-105 transition-transform">
                      <Info className="w-6 h-6" />
                    </div>
                    <div>
                      <h3 className="text-sm sm:text-base font-bold text-slate-900">
                        {lang === 'ar' ? 'حول NEXORA' : 'About NEXORA'}
                      </h3>
                      <p className="text-xs text-slate-500 mt-0.5">
                        {lang === 'ar' ? 'معلومات عن المنصة والإصدار' : 'Platform details, terms and version'}
                      </p>
                    </div>
                  </div>
                  <div className="w-8 h-8 rounded-full flex items-center justify-center text-slate-400 group-hover:text-blue-600 group-hover:translate-x-1 transition-all">
                    <ChevronLeft className="w-5 h-5 rtl:rotate-0 ltr:rotate-180" />
                  </div>
                </button>

                {/* LOGOUT BUTTON (Displayed at bottom on mobile and tablet) */}
                <div className="pt-2 lg:hidden">
                  <button
                    onClick={handleLogout}
                    className="w-full bg-[#FEECEC] hover:bg-[#FCD8D8] text-[#E02424] border border-[#F8B4B4] rounded-2xl py-3.5 px-6 font-bold text-sm flex items-center justify-center gap-2 transition-colors shadow-xs"
                  >
                    <LogOut className="w-4 h-4" />
                    <span>{lang === 'ar' ? 'تسجيل الخروج' : 'Log Out'}</span>
                  </button>
                </div>
              </div>
            ) : (
              /* ===================================================================
                  OTHER USER PROFILE VIEW: TABS (Overview, Posts, Activities)
              =================================================================== */
              <div className="space-y-4">
                {/* Tabs Selector */}
                <div className="flex items-center gap-2 bg-white p-1.5 rounded-2xl border border-slate-200/80 shadow-xs overflow-x-auto">
                  <button
                    onClick={() => setOtherUserTab('overview')}
                    className={`px-4 py-2 rounded-xl text-xs sm:text-sm font-bold transition-all whitespace-nowrap ${
                      otherUserTab === 'overview'
                        ? 'bg-[#132D54] text-white shadow-xs'
                        : 'text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    {lang === 'ar' ? 'نبذة ومؤهلات' : 'Overview & Bio'}
                  </button>
                  <button
                    onClick={() => setOtherUserTab('posts')}
                    className={`px-4 py-2 rounded-xl text-xs sm:text-sm font-bold transition-all whitespace-nowrap ${
                      otherUserTab === 'posts'
                        ? 'bg-[#132D54] text-white shadow-xs'
                        : 'text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    {lang === 'ar' ? `المنشورات (${profile.posts?.length || 0})` : `Posts (${profile.posts?.length || 0})`}
                  </button>
                  <button
                    onClick={() => setOtherUserTab('activities')}
                    className={`px-4 py-2 rounded-xl text-xs sm:text-sm font-bold transition-all whitespace-nowrap ${
                      otherUserTab === 'activities'
                        ? 'bg-[#132D54] text-white shadow-xs'
                        : 'text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    {lang === 'ar' ? 'النشاطات' : 'Activities'}
                  </button>
                  <button
                    onClick={() => setOtherUserTab('achievements')}
                    className={`px-4 py-2 rounded-xl text-xs sm:text-sm font-bold transition-all whitespace-nowrap ${
                      otherUserTab === 'achievements'
                        ? 'bg-[#132D54] text-white shadow-xs'
                        : 'text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    {lang === 'ar' ? 'الإنجازات والأوسمة' : 'Achievements'}
                  </button>
                </div>

                {/* Tab: Overview */}
                {otherUserTab === 'overview' && (
                  <div className="space-y-4">
                    {/* Bio & Intro Card */}
                    <div className="bg-white rounded-2xl p-5 border border-slate-200/80 shadow-xs space-y-3">
                      <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                        <FileText className="w-4 h-4 text-blue-600" />
                        <span>{lang === 'ar' ? 'النبذة التعريفية' : 'About'}</span>
                      </h3>
                      <p className="text-sm text-slate-600 leading-relaxed">
                        {profile.bio || (lang === 'ar' ? 'لا توجد نبذة تعريفية مسجلة حالياً.' : 'No bio provided.')}
                      </p>
                    </div>

                    {/* Teacher Details if Teacher */}
                    {profile.role === 'teacher' && (
                      <div className="bg-white rounded-2xl p-5 border border-slate-200/80 shadow-xs space-y-4">
                        <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                          <GraduationCap className="w-4 h-4 text-blue-600" />
                          <span>{lang === 'ar' ? 'المواد والصفوف الدراسية' : 'Subjects & Rates'}</span>
                        </h3>

                        {/* Subjects Grid */}
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          {profile.teacherData?.subjects?.map((sub) => (
                            <div
                              key={sub.id}
                              className="p-3 rounded-xl bg-blue-50/60 border border-blue-100 flex items-center justify-between"
                            >
                              <div>
                                <div className="text-sm font-bold text-[#173D6A]">{sub.nameAr}</div>
                                <div className="text-xs text-slate-500">{sub.gradeNameAr}</div>
                              </div>
                              <span className="text-xs font-semibold px-2 py-0.5 rounded-md bg-white text-blue-600 border border-blue-200">
                                {lang === 'ar' ? 'معتمد' : 'Verified'}
                              </span>
                            </div>
                          ))}
                        </div>

                        {/* Rates row */}
                        <div className="pt-2 flex flex-wrap items-center justify-between gap-3 text-xs border-t border-slate-100">
                          <div className="text-slate-600">
                            {lang === 'ar' ? 'سعر الحصة الفردية:' : 'Individual Rate:'}{' '}
                            <strong className="text-emerald-600 text-sm">
                              {profile.teacherData?.individualRate || 150} ج.م / ساعة
                            </strong>
                          </div>
                          <button
                            onClick={() => setShowBookingModal(true)}
                            className="px-4 py-2 rounded-xl bg-[#132D54] text-white font-bold hover:bg-blue-700 transition-colors"
                          >
                            {lang === 'ar' ? 'احجز موعداً مع المعلم' : 'Book Session'}
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {/* Tab: Posts */}
                {otherUserTab === 'posts' && (
                  <div className="space-y-3">
                    {profile.posts && profile.posts.length > 0 ? (
                      profile.posts.map((post) => (
                        <div
                          key={post.id}
                          className="bg-white rounded-2xl p-5 border border-slate-200/80 shadow-xs space-y-3"
                        >
                          <div className="flex items-center gap-3">
                            <img
                              src={
                                profile.avatarUrl ||
                                'https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?auto=format&fit=crop&w=120&h=120&q=80'
                              }
                              alt={profile.fullName}
                              className="w-10 h-10 rounded-full object-cover"
                            />
                            <div>
                              <div className="text-sm font-bold text-slate-900">{profile.fullName}</div>
                              <div className="text-[11px] text-slate-400">
                                {formatJoinDate(post.createdAt)}
                              </div>
                            </div>
                          </div>
                          <p className="text-sm text-slate-700 leading-relaxed">{post.content}</p>
                          <div className="pt-2 border-t border-slate-100 flex items-center justify-between text-xs text-slate-500">
                            <button
                              onClick={() => handleTogglePostLike(post.id)}
                              className={`flex items-center gap-1.5 font-semibold transition-colors ${
                                post.likedByMe ? 'text-red-500' : 'text-slate-500 hover:text-red-500'
                              }`}
                            >
                              <Heart className={`w-4 h-4 ${post.likedByMe ? 'fill-red-500' : ''}`} />
                              <span>{post.likesCount}</span>
                            </button>
                            <span className="flex items-center gap-1">
                              <MessageCircle className="w-4 h-4" />
                              <span>{post.commentsCount} تعليق</span>
                            </span>
                          </div>
                        </div>
                      ))
                    ) : (
                      <div className="bg-white rounded-2xl p-8 border border-slate-200/80 text-center text-slate-400 text-xs">
                        {lang === 'ar' ? 'لا توجد منشورات لهذا المستخدم حتى الآن.' : 'No posts yet.'}
                      </div>
                    )}
                  </div>
                )}

                {/* Tab: Activities */}
                {otherUserTab === 'activities' && (
                  <div className="space-y-2">
                    {profile.activities && profile.activities.length > 0 ? (
                      profile.activities.map((act) => (
                        <div
                          key={act.id}
                          className="bg-white rounded-2xl p-4 border border-slate-200/80 shadow-xs flex items-center gap-3"
                        >
                          <div className="w-10 h-10 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center shrink-0">
                            <Sparkles className="w-5 h-5" />
                          </div>
                          <div className="flex-1">
                            <div className="text-xs font-bold text-slate-900">
                              {lang === 'ar' ? act.titleAr : act.titleEn}
                            </div>
                            <div className="text-[11px] text-slate-500">
                              {lang === 'ar' ? act.descriptionAr : act.descriptionEn}
                            </div>
                          </div>
                          <div className="text-[10px] text-slate-400">
                            {formatJoinDate(act.createdAt)}
                          </div>
                        </div>
                      ))
                    ) : (
                      <div className="bg-white rounded-2xl p-8 border border-slate-200/80 text-center text-slate-400 text-xs">
                        {lang === 'ar' ? 'لا توجد نشاطات مسجلة مؤخراً.' : 'No recent activity.'}
                      </div>
                    )}
                  </div>
                )}

                {/* Tab: Achievements */}
                {otherUserTab === 'achievements' && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {profile.achievements && profile.achievements.length > 0 ? (
                      profile.achievements.map((ach) => (
                        <div
                          key={ach.id}
                          className="bg-white rounded-2xl p-4 border border-slate-200/80 shadow-xs flex items-center gap-3"
                        >
                          <div className="w-12 h-12 rounded-2xl bg-amber-50 text-amber-500 flex items-center justify-center shrink-0">
                            <Award className="w-6 h-6" />
                          </div>
                          <div>
                            <div className="text-xs font-bold text-slate-900">
                              {lang === 'ar' ? ach.titleAr : ach.titleEn}
                            </div>
                            <div className="text-[11px] text-slate-500">
                              {lang === 'ar' ? ach.descriptionAr : ach.descriptionEn}
                            </div>
                          </div>
                        </div>
                      ))
                    ) : (
                      <div className="bg-white rounded-2xl p-8 border border-slate-200/80 text-center text-slate-400 text-xs sm:col-span-2">
                        {lang === 'ar' ? 'لا توجد أوسمة معروضة حالياً.' : 'No achievements yet.'}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

          </div>
        </div>
      </main>

      {/* =========================================================================
          INTERACTIVE SETTINGS MODALS (The 6 Cards)
      ========================================================================= */}

      {/* 1. Modal: البيانات الشخصية (Personal Info) */}
      {activeSettingsDialog === 'personal' && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-lg w-full p-6 shadow-2xl border border-slate-100 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 mb-4">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center">
                  <User className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-slate-900">
                    {lang === 'ar' ? 'البيانات الشخصية' : 'Personal Information'}
                  </h3>
                  <p className="text-[11px] text-slate-400">
                    {lang === 'ar' ? 'تعديل الاسم والنبذة ورقم الهاتف' : 'Update name, bio, and contact'}
                  </p>
                </div>
              </div>
              <button
                onClick={() => setActiveSettingsDialog(null)}
                className="w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 flex items-center justify-center text-slate-500"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {personalInfoNotice && (
              <div className="mb-4 p-3 rounded-xl bg-emerald-50 text-emerald-700 text-xs font-bold border border-emerald-200">
                {personalInfoNotice}
              </div>
            )}

            <form onSubmit={handleSavePersonalInfo} className="space-y-4">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  {lang === 'ar' ? 'الاسم الكامل' : 'Full Name'}
                </label>
                <input
                  type="text"
                  value={editFullName}
                  onChange={(e) => setEditFullName(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-xs focus:outline-none focus:border-blue-500"
                  required
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  {lang === 'ar' ? 'رقم الهاتف وواتساب' : 'Phone / WhatsApp'}
                </label>
                <input
                  type="text"
                  value={editPhone}
                  onChange={(e) => setEditPhone(e.target.value)}
                  placeholder="+20 100 000 0000"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-xs focus:outline-none focus:border-blue-500"
                  dir="ltr"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  {lang === 'ar' ? 'النبذة التعريفية (Bio)' : 'Biography'}
                </label>
                <textarea
                  value={editBio}
                  onChange={(e) => setEditBio(e.target.value)}
                  rows={3}
                  placeholder={lang === 'ar' ? 'اكتب نبذة موجزة عنك تظهر في ملفك الشخصي...' : 'Write a short bio...'}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-xs focus:outline-none focus:border-blue-500"
                />
              </div>

              <div className="pt-2 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setActiveSettingsDialog(null)}
                  className="px-4 py-2 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-100"
                >
                  {lang === 'ar' ? 'إلغاء' : 'Cancel'}
                </button>
                <button
                  type="submit"
                  disabled={savingPersonalInfo}
                  className="px-5 py-2 rounded-xl bg-blue-600 text-white text-xs font-bold hover:bg-blue-700 transition-colors disabled:opacity-50"
                >
                  {savingPersonalInfo ? (lang === 'ar' ? 'جاري الحفظ...' : 'Saving...') : (lang === 'ar' ? 'حفظ التغييرات' : 'Save Changes')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* 2. Modal: الأمان والخصوصية (Security & Privacy) */}
      {activeSettingsDialog === 'security' && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-lg w-full p-6 shadow-2xl border border-slate-100 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 mb-4">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center">
                  <ShieldCheck className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-slate-900">
                    {lang === 'ar' ? 'الأمان والخصوصية' : 'Security & Privacy'}
                  </h3>
                  <p className="text-[11px] text-slate-400">
                    {lang === 'ar' ? 'تغيير كلمة المرور وإعدادات الحماية' : 'Update password and privacy options'}
                  </p>
                </div>
              </div>
              <button
                onClick={() => setActiveSettingsDialog(null)}
                className="w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 flex items-center justify-center text-slate-500"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {pwdNotice && (
              <div
                className={`mb-4 p-3 rounded-xl text-xs font-bold border ${
                  pwdNotice.includes('بنجاح') || pwdNotice.includes('successfully')
                    ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                    : 'bg-red-50 text-red-600 border-red-200'
                }`}
              >
                {pwdNotice}
              </div>
            )}

            <form onSubmit={handleChangePassword} className="space-y-4">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  {lang === 'ar' ? 'كلمة المرور الحالية' : 'Current Password'}
                </label>
                <input
                  type="password"
                  value={pwdCurrent}
                  onChange={(e) => setPwdCurrent(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-xs focus:outline-none focus:border-blue-500"
                  required
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  {lang === 'ar' ? 'كلمة المرور الجديدة (8 أحرف كحد أدنى)' : 'New Password (min 8 chars)'}
                </label>
                <input
                  type="password"
                  value={pwdNew}
                  onChange={(e) => setPwdNew(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-xs focus:outline-none focus:border-blue-500"
                  required
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  {lang === 'ar' ? 'تأكيد كلمة المرور الجديدة' : 'Confirm New Password'}
                </label>
                <input
                  type="password"
                  value={pwdConfirm}
                  onChange={(e) => setPwdConfirm(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-xs focus:outline-none focus:border-blue-500"
                  required
                />
              </div>

              <div className="pt-2 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setActiveSettingsDialog(null)}
                  className="px-4 py-2 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-100"
                >
                  {lang === 'ar' ? 'إلغاء' : 'Cancel'}
                </button>
                <button
                  type="submit"
                  disabled={pwdLoading}
                  className="px-5 py-2 rounded-xl bg-blue-600 text-white text-xs font-bold hover:bg-blue-700 transition-colors disabled:opacity-50"
                >
                  {pwdLoading ? (lang === 'ar' ? 'جاري التحديث...' : 'Updating...') : (lang === 'ar' ? 'تحديث كلمة المرور' : 'Update Password')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* 3. Modal: الإشعارات (Notifications) */}
      {activeSettingsDialog === 'notifications' && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-lg w-full p-6 shadow-2xl border border-slate-100">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 mb-4">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center">
                  <Bell className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-slate-900">
                    {lang === 'ar' ? 'تخصيص الإشعارات' : 'Notification Preferences'}
                  </h3>
                  <p className="text-[11px] text-slate-400">
                    {lang === 'ar' ? 'التحكم في التنبيهات المباشرة ورسائل المنصة' : 'Control alerts and instant updates'}
                  </p>
                </div>
              </div>
              <button
                onClick={() => setActiveSettingsDialog(null)}
                className="w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 flex items-center justify-center text-slate-500"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3">
              <label className="flex items-center justify-between p-3 rounded-2xl bg-slate-50 border border-slate-100 cursor-pointer">
                <div>
                  <div className="text-xs font-bold text-slate-900">
                    {lang === 'ar' ? 'تنبيهات الحصص المباشرة والجدول' : 'Live Class & Schedule Alerts'}
                  </div>
                  <div className="text-[11px] text-slate-500">
                    {lang === 'ar' ? 'إشعار تذكيري قبل موعد الحصة بـ 15 دقيقة' : 'Reminders 15 minutes prior to classes'}
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={notifLessons}
                  onChange={(e) => setNotifLessons(e.target.checked)}
                  className="w-5 h-5 rounded text-blue-600 focus:ring-blue-500"
                />
              </label>

              <label className="flex items-center justify-between p-3 rounded-2xl bg-slate-50 border border-slate-100 cursor-pointer">
                <div>
                  <div className="text-xs font-bold text-slate-900">
                    {lang === 'ar' ? 'إشعارات الرسائل الخاصة' : 'Direct Messages'}
                  </div>
                  <div className="text-[11px] text-slate-500">
                    {lang === 'ar' ? 'تنبيه فوري عند استلام رسالة من معلم أو طالب' : 'Instant alerts for incoming chat messages'}
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={notifMessages}
                  onChange={(e) => setNotifMessages(e.target.checked)}
                  className="w-5 h-5 rounded text-blue-600 focus:ring-blue-500"
                />
              </label>

              <label className="flex items-center justify-between p-3 rounded-2xl bg-slate-50 border border-slate-100 cursor-pointer">
                <div>
                  <div className="text-xs font-bold text-slate-900">
                    {lang === 'ar' ? 'طلبات الصداقة والمتابعة' : 'Friend Requests & Follows'}
                  </div>
                  <div className="text-[11px] text-slate-500">
                    {lang === 'ar' ? 'إشعار عند متابعة حسابك أو تلقي طلب صداقة' : 'Alerts when someone follows or adds you'}
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={notifRequests}
                  onChange={(e) => setNotifRequests(e.target.checked)}
                  className="w-5 h-5 rounded text-blue-600 focus:ring-blue-500"
                />
              </label>

              <label className="flex items-center justify-between p-3 rounded-2xl bg-slate-50 border border-slate-100 cursor-pointer">
                <div>
                  <div className="text-xs font-bold text-slate-900">
                    {lang === 'ar' ? 'إشعارات عبر واتساب' : 'WhatsApp Notifications'}
                  </div>
                  <div className="text-[11px] text-slate-500">
                    {lang === 'ar' ? 'استلام روابط الحصص المباشرة عبر واتساب' : 'Receive classroom links via WhatsApp'}
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={notifWhatsApp}
                  onChange={(e) => setNotifWhatsApp(e.target.checked)}
                  className="w-5 h-5 rounded text-blue-600 focus:ring-blue-500"
                />
              </label>
            </div>

            <div className="mt-5 pt-3 border-t border-slate-100 flex justify-end">
              <button
                onClick={() => {
                  setActionNotice(lang === 'ar' ? 'تم حفظ تفضيلات الإشعارات.' : 'Notification preferences saved.');
                  setTimeout(() => setActionNotice(null), 2500);
                  setActiveSettingsDialog(null);
                }}
                className="px-5 py-2 rounded-xl bg-blue-600 text-white text-xs font-bold hover:bg-blue-700 transition-colors"
              >
                {lang === 'ar' ? 'حفظ التفضيلات' : 'Save Preferences'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 4. Modal: المظهر (Appearance) */}
      {activeSettingsDialog === 'appearance' && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-lg w-full p-6 shadow-2xl border border-slate-100">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 mb-4">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center">
                  <Moon className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-slate-900">
                    {lang === 'ar' ? 'إعدادات المظهر واللغة' : 'Appearance & Language'}
                  </h3>
                  <p className="text-[11px] text-slate-400">
                    {lang === 'ar' ? 'تخصيص العرض ولغة الواجهة' : 'Customize theme and platform language'}
                  </p>
                </div>
              </div>
              <button
                onClick={() => setActiveSettingsDialog(null)}
                className="w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 flex items-center justify-center text-slate-500"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-4">
              {/* Language Selection */}
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-2">
                  {lang === 'ar' ? 'لغة الواجهة' : 'Interface Language'}
                </label>
                <div className="grid grid-cols-2 gap-3">
                  <button
                    type="button"
                    onClick={() => setLang('ar')}
                    className={`p-3 rounded-2xl border text-xs font-bold flex items-center justify-center gap-2 transition-all ${
                      lang === 'ar'
                        ? 'bg-blue-50 border-blue-500 text-blue-700 ring-2 ring-blue-200'
                        : 'border-slate-200 hover:bg-slate-50 text-slate-700'
                    }`}
                  >
                    <Globe className="w-4 h-4" />
                    <span>العربية (Arabic)</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setLang('en')}
                    className={`p-3 rounded-2xl border text-xs font-bold flex items-center justify-center gap-2 transition-all ${
                      lang === 'en'
                        ? 'bg-blue-50 border-blue-500 text-blue-700 ring-2 ring-blue-200'
                        : 'border-slate-200 hover:bg-slate-50 text-slate-700'
                    }`}
                  >
                    <Globe className="w-4 h-4" />
                    <span>English</span>
                  </button>
                </div>
              </div>

              {/* Theme Mode */}
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-2">
                  {lang === 'ar' ? 'نمط العرض' : 'Theme Mode'}
                </label>
                <div className="grid grid-cols-3 gap-2">
                  <button
                    type="button"
                    onClick={() => setThemeMode('light')}
                    className={`p-3 rounded-2xl border text-xs font-bold flex flex-col items-center gap-1.5 transition-all ${
                      themeMode === 'light'
                        ? 'bg-blue-50 border-blue-500 text-blue-700 ring-2 ring-blue-200'
                        : 'border-slate-200 hover:bg-slate-50 text-slate-700'
                    }`}
                  >
                    <Sun className="w-4 h-4 text-amber-500" />
                    <span>{lang === 'ar' ? 'فاتح' : 'Light'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setThemeMode('dark')}
                    className={`p-3 rounded-2xl border text-xs font-bold flex flex-col items-center gap-1.5 transition-all ${
                      themeMode === 'dark'
                        ? 'bg-blue-50 border-blue-500 text-blue-700 ring-2 ring-blue-200'
                        : 'border-slate-200 hover:bg-slate-50 text-slate-700'
                    }`}
                  >
                    <Moon className="w-4 h-4 text-indigo-500" />
                    <span>{lang === 'ar' ? 'داكن' : 'Dark'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setThemeMode('system')}
                    className={`p-3 rounded-2xl border text-xs font-bold flex flex-col items-center gap-1.5 transition-all ${
                      themeMode === 'system'
                        ? 'bg-blue-50 border-blue-500 text-blue-700 ring-2 ring-blue-200'
                        : 'border-slate-200 hover:bg-slate-50 text-slate-700'
                    }`}
                  >
                    <Sparkles className="w-4 h-4 text-slate-500" />
                    <span>{lang === 'ar' ? 'تلقائي' : 'System'}</span>
                  </button>
                </div>
              </div>
            </div>

            <div className="mt-5 pt-3 border-t border-slate-100 flex justify-end">
              <button
                onClick={() => setActiveSettingsDialog(null)}
                className="px-5 py-2 rounded-xl bg-blue-600 text-white text-xs font-bold hover:bg-blue-700 transition-colors"
              >
                {lang === 'ar' ? 'تم' : 'Done'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 5. Modal: الدعم والمساعدة (Help & Support) */}
      {activeSettingsDialog === 'support' && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-lg w-full p-6 shadow-2xl border border-slate-100 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 mb-4">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center">
                  <Headphones className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-slate-900">
                    {lang === 'ar' ? 'مركز المساعدة والدعم الفني' : 'Help & Support Center'}
                  </h3>
                  <p className="text-[11px] text-slate-400">
                    {lang === 'ar' ? 'فريق نكسورا متاح لمساعدتك على مدار الساعة' : 'NEXORA team is ready to support you 24/7'}
                  </p>
                </div>
              </div>
              <button
                onClick={() => setActiveSettingsDialog(null)}
                className="w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 flex items-center justify-center text-slate-500"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* WhatsApp Direct Support Banner */}
            <a
              href="https://wa.me/201000000000"
              target="_blank"
              rel="noreferrer"
              className="mb-4 p-4 rounded-2xl bg-emerald-50 border border-emerald-200 flex items-center justify-between group hover:bg-emerald-100 transition-colors block"
            >
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-emerald-500 text-white flex items-center justify-center">
                  <MessageCircle className="w-5 h-5" />
                </div>
                <div>
                  <div className="text-xs font-bold text-emerald-900">
                    {lang === 'ar' ? 'محادثة مباشرة عبر واتساب' : 'Live WhatsApp Support'}
                  </div>
                  <div className="text-[11px] text-emerald-700">
                    {lang === 'ar' ? 'رد فوري من ممثلي خدمة العملاء' : 'Immediate response from our team'}
                  </div>
                </div>
              </div>
              <ExternalLink className="w-4 h-4 text-emerald-600 group-hover:translate-x-0.5 transition-transform" />
            </a>

            {/* FAQ Accordion */}
            <div className="space-y-2 mb-4">
              <h4 className="text-xs font-bold text-slate-800 mb-2">
                {lang === 'ar' ? 'الأسئلة الشائعة (FAQ)' : 'Frequently Asked Questions'}
              </h4>
              {faqItems.map((item, idx) => (
                <div key={idx} className="border border-slate-200 rounded-2xl overflow-hidden">
                  <button
                    type="button"
                    onClick={() => setOpenFaqIndex(openFaqIndex === idx ? null : idx)}
                    className="w-full p-3 text-start bg-slate-50 hover:bg-slate-100 flex items-center justify-between gap-2 text-xs font-bold text-slate-800"
                  >
                    <span>{item.q}</span>
                    <ChevronDown
                      className={`w-4 h-4 text-slate-400 transition-transform ${
                        openFaqIndex === idx ? 'rotate-180' : ''
                      }`}
                    />
                  </button>
                  {openFaqIndex === idx && (
                    <div className="p-3 text-xs text-slate-600 bg-white border-t border-slate-100 leading-relaxed">
                      {item.a}
                    </div>
                  )}
                </div>
              ))}
            </div>

            {/* Quick Ticket Submit */}
            <div className="space-y-2 pt-2 border-t border-slate-100">
              <h4 className="text-xs font-bold text-slate-800">
                {lang === 'ar' ? 'إرسال تذكرة دعم فني' : 'Submit Support Ticket'}
              </h4>
              {supportSent ? (
                <div className="p-3 rounded-xl bg-emerald-50 text-emerald-700 text-xs font-bold border border-emerald-200">
                  {lang === 'ar' ? 'تم استلام تذكرتك بنجاح! سيتواصل معك فريق الدعم خلال وقت قصير.' : 'Ticket received! Our team will respond shortly.'}
                </div>
              ) : (
                <div className="space-y-2">
                  <textarea
                    value={supportMessage}
                    onChange={(e) => setSupportMessage(e.target.value)}
                    rows={3}
                    placeholder={lang === 'ar' ? 'صف المشكلة أو الاستفسار بالتفصيل...' : 'Describe your inquiry or issue...'}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-xs focus:outline-none focus:border-blue-500"
                  />
                  <div className="flex justify-end">
                    <button
                      onClick={() => {
                        if (!supportMessage.trim()) return;
                        setSupportSent(true);
                        setTimeout(() => {
                          setSupportSent(false);
                          setSupportMessage('');
                          setActiveSettingsDialog(null);
                        }, 2500);
                      }}
                      className="px-4 py-2 rounded-xl bg-[#132D54] text-white text-xs font-bold hover:bg-blue-800 transition-colors"
                    >
                      {lang === 'ar' ? 'إرسال التذكرة' : 'Send Ticket'}
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* 6. Modal: حول NEXORA (About) */}
      {activeSettingsDialog === 'about' && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-lg w-full p-6 shadow-2xl border border-slate-100">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 mb-4">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center">
                  <Info className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-slate-900">
                    {lang === 'ar' ? 'حول منصة NEXORA' : 'About NEXORA'}
                  </h3>
                  <p className="text-[11px] text-slate-400">
                    {lang === 'ar' ? 'الرؤية والرسالة والإصدار الحالي' : 'Platform mission, policies, and version'}
                  </p>
                </div>
              </div>
              <button
                onClick={() => setActiveSettingsDialog(null)}
                className="w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 flex items-center justify-center text-slate-500"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="text-center py-4 space-y-2">
              <div className="w-16 h-16 rounded-2xl bg-gradient-to-tr from-sky-400 to-blue-600 text-white font-black text-3xl flex items-center justify-center mx-auto shadow-md">
                N
              </div>
              <h2 className="text-lg font-black text-[#132D54]">NEXORA</h2>
              <p className="text-xs font-bold text-sky-600">{lang === 'ar' ? 'تعلّم بلا حدود' : 'Learn Without Borders'}</p>
              <div className="inline-block px-3 py-1 rounded-full bg-slate-100 text-slate-600 text-[11px] font-semibold">
                الإصدار v2.4.0 (NEXORA Intelligent EdTech)
              </div>
            </div>

            <div className="space-y-3 text-xs text-slate-600 leading-relaxed border-t border-slate-100 pt-3">
              <p>
                {lang === 'ar'
                  ? 'منصة NEXORA هي بيئة تعليمية ذكية متكاملة تجمع نخبة المدرسين والطلاب وأولياء الأمور في فصول تفاعلية مباشرة مع سبورة رقمية متطورة وتقارير تقدم دورية.'
                  : 'NEXORA is an advanced intelligent EdTech ecosystem connecting top educators, students, and parents via interactive classrooms and analytics.'}
              </p>
              <div className="pt-2 flex flex-wrap gap-2 text-[11px] text-blue-600">
                <a href="#privacy" className="hover:underline">
                  {lang === 'ar' ? 'سياسة الخصوصية' : 'Privacy Policy'}
                </a>
                <span>·</span>
                <a href="#terms" className="hover:underline">
                  {lang === 'ar' ? 'شروط الخدمة' : 'Terms of Service'}
                </a>
                <span>·</span>
                <a href="#safety" className="hover:underline">
                  {lang === 'ar' ? 'ميثاق أمان الطلاب' : 'Student Safety'}
                </a>
              </div>
            </div>

            <div className="mt-5 pt-3 border-t border-slate-100 flex justify-end">
              <button
                onClick={() => setActiveSettingsDialog(null)}
                className="px-5 py-2 rounded-xl bg-blue-600 text-white text-xs font-bold hover:bg-blue-700 transition-colors"
              >
                {lang === 'ar' ? 'إغلاق' : 'Close'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* =========================================================================
          CHANGE AVATAR MODAL
      ========================================================================= */}
      {showAvatarModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-md w-full p-6 shadow-2xl border border-slate-100">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 mb-4">
              <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                <Camera className="w-5 h-5 text-blue-600" />
                <span>{lang === 'ar' ? 'تعديل الصورة الشخصية' : 'Change Profile Photo'}</span>
              </h3>
              <button
                onClick={() => setShowAvatarModal(false)}
                className="w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 flex items-center justify-center text-slate-500"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-4">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-2">
                  {lang === 'ar' ? 'اختر صورة من النماذج الجاهزة' : 'Choose a Preset Avatar'}
                </label>
                <div className="grid grid-cols-3 gap-3">
                  {presetAvatars.map((url, i) => (
                    <button
                      key={i}
                      type="button"
                      onClick={() => handleUpdateAvatar(url)}
                      className="relative rounded-2xl overflow-hidden ring-2 ring-transparent hover:ring-blue-500 hover:scale-105 transition-all aspect-square"
                    >
                      <img src={url} alt="preset" className="w-full h-full object-cover" />
                    </button>
                  ))}
                </div>
              </div>

              <div className="pt-2 border-t border-slate-100">
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  {lang === 'ar' ? 'أو أدخل رابط صورة مخصص (URL)' : 'Or enter custom image URL'}
                </label>
                <div className="flex gap-2">
                  <input
                    type="url"
                    placeholder="https://..."
                    value={avatarInputUrl}
                    onChange={(e) => setAvatarInputUrl(e.target.value)}
                    className="flex-1 px-3.5 py-2 rounded-xl border border-slate-200 text-xs focus:outline-none focus:border-blue-500"
                    dir="ltr"
                  />
                  <button
                    type="button"
                    onClick={() => handleUpdateAvatar(avatarInputUrl)}
                    disabled={updatingAvatar || !avatarInputUrl.trim()}
                    className="px-4 py-2 rounded-xl bg-blue-600 text-white text-xs font-bold hover:bg-blue-700 transition-colors disabled:opacity-50"
                  >
                    {updatingAvatar ? (lang === 'ar' ? 'جاري...' : '...') : (lang === 'ar' ? 'تطبيق' : 'Apply')}
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* =========================================================================
          QUICK BOOK LESSON MODAL (When viewing a Teacher)
      ========================================================================= */}
      {showBookingModal && profile && profile.role === 'teacher' && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-lg w-full p-6 shadow-2xl border border-slate-100 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 mb-4">
              <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                <BookOpen className="w-5 h-5 text-blue-600" />
                <span>
                  {lang === 'ar' ? `حجز حصة مع ${profile.fullName}` : `Book a Class with ${profile.fullName}`}
                </span>
              </h3>
              <button
                onClick={() => setShowBookingModal(false)}
                className="w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 flex items-center justify-center text-slate-500"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleBookLesson} className="space-y-4">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  {lang === 'ar' ? 'المادة الدراسية' : 'Subject'}
                </label>
                <select
                  value={bookingSubjectId}
                  onChange={(e) => setBookingSubjectId(Number(e.target.value))}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-xs focus:outline-none focus:border-blue-500"
                >
                  {profile.teacherData?.subjects?.map((sub) => (
                    <option key={sub.id} value={sub.id}>
                      {sub.nameAr} ({sub.gradeNameAr})
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    {lang === 'ar' ? 'تاريخ الحصة' : 'Date'}
                  </label>
                  <input
                    type="date"
                    value={bookingDate}
                    onChange={(e) => setBookingDate(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-xs focus:outline-none focus:border-blue-500"
                    required
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    {lang === 'ar' ? 'وقت البدء' : 'Time'}
                  </label>
                  <input
                    type="time"
                    value={bookingTime}
                    onChange={(e) => setBookingTime(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-xs focus:outline-none focus:border-blue-500"
                    required
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  {lang === 'ar' ? 'نوع الحصة' : 'Lesson Type'}
                </label>
                <div className="grid grid-cols-2 gap-3">
                  <button
                    type="button"
                    onClick={() => setBookingLessonType('individual')}
                    className={`p-3 rounded-2xl border text-xs font-bold flex flex-col items-center gap-1 transition-all ${
                      bookingLessonType === 'individual'
                        ? 'bg-blue-50 border-blue-500 text-blue-700 ring-2 ring-blue-200'
                        : 'border-slate-200 hover:bg-slate-50 text-slate-700'
                    }`}
                  >
                    <span>{lang === 'ar' ? 'حصة فردية (1:1)' : 'Individual (1:1)'}</span>
                    <span className="text-[11px] text-emerald-600 font-semibold">
                      {profile.teacherData?.individualRate || 150} ج.م / ساعة
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setBookingLessonType('group')}
                    className={`p-3 rounded-2xl border text-xs font-bold flex flex-col items-center gap-1 transition-all ${
                      bookingLessonType === 'group'
                        ? 'bg-blue-50 border-blue-500 text-blue-700 ring-2 ring-blue-200'
                        : 'border-slate-200 hover:bg-slate-50 text-slate-700'
                    }`}
                  >
                    <span>{lang === 'ar' ? 'مجموعة صغيرة' : 'Small Group'}</span>
                    <span className="text-[11px] text-emerald-600 font-semibold">
                      {profile.teacherData?.groupRate || 90} ج.م / طالب
                    </span>
                  </button>
                </div>
              </div>

              <div className="pt-2 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowBookingModal(false)}
                  className="px-4 py-2 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-100"
                >
                  {lang === 'ar' ? 'إلغاء' : 'Cancel'}
                </button>
                <button
                  type="submit"
                  disabled={bookingSubmitting}
                  className="px-5 py-2.5 rounded-xl bg-emerald-600 text-white text-xs font-bold hover:bg-emerald-700 transition-colors disabled:opacity-50"
                >
                  {bookingSubmitting ? (lang === 'ar' ? 'جاري التأكيد...' : 'Booking...') : (lang === 'ar' ? 'تأكيد الحجز والدفع' : 'Confirm & Book')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* =========================================================================
          FOLLOWERS & FOLLOWING LIST MODAL
      ========================================================================= */}
      {showFollowModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-md w-full p-6 shadow-2xl border border-slate-100 max-h-[80vh] flex flex-col">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 mb-4 shrink-0">
              <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                <Users className="w-5 h-5 text-blue-600" />
                <span>
                  {showFollowModal === 'followers'
                    ? (lang === 'ar' ? 'قائمة المتابعين' : 'Followers')
                    : (lang === 'ar' ? 'قائمة المتابَعين' : 'Following')}
                </span>
              </h3>
              <button
                onClick={() => setShowFollowModal(null)}
                className="w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 flex items-center justify-center text-slate-500"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto space-y-3 pe-1">
              {loadingFollowList ? (
                <div className="py-8 text-center text-xs text-slate-400">
                  {lang === 'ar' ? 'جاري التحميل...' : 'Loading...'}
                </div>
              ) : followList.length > 0 ? (
                followList.map((u) => (
                  <div
                    key={u.id}
                    className="flex items-center justify-between gap-3 p-2.5 rounded-2xl hover:bg-slate-50 transition-colors"
                  >
                    <button
                      onClick={() => {
                        setShowFollowModal(null);
                        navigate(`/profile/${u.id}`);
                      }}
                      className="flex items-center gap-3 text-start min-w-0 flex-1"
                    >
                      <img
                        src={
                          u.avatarUrl ||
                          'https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?auto=format&fit=crop&w=120&h=120&q=80'
                        }
                        alt={u.fullName}
                        className="w-10 h-10 rounded-full object-cover shrink-0"
                      />
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-slate-900 truncate">{u.fullName}</div>
                        <div className="text-[11px] text-slate-400 truncate">
                          {u.role === 'teacher'
                            ? (lang === 'ar' ? 'معلم' : 'Teacher')
                            : (lang === 'ar' ? 'طالب' : 'Student')}
                        </div>
                      </div>
                    </button>

                    {user && user.id !== u.id && (
                      <button
                        onClick={() => handleToggleFollow(u.id, Boolean(u.isFollowing))}
                        className={`px-3 py-1.5 rounded-xl text-xs font-bold shrink-0 transition-colors ${
                          u.isFollowing
                            ? 'bg-slate-100 text-slate-600 hover:bg-red-50 hover:text-red-600'
                            : 'bg-blue-600 text-white hover:bg-blue-700'
                        }`}
                      >
                        {u.isFollowing ? (lang === 'ar' ? 'متابَع' : 'Following') : (lang === 'ar' ? 'متابعة' : 'Follow')}
                      </button>
                    )}
                  </div>
                ))
              ) : (
                <div className="py-8 text-center text-xs text-slate-400">
                  {lang === 'ar' ? 'لا يوجد مستخدمون في هذه القائمة حالياً.' : 'No users in this list yet.'}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* =========================================================================
          MOBILE BOTTOM NAVIGATION BAR (Matches Reference Mockup)
      ========================================================================= */}
      <nav
        aria-label="Mobile Navigation"
        className="fixed bottom-0 left-0 right-0 z-40 bg-white/95 backdrop-blur-md border-t border-slate-200 shadow-[0_-4px_20px_rgba(0,0,0,0.06)] rounded-t-3xl h-16 px-4 flex items-center justify-around max-w-lg mx-auto md:hidden"
      >
        {/* 1. الرئيسية */}
        <button
          type="button"
          onClick={() => navigate(user ? `/${user.role}?tab=home` : '/')}
          className="flex flex-col items-center justify-center text-slate-400 hover:text-slate-600 transition-colors"
        >
          <Home className="w-5 h-5" />
          <span className="text-[10px] font-semibold mt-1">{lang === 'ar' ? 'الرئيسية' : 'Home'}</span>
        </button>

        {/* 2. الرسائل */}
        <button
          type="button"
          onClick={() => navigate(user ? `/${user.role}?tab=messages` : '/login')}
          className="flex flex-col items-center justify-center text-slate-400 hover:text-slate-600 transition-colors"
        >
          <MessageSquare className="w-5 h-5" />
          <span className="text-[10px] font-semibold mt-1">{lang === 'ar' ? 'الرسائل' : 'Messages'}</span>
        </button>

        {/* 3. البحث */}
        <button
          type="button"
          onClick={() => navigate(user ? `/${user.role}?tab=discover` : '/')}
          className="flex flex-col items-center justify-center text-slate-400 hover:text-slate-600 transition-colors"
        >
          <Search className="w-5 h-5 stroke-[2.2]" />
          <span className="text-[10px] font-semibold mt-1">{lang === 'ar' ? 'البحث' : 'Search'}</span>
        </button>

        {/* 4. الجدول */}
        <button
          type="button"
          onClick={() => navigate(user ? `/${user.role}?tab=calendar` : '/')}
          className="flex flex-col items-center justify-center text-slate-400 hover:text-slate-600 transition-colors"
        >
          <Calendar className="w-5 h-5 stroke-[2]" />
          <span className="text-[10px] font-semibold mt-1">{lang === 'ar' ? 'الجدول' : 'Schedule'}</span>
        </button>

        {/* 5. ملفي (Active) */}
        <button
          type="button"
          onClick={() => navigate('/profile')}
          className="flex flex-col items-center justify-center text-blue-600 font-bold transition-colors relative"
        >
          <User className="w-5 h-5 stroke-[2.5]" />
          <span className="text-[10px] font-bold mt-1 text-blue-600">{lang === 'ar' ? 'ملفي' : 'Profile'}</span>
          <span className="w-6 h-1 rounded-full bg-blue-600 absolute -bottom-1" />
        </button>
      </nav>
    </div>
  );
}
