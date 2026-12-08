import React, { useEffect, useMemo, useRef, useState } from 'react';
import { SocialProfilePage } from '../pages/SocialProfilePage';
import {
  Send,
  CheckCircle2,
  LogOut,
  User,
  ShieldAlert,
  Lock,
  GraduationCap,
  Briefcase,
  Home,
  ChevronDown,
  ChevronUp,
  Users,
  PhoneCall,
  PhoneOff,
  Mic,
  MicOff,
  Trash2,
  Image as ImageIcon,
  Link2,
  UserPlus,
  UserX,
  Search,
  MessageSquare,
  Volume2,
  Play,
  Pause,
  Copy,
  Sparkles,
  BookOpen,
  Calendar,
  X,
  Award,
  UserCheck,
  Clock,
  Star,
} from 'lucide-react';
import { useApp } from '../contexts/AppContext';
import { apiFetch, getAuthToken } from '../lib/api';
import { localizeStatusLabel } from '../lib/notifications';
import type { Grade, Stage } from '../types/nexora';

interface MessageRecord {
  id: number;
  sender_id: number;
  receiver_id: number | null;
  channel_type: 'direct' | 'global_group';
  message_type: 'text' | 'image' | 'voice';
  body: string;
  media_url?: string;
  media_duration?: number;
  attachment_url?: string;
  share_key?: string;
  created_at: string;
  deleted_by_admin: number;
  sender_name?: string;
  sender_role?: string;
  sender_avatar?: string;
  receiver_name?: string;
  receiver_role?: string;
  teacher_rating?: number;
  teacher_rate?: number;
  teacher_verification?: string;
}

interface ChatFriend {
  id: number;
  fullName: string;
  role: string;
  avatarUrl?: string;
  isOnline?: boolean;
  avgRating?: number;
  individualRate?: number;
  lessonDurationMin?: number;
  verificationStatus?: string;
  friendshipDate?: string;
}

// Gentle Web Audio API synthesizer for incoming/outgoing ringtones (zero external mp3 assets needed)
function createRingtoneSynthesizer(): () => void {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return () => {};
    const ctx = new AudioCtx();
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const chime = () => {
      if (stopped) return;
      try {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(523.25, ctx.currentTime); // C5
        osc.frequency.exponentialRampToValueAtTime(659.25, ctx.currentTime + 0.25); // E5
        gain.gain.setValueAtTime(0.12, ctx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.35);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start();
        osc.stop(ctx.currentTime + 0.4);
      } catch {
        // Audio context may be closed
      }
      timer = setTimeout(chime, 2200);
    };

    chime();

    return () => {
      stopped = true;
      if (timer) clearTimeout(timer);
      try {
        ctx.close();
      } catch {
        // ignore
      }
    };
  } catch {
    return () => {};
  }
}

export function MessagesPanel() {
  const { user, lang, refreshUser, navigate } = useApp();

  // Navigation tabs inside Messages Hub: 5 sections
  const [activeTab, setActiveTab] = useState<'global' | 'direct' | 'friends' | 'add_friends' | 'requests'>('global');

  // Friend Requests State
  const [incomingRequests, setIncomingRequests] = useState<Array<{
    requestId: number;
    requestedAt: string;
    userId: number;
    fullName: string;
    role: string;
    avatarUrl?: string;
    username?: string;
  }>>([]);
  const [outgoingRequests, setOutgoingRequests] = useState<Array<{
    requestId: number;
    requestedAt: string;
    userId: number;
    fullName: string;
    role: string;
    avatarUrl?: string;
    username?: string;
  }>>([]);
  const [requestsSubTab, setRequestsSubTab] = useState<'incoming' | 'outgoing'>('incoming');
  const [requestsNotice, setRequestsNotice] = useState<string | null>(null);

  // Social Discovery / Add Friends State
  const [discoveryQuery, setDiscoveryQuery] = useState('');
  const [discoveryRole, setDiscoveryRole] = useState<'all' | 'teacher' | 'student' | 'parent'>('all');
  const [discoveryUsers, setDiscoveryUsers] = useState<Array<{
    id: number;
    fullName: string;
    role: string;
    avatarUrl?: string;
    username?: string;
    bio?: string;
    avgRating?: number;
    individualRate?: number;
    verificationStatus?: string;
    isFollowing: boolean;
    isFriend: boolean;
  }>>([]);
  const [searchingDiscovery, setSearchingDiscovery] = useState(false);

  // Active User Action Modal (when clicking user avatar/name in chat)
  const [activeUserModal, setActiveUserModal] = useState<{
    id: number;
    fullName: string;
    role: string;
    avatarUrl?: string;
    username?: string;
    bio?: string;
    isFollowing?: boolean;
    friendStatus?: 'self' | 'accepted' | 'pending_sent' | 'pending_received' | 'none';
    individualRate?: number;
    avgRating?: number;
  } | null>(null);

  // Messages State
  const [globalMessages, setGlobalMessages] = useState<MessageRecord[]>([]);
  const [directMessages, setDirectMessages] = useState<MessageRecord[]>([]);
  const [friends, setFriends] = useState<ChatFriend[]>([]);
  const [selectedFriendId, setSelectedFriendId] = useState<number>(0);

  // Deep linking and copy highlight state
  const [highlightedMsgId, setHighlightedMsgId] = useState<number | null>(null);
  const [copiedLinkNotice, setCopiedLinkNotice] = useState<string | null>(null);

  // New message input state
  const [body, setBody] = useState('');
  const [sending, setSending] = useState(false);
  const [msgError, setMsgError] = useState<string | null>(null);

  // Image attachment state
  const [selectedImage, setSelectedImage] = useState<string | null>(null);
  const imageInputRef = useRef<HTMLInputElement | null>(null);
  const [viewingImageModal, setViewingImageModal] = useState<string | null>(null);

  // Voice recording state
  const [isRecording, setIsRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const recordIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);

  // Audio playback state
  const [playingAudioId, setPlayingAudioId] = useState<number | null>(null);
  const activeAudioElementRef = useRef<HTMLAudioElement | null>(null);

  // Friends search & add modal
  const [showAddFriendModal, setShowAddFriendModal] = useState(false);
  const [friendSearchQuery, setFriendSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<
    Array<ChatFriend & { isFriend?: boolean }>
  >([]);
  const [searchingFriends, setSearchingFriends] = useState(false);
  const [friendModalNotice, setFriendModalNotice] = useState<string | null>(null);

  // WebRTC 1-on-1 Voice Calling State
  const [callStatus, setCallStatus] = useState<
    'idle' | 'calling' | 'incoming' | 'connected'
  >('idle');
  const [callPartner, setCallPartner] = useState<{
    id: number;
    name: string;
    role?: string;
  } | null>(null);
  const [callDuration, setCallDuration] = useState(0);
  const [isMuted, setIsMuted] = useState(false);
  const callTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const stopRingtoneRef = useRef<(() => void) | null>(null);

  // WebRTC refs
  const pcRef = useRef<RTCPeerConnection | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const remoteAudioRef = useRef<HTMLAudioElement | null>(null);
  const wsRef = useRef<WebSocket | null>(null);

  // Quick Teacher Booking Modal from Chat
  const [bookingTeacherModal, setBookingTeacherModal] = useState<{
    id: number;
    name: string;
    rate: number;
    rating?: number;
  } | null>(null);
  const [bookingDate, setBookingDate] = useState(() => {
    const d = new Date(Date.now() + 86400000 * 2);
    return d.toISOString().slice(0, 10);
  });
  const [bookingTime, setBookingTime] = useState('17:00');
  const [bookingLessonType, setBookingLessonType] = useState<'individual' | 'group'>('individual');
  const [bookingNotice, setBookingNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(
    null
  );
  const [bookingSubmitting, setBookingSubmitting] = useState(false);

  // Message scroll target
  const messagesEndRef = useRef<HTMLDivElement | null>(null);

  // Load chat messages and contacts
  const loadMessages = () => {
    if (!user) return;
    apiFetch<{
      globalMessages: MessageRecord[];
      directMessages: MessageRecord[];
      friends: ChatFriend[];
      contacts: Array<{ id: number; fullName: string; role: string }>;
    }>('/api/messages')
      .then((d) => {
        setGlobalMessages(d.globalMessages || []);
        setDirectMessages(d.directMessages || []);
        setFriends(d.friends || []);
        if (!selectedFriendId && d.friends && d.friends[0]) {
          setSelectedFriendId(d.friends[0].id);
        }
      })
      .catch(() => {});
  };

  const loadRequests = async () => {
    if (!user) return;
    try {
      const d = await apiFetch<{ incoming: any[]; outgoing: any[] }>('/api/friends/requests');
      setIncomingRequests(d.incoming || []);
      setOutgoingRequests(d.outgoing || []);
    } catch {
      // ignore
    }
  };

  const searchDiscovery = async (q: string = discoveryQuery, role: string = discoveryRole) => {
    if (!user) return;
    setSearchingDiscovery(true);
    try {
      const roleParam = role === 'all' ? '' : role;
      const res = await apiFetch<{ users: any[] }>(`/api/social/search?q=${encodeURIComponent(q)}&role=${encodeURIComponent(roleParam)}`);
      setDiscoveryUsers(res.users || []);
    } catch {
      setDiscoveryUsers([]);
    } finally {
      setSearchingDiscovery(false);
    }
  };

  const openUserActionModal = async (senderId: number, senderName: string, senderRole: string, senderAvatar?: string) => {
    if (!user) return;
    if (senderId === user.id) {
      navigate('/profile');
      return;
    }
    setActiveUserModal({
      id: senderId,
      fullName: senderName,
      role: senderRole,
      avatarUrl: senderAvatar,
      username: `user_${senderId}`,
      isFollowing: false,
      friendStatus: 'none',
    });
    try {
      const p = await apiFetch<any>(`/api/profile/${senderId}`);
      setActiveUserModal({
        id: p.id,
        fullName: p.fullName,
        role: p.role,
        avatarUrl: p.avatarUrl,
        username: p.username || `user_${p.id}`,
        bio: p.bio,
        isFollowing: p.relationship?.isFollowing || false,
        friendStatus: p.relationship?.friendStatus || 'none',
        individualRate: p.teacherData?.individualRate,
        avgRating: p.teacherData?.avgRating,
      });
    } catch {
      // fallback
    }
  };

  useEffect(() => {
    loadMessages();
    loadRequests();
  }, [user]);

  // Handle URL parameters (subTab, directUser)
  useEffect(() => {
    const sp = new URLSearchParams(window.location.search);
    const sub = sp.get('subTab') || sp.get('chatTab');
    if (sub && ['global', 'direct', 'friends', 'add_friends', 'requests'].includes(sub)) {
      setActiveTab(sub as any);
      if (sub === 'requests') loadRequests();
      if (sub === 'add_friends') searchDiscovery('', 'all');
    }
    const dUser = sp.get('directUser');
    if (dUser) {
      setActiveTab('direct');
      setSelectedFriendId(Number(dUser));
    }
  }, []);

  // Handle URL deep link query (?msg=... or ?shareKey=...)
  useEffect(() => {
    const sp = new URLSearchParams(window.location.search);
    const msgParam = sp.get('msg') || sp.get('shareKey');
    if (!msgParam || !user) return;

    apiFetch<{
      message: MessageRecord;
      threadId: 'global' | number;
    }>(`/api/messages/by-key/${encodeURIComponent(msgParam)}`)
      .then((res) => {
        if (!res?.message) return;
        const msg = res.message;
        if (msg.channel_type === 'global_group') {
          setActiveTab('global');
        } else {
          setActiveTab('direct');
          const otherId =
            Number(msg.sender_id) === user.id ? Number(msg.receiver_id) : Number(msg.sender_id);
          if (otherId) setSelectedFriendId(otherId);
        }

        setHighlightedMsgId(msg.id);
        setTimeout(() => {
          const el = document.getElementById(`msg-${msg.id}`);
          if (el) {
            el.scrollIntoView({ behavior: 'smooth', block: 'center' });
          }
        }, 300);

        setTimeout(() => {
          setHighlightedMsgId((curr) => (curr === msg.id ? null : curr));
        }, 3800);
      })
      .catch(() => {});
  }, [user]);

  // Connect to /ws/chat WebSocket for real-time messaging, deletion & call signaling
  useEffect(() => {
    if (!user) return;

    const token = getAuthToken();
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsUrl = `${proto}//${window.location.host}/ws/chat?token=${encodeURIComponent(token || '')}`;

    const ws = new WebSocket(wsUrl);
    wsRef.current = ws;

    ws.onmessage = (event) => {
      try {
        const data = JSON.parse(String(event.data)) as Record<string, unknown>;

        if (data.type === 'chat:global_message' && data.message) {
          const newMsg = data.message as MessageRecord;
          setGlobalMessages((prev) => {
            if (prev.some((m) => m.id === newMsg.id)) return prev;
            return [...prev, newMsg];
          });
        } else if (data.type === 'chat:direct_message' && data.message) {
          const newMsg = data.message as MessageRecord;
          setDirectMessages((prev) => {
            if (prev.some((m) => m.id === newMsg.id)) return prev;
            return [...prev, newMsg];
          });
        } else if (data.type === 'chat:deleted' && data.messageId) {
          const delId = Number(data.messageId);
          setGlobalMessages((prev) => prev.filter((m) => m.id !== delId));
          setDirectMessages((prev) => prev.filter((m) => m.id !== delId));
        } else if (data.type === 'call:incoming') {
          setCallStatus('incoming');
          setCallPartner({
            id: Number(data.callerId),
            name: String(data.callerName || 'المتصل'),
            role: String(data.callerRole || ''),
          });
          if (!stopRingtoneRef.current) {
            stopRingtoneRef.current = createRingtoneSynthesizer();
          }
        } else if (data.type === 'call:accepted') {
          if (stopRingtoneRef.current) {
            stopRingtoneRef.current();
            stopRingtoneRef.current = null;
          }
          setCallStatus('connected');
          startCallTimer();
        } else if (data.type === 'call:rejected' || data.type === 'call:ended') {
          teardownCall();
        } else if (data.type === 'call:sdp' && data.sdp) {
          handleIncomingSdp(data.sdp as RTCSessionDescriptionInit, Number(data.fromUserId));
        } else if (data.type === 'call:ice' && data.candidate && pcRef.current) {
          pcRef.current.addIceCandidate(new RTCIceCandidate(data.candidate as RTCIceCandidateInit)).catch(() => {});
        }
      } catch {
        // ignore malformed socket frames
      }
    };

    return () => {
      ws.close();
      teardownCall();
    };
  }, [user]);

  // WebRTC Call Signaling Helpers
  const startCallTimer = () => {
    if (callTimerRef.current) clearInterval(callTimerRef.current);
    setCallDuration(0);
    callTimerRef.current = setInterval(() => {
      setCallDuration((prev) => prev + 1);
    }, 1000);
  };

  const teardownCall = () => {
    if (stopRingtoneRef.current) {
      stopRingtoneRef.current();
      stopRingtoneRef.current = null;
    }
    if (callTimerRef.current) {
      clearInterval(callTimerRef.current);
      callTimerRef.current = null;
    }
    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach((t) => t.stop());
      localStreamRef.current = null;
    }
    if (pcRef.current) {
      pcRef.current.close();
      pcRef.current = null;
    }
    setCallStatus('idle');
    setCallPartner(null);
    setCallDuration(0);
    setIsMuted(false);
  };

  const initializePeerConnection = (targetUserId: number, isInitiator: boolean) => {
    const pc = new RTCPeerConnection({
      iceServers: [{ urls: 'stun:stun.l.google.com:19302' }],
    });
    pcRef.current = pc;

    pc.onicecandidate = (event) => {
      if (event.candidate && wsRef.current?.readyState === WebSocket.OPEN) {
        wsRef.current.send(
          JSON.stringify({
            type: 'call:ice',
            targetUserId,
            candidate: event.candidate,
          })
        );
      }
    };

    pc.ontrack = (event) => {
      if (remoteAudioRef.current && event.streams[0]) {
        remoteAudioRef.current.srcObject = event.streams[0];
        remoteAudioRef.current.play().catch(() => {});
      }
    };

    navigator.mediaDevices
      ?.getUserMedia({ audio: true })
      .then((stream) => {
        localStreamRef.current = stream;
        stream.getTracks().forEach((track) => pc.addTrack(track, stream));

        if (isInitiator) {
          pc.createOffer()
            .then((offer) => pc.setLocalDescription(offer))
            .then(() => {
              if (wsRef.current?.readyState === WebSocket.OPEN) {
                wsRef.current.send(
                  JSON.stringify({
                    type: 'call:sdp',
                    targetUserId,
                    sdp: pc.localDescription,
                  })
                );
              }
            })
            .catch(() => {});
        }
      })
      .catch((err) => {
        console.warn('Microphone access denied:', err);
      });

    return pc;
  };

  const handleIncomingSdp = (sdp: RTCSessionDescriptionInit, fromUserId: number) => {
    if (sdp.type === 'offer') {
      const pc = initializePeerConnection(fromUserId, false);
      pc.setRemoteDescription(new RTCSessionDescription(sdp))
        .then(() => pc.createAnswer())
        .then((answer) => pc.setLocalDescription(answer))
        .then(() => {
          if (wsRef.current?.readyState === WebSocket.OPEN) {
            wsRef.current.send(
              JSON.stringify({
                type: 'call:sdp',
                targetUserId: fromUserId,
                sdp: pc.localDescription,
              })
            );
          }
        })
        .catch(() => {});
    } else if (sdp.type === 'answer' && pcRef.current) {
      pcRef.current.setRemoteDescription(new RTCSessionDescription(sdp)).catch(() => {});
    }
  };

  const initiateVoiceCall = (friend: ChatFriend) => {
    if (!wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) {
      setMsgError(lang === 'ar' ? 'الاتصال غير جاهز حالياً، جاري إعادة المحاولة...' : 'Connection not ready, retrying...');
      return;
    }
    setCallPartner({ id: friend.id, name: friend.fullName, role: friend.role });
    setCallStatus('calling');
    stopRingtoneRef.current = createRingtoneSynthesizer();

    wsRef.current.send(
      JSON.stringify({
        type: 'call:invite',
        targetUserId: friend.id,
      })
    );
    initializePeerConnection(friend.id, true);
  };

  const acceptIncomingCall = () => {
    if (!callPartner || !wsRef.current) return;
    if (stopRingtoneRef.current) {
      stopRingtoneRef.current();
      stopRingtoneRef.current = null;
    }
    setCallStatus('connected');
    startCallTimer();
    wsRef.current.send(
      JSON.stringify({
        type: 'call:accept',
        targetUserId: callPartner.id,
      })
    );
    initializePeerConnection(callPartner.id, false);
  };

  const rejectIncomingCall = () => {
    if (!callPartner || !wsRef.current) return;
    wsRef.current.send(
      JSON.stringify({
        type: 'call:reject',
        targetUserId: callPartner.id,
      })
    );
    teardownCall();
  };

  const hangUpCall = () => {
    if (callPartner && wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(
        JSON.stringify({
          type: 'call:end',
          targetUserId: callPartner.id,
        })
      );
    }
    teardownCall();
  };

  const toggleMuteMic = () => {
    if (localStreamRef.current) {
      const audioTrack = localStreamRef.current.getAudioTracks()[0];
      if (audioTrack) {
        audioTrack.enabled = !audioTrack.enabled;
        setIsMuted(!audioTrack.enabled);
      }
    }
  };

  // Voice Note Recording
  const startVoiceRecording = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mediaRecorder = new MediaRecorder(stream);
      mediaRecorderRef.current = mediaRecorder;
      audioChunksRef.current = [];

      mediaRecorder.ondataavailable = (e) => {
        if (e.data.size > 0) audioChunksRef.current.push(e.data);
      };

      mediaRecorder.start();
      setIsRecording(true);
      setRecordSeconds(0);
      recordIntervalRef.current = setInterval(() => {
        setRecordSeconds((s) => s + 1);
      }, 1000);
    } catch {
      setMsgError(lang === 'ar' ? 'تعذر الوصول إلى الميكروفون. يرجى تفعيل إذن الصوت.' : 'Microphone access denied.');
    }
  };

  const cancelVoiceRecording = () => {
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
      mediaRecorderRef.current.stream.getTracks().forEach((t) => t.stop());
    }
    if (recordIntervalRef.current) clearInterval(recordIntervalRef.current);
    setIsRecording(false);
    setRecordSeconds(0);
    audioChunksRef.current = [];
  };

  const finishAndSendVoiceNote = () => {
    if (!mediaRecorderRef.current || mediaRecorderRef.current.state === 'inactive') return;
    const durSec = recordSeconds;
    if (recordIntervalRef.current) clearInterval(recordIntervalRef.current);

    mediaRecorderRef.current.onstop = () => {
      mediaRecorderRef.current?.stream.getTracks().forEach((t) => t.stop());
      const audioBlob = new Blob(audioChunksRef.current, { type: 'audio/webm' });
      const reader = new FileReader();
      reader.onloadend = () => {
        const base64Audio = reader.result as string;
        sendRawMessage({
          messageType: 'voice',
          body: lang === 'ar' ? `رسالة صوتية (${durSec} ثانية)` : `Voice Note (${durSec}s)`,
          mediaUrl: base64Audio,
          mediaDuration: durSec,
        });
      };
      reader.readAsDataURL(audioBlob);
      setIsRecording(false);
      setRecordSeconds(0);
    };

    mediaRecorderRef.current.stop();
  };

  // Image File Selection
  const handleImageFilePicked = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 8 * 1024 * 1024) {
      setMsgError(lang === 'ar' ? 'حجم الصورة يجب ألا يتجاوز 8 ميجابايت.' : 'Image size must be under 8MB.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      setSelectedImage(reader.result as string);
    };
    reader.readAsDataURL(file);
  };

  // Sending a message
  const sendRawMessage = async (opts: {
    messageType?: 'text' | 'image' | 'voice';
    body?: string;
    mediaUrl?: string;
    mediaDuration?: number;
  }) => {
    setMsgError(null);
    if (!user) {
      setMsgError(lang === 'ar' ? 'يرجى تسجيل الدخول أولاً لإرسال الرسائل.' : 'Please sign in first.');
      return;
    }
    if (activeTab === 'direct' && !selectedFriendId) {
      setMsgError(lang === 'ar' ? 'يرجى اختيار صديق للمحادثة الخاصة.' : 'Please select a contact.');
      return;
    }

    setSending(true);
    try {
      const res = await apiFetch<{ ok: boolean; message: MessageRecord }>('/api/messages', {
        method: 'POST',
        body: JSON.stringify({
          channelType: activeTab === 'global' ? 'global_group' : 'direct',
          receiverId: activeTab === 'global' ? undefined : selectedFriendId,
          messageType: opts.messageType || 'text',
          body: opts.body || '',
          mediaUrl: opts.mediaUrl || '',
          mediaDuration: opts.mediaDuration || 0,
        }),
      });

      if (res?.message) {
        if (activeTab === 'global') {
          setGlobalMessages((prev) => [...prev, res.message]);
        } else {
          setDirectMessages((prev) => [...prev, res.message]);
        }
      }
      setBody('');
      setSelectedImage(null);
      setTimeout(() => {
        messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
      }, 100);
    } catch (err: unknown) {
      const msg =
        err instanceof Error
          ? err.message
          : lang === 'ar'
            ? 'تعذر إرسال الرسالة.'
            : 'Failed to send message.';
      setMsgError(msg);
      await refreshUser();
    } finally {
      setSending(false);
    }
  };

  const handleFormSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!body.trim() && !selectedImage) return;

    if (selectedImage) {
      sendRawMessage({
        messageType: 'image',
        body: body.trim(),
        mediaUrl: selectedImage,
      });
    } else {
      sendRawMessage({
        messageType: 'text',
        body: body.trim(),
      });
    }
  };

  // Copy Per-Message Share Link
  const copyMessageLink = (m: MessageRecord) => {
    const origin = typeof window !== 'undefined' ? window.location.origin : '';
    const shareUrl = `${origin}/messages?msg=${m.id}`;
    navigator.clipboard
      .writeText(shareUrl)
      .then(() => {
        setCopiedLinkNotice(lang === 'ar' ? 'تم نسخ رابط الرسالة بنجاح!' : 'Message link copied!');
        setTimeout(() => setCopiedLinkNotice(null), 3000);
      })
      .catch(() => {
        setCopiedLinkNotice(lang === 'ar' ? 'تعذر نسخ الرابط.' : 'Failed to copy link.');
        setTimeout(() => setCopiedLinkNotice(null), 3000);
      });
  };

  // Friends Search & Add Modal
  const searchFriends = async (query: string) => {
    setSearchingFriends(true);
    setFriendModalNotice(null);
    try {
      const d = await apiFetch<{ users: Array<ChatFriend & { isFriend?: boolean }> }>(
        `/api/friends/search?q=${encodeURIComponent(query)}`
      );
      setSearchResults(d.users || []);
    } catch {
      setSearchResults([]);
    } finally {
      setSearchingFriends(false);
    }
  };

  const addFriend = async (targetUserId: number) => {
    try {
      await apiFetch('/api/friends/add', {
        method: 'POST',
        body: JSON.stringify({ targetUserId }),
      });
      setFriendModalNotice(lang === 'ar' ? 'تمت إضافة الصديق بنجاح!' : 'Friend added successfully!');
      loadMessages();
      searchFriends(friendSearchQuery);
    } catch (err) {
      setFriendModalNotice(
        err instanceof Error ? err.message : lang === 'ar' ? 'تعذر إضافة الصديق.' : 'Failed to add friend.'
      );
    }
  };

  const removeFriend = async (friendId: number) => {
    try {
      await apiFetch(`/api/friends/${friendId}`, { method: 'DELETE' });
      loadMessages();
      if (selectedFriendId === friendId) {
        setSelectedFriendId(0);
      }
    } catch {
      // ignore
    }
  };

  // Quick Teacher Booking handler from chat
  const handleConfirmTeacherBooking = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!bookingTeacherModal || !user) return;
    setBookingNotice(null);
    setBookingSubmitting(true);
    try {
      await apiFetch('/api/student/bookings', {
        method: 'POST',
        body: JSON.stringify({
          teacherId: bookingTeacherModal.id,
          subjectId: 1, // General/Primary subject
          lessonType: bookingLessonType,
          lessonDate: bookingDate,
          startTime: bookingTime,
          durationMin: 60,
          payWithWallet: true, // Will deduct directly from wallet if available
        }),
      });
      setBookingNotice({
        type: 'ok',
        text:
          lang === 'ar'
            ? 'تم حجز الحصة بنجاح مع المعلم! يمكنك مراجعة تفاصيلها في جدولك الدراسي.'
            : 'Lesson booked successfully with teacher! You can review details in your calendar.',
      });
      setTimeout(() => {
        setBookingTeacherModal(null);
        setBookingNotice(null);
      }, 2500);
    } catch (err) {
      setBookingNotice({
        type: 'err',
        text:
          err instanceof Error
            ? err.message
            : lang === 'ar'
              ? 'تعذر إتمام الحجز. يرجى التحقق من الرصيد أو الموعد.'
              : 'Failed to book lesson.',
      });
    } finally {
      setBookingSubmitting(false);
    }
  };

  const currentFriend = useMemo(() => {
    return friends.find((f) => f.id === selectedFriendId);
  }, [friends, selectedFriendId]);

  const activeMessages = useMemo(() => {
    if (activeTab === 'global') return globalMessages;
    return directMessages.filter(
      (m) =>
        (Number(m.sender_id) === user?.id && Number(m.receiver_id) === selectedFriendId) ||
        (Number(m.receiver_id) === user?.id && Number(m.sender_id) === selectedFriendId)
    );
  }, [activeTab, globalMessages, directMessages, user, selectedFriendId]);

  const isRestricted = Boolean(user?.messagingRestricted);

  return (
    <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-xs flex flex-col md:flex-row min-h-[580px] max-h-[800px]">
      {/* Hidden audio element for WebRTC remote caller */}
      <audio ref={remoteAudioRef} autoPlay />

      {/* ================= SIDEBAR: CHANNELS & FRIENDS ================= */}
      <div className="md:w-80 border-b md:border-b-0 md:border-e border-slate-200 bg-slate-50/50 flex flex-col shrink-0">
        {/* Navigation Tabs between 5 Social & Messaging Hub Sections */}
        <div className="p-2 border-b border-slate-200 grid grid-cols-5 gap-1 bg-white">
          <button
            type="button"
            onClick={() => setActiveTab('global')}
            className={`py-2 px-1 rounded-xl text-[11px] font-bold flex flex-col items-center justify-center gap-1 transition-colors ${
              activeTab === 'global' ? 'bg-[#173D6A] text-white shadow-xs' : 'bg-slate-50 text-slate-700 hover:bg-slate-100'
            }`}
            title={lang === 'ar' ? 'المجموعة العامة' : 'Public Chat'}
          >
            <Users className="w-3.5 h-3.5" />
            <span className="truncate">{lang === 'ar' ? 'العامة' : 'Public'}</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('direct')}
            className={`py-2 px-1 rounded-xl text-[11px] font-bold flex flex-col items-center justify-center gap-1 transition-colors ${
              activeTab === 'direct' ? 'bg-[#173D6A] text-white shadow-xs' : 'bg-slate-50 text-slate-700 hover:bg-slate-100'
            }`}
            title={lang === 'ar' ? 'المحادثات الخاصة' : 'Direct Messages'}
          >
            <MessageSquare className="w-3.5 h-3.5" />
            <span className="truncate">{lang === 'ar' ? 'خاصة' : 'Direct'}</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('friends')}
            className={`py-2 px-1 rounded-xl text-[11px] font-bold flex flex-col items-center justify-center gap-1 transition-colors ${
              activeTab === 'friends' ? 'bg-[#173D6A] text-white shadow-xs' : 'bg-slate-50 text-slate-700 hover:bg-slate-100'
            }`}
            title={lang === 'ar' ? 'قائمة الأصدقاء' : 'Friends List'}
          >
            <Users className="w-3.5 h-3.5" />
            <span className="truncate">{lang === 'ar' ? 'الأصدقاء' : 'Friends'}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setActiveTab('add_friends');
              searchDiscovery('', 'all');
            }}
            className={`py-2 px-1 rounded-xl text-[11px] font-bold flex flex-col items-center justify-center gap-1 transition-colors ${
              activeTab === 'add_friends' ? 'bg-[#173D6A] text-white shadow-xs' : 'bg-slate-50 text-slate-700 hover:bg-slate-100'
            }`}
            title={lang === 'ar' ? 'إضافة أصدقاء' : 'Add Friends'}
          >
            <UserPlus className="w-3.5 h-3.5" />
            <span className="truncate">{lang === 'ar' ? 'إضافة' : 'Add'}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setActiveTab('requests');
              loadRequests();
            }}
            className={`py-2 px-1 rounded-xl text-[11px] font-bold flex flex-col items-center justify-center gap-1 transition-colors relative ${
              activeTab === 'requests' ? 'bg-[#173D6A] text-white shadow-xs' : 'bg-slate-50 text-slate-700 hover:bg-slate-100'
            }`}
            title={lang === 'ar' ? 'طلبات الصداقة' : 'Friend Requests'}
          >
            <Clock className="w-3.5 h-3.5" />
            <span className="truncate">{lang === 'ar' ? 'الطلبات' : 'Requests'}</span>
            {incomingRequests.length > 0 && (
              <span className="absolute -top-1 -end-1 w-4 h-4 rounded-full bg-red-500 text-white text-[9px] font-bold flex items-center justify-center">
                {incomingRequests.length}
              </span>
            )}
          </button>
        </div>

        {/* Global Group Overview in Sidebar */}
        {activeTab === 'global' ? (
          <div className="p-4 flex-1 space-y-3 overflow-y-auto">
            <div className="p-3.5 rounded-xl bg-blue-50 border border-blue-200">
              <div className="flex items-center gap-2 text-[#173D6A] font-bold text-xs">
                <Sparkles className="w-4 h-4 text-[#3185D8]" />
                <span>{lang === 'ar' ? 'مجتمع نيكسورا الموحد' : 'NEXORA Unified Community'}</span>
              </div>
              <p className="text-[11px] text-slate-600 mt-1 leading-relaxed">
                {lang === 'ar'
                  ? 'مجموعة عامة تجمع جميع الطلاب والمعلمين وأولياء الأمور للتواصل الأكاديمي، طرح الأسئلة، واكتشاف المعلمين المعتمدين.'
                  : 'An open global space connecting students, verified teachers, and parents for academic collaboration.'}
              </p>
            </div>

            <div className="p-3 rounded-xl bg-white border border-slate-200 space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="text-slate-500 font-medium">
                  {lang === 'ar' ? 'إجمالي الرسائل النشطة' : 'Total Messages'}
                </span>
                <span className="font-bold text-[#173D6A]">{globalMessages.length}</span>
              </div>
              <div className="flex items-center justify-between text-xs">
                <span className="text-slate-500 font-medium">
                  {lang === 'ar' ? 'حالة المراقبة الذكية' : 'Smart Monitoring'}
                </span>
                <span className="font-bold text-emerald-600 flex items-center gap-1">
                  <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                  {lang === 'ar' ? 'نشطة ومؤمّنة' : 'Active & Enforced'}
                </span>
              </div>
            </div>

            <button
              type="button"
              onClick={() => {
                setActiveTab('direct');
                setShowAddFriendModal(true);
              }}
              className="w-full py-2.5 px-3 rounded-xl border border-dashed border-[#3185D8] text-[#3185D8] hover:bg-blue-50 text-xs font-bold flex items-center justify-center gap-1.5 transition-colors"
            >
              <UserPlus className="w-4 h-4" />
              <span>{lang === 'ar' ? 'إضافة أصدقاء للمحادثة الخاصة' : 'Add Friends for 1-on-1 Chat'}</span>
            </button>
          </div>
        ) : (
          /* Friends & 1-on-1 Chats in Sidebar */
          <div className="flex-1 flex flex-col min-h-0">
            <div className="p-3 flex items-center justify-between border-b border-slate-200 bg-white">
              <span className="text-xs font-bold text-slate-600">
                {lang === 'ar' ? `الأصدقاء (${friends.length})` : `Friends (${friends.length})`}
              </span>
              <button
                type="button"
                onClick={() => {
                  setFriendSearchQuery('');
                  setSearchResults([]);
                  setShowAddFriendModal(true);
                  searchFriends('');
                }}
                className="text-xs font-bold text-[#3185D8] hover:text-[#173D6A] inline-flex items-center gap-1"
              >
                <UserPlus className="w-3.5 h-3.5" />
                <span>{lang === 'ar' ? 'إضافة صديق' : 'Add Friend'}</span>
              </button>
            </div>

            <div className="flex-1 p-2 space-y-1 overflow-y-auto">
              {friends.map((f) => {
                const isSelected = selectedFriendId === f.id;
                const roleAr =
                  f.role === 'teacher'
                    ? 'معلم'
                    : f.role === 'student'
                      ? 'طالب'
                      : f.role === 'parent'
                        ? 'ولي أمر'
                        : 'إدارة';
                return (
                  <div
                    key={f.id}
                    className={`w-full group rounded-xl p-2.5 text-start flex items-center justify-between transition-colors cursor-pointer ${
                      isSelected
                        ? 'bg-[#173D6A] text-white shadow-xs'
                        : 'bg-white hover:bg-slate-100 text-[#173D6A] border border-slate-200/80'
                    }`}
                    onClick={() => setSelectedFriendId(f.id)}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="relative shrink-0">
                        <div
                          className={`w-9 h-9 rounded-full flex items-center justify-center text-xs font-bold ${
                            isSelected ? 'bg-white/20 text-white' : 'bg-[#3185D8]/10 text-[#3185D8]'
                          }`}
                        >
                          {f.fullName.slice(0, 2)}
                        </div>
                        <span
                          className={`absolute -bottom-0.5 -end-0.5 w-2.5 h-2.5 rounded-full border-2 ${
                            isSelected ? 'border-[#173D6A]' : 'border-white'
                          } ${f.isOnline ? 'bg-emerald-500' : 'bg-slate-300'}`}
                          title={f.isOnline ? (lang === 'ar' ? 'متصل الآن' : 'Online') : (lang === 'ar' ? 'غير متصل' : 'Offline')}
                        />
                      </div>
                      <div className="min-w-0">
                        <p className="text-xs font-bold truncate leading-tight">{f.fullName}</p>
                        <div className="flex items-center gap-1.5 mt-0.5">
                          <span
                            className={`text-[10px] px-1.5 py-0.2 rounded-md ${
                              isSelected
                                ? 'bg-white/20 text-white'
                                : f.role === 'teacher'
                                  ? 'bg-emerald-50 text-emerald-700'
                                  : 'bg-slate-100 text-slate-600'
                            }`}
                          >
                            {lang === 'ar' ? roleAr : f.role}
                          </span>
                          {f.isOnline && (
                            <span
                              className={`text-[10px] ${
                                isSelected ? 'text-emerald-300' : 'text-emerald-600'
                              }`}
                            >
                              {lang === 'ar' ? 'متصل' : 'Online'}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    <button
                      type="button"
                      title={lang === 'ar' ? 'إزالة الصديق' : 'Remove friend'}
                      onClick={(e) => {
                        e.stopPropagation();
                        if (
                          confirm(
                            lang === 'ar'
                              ? `هل تريد إزالة ${f.fullName} من قائمة الأصدقاء؟`
                              : `Remove ${f.fullName} from friends?`
                          )
                        ) {
                          removeFriend(f.id);
                        }
                      }}
                      className={`p-1.5 rounded-lg opacity-0 group-hover:opacity-100 transition-opacity ${
                        isSelected ? 'hover:bg-white/20 text-white' : 'hover:bg-red-50 text-red-500'
                      }`}
                    >
                      <UserX className="w-3.5 h-3.5" />
                    </button>
                  </div>
                );
              })}

              {friends.length === 0 && (
                <div className="text-center py-10 px-3">
                  <Users className="w-8 h-8 text-slate-300 mx-auto mb-2" />
                  <p className="text-xs font-semibold text-slate-600">
                    {lang === 'ar' ? 'لا يوجد أصدقاء بعد' : 'No friends added yet'}
                  </p>
                  <p className="text-[11px] text-slate-400 mt-1">
                    {lang === 'ar'
                      ? 'أضف زملاء أو معلمين للتواصل الصوتي والمحادثات الخاصة.'
                      : 'Add peers or teachers for private chat & voice calls.'}
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setShowAddFriendModal(true);
                      searchFriends('');
                    }}
                    className="mt-3 px-3 py-1.5 rounded-xl bg-[#173D6A] text-white text-xs font-semibold"
                  >
                    {lang === 'ar' ? 'البحث عن أصدقاء' : 'Find Friends'}
                  </button>
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* ================= DEDICATED TAB VIEWS OR CHAT AREA ================= */}
      {activeTab === 'friends' ? (
        <div className="flex-1 flex flex-col min-w-0 bg-white p-5 overflow-y-auto space-y-4">
          <div className="flex items-center justify-between pb-3 border-b border-slate-100">
            <div>
              <h3 className="text-base font-bold text-[#173D6A] flex items-center gap-2">
                <Users className="w-5 h-5 text-[#2B80EB]" />
                <span>{lang === 'ar' ? 'قائمة أصدقائك في المنصة' : 'My Friends List'}</span>
              </h3>
              <p className="text-xs text-slate-500 mt-0.5 font-mono-num">
                {lang === 'ar' ? `إجمالي الأصدقاء المعتمدين: ${friends.length}` : `Total verified friends: ${friends.length}`}
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setActiveTab('add_friends');
                searchDiscovery('', 'all');
              }}
              className="px-3 py-1.5 rounded-xl bg-[#173D6A] text-white text-xs font-bold hover:bg-[#102C4D] flex items-center gap-1.5"
            >
              <UserPlus className="w-4 h-4" />
              <span>{lang === 'ar' ? '+ إضافة أصدقاء' : '+ Add Friends'}</span>
            </button>
          </div>

          {friends.length > 0 ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {friends.map((f) => (
                <div
                  key={f.id}
                  className="p-4 rounded-2xl border border-slate-200 bg-white hover:border-[#2B80EB] transition-colors flex flex-col justify-between space-y-3"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div
                      onClick={() => navigate(`/profile/${f.id}`)}
                      className="flex items-center gap-3 cursor-pointer group"
                    >
                      <div className="relative">
                        <img
                          src={f.avatarUrl || 'https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?auto=format&fit=crop&w=100&h=100&q=80'}
                          alt={f.fullName}
                          className="w-12 h-12 rounded-2xl object-cover ring-2 ring-slate-100 group-hover:ring-[#2B80EB] transition-all"
                        />
                        <span
                          className={`absolute -bottom-1 -end-1 w-3.5 h-3.5 rounded-full border-2 border-white ${
                            f.isOnline ? 'bg-emerald-500' : 'bg-slate-300'
                          }`}
                        />
                      </div>
                      <div>
                        <div className="flex items-center gap-1">
                          <h4 className="text-sm font-bold text-[#173D6A] group-hover:text-[#2B80EB] group-hover:underline">{f.fullName}</h4>
                          <CheckCircle2 className="w-3.5 h-3.5 text-[#2B80EB]" />
                        </div>
                        <span className="text-[11px] font-bold px-2 py-0.2 rounded-md bg-slate-100 text-slate-600">
                          {f.role === 'teacher' ? (lang === 'ar' ? 'معلم معتمد' : 'Teacher') : f.role === 'student' ? (lang === 'ar' ? 'طالب' : 'Student') : (lang === 'ar' ? 'ولي أمر' : 'Parent')}
                        </span>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        if (confirm(lang === 'ar' ? `هل أنت متأكد من إزالة ${f.fullName} من قائمة الأصدقاء؟` : `Remove ${f.fullName}?`)) {
                          removeFriend(f.id);
                        }
                      }}
                      className="text-slate-400 hover:text-red-500 p-1 rounded-lg"
                      title={lang === 'ar' ? 'إزالة الصديق' : 'Remove friend'}
                    >
                      <UserX className="w-4 h-4" />
                    </button>
                  </div>

                  <div className="flex items-center gap-2 pt-2 border-t border-slate-100">
                    <button
                      type="button"
                      onClick={() => {
                        setActiveTab('direct');
                        setSelectedFriendId(f.id);
                      }}
                      className="flex-1 py-1.5 rounded-xl bg-blue-50 text-[#2B80EB] hover:bg-blue-100 text-xs font-bold transition-colors flex items-center justify-center gap-1.5"
                    >
                      <MessageSquare className="w-3.5 h-3.5" />
                      <span>{lang === 'ar' ? 'مراسلة' : 'Message'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => initiateVoiceCall(f)}
                      className="p-2 rounded-xl bg-emerald-50 text-emerald-700 hover:bg-emerald-100 transition-colors"
                      title={lang === 'ar' ? 'اتصال صوتي' : 'Voice Call'}
                    >
                      <PhoneCall className="w-3.5 h-3.5" />
                    </button>

                    <button
                      type="button"
                      onClick={() => navigate(`/profile/${f.id}`)}
                      className="p-2 rounded-xl border border-slate-200 text-slate-600 hover:bg-slate-50 transition-colors"
                      title={lang === 'ar' ? 'عرض الملف' : 'Profile'}
                    >
                      <User className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="text-center py-16 text-slate-400">
              <Users className="w-12 h-12 mx-auto mb-2 stroke-1" />
              <p className="text-sm font-bold text-slate-600">{lang === 'ar' ? 'لا يوجد لديك أصدقاء بعد' : 'No friends yet'}</p>
              <p className="text-xs text-slate-400 mt-1">{lang === 'ar' ? 'يمكنك البحث عن معلمين أو زملاء وإضافتهم من تبويب "إضافة أصدقاء".' : 'Find friends in Add Friends tab.'}</p>
            </div>
          )}
        </div>
      ) : activeTab === 'add_friends' ? (
        <div className="flex-1 flex flex-col min-w-0 bg-white p-5 overflow-y-auto space-y-4">
          <div className="pb-3 border-b border-slate-100">
            <h3 className="text-base font-bold text-[#173D6A] flex items-center gap-2">
              <UserPlus className="w-5 h-5 text-[#2B80EB]" />
              <span>{lang === 'ar' ? 'استكشاف المستخدمين وإضافة أصدقاء' : 'Discover Users & Add Friends'}</span>
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              {lang === 'ar' ? 'ابحث عن معلمين، طلاب، أو أولياء أمور في منصة NEXORA وتابعهم أو أرسل لهم طلبات صداقة.' : 'Search and connect with students, teachers, and parents.'}
            </p>
          </div>

          <div className="space-y-3">
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute start-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={discoveryQuery}
                onChange={(e) => {
                  setDiscoveryQuery(e.target.value);
                  searchDiscovery(e.target.value, discoveryRole);
                }}
                placeholder={lang === 'ar' ? 'ابحث بالاسم، المعرّف @، أو التخصص...' : 'Search by name, @username, or subject...'}
                className="w-full ps-10 pe-4 py-2.5 rounded-2xl border border-slate-200 text-xs focus:outline-none focus:border-[#2B80EB]"
              />
            </div>

            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
              {(['all', 'teacher', 'student', 'parent'] as const).map((r) => (
                <button
                  key={r}
                  type="button"
                  onClick={() => {
                    setDiscoveryRole(r);
                    searchDiscovery(discoveryQuery, r);
                  }}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-colors ${
                    discoveryRole === r ? 'bg-[#173D6A] text-white shadow-xs' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  {r === 'all'
                    ? (lang === 'ar' ? 'الكل' : 'All')
                    : r === 'teacher'
                    ? (lang === 'ar' ? 'المعلمون' : 'Teachers')
                    : r === 'student'
                    ? (lang === 'ar' ? 'الطلاب' : 'Students')
                    : (lang === 'ar' ? 'أولياء الأمور' : 'Parents')}
                </button>
              ))}
            </div>
          </div>

          {searchingDiscovery ? (
            <div className="py-12 text-center text-xs text-slate-400 font-bold">{lang === 'ar' ? 'جاري البحث...' : 'Searching...'}</div>
          ) : discoveryUsers.length > 0 ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              {discoveryUsers.map((u) => (
                <div key={u.id} className="p-4 rounded-2xl border border-slate-200 bg-white hover:border-[#2B80EB] transition-colors space-y-3 flex flex-col justify-between">
                  <div className="flex items-start gap-3">
                    <img
                      src={u.avatarUrl || 'https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?auto=format&fit=crop&w=100&h=100&q=80'}
                      alt={u.fullName}
                      onClick={() => navigate(`/profile/${u.id}`)}
                      className="w-12 h-12 rounded-2xl object-cover ring-2 ring-slate-100 cursor-pointer shrink-0"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1">
                        <h4
                          onClick={() => navigate(`/profile/${u.id}`)}
                          className="text-xs font-black text-[#173D6A] truncate hover:text-[#2B80EB] cursor-pointer"
                        >
                          {u.fullName}
                        </h4>
                        <CheckCircle2 className="w-3.5 h-3.5 text-[#2B80EB]" />
                      </div>
                      <span className="text-[10px] text-slate-400 font-mono-num">@{u.username || `user_${u.id}`}</span>
                      <div className="mt-0.5">
                        <span className="text-[10px] font-bold px-2 py-0.2 rounded-md bg-blue-50 text-[#2B80EB]">
                          {u.role === 'teacher' ? (lang === 'ar' ? 'معلم' : 'Teacher') : u.role === 'student' ? (lang === 'ar' ? 'طالب' : 'Student') : (lang === 'ar' ? 'ولي أمر' : 'Parent')}
                        </span>
                      </div>
                    </div>
                  </div>

                  {u.bio && <p className="text-[11px] text-slate-600 line-clamp-2 italic">"{u.bio}"</p>}

                  <div className="flex items-center gap-2 pt-2 border-t border-slate-100">
                    <button
                      type="button"
                      onClick={async () => {
                        const isF = u.isFollowing;
                        try {
                          await apiFetch(`/api/users/${u.id}/follow`, { method: isF ? 'DELETE' : 'POST' });
                          setDiscoveryUsers(prev => prev.map(item => item.id === u.id ? { ...item, isFollowing: !isF } : item));
                        } catch {}
                      }}
                      className={`flex-1 py-1.5 rounded-xl text-xs font-bold border transition-colors ${
                        u.isFollowing ? 'bg-slate-100 border-slate-200 text-slate-700' : 'bg-[#173D6A] text-white border-[#173D6A]'
                      }`}
                    >
                      {u.isFollowing ? (lang === 'ar' ? 'يتابع' : 'Following') : (lang === 'ar' ? 'متابعة' : 'Follow')}
                    </button>

                    {!u.isFriend && (
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            await apiFetch(`/api/users/${u.id}/friend-request`, { method: 'POST' });
                            setRequestsNotice(lang === 'ar' ? 'تم إرسال طلب الصداقة بنجاح!' : 'Friend request sent!');
                            setTimeout(() => setRequestsNotice(null), 3000);
                          } catch {}
                        }}
                        className="px-3 py-1.5 rounded-xl bg-blue-50 text-[#2B80EB] hover:bg-blue-100 text-xs font-bold transition-colors"
                        title={lang === 'ar' ? 'إرسال طلب صداقة' : 'Send friend request'}
                      >
                        <UserPlus className="w-3.5 h-3.5" />
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => navigate(`/profile/${u.id}`)}
                      className="px-3 py-1.5 rounded-xl border border-slate-200 text-slate-600 hover:bg-slate-50 text-xs font-bold"
                    >
                      {lang === 'ar' ? 'الملف' : 'Profile'}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="text-center py-12 text-slate-400">
              <Search className="w-10 h-10 mx-auto mb-2 stroke-1" />
              <p className="text-xs font-semibold">{lang === 'ar' ? 'لا توجد نتائج مطابقة لبحثك.' : 'No matching results.'}</p>
            </div>
          )}
        </div>
      ) : activeTab === 'requests' ? (
        <div className="flex-1 flex flex-col min-w-0 bg-white p-5 overflow-y-auto space-y-4">
          <div className="pb-3 border-b border-slate-100">
            <h3 className="text-base font-bold text-[#173D6A] flex items-center gap-2">
              <Clock className="w-5 h-5 text-[#2B80EB]" />
              <span>{lang === 'ar' ? 'طلبات الصداقة المعلقة' : 'Friend Requests Management'}</span>
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              {lang === 'ar' ? 'إدارة الطلبات الواردة إليك من المستخدمين والطلبات الصادرة منك.' : 'Manage pending incoming & outgoing friend requests.'}
            </p>
          </div>

          {requestsNotice && (
            <p className="p-3 rounded-xl bg-emerald-50 text-emerald-800 border border-emerald-200 text-xs font-bold">
              {requestsNotice}
            </p>
          )}

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setRequestsSubTab('incoming')}
              className={`py-2 px-4 rounded-xl text-xs font-bold transition-colors ${
                requestsSubTab === 'incoming' ? 'bg-[#173D6A] text-white shadow-xs' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              {lang === 'ar' ? `الطلبات الواردة (${incomingRequests.length})` : `Incoming (${incomingRequests.length})`}
            </button>
            <button
              type="button"
              onClick={() => setRequestsSubTab('outgoing')}
              className={`py-2 px-4 rounded-xl text-xs font-bold transition-colors ${
                requestsSubTab === 'outgoing' ? 'bg-[#173D6A] text-white shadow-xs' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              {lang === 'ar' ? `الطلبات الصادرة (${outgoingRequests.length})` : `Outgoing (${outgoingRequests.length})`}
            </button>
          </div>

          {requestsSubTab === 'incoming' ? (
            incomingRequests.length > 0 ? (
              <div className="space-y-3">
                {incomingRequests.map((r) => (
                  <div key={r.requestId} className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200 flex items-center justify-between gap-3">
                    <div
                      onClick={() => navigate(`/profile/${r.userId}`)}
                      className="flex items-center gap-3 cursor-pointer group min-w-0"
                    >
                      <img
                        src={r.avatarUrl || 'https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?auto=format&fit=crop&w=80&h=80&q=80'}
                        alt={r.fullName}
                        className="w-11 h-11 rounded-2xl object-cover ring-1 ring-white shrink-0"
                      />
                      <div className="min-w-0">
                        <h4 className="text-xs font-bold text-[#173D6A] group-hover:text-[#2B80EB] group-hover:underline truncate">{r.fullName}</h4>
                        <span className="text-[10px] text-slate-400 font-mono-num block">
                          {new Date(r.requestedAt).toLocaleDateString(lang === 'ar' ? 'ar-EG' : 'en-US')}
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            await apiFetch(`/api/users/${r.userId}/friend-accept`, { method: 'POST' });
                            loadRequests();
                            loadMessages();
                            setRequestsNotice(lang === 'ar' ? 'تم قبول طلب الصداقة بنجاح!' : 'Friend request accepted!');
                            setTimeout(() => setRequestsNotice(null), 3000);
                          } catch {}
                        }}
                        className="px-3.5 py-1.5 rounded-xl bg-[#269B69] text-white text-xs font-bold hover:bg-[#1f8056] shadow-xs flex items-center gap-1"
                      >
                        <UserCheck className="w-3.5 h-3.5" />
                        <span>{lang === 'ar' ? 'قبول' : 'Accept'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            await apiFetch(`/api/users/${r.userId}/friend-reject`, { method: 'POST' });
                            loadRequests();
                          } catch {}
                        }}
                        className="px-3 py-1.5 rounded-xl border border-slate-200 text-slate-600 hover:bg-slate-100 text-xs font-bold"
                      >
                        {lang === 'ar' ? 'رفض' : 'Decline'}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="text-center py-16 text-slate-400">
                <Clock className="w-12 h-12 mx-auto mb-2 stroke-1" />
                <p className="text-xs font-semibold">{lang === 'ar' ? 'لا توجد طلبات صداقة واردة حالياً.' : 'No incoming requests.'}</p>
              </div>
            )
          ) : (
            outgoingRequests.length > 0 ? (
              <div className="space-y-3">
                {outgoingRequests.map((r) => (
                  <div key={r.requestId} className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200 flex items-center justify-between gap-3">
                    <div
                      onClick={() => navigate(`/profile/${r.userId}`)}
                      className="flex items-center gap-3 cursor-pointer group min-w-0"
                    >
                      <img
                        src={r.avatarUrl || 'https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?auto=format&fit=crop&w=80&h=80&q=80'}
                        alt={r.fullName}
                        className="w-11 h-11 rounded-2xl object-cover ring-1 ring-white shrink-0"
                      />
                      <div className="min-w-0">
                        <h4 className="text-xs font-bold text-[#173D6A] group-hover:text-[#2B80EB] group-hover:underline truncate">{r.fullName}</h4>
                        <span className="text-[10px] text-slate-400 font-mono-num block">
                          {new Date(r.requestedAt).toLocaleDateString(lang === 'ar' ? 'ar-EG' : 'en-US')}
                        </span>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          await apiFetch(`/api/users/${r.userId}/friend-cancel`, { method: 'DELETE' });
                          loadRequests();
                        } catch {}
                      }}
                      className="px-3 py-1.5 rounded-xl border border-red-200 text-red-600 hover:bg-red-50 text-xs font-bold"
                    >
                      {lang === 'ar' ? 'إلغاء الطلب' : 'Cancel'}
                    </button>
                  </div>
                ))}
              </div>
            ) : (
              <div className="text-center py-16 text-slate-400">
                <Clock className="w-12 h-12 mx-auto mb-2 stroke-1" />
                <p className="text-xs font-semibold">{lang === 'ar' ? 'لا توجد طلبات صداقة صادرة معلقة.' : 'No outgoing requests.'}</p>
              </div>
            )
          )}
        </div>
      ) : (
      /* ================= MAIN CHAT AREA ================= */
      <div className="flex-1 flex flex-col min-w-0 bg-white">
        {/* Chat Header */}
        <div className="p-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3 bg-white">
          <div className="flex items-center gap-3 min-w-0">
            {activeTab === 'global' ? (
              <>
                <div className="w-10 h-10 rounded-xl bg-[#173D6A] text-white flex items-center justify-center shrink-0 shadow-xs">
                  <Users className="w-5 h-5" />
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="text-sm font-bold text-[#173D6A]">
                      {lang === 'ar' ? 'المجموعة العامة لنيكسورا' : 'NEXORA Global Community'}
                    </h3>
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-blue-50 text-[#3185D8] border border-blue-200">
                      {lang === 'ar' ? 'عام للجميع' : 'Public'}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-500">
                    {lang === 'ar'
                      ? 'محادثة موحدة لجميع مستخدمي المنصة · تواصل فوري ومساعدة أكاديمية'
                      : 'Open conversation for all platform members · Instant academic help'}
                  </p>
                </div>
              </>
            ) : currentFriend ? (
              <>
                <div className="relative">
                  <div className="w-10 h-10 rounded-xl bg-[#3185D8]/10 text-[#3185D8] flex items-center justify-center font-bold text-sm">
                    {currentFriend.fullName.slice(0, 2)}
                  </div>
                  <span
                    className={`absolute -bottom-0.5 -end-0.5 w-3 h-3 rounded-full border-2 border-white ${
                      currentFriend.isOnline ? 'bg-emerald-500' : 'bg-slate-300'
                    }`}
                  />
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="text-sm font-bold text-[#173D6A]">{currentFriend.fullName}</h3>
                    <span
                      className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                        currentFriend.role === 'teacher'
                          ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                          : 'bg-slate-100 text-slate-600'
                      }`}
                    >
                      {currentFriend.role === 'teacher'
                        ? lang === 'ar'
                          ? 'معلم معتمد'
                          : 'Verified Teacher'
                        : currentFriend.role === 'student'
                          ? lang === 'ar'
                            ? 'طالب'
                            : 'Student'
                          : lang === 'ar'
                            ? 'ولي أمر'
                            : 'Parent'}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-500">
                    {currentFriend.isOnline
                      ? lang === 'ar'
                        ? 'متصل الآن عبر المنصة'
                        : 'Active on platform now'
                      : lang === 'ar'
                        ? 'غير متصل حالياً'
                        : 'Offline'}
                  </p>
                </div>
              </>
            ) : (
              <p className="text-xs text-slate-400 font-medium">
                {lang === 'ar' ? 'اختر صديقاً لبدء المحادثة' : 'Select a friend to begin'}
              </p>
            )}
          </div>

          {/* Chat Actions: Voice Calling & Direct Booking for Teachers */}
          <div className="flex items-center gap-2">
            {activeTab === 'direct' && currentFriend && (
              <>
                {/* 1-on-1 Voice Call Button */}
                <button
                  type="button"
                  onClick={() => initiateVoiceCall(currentFriend)}
                  className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-xs transition-colors"
                >
                  <PhoneCall className="w-3.5 h-3.5" />
                  <span>{lang === 'ar' ? 'اتصال صوتي' : 'Voice Call'}</span>
                </button>

                {/* Direct Booking Button if contact is a teacher */}
                {currentFriend.role === 'teacher' && user?.role === 'student' && (
                  <button
                    type="button"
                    onClick={() =>
                      setBookingTeacherModal({
                        id: currentFriend.id,
                        name: currentFriend.fullName,
                        rate: currentFriend.individualRate || 250,
                        rating: currentFriend.avgRating || 4.9,
                      })
                    }
                    className="px-3 py-1.5 rounded-xl bg-[#173D6A] hover:bg-[#102A4E] text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-xs transition-colors"
                  >
                    <BookOpen className="w-3.5 h-3.5" />
                    <span>{lang === 'ar' ? 'حجز حصة مع المعلم' : 'Book Lesson'}</span>
                  </button>
                )}
              </>
            )}
          </div>
        </div>

        {/* Active Call Floating Overlay */}
        {callStatus === 'connected' && (
          <div className="bg-emerald-700 text-white px-4 py-2.5 flex items-center justify-between text-xs font-semibold shadow-inner">
            <div className="flex items-center gap-2">
              <span className="w-2.5 h-2.5 rounded-full bg-emerald-300 animate-ping" />
              <span>
                {lang === 'ar'
                  ? `مكالمة صوتية جارية مع: ${callPartner?.name || ''}`
                  : `Active voice call with ${callPartner?.name || ''}`}
              </span>
              <span className="font-mono-num bg-emerald-800/60 px-2 py-0.5 rounded-lg text-emerald-200">
                {String(Math.floor(callDuration / 60)).padStart(2, '0')}:
                {String(callDuration % 60).padStart(2, '0')}
              </span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={toggleMuteMic}
                className={`p-1.5 rounded-lg ${isMuted ? 'bg-red-500 text-white' : 'bg-white/20 text-white'}`}
                title={isMuted ? (lang === 'ar' ? 'إلغاء كتم الصوت' : 'Unmute') : (lang === 'ar' ? 'كتم المايك' : 'Mute')}
              >
                {isMuted ? <MicOff className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5" />}
              </button>
              <button
                type="button"
                onClick={hangUpCall}
                className="px-3 py-1 rounded-lg bg-red-600 hover:bg-red-700 text-white font-bold flex items-center gap-1"
              >
                <PhoneOff className="w-3.5 h-3.5" />
                <span>{lang === 'ar' ? 'إنهاء المكالمة' : 'Hang Up'}</span>
              </button>
            </div>
          </div>
        )}

        {/* Call Outgoing Ringing Modal / Banner */}
        {callStatus === 'calling' && (
          <div className="bg-amber-50 border-b border-amber-200 p-3 flex items-center justify-between text-xs text-amber-900">
            <div className="flex items-center gap-2">
              <Volume2 className="w-4 h-4 text-amber-600 animate-pulse" />
              <span>
                {lang === 'ar'
                  ? `جارٍ الاتصال بـ ${callPartner?.name || ''}... في انتظار الرد`
                  : `Calling ${callPartner?.name || ''}... waiting for answer`}
              </span>
            </div>
            <button
              type="button"
              onClick={hangUpCall}
              className="px-3 py-1 rounded-lg bg-red-600 text-white font-bold text-xs"
            >
              {lang === 'ar' ? 'إلغاء' : 'Cancel'}
            </button>
          </div>
        )}

        {/* Incoming Call Dialog */}
        {callStatus === 'incoming' && (
          <div className="bg-blue-600 text-white p-3.5 flex flex-wrap items-center justify-between gap-3 animate-pulse">
            <div className="flex items-center gap-2.5">
              <PhoneCall className="w-5 h-5 text-white animate-bounce" />
              <div>
                <p className="text-xs font-bold">
                  {lang === 'ar' ? 'مكالمة صوتية واردة!' : 'Incoming Voice Call!'}
                </p>
                <p className="text-[11px] text-blue-100">
                  {lang === 'ar'
                    ? `${callPartner?.name || ''} يرغب في إجراء محادثة صوتية معك.`
                    : `${callPartner?.name || ''} is calling you.`}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={acceptIncomingCall}
                className="px-4 py-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-white text-xs font-bold flex items-center gap-1.5 shadow-sm"
              >
                <PhoneCall className="w-3.5 h-3.5" />
                <span>{lang === 'ar' ? 'قبول' : 'Accept'}</span>
              </button>
              <button
                type="button"
                onClick={rejectIncomingCall}
                className="px-3 py-1.5 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-bold"
              >
                {lang === 'ar' ? 'رفض' : 'Decline'}
              </button>
            </div>
          </div>
        )}

        {/* Off-platform messaging restriction banner */}
        {isRestricted && (
          <div className="m-3 p-3 rounded-xl bg-red-50 border border-red-200 flex items-start gap-2 text-xs text-red-800">
            <ShieldAlert className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
            <span>
              {lang === 'ar'
                ? 'تم تقييد صلاحية المراسلة الخاصة بك مؤقتاً بواسطة نظام الأمان بسبب مخالفة سياسة منع التواصل خارج المنصة.'
                : 'Messaging privileges restricted due to off-platform contact policy violations.'}
            </span>
          </div>
        )}

        {/* Toast Notification for copied link */}
        {copiedLinkNotice && (
          <div className="m-2 p-2 rounded-xl bg-emerald-50 border border-emerald-200 text-center text-xs font-bold text-emerald-800 flex items-center justify-center gap-1.5">
            <CheckCircle2 className="w-4 h-4 text-emerald-600" />
            <span>{copiedLinkNotice}</span>
          </div>
        )}

        {/* ================= MESSAGES FEED ================= */}
        <div className="flex-1 p-4 space-y-4 overflow-y-auto max-h-[460px]">
          {activeMessages.map((m) => {
            const isMine = Number(m.sender_id) === user?.id;
            const isTargetHighlight = highlightedMsgId === m.id;
            const isTeacherSender = m.sender_role === 'teacher';

            return (
              <div
                key={m.id}
                id={`msg-${m.id}`}
                className={`flex flex-col transition-all duration-300 ${
                  isMine ? 'items-end' : 'items-start'
                }`}
              >
                {/* Sender Avatar, Name & Role Header */}
                <div className="flex items-center gap-1.5 mb-1 text-[11px] text-slate-500 px-1">
                  <button
                    type="button"
                    onClick={() => {
                      if (isMine) {
                        navigate('/profile');
                      } else {
                        openUserActionModal(m.sender_id, m.sender_name || '', m.sender_role || '', m.sender_avatar);
                      }
                    }}
                    className="flex items-center gap-1.5 hover:opacity-80 transition-opacity cursor-pointer group text-start"
                    title={lang === 'ar' ? 'عرض خيارات المستخدم والملف الشخصي' : 'View user actions & profile'}
                  >
                    <img
                      src={m.sender_avatar || 'https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?auto=format&fit=crop&w=64&h=64&q=80'}
                      alt={m.sender_name || 'User'}
                      className="w-5 h-5 rounded-full object-cover ring-1 ring-slate-200"
                    />
                    <span className="font-bold text-[#173D6A] group-hover:text-[#2B80EB] group-hover:underline">
                      {m.sender_name || (isMine ? (lang === 'ar' ? 'أنت' : 'You') : '')}
                    </span>
                  </button>
                  {m.sender_role && (
                    <span
                      className={`text-[9px] px-1.5 py-0.2 rounded-md ${
                        isTeacherSender
                          ? 'bg-emerald-50 text-emerald-700 font-bold'
                          : 'bg-slate-100 text-slate-500'
                      }`}
                    >
                      {m.sender_role === 'teacher'
                        ? lang === 'ar'
                          ? 'معلم معتمد'
                          : 'Teacher'
                        : m.sender_role === 'student'
                          ? lang === 'ar'
                            ? 'طالب'
                            : 'Student'
                          : lang === 'ar'
                            ? 'ولي أمر'
                            : 'Parent'}
                    </span>
                  )}
                  <span className="text-slate-400 font-mono-num">{String(m.created_at).slice(11, 16)}</span>
                </div>

                {/* Message Bubble */}
                <div
                  className={`relative group max-w-[85%] sm:max-w-[70%] rounded-2xl px-4 py-3 text-sm shadow-xs ${
                    isTargetHighlight
                      ? 'ring-4 ring-[#2B80EB] bg-blue-100 text-[#173D6A] animate-pulse'
                      : isMine
                        ? 'bg-[#173D6A] text-white rounded-te-xs'
                        : 'bg-[#F5F7FA] text-[#173D6A] border border-slate-200/80 rounded-ts-xs'
                  }`}
                >
                  {/* Text Content */}
                  {m.body && <p className="leading-relaxed whitespace-pre-wrap">{m.body}</p>}

                  {/* Image Attachment Preview */}
                  {m.message_type === 'image' && m.media_url && (
                    <div className="mt-2">
                      <img
                        src={m.media_url}
                        alt="attachment"
                        onClick={() => setViewingImageModal(m.media_url || null)}
                        className="max-h-56 max-w-full rounded-xl object-cover cursor-pointer hover:opacity-90 transition-opacity border border-black/10"
                      />
                    </div>
                  )}

                  {/* Voice Note Audio Player */}
                  {m.message_type === 'voice' && m.media_url && (
                    <div className="mt-2 p-2.5 rounded-xl bg-black/10 flex items-center gap-3">
                      <button
                        type="button"
                        onClick={() => {
                          if (playingAudioId === m.id) {
                            activeAudioElementRef.current?.pause();
                            setPlayingAudioId(null);
                          } else {
                            if (activeAudioElementRef.current) {
                              activeAudioElementRef.current.pause();
                            }
                            const audio = new Audio(m.media_url);
                            activeAudioElementRef.current = audio;
                            audio.onended = () => setPlayingAudioId(null);
                            audio.play().catch(() => {});
                            setPlayingAudioId(m.id);
                          }
                        }}
                        className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 ${
                          isMine ? 'bg-white text-[#173D6A]' : 'bg-[#173D6A] text-white'
                        }`}
                      >
                        {playingAudioId === m.id ? (
                          <Pause className="w-4 h-4" />
                        ) : (
                          <Play className="w-4 h-4 ms-0.5" />
                        )}
                      </button>

                      <div className="flex-1 min-w-0">
                        <div className="h-1.5 w-full bg-black/20 rounded-full overflow-hidden">
                          <div
                            className={`h-full ${
                              playingAudioId === m.id ? 'w-full animate-pulse bg-[#3185D8]' : 'w-1/3 bg-white/60'
                            }`}
                          />
                        </div>
                        <div className="flex justify-between items-center text-[10px] mt-1 opacity-80 font-mono-num">
                          <span>{lang === 'ar' ? 'رسالة صوتية' : 'Voice Note'}</span>
                          <span>{m.media_duration ? `${m.media_duration}s` : ''}</span>
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Teacher Quick-Booking Card if message from teacher and viewer is student */}
                  {isTeacherSender && user?.role === 'student' && !isMine && (
                    <div className="mt-2.5 pt-2 border-t border-slate-200/60 flex items-center justify-between gap-2">
                      <span className="text-[11px] text-emerald-800 font-bold inline-flex items-center gap-1">
                        <Award className="w-3.5 h-3.5 text-emerald-600" />
                        <span>
                          {m.teacher_rate ? `${m.teacher_rate} ج.م / حصة` : (lang === 'ar' ? 'معلم معتمد' : 'Verified')}
                        </span>
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          setBookingTeacherModal({
                            id: m.sender_id,
                            name: m.sender_name || (lang === 'ar' ? 'المعلم' : 'Teacher'),
                            rate: m.teacher_rate || 250,
                            rating: m.teacher_rating || 4.9,
                          })
                        }
                        className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold shadow-xs inline-flex items-center gap-1"
                      >
                        <Calendar className="w-3 h-3" />
                        <span>{lang === 'ar' ? 'حجز حصة' : 'Book'}</span>
                      </button>
                    </div>
                  )}

                  {/* Copy Message Link Button */}
                  <button
                    type="button"
                    onClick={() => copyMessageLink(m)}
                    title={lang === 'ar' ? 'نسخ رابط خاص لهذه الرسالة' : 'Copy shareable deep link to this message'}
                    className={`absolute top-2 ${
                      isMine ? '-start-7 text-slate-400 hover:text-[#173D6A]' : '-end-7 text-slate-400 hover:text-[#173D6A]'
                    } opacity-0 group-hover:opacity-100 transition-opacity p-1`}
                  >
                    <Link2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            );
          })}

          {activeMessages.length === 0 && (
            <div className="text-center py-16">
              <MessageSquare className="w-10 h-10 text-slate-300 mx-auto mb-2" />
              <p className="text-sm font-semibold text-slate-600">
                {activeTab === 'global'
                  ? lang === 'ar'
                    ? 'لا توجد رسائل في المجموعة العامة بعد'
                    : 'No global messages yet'
                  : lang === 'ar'
                    ? 'ابدأ المحادثة مع صديقك الآن'
                    : 'Start the conversation'}
              </p>
              <p className="text-xs text-slate-400 mt-1">
                {lang === 'ar'
                  ? 'اكتب رسالتك أو أرسل تسجيلاً صوتياً أو صورة داخل المنصة.'
                  : 'Send text, audio voice notes, or image attachments securely.'}
              </p>
            </div>
          )}

          <div ref={messagesEndRef} />
        </div>

        {/* Selected Image Thumbnail Preview before send */}
        {selectedImage && (
          <div className="mx-3 p-2 bg-slate-50 border border-slate-200 rounded-xl flex items-center justify-between">
            <div className="flex items-center gap-2">
              <img src={selectedImage} alt="preview" className="w-12 h-12 rounded-lg object-cover border" />
              <span className="text-xs text-slate-600 font-medium">
                {lang === 'ar' ? 'تم اختيار صورة للإرسال' : 'Image ready to send'}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setSelectedImage(null)}
              className="p-1 rounded-lg text-red-500 hover:bg-red-50"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Security Warning or Message Error Alert */}
        {msgError && (
          <div
            role="alert"
            className="mx-3 mb-2 p-2.5 rounded-xl bg-red-50 border border-red-200 flex items-start gap-2 text-xs text-red-700 font-semibold"
          >
            <ShieldAlert className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
            <span>{msgError}</span>
          </div>
        )}

        {/* ================= INPUT BAR ================= */}
        {isRecording ? (
          /* Live Voice Recording Bar */
          <div className="p-3 border-t border-slate-200 bg-red-50 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <span className="w-3 h-3 rounded-full bg-red-500 animate-ping" />
              <span className="text-xs font-bold text-red-800">
                {lang === 'ar' ? 'جارٍ تسجيل رسالة صوتية...' : 'Recording voice note...'}
              </span>
              <span className="font-mono-num text-xs font-bold bg-white px-2 py-0.5 rounded-lg border border-red-200 text-red-700">
                {String(Math.floor(recordSeconds / 60)).padStart(2, '0')}:
                {String(recordSeconds % 60).padStart(2, '0')}
              </span>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={cancelVoiceRecording}
                className="p-2 rounded-xl border border-red-200 text-red-600 hover:bg-red-100 text-xs font-bold flex items-center gap-1"
              >
                <Trash2 className="w-4 h-4" />
                <span>{lang === 'ar' ? 'إلغاء' : 'Cancel'}</span>
              </button>
              <button
                type="button"
                onClick={finishAndSendVoiceNote}
                className="px-4 py-2 rounded-xl bg-red-600 text-white text-xs font-bold flex items-center gap-1.5 shadow-xs hover:bg-red-700"
              >
                <Send className="w-4 h-4" />
                <span>{lang === 'ar' ? 'إرسال التسجيل' : 'Send Voice Note'}</span>
              </button>
            </div>
          </div>
        ) : (
          /* Standard Message Input Form */
          <form onSubmit={handleFormSubmit} className="p-3 border-t border-slate-200 flex items-center gap-2">
            {/* Hidden file input for images */}
            <input
              type="file"
              ref={imageInputRef}
              accept="image/*"
              className="hidden"
              onChange={handleImageFilePicked}
            />

            {/* Attach Image Button */}
            <button
              type="button"
              disabled={isRestricted || sending}
              onClick={() => imageInputRef.current?.click()}
              title={lang === 'ar' ? 'إرفاق صورة' : 'Attach image'}
              className="p-2.5 rounded-xl border border-slate-200 text-slate-600 hover:bg-slate-100 hover:text-[#173D6A] disabled:opacity-40 transition-colors"
            >
              <ImageIcon className="w-4 h-4" />
            </button>

            {/* Voice Note Button */}
            <button
              type="button"
              disabled={isRestricted || sending}
              onClick={startVoiceRecording}
              title={lang === 'ar' ? 'تسجيل رسالة صوتية' : 'Record voice note'}
              className="p-2.5 rounded-xl border border-slate-200 text-slate-600 hover:bg-red-50 hover:text-red-600 disabled:opacity-40 transition-colors"
            >
              <Mic className="w-4 h-4" />
            </button>

            {/* Text Input */}
            <input
              type="text"
              value={body}
              disabled={isRestricted}
              onChange={(e) => setBody(e.target.value)}
              placeholder={
                isRestricted
                  ? lang === 'ar'
                    ? 'تم تقييد الإرسال مؤقتاً بواسطة الأمان'
                    : 'Messaging temporarily restricted'
                  : activeTab === 'global'
                    ? lang === 'ar'
                      ? 'اكتب رسالة في المجموعة العامة لنيكسورا...'
                      : 'Post a message in NEXORA Global Community...'
                    : lang === 'ar'
                      ? 'اكتب رسالتك داخل المنصة...'
                      : 'Type a message inside the platform...'
              }
              className="flex-1 px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:border-[#3185D8] disabled:bg-slate-100 disabled:text-slate-400"
            />

            {/* Send Button */}
            <button
              type="submit"
              disabled={(!body.trim() && !selectedImage) || !user || isRestricted || sending}
              className="px-4 py-2.5 rounded-xl bg-[#173D6A] text-white text-sm font-semibold inline-flex items-center gap-1.5 hover:bg-[#102A4E] transition-colors disabled:opacity-50 shadow-xs"
            >
              <Send className="w-4 h-4" />
              <span>{lang === 'ar' ? 'إرسال' : 'Send'}</span>
            </button>
          </form>
        )}
      </div>
      )}

      {/* ================= MODAL: SEARCH & ADD FRIENDS ================= */}
      {showAddFriendModal && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-5 space-y-4 shadow-xl border border-slate-200">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-[#173D6A]">
                {lang === 'ar' ? 'إضافة أصدقاء للمحادثة الخاصة' : 'Add Friends for 1-on-1 Chat'}
              </h3>
              <button
                type="button"
                onClick={() => setShowAddFriendModal(false)}
                className="p-1 rounded-lg hover:bg-slate-100 text-slate-500"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <p className="text-xs text-slate-500">
              {lang === 'ar'
                ? 'ابحث بالاسم عن معلمين أو زملاء لإضافتهم إلى قائمة أصدقائك لبدء المحادثات الخاصة والمكالمات الصوتية.'
                : 'Search for teachers or peers to add to your private contacts.'}
            </p>

            {friendModalNotice && (
              <p className="text-xs font-semibold p-2.5 rounded-xl bg-emerald-50 text-emerald-800 border border-emerald-200">
                {friendModalNotice}
              </p>
            )}

            <div className="relative">
              <input
                type="text"
                value={friendSearchQuery}
                onChange={(e) => {
                  setFriendSearchQuery(e.target.value);
                  searchFriends(e.target.value);
                }}
                placeholder={lang === 'ar' ? 'ابحث بالاسم أو البريد...' : 'Search by name or email...'}
                className="w-full ps-9 pe-3.5 py-2.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:border-[#3185D8]"
              />
              <Search className="w-4 h-4 text-slate-400 absolute start-3 top-3" />
            </div>

            <div className="max-h-60 overflow-y-auto space-y-2">
              {searchResults.map((u) => (
                <div
                  key={u.id}
                  className="p-2.5 rounded-xl border border-slate-200 flex items-center justify-between gap-2"
                >
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-[#173D6A] truncate">{u.fullName}</p>
                    <div className="flex items-center gap-1.5 mt-0.5">
                      <span className="text-[10px] px-1.5 py-0.2 rounded-md bg-slate-100 text-slate-600">
                        {u.role === 'teacher'
                          ? lang === 'ar'
                            ? 'معلم'
                            : 'Teacher'
                          : u.role === 'student'
                            ? lang === 'ar'
                              ? 'طالب'
                              : 'Student'
                            : lang === 'ar'
                              ? 'ولي أمر'
                              : 'Parent'}
                      </span>
                      {u.individualRate && (
                        <span className="text-[10px] font-mono-num text-emerald-700 font-bold">
                          {u.individualRate} ج.م
                        </span>
                      )}
                    </div>
                  </div>

                  {u.isFriend ? (
                    <span className="text-[11px] font-bold text-emerald-600 px-2 py-1 bg-emerald-50 rounded-lg">
                      {lang === 'ar' ? 'صديق مضاف' : 'Friend'}
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => addFriend(u.id)}
                      className="px-3 py-1.5 rounded-xl bg-[#173D6A] hover:bg-[#102A4E] text-white text-xs font-bold inline-flex items-center gap-1"
                    >
                      <UserPlus className="w-3.5 h-3.5" />
                      <span>{lang === 'ar' ? 'إضافة' : 'Add'}</span>
                    </button>
                  )}
                </div>
              ))}

              {!searchingFriends && searchResults.length === 0 && (
                <p className="text-center text-xs text-slate-400 py-6">
                  {lang === 'ar' ? 'لا توجد نتائج مطابقة' : 'No matching users found'}
                </p>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ================= MODAL: QUICK TEACHER BOOKING FROM CHAT ================= */}
      {bookingTeacherModal && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 space-y-4 shadow-xl border border-slate-200">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold text-[#173D6A]">
                  {lang === 'ar' ? 'حجز حصة مباشرة مع المعلم' : 'Book Lesson with Teacher'}
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  {bookingTeacherModal.name} · {bookingTeacherModal.rate} ج.م
                </p>
              </div>
              <button
                type="button"
                onClick={() => setBookingTeacherModal(null)}
                className="p-1 rounded-lg hover:bg-slate-100 text-slate-500"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {bookingNotice && (
              <p
                className={`text-xs p-3 rounded-xl font-medium ${
                  bookingNotice.type === 'ok'
                    ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                    : 'bg-red-50 text-red-700 border border-red-200'
                }`}
              >
                {bookingNotice.text}
              </p>
            )}

            <form onSubmit={handleConfirmTeacherBooking} className="space-y-3.5">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  {lang === 'ar' ? 'نوع الحصة' : 'Lesson Type'}
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setBookingLessonType('individual')}
                    className={`py-2 px-3 rounded-xl text-xs font-bold border transition-colors ${
                      bookingLessonType === 'individual'
                        ? 'bg-[#173D6A] text-white border-[#173D6A]'
                        : 'bg-white text-slate-700 border-slate-200'
                    }`}
                  >
                    {lang === 'ar' ? 'حصة فردية خاصة' : '1-on-1 Individual'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setBookingLessonType('group')}
                    className={`py-2 px-3 rounded-xl text-xs font-bold border transition-colors ${
                      bookingLessonType === 'group'
                        ? 'bg-[#173D6A] text-white border-[#173D6A]'
                        : 'bg-white text-slate-700 border-slate-200'
                    }`}
                  >
                    {lang === 'ar' ? 'حصة جماعية' : 'Group Lesson'}
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    {lang === 'ar' ? 'تاريخ الحصة' : 'Lesson Date'}
                  </label>
                  <input
                    type="date"
                    required
                    value={bookingDate}
                    onChange={(e) => setBookingDate(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    {lang === 'ar' ? 'موعد البدء' : 'Start Time'}
                  </label>
                  <input
                    type="time"
                    required
                    value={bookingTime}
                    onChange={(e) => setBookingTime(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs"
                  />
                </div>
              </div>

              <div className="p-3 rounded-xl bg-blue-50 border border-blue-200 text-xs text-[#173D6A]">
                <p className="font-bold">{lang === 'ar' ? 'الدفع والخصم التلقائي' : 'Payment Method'}</p>
                <p className="text-[11px] text-slate-600 mt-0.5">
                  {lang === 'ar'
                    ? 'سيتم الخصم مباشرة من رصيد محفظتك المتاح أو توجيهك لبوابة الدفع الإلكتروني فور التأكيد.'
                    : 'Charged from your available student wallet balance or processed via Paymob.'}
                </p>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setBookingTeacherModal(null)}
                  className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-600"
                >
                  {lang === 'ar' ? 'إلغاء' : 'Cancel'}
                </button>
                <button
                  type="submit"
                  disabled={bookingSubmitting}
                  className="px-5 py-2 rounded-xl bg-[#269B69] hover:bg-[#1f8358] text-white text-xs font-bold disabled:opacity-60 shadow-xs"
                >
                  {bookingSubmitting
                    ? lang === 'ar'
                      ? 'جارٍ الحجز...'
                      : 'Booking...'
                    : lang === 'ar'
                      ? 'تأكيد الحجز الآن'
                      : 'Confirm Booking'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ================= MODAL: IMAGE LIGHTBOX ================= */}
      {viewingImageModal && (
        <div
          className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4"
          onClick={() => setViewingImageModal(null)}
        >
          <div className="relative max-w-3xl max-h-[90vh]">
            <img
              src={viewingImageModal}
              alt="enlarged"
              className="max-h-[85vh] max-w-full rounded-2xl object-contain shadow-2xl"
            />
            <button
              type="button"
              onClick={() => setViewingImageModal(null)}
              className="absolute top-3 end-3 p-2 rounded-full bg-black/60 text-white hover:bg-black/80"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>
      )}

      {/* ================= MODAL: USER ACTION & MINI-PROFILE CARD ================= */}
      {activeUserModal && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-sm w-full p-6 shadow-2xl border border-slate-100 space-y-4">
            <div className="flex items-center justify-between pb-2 border-b border-slate-100">
              <span className="text-xs font-bold text-slate-400">{lang === 'ar' ? 'خيارات المستخدم' : 'User Actions'}</span>
              <button
                onClick={() => setActiveUserModal(null)}
                className="p-1 rounded-xl text-slate-400 hover:text-slate-600"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex flex-col items-center text-center space-y-2">
              <img
                src={activeUserModal.avatarUrl || 'https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?auto=format&fit=crop&w=120&h=120&q=80'}
                alt={activeUserModal.fullName}
                className="w-20 h-20 rounded-3xl object-cover ring-4 ring-blue-50 shadow-md"
              />
              <div className="flex items-center gap-1.5">
                <h3 className="text-base font-black text-[#173D6A]">{activeUserModal.fullName}</h3>
                <CheckCircle2 className="w-4 h-4 text-[#2B80EB]" />
              </div>
              <p className="text-xs font-semibold text-slate-400 font-mono-num">@{activeUserModal.username}</p>
              <span className="text-[11px] font-bold px-3 py-0.5 rounded-full bg-blue-50 text-[#2B80EB]">
                {activeUserModal.role === 'teacher' ? (lang === 'ar' ? 'معلم معتمد' : 'Verified Teacher') : activeUserModal.role === 'student' ? (lang === 'ar' ? 'طالب' : 'Student') : (lang === 'ar' ? 'ولي أمر' : 'Parent')}
              </span>
              {activeUserModal.bio && (
                <p className="text-xs text-slate-600 italic px-2 max-h-16 overflow-y-auto">
                  "{activeUserModal.bio}"
                </p>
              )}
            </div>

            <div className="space-y-2 pt-2">
              {/* 1. View Full Profile */}
              <button
                onClick={() => {
                  const uid = activeUserModal.id;
                  setActiveUserModal(null);
                  navigate(`/profile/${uid}`);
                }}
                className="w-full py-2.5 rounded-2xl bg-[#173D6A] text-white text-xs font-bold hover:bg-[#102C4D] transition-colors flex items-center justify-center gap-2 shadow-xs"
              >
                <User className="w-4 h-4" />
                <span>{lang === 'ar' ? 'عرض الملف الشخصي الكامل' : 'View Full Profile'}</span>
              </button>

              {/* 2. Follow / Unfollow */}
              <button
                onClick={async () => {
                  const isF = activeUserModal.isFollowing;
                  try {
                    await apiFetch(`/api/users/${activeUserModal.id}/follow`, {
                      method: isF ? 'DELETE' : 'POST'
                    });
                    setActiveUserModal({ ...activeUserModal, isFollowing: !isF });
                  } catch {}
                }}
                className={`w-full py-2 rounded-2xl text-xs font-bold border transition-colors flex items-center justify-center gap-1.5 ${
                  activeUserModal.isFollowing
                    ? 'bg-slate-100 border-slate-200 text-slate-700 hover:bg-red-50 hover:text-red-600'
                    : 'border-[#2B80EB] text-[#2B80EB] hover:bg-blue-50'
                }`}
              >
                {activeUserModal.isFollowing ? (
                  <>
                    <UserCheck className="w-4 h-4" />
                    <span>{lang === 'ar' ? 'يتابع (إلغاء المتابعة)' : 'Following (Unfollow)'}</span>
                  </>
                ) : (
                  <>
                    <UserPlus className="w-4 h-4" />
                    <span>{lang === 'ar' ? 'متابعة' : 'Follow'}</span>
                  </>
                )}
              </button>

              {/* 3. Add Friend / Friend Status */}
              {activeUserModal.friendStatus === 'accepted' ? (
                <div className="w-full py-2 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-700 text-xs font-bold text-center flex items-center justify-center gap-1.5">
                  <Users className="w-4 h-4" />
                  <span>{lang === 'ar' ? 'أصدقاء بالفعل' : 'Already Friends'}</span>
                </div>
              ) : activeUserModal.friendStatus === 'pending_sent' ? (
                <div className="w-full py-2 rounded-2xl bg-amber-50 border border-amber-200 text-amber-700 text-xs font-bold text-center flex items-center justify-center gap-1.5">
                  <Clock className="w-4 h-4" />
                  <span>{lang === 'ar' ? 'تم إرسال طلب الصداقة' : 'Friend Request Sent'}</span>
                </div>
              ) : (
                <button
                  onClick={async () => {
                    try {
                      await apiFetch(`/api/users/${activeUserModal.id}/friend-request`, { method: 'POST' });
                      setActiveUserModal({ ...activeUserModal, friendStatus: 'pending_sent' });
                      loadMessages();
                    } catch {}
                  }}
                  className="w-full py-2 rounded-2xl bg-white border border-slate-200 hover:border-[#2B80EB] text-slate-700 hover:text-[#2B80EB] text-xs font-bold transition-colors flex items-center justify-center gap-1.5"
                >
                  <UserPlus className="w-4 h-4" />
                  <span>{lang === 'ar' ? 'إضافة إلى الأصدقاء' : 'Add Friend'}</span>
                </button>
              )}

              {/* 4. Direct Message */}
              <button
                onClick={() => {
                  const uid = activeUserModal.id;
                  setActiveUserModal(null);
                  setActiveTab('direct');
                  setSelectedFriendId(uid);
                }}
                className="w-full py-2 rounded-2xl bg-blue-50 text-[#2B80EB] hover:bg-blue-100 text-xs font-bold transition-colors flex items-center justify-center gap-1.5"
              >
                <MessageSquare className="w-4 h-4" />
                <span>{lang === 'ar' ? 'مراسلة خاصة' : 'Direct Message'}</span>
              </button>

              {/* 5. Teacher Instant Booking */}
              {activeUserModal.role === 'teacher' && user?.role === 'student' && (
                <button
                  onClick={() => {
                    const t = activeUserModal;
                    setActiveUserModal(null);
                    setBookingTeacherModal({
                      id: t.id,
                      name: t.fullName,
                      rate: t.individualRate || 250,
                      rating: t.avgRating || 4.9,
                    });
                  }}
                  className="w-full py-2.5 rounded-2xl bg-[#269B69] hover:bg-[#1f8056] text-white text-xs font-black shadow-md transition-colors flex items-center justify-center gap-1.5"
                >
                  <Calendar className="w-4 h-4" />
                  <span>{lang === 'ar' ? 'حجز حصة الآن' : 'Book a Lesson'}</span>
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

interface AccountSettingsPanelProps {
  showSupportTickets?: boolean;
  onProfileUpdated?: () => void;
}

export function AccountSettingsPanel({
  showSupportTickets,
  onProfileUpdated,
}: AccountSettingsPanelProps = {}) {
  return <SocialProfilePage />;
}

function _LegacyAccountSettingsPanelUnused({
  showSupportTickets,
  onProfileUpdated,
}: AccountSettingsPanelProps = {}) {
  const { user, lang, setLang, refreshUser, logout } = useApp();
  const shouldShowSupportTickets = showSupportTickets ?? user?.role !== 'student';
  const [openSections, setOpenSections] = useState<Record<string, boolean>>({
    basic: true,
    academic: true,
    referral: false,
    notifications: false,
    security: false,
    support: false,
  });

  const toggleSection = (key: string) => {
    setOpenSections((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  // 1. Basic & Contact Form
  const [contactForm, setContactForm] = useState({
    fullName: user?.fullName || '',
    phone: user?.phone || '',
    email: user?.email || '',
  });
  const [contactNotice, setContactNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(
    null
  );
  const [savingContact, setSavingContact] = useState(false);

  // 2. Academic / Professional Role Form
  const [stages, setStages] = useState<Stage[]>([]);
  const [grades, setGrades] = useState<Grade[]>([]);
  const [studentForm, setStudentForm] = useState({
    stageId: Number(user?.stageId || 1),
    gradeId: Number(user?.gradeId || 1),
    bio: String(user?.bio || ''),
  });
  const [studentNotice, setStudentNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(
    null
  );
  const [savingStudent, setSavingStudent] = useState(false);

  const [teacherForm, setTeacherForm] = useState({
    qualifications: String(user?.qualifications || ''),
    experienceYears: Number(user?.experienceYears || 1),
    languages: String(user?.languages || ''),
    individualRate: Number(user?.individualRate || 250),
    groupRate: Number(user?.groupRate || 120),
    lessonDurationMin: Number(user?.lessonDurationMin || 60),
    bio: String(user?.bio || ''),
  });
  const [teacherNotice, setTeacherNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(
    null
  );
  const [savingTeacher, setSavingTeacher] = useState(false);

  const [parentAddress, setParentAddress] = useState(String(user?.address || ''));
  const [parentChildren, setParentChildren] = useState<Array<Record<string, unknown>>>([]);
  const [parentNotice, setParentNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(
    null
  );
  const [savingParent, setSavingParent] = useState(false);

  // 3. Referral Copy State
  const [copiedReferral, setCopiedReferral] = useState(false);

  // 4. Notifications & WhatsApp Form
  const [prefsForm, setPrefsForm] = useState({
    preferredLang: user?.preferredLang || lang,
    mfaEnabled: Boolean(user?.mfaEnabled),
    whatsappConsent: Boolean(user?.whatsappConsent),
    whatsappDailySummary: Boolean(user?.whatsappDailySummary),
    whatsappDailyTime: user?.whatsappDailyTime || '08:00',
    quietHoursStart: user?.quietHoursStart || '22:00',
    quietHoursEnd: user?.quietHoursEnd || '07:00',
  });
  const [prefsNotice, setPrefsNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [savingPrefs, setSavingPrefs] = useState(false);

  // 5. Change Password Form
  const [passwordForm, setPasswordForm] = useState({
    currentPassword: '',
    newPassword: '',
    confirmPassword: '',
  });
  const [passwordNotice, setPasswordNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(
    null
  );
  const [changingPassword, setChangingPassword] = useState(false);

  // 6. Support Tickets
  const [tickets, setTickets] = useState<Array<Record<string, unknown>>>([]);
  const [ticketForm, setTicketForm] = useState({ category: 'General', subject: '', description: '' });
  const [ticketNotice, setTicketNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(
    null
  );
  const [submittingTicket, setSubmittingTicket] = useState(false);

  useEffect(() => {
    if (!user) return;
    setContactForm({
      fullName: user.fullName || '',
      phone: user.phone || '',
      email: user.email || '',
    });
    setPrefsForm({
      preferredLang: user.preferredLang || lang,
      mfaEnabled: Boolean(user.mfaEnabled),
      whatsappConsent: Boolean(user.whatsappConsent),
      whatsappDailySummary: Boolean(user.whatsappDailySummary),
      whatsappDailyTime: user.whatsappDailyTime || '08:00',
      quietHoursStart: user.quietHoursStart || '22:00',
      quietHoursEnd: user.quietHoursEnd || '07:00',
    });
    setStudentForm({
      stageId: Number(user.stageId || 1),
      gradeId: Number(user.gradeId || 1),
      bio: String(user.bio || ''),
    });
    setTeacherForm({
      qualifications: String(user.qualifications || ''),
      experienceYears: Number(user.experienceYears || 1),
      languages: String(user.languages || ''),
      individualRate: Number(user.individualRate || 250),
      groupRate: Number(user.groupRate || 120),
      lessonDurationMin: Number(user.lessonDurationMin || 60),
      bio: String(user.bio || ''),
    });
    setParentAddress(String(user.address || ''));

    if (user.role === 'student') {
      apiFetch<{ stages: Stage[]; grades: Grade[] }>('/api/public/bootstrap')
        .then((d) => {
          setStages(d.stages || []);
          setGrades(d.grades || []);
        })
        .catch(() => {});
    }

    if (user.role === 'parent') {
      apiFetch<{ links: Array<Record<string, unknown>> }>('/api/parent/dashboard')
        .then((d) => setParentChildren(d.links || []))
        .catch(() => {});
    }

    if (shouldShowSupportTickets) {
      apiFetch<{ tickets: Array<Record<string, unknown>> }>('/api/support/tickets')
        .then((d) => setTickets(d.tickets || []))
        .catch(() => {});
    }
  }, [user, shouldShowSupportTickets]);

  const filteredGrades = useMemo(
    () => grades.filter((g) => Number(g.stageId) === Number(studentForm.stageId)),
    [grades, studentForm.stageId]
  );

  // Handlers
  const handleSaveContact = async (e: React.FormEvent) => {
    e.preventDefault();
    setContactNotice(null);
    if (!user) return;
    setSavingContact(true);
    try {
      await apiFetch('/api/auth/profile', {
        method: 'PATCH',
        body: JSON.stringify({
          fullName: contactForm.fullName,
          phone: contactForm.phone,
        }),
      });
      await refreshUser();
      onProfileUpdated?.();
      setContactNotice({
        type: 'ok',
        text: lang === 'ar' ? 'تم حفظ بيانات الاتصال بنجاح.' : 'Contact information saved successfully.',
      });
    } catch (err) {
      setContactNotice({
        type: 'err',
        text: err instanceof Error ? err.message : lang === 'ar' ? 'تعذر حفظ البيانات.' : 'Failed to save data.',
      });
    } finally {
      setSavingContact(false);
    }
  };

  const handleSaveStudent = async (e: React.FormEvent) => {
    e.preventDefault();
    setStudentNotice(null);
    if (!user) return;
    setSavingStudent(true);
    try {
      await apiFetch('/api/auth/profile', {
        method: 'PATCH',
        body: JSON.stringify({
          stageId: Number(studentForm.stageId),
          gradeId: Number(studentForm.gradeId),
          bio: studentForm.bio,
        }),
      });
      await refreshUser();
      onProfileUpdated?.();
      setStudentNotice({
        type: 'ok',
        text: lang === 'ar' ? 'تم تحديث الملف الأكاديمي بنجاح.' : 'Student academic profile updated.',
      });
    } catch (err) {
      setStudentNotice({
        type: 'err',
        text: err instanceof Error ? err.message : lang === 'ar' ? 'تعذر الحفظ.' : 'Failed to update.',
      });
    } finally {
      setSavingStudent(false);
    }
  };

  const handleSaveTeacher = async (e: React.FormEvent) => {
    e.preventDefault();
    setTeacherNotice(null);
    if (!user) return;
    setSavingTeacher(true);
    try {
      await apiFetch('/api/teacher/profile', {
        method: 'PATCH',
        body: JSON.stringify({
          qualifications: teacherForm.qualifications,
          experienceYears: Number(teacherForm.experienceYears),
          languages: teacherForm.languages,
          individualRate: Number(teacherForm.individualRate),
          groupRate: Number(teacherForm.groupRate),
          lessonDurationMin: Number(teacherForm.lessonDurationMin),
          bio: teacherForm.bio,
        }),
      });
      await refreshUser();
      onProfileUpdated?.();
      setTeacherNotice({
        type: 'ok',
        text: lang === 'ar' ? 'تم تحديث بيانات التدريس والتسعير بنجاح.' : 'Teaching profile updated.',
      });
    } catch (err) {
      setTeacherNotice({
        type: 'err',
        text: err instanceof Error ? err.message : lang === 'ar' ? 'تعذر الحفظ.' : 'Failed to update.',
      });
    } finally {
      setSavingTeacher(false);
    }
  };

  const handleSaveParent = async (e: React.FormEvent) => {
    e.preventDefault();
    setParentNotice(null);
    if (!user) return;
    setSavingParent(true);
    try {
      await apiFetch('/api/auth/profile', {
        method: 'PATCH',
        body: JSON.stringify({ address: parentAddress }),
      });
      await refreshUser();
      onProfileUpdated?.();
      setParentNotice({
        type: 'ok',
        text: lang === 'ar' ? 'تم تحديث عنوان ولي الأمر بنجاح.' : 'Parent residence updated.',
      });
    } catch (err) {
      setParentNotice({
        type: 'err',
        text: err instanceof Error ? err.message : lang === 'ar' ? 'تعذر الحفظ.' : 'Failed to update.',
      });
    } finally {
      setSavingParent(false);
    }
  };

  const handleSavePrefs = async (e: React.FormEvent) => {
    e.preventDefault();
    setPrefsNotice(null);
    if (!user) return;
    setSavingPrefs(true);
    try {
      await apiFetch('/api/auth/profile', {
        method: 'PATCH',
        body: JSON.stringify(prefsForm),
      });
      setLang(prefsForm.preferredLang as 'en' | 'ar');
      await refreshUser();
      onProfileUpdated?.();
      setPrefsNotice({
        type: 'ok',
        text: lang === 'ar' ? 'تم حفظ التفضيلات واللغة بنجاح.' : 'Preferences saved successfully.',
      });
    } catch (err) {
      setPrefsNotice({
        type: 'err',
        text: err instanceof Error ? err.message : lang === 'ar' ? 'تعذر الحفظ.' : 'Failed to save.',
      });
    } finally {
      setSavingPrefs(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPasswordNotice(null);

    if (passwordForm.newPassword.length < 8) {
      setPasswordNotice({
        type: 'err',
        text: lang === 'ar' ? 'كلمة المرور الجديدة يجب ألا تقل عن 8 أحرف.' : 'Password must be at least 8 chars.',
      });
      return;
    }

    if (passwordForm.newPassword !== passwordForm.confirmPassword) {
      setPasswordNotice({
        type: 'err',
        text: lang === 'ar' ? 'كلمة المرور وتأكيدها غير متطابقين.' : 'Passwords do not match.',
      });
      return;
    }

    setChangingPassword(true);
    try {
      await apiFetch('/api/auth/change-password', {
        method: 'POST',
        body: JSON.stringify(passwordForm),
      });
      setPasswordForm({ currentPassword: '', newPassword: '', confirmPassword: '' });
      setPasswordNotice({
        type: 'ok',
        text: lang === 'ar' ? 'تم تغيير كلمة المرور بنجاح.' : 'Password updated successfully.',
      });
    } catch (err) {
      setPasswordNotice({
        type: 'err',
        text: err instanceof Error ? err.message : lang === 'ar' ? 'تعذر التغيير.' : 'Failed to update password.',
      });
    } finally {
      setChangingPassword(false);
    }
  };

  const submitTicket = async (e: React.FormEvent) => {
    e.preventDefault();
    setTicketNotice(null);
    if (!user) return;
    setSubmittingTicket(true);
    try {
      await apiFetch('/api/support/tickets', {
        method: 'POST',
        body: JSON.stringify(ticketForm),
      });
      setTicketForm({ category: 'General', subject: '', description: '' });
      const d = await apiFetch<{ tickets: Array<Record<string, unknown>> }>('/api/support/tickets');
      setTickets(d.tickets || []);
      setTicketNotice({
        type: 'ok',
        text: lang === 'ar' ? 'تم إرسال التذكرة بنجاح.' : 'Ticket submitted successfully.',
      });
    } catch (err) {
      setTicketNotice({
        type: 'err',
        text: err instanceof Error ? err.message : lang === 'ar' ? 'تعذر إرسال التذكرة.' : 'Failed to submit.',
      });
    } finally {
      setSubmittingTicket(false);
    }
  };

  // Referral URL helper
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const myReferralCode = user?.referralCode || 'NXREF0001';
  const referralLink = `${origin}/register?ref=${myReferralCode}`;

  const copyReferralLink = () => {
    navigator.clipboard.writeText(referralLink);
    setCopiedReferral(true);
    setTimeout(() => setCopiedReferral(false), 3000);
  };

  const roleLabel =
    user?.role === 'student'
      ? lang === 'ar'
        ? 'حساب طالب'
        : 'Student Account'
      : user?.role === 'teacher'
        ? lang === 'ar'
          ? 'حساب معلم'
          : 'Teacher Account'
        : user?.role === 'parent'
          ? lang === 'ar'
            ? 'حساب ولي أمر'
            : 'Parent Account'
          : lang === 'ar'
            ? 'حساب المستخدم'
            : 'User Account';

  const verificationLabel = user?.verificationStatus
    ? localizeStatusLabel(user.verificationStatus, lang)
    : null;

  return (
    <div className="space-y-4 max-w-4xl mx-auto">
      {/* 0. Identity Header Card */}
      {user && (
        <div className="bg-white rounded-2xl border border-slate-200 p-5 flex flex-wrap items-center justify-between gap-4 shadow-xs">
          <div className="flex items-center gap-3.5">
            <div className="w-12 h-12 rounded-2xl bg-[#2B80EB]/10 text-[#2B80EB] flex items-center justify-center shrink-0">
              <User className="w-6 h-6" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-base font-bold text-[#102A4E]">{user.fullName}</h2>
                <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-blue-50 text-[#2B80EB]">
                  {roleLabel}
                </span>
                {verificationLabel && (
                  <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-emerald-50 text-[#269B69]">
                    {verificationLabel}
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-500 font-mono-num mt-0.5">
                {user.email}
                {user.studentCode ? ` · ${user.studentCode}` : ''}
              </p>
            </div>
          </div>
        </div>
      )}

      {/* ================= VERTICAL EXPANDABLE ACCORDION SECTIONS ================= */}

      {/* 1. Basic Info & Contact Section */}
      <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-xs">
        <button
          type="button"
          onClick={() => toggleSection('basic')}
          className="w-full p-5 text-start flex items-center justify-between gap-3 hover:bg-slate-50/60 transition-colors"
        >
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-blue-50 text-[#3185D8] flex items-center justify-center shrink-0">
              <User className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-[#173D6A]">
                {lang === 'ar' ? 'البيانات الأساسية وتواصل الحساب' : 'Basic Info & Contact Details'}
              </h3>
              <p className="text-xs text-slate-500">
                {lang === 'ar'
                  ? 'تحديث الاسم الكامل، رقم الهاتف، والبريد الإلكتروني.'
                  : 'Manage full name, phone number, and verified email.'}
              </p>
            </div>
          </div>
          <div className="text-slate-400">
            {openSections.basic ? <ChevronUp className="w-5 h-5" /> : <ChevronDown className="w-5 h-5" />}
          </div>
        </button>

        {openSections.basic && (
          <form onSubmit={handleSaveContact} className="p-5 pt-1 border-t border-slate-100 space-y-4">
            {contactNotice && (
              <p
                className={`text-xs p-3 rounded-xl font-medium ${
                  contactNotice.type === 'ok' ? 'bg-emerald-50 text-[#269B69]' : 'bg-red-50 text-red-700'
                }`}
              >
                {contactNotice.text}
              </p>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  {lang === 'ar' ? 'الاسم الكامل' : 'Full Name'}
                </label>
                <input
                  type="text"
                  required
                  value={contactForm.fullName}
                  onChange={(e) => setContactForm({ ...contactForm, fullName: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm focus:outline-none focus:border-[#3185D8]"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  {lang === 'ar' ? 'رقم الهاتف' : 'Phone Number'}
                </label>
                <input
                  type="tel"
                  value={contactForm.phone}
                  onChange={(e) => setContactForm({ ...contactForm, phone: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm focus:outline-none focus:border-[#3185D8]"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  {lang === 'ar' ? 'البريد الإلكتروني' : 'Email Address'}
                </label>
                <input
                  type="email"
                  disabled
                  value={contactForm.email}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-slate-100 text-slate-500 text-sm cursor-not-allowed"
                />
              </div>
            </div>

            <div className="flex justify-end pt-1">
              <button
                type="submit"
                disabled={savingContact}
                className="px-5 py-2.5 rounded-xl bg-[#173D6A] text-white text-xs font-bold hover:bg-[#102c4d] disabled:opacity-60 shadow-xs"
              >
                {savingContact
                  ? lang === 'ar'
                    ? 'جاري الحفظ...'
                    : 'Saving...'
                  : lang === 'ar'
                    ? 'حفظ بيانات الاتصال'
                    : 'Save Contact Details'}
              </button>
            </div>
          </form>
        )}
      </div>

      {/* 2. Academic / Teaching / Family Profile Section */}
      <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-xs">
        <button
          type="button"
          onClick={() => toggleSection('academic')}
          className="w-full p-5 text-start flex items-center justify-between gap-3 hover:bg-slate-50/60 transition-colors"
        >
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-emerald-50 text-[#269B69] flex items-center justify-center shrink-0">
              {user?.role === 'teacher' ? (
                <Briefcase className="w-5 h-5" />
              ) : user?.role === 'parent' ? (
                <Home className="w-5 h-5" />
              ) : (
                <GraduationCap className="w-5 h-5" />
              )}
            </div>
            <div>
              <h3 className="text-sm font-bold text-[#173D6A]">
                {user?.role === 'teacher'
                  ? lang === 'ar'
                    ? 'الملف التدريسي والتسعير'
                    : 'Teaching Profile & Lesson Rates'
                  : user?.role === 'parent'
                    ? lang === 'ar'
                      ? 'بيانات ولي الأمر والأبناء المرتبطين'
                      : 'Parent Residence & Linked Children'
                    : lang === 'ar'
                      ? 'الملف الأكاديمي للطالب'
                      : 'Student Academic Profile'}
              </h3>
              <p className="text-xs text-slate-500">
                {user?.role === 'teacher'
                  ? lang === 'ar'
                    ? 'المؤهلات العلمية، سنوات الخبرة، وأسعار الحصص الفردية والجماعية.'
                    : 'Qualifications, experience, and lesson rates.'
                  : user?.role === 'parent'
                    ? lang === 'ar'
                      ? 'عنوان الإقامة وحالة ربط حسابات الأبناء.'
                      : 'Residence address and student link status.'
                    : lang === 'ar'
                      ? 'المرحلة الدراسية، الصف الدراسي، والأهداف التعليمية.'
                      : 'Stage, grade level, and learning goals.'}
              </p>
            </div>
          </div>
          <div className="text-slate-400">
            {openSections.academic ? <ChevronUp className="w-5 h-5" /> : <ChevronDown className="w-5 h-5" />}
          </div>
        </button>

        {openSections.academic && (
          <div className="p-5 pt-1 border-t border-slate-100">
            {/* Student View */}
            {user?.role === 'student' && (
              <form onSubmit={handleSaveStudent} className="space-y-4">
                {studentNotice && (
                  <p
                    className={`text-xs p-3 rounded-xl font-medium ${
                      studentNotice.type === 'ok' ? 'bg-emerald-50 text-[#269B69]' : 'bg-red-50 text-red-700'
                    }`}
                  >
                    {studentNotice.text}
                  </p>
                )}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      {lang === 'ar' ? 'المرحلة الدراسية' : 'Educational Stage'}
                    </label>
                    <select
                      value={studentForm.stageId}
                      onChange={(e) => {
                        const nextStageId = Number(e.target.value);
                        const firstGrade = grades.find((g) => Number(g.stageId) === nextStageId);
                        setStudentForm((prev) => ({
                          ...prev,
                          stageId: nextStageId,
                          gradeId: firstGrade ? Number(firstGrade.id) : prev.gradeId,
                        }));
                      }}
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm bg-white"
                    >
                      {stages.map((st) => (
                        <option key={st.id} value={st.id}>
                          {lang === 'ar' ? st.nameAr : st.nameEn}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      {lang === 'ar' ? 'الصف الدراسي' : 'Grade Level'}
                    </label>
                    <select
                      value={studentForm.gradeId}
                      onChange={(e) =>
                        setStudentForm({ ...studentForm, gradeId: Number(e.target.value) })
                      }
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm bg-white"
                    >
                      {filteredGrades.map((g) => (
                        <option key={g.id} value={g.id}>
                          {lang === 'ar' ? g.nameAr : g.nameEn}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      {lang === 'ar' ? 'الأهداف والنبذة الشخصية' : 'Learning Bio & Goals'}
                    </label>
                    <textarea
                      rows={2}
                      value={studentForm.bio}
                      onChange={(e) => setStudentForm({ ...studentForm, bio: e.target.value })}
                      placeholder={
                        lang === 'ar'
                          ? 'اكتب المواد أو الأهداف التي تركز عليها...'
                          : 'Describe your learning goals...'
                      }
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm"
                    />
                  </div>
                </div>
                <div className="flex justify-end pt-1">
                  <button
                    type="submit"
                    disabled={savingStudent}
                    className="px-5 py-2.5 rounded-xl bg-[#173D6A] text-white text-xs font-bold hover:bg-[#102c4d] disabled:opacity-60 shadow-xs"
                  >
                    {savingStudent
                      ? lang === 'ar'
                        ? 'جاري الحفظ...'
                        : 'Saving...'
                      : lang === 'ar'
                        ? 'حفظ الملف الأكاديمي'
                        : 'Save Academic Profile'}
                  </button>
                </div>
              </form>
            )}

            {/* Teacher View */}
            {user?.role === 'teacher' && (
              <form onSubmit={handleSaveTeacher} className="space-y-4">
                {teacherNotice && (
                  <p
                    className={`text-xs p-3 rounded-xl font-medium ${
                      teacherNotice.type === 'ok' ? 'bg-emerald-50 text-[#269B69]' : 'bg-red-50 text-red-700'
                    }`}
                  >
                    {teacherNotice.text}
                  </p>
                )}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      {lang === 'ar' ? 'المؤهلات العلمية' : 'Qualifications'}
                    </label>
                    <input
                      type="text"
                      value={teacherForm.qualifications}
                      onChange={(e) =>
                        setTeacherForm({ ...teacherForm, qualifications: e.target.value })
                      }
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      {lang === 'ar' ? 'سنوات الخبرة' : 'Experience Years'}
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={60}
                      value={teacherForm.experienceYears}
                      onChange={(e) =>
                        setTeacherForm({ ...teacherForm, experienceYears: Number(e.target.value) })
                      }
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      {lang === 'ar' ? 'سعر الحصة الفردية (ج.م)' : '1-on-1 Rate (EGP)'}
                    </label>
                    <input
                      type="number"
                      min={user.minRateLimit ?? 50}
                      max={user.maxRateLimit ?? 5000}
                      value={teacherForm.individualRate}
                      onChange={(e) =>
                        setTeacherForm({ ...teacherForm, individualRate: Number(e.target.value) })
                      }
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      {lang === 'ar' ? 'سعر الحصة الجماعية (ج.م)' : 'Group Rate (EGP)'}
                    </label>
                    <input
                      type="number"
                      min={50}
                      max={5000}
                      value={teacherForm.groupRate}
                      onChange={(e) =>
                        setTeacherForm({ ...teacherForm, groupRate: Number(e.target.value) })
                      }
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      {lang === 'ar' ? 'مدة الحصة (دقيقة)' : 'Duration (Min)'}
                    </label>
                    <select
                      value={teacherForm.lessonDurationMin}
                      onChange={(e) =>
                        setTeacherForm({ ...teacherForm, lessonDurationMin: Number(e.target.value) })
                      }
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm bg-white"
                    >
                      <option value={45}>45</option>
                      <option value={60}>60</option>
                      <option value={90}>90</option>
                    </select>
                  </div>
                  <div className="sm:col-span-2 lg:col-span-3">
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      {lang === 'ar' ? 'النبذة المهنية' : 'Bio'}
                    </label>
                    <textarea
                      rows={2}
                      value={teacherForm.bio}
                      onChange={(e) => setTeacherForm({ ...teacherForm, bio: e.target.value })}
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm"
                    />
                  </div>
                </div>
                <div className="flex justify-end pt-1">
                  <button
                    type="submit"
                    disabled={savingTeacher}
                    className="px-5 py-2.5 rounded-xl bg-[#269B69] text-white text-xs font-bold hover:bg-[#1f8358] disabled:opacity-60 shadow-xs"
                  >
                    {savingTeacher
                      ? lang === 'ar'
                        ? 'جاري الحفظ...'
                        : 'Saving...'
                      : lang === 'ar'
                        ? 'حفظ بيانات التدريس'
                        : 'Save Teaching Profile'}
                  </button>
                </div>
              </form>
            )}

            {/* Parent View */}
            {user?.role === 'parent' && (
              <form onSubmit={handleSaveParent} className="space-y-4">
                {parentNotice && (
                  <p
                    className={`text-xs p-3 rounded-xl font-medium ${
                      parentNotice.type === 'ok' ? 'bg-emerald-50 text-[#269B69]' : 'bg-red-50 text-red-700'
                    }`}
                  >
                    {parentNotice.text}
                  </p>
                )}
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    {lang === 'ar' ? 'العنوان / المدينة' : 'Residence / City'}
                  </label>
                  <input
                    type="text"
                    value={parentAddress}
                    onChange={(e) => setParentAddress(e.target.value)}
                    placeholder={lang === 'ar' ? 'مثال: القاهرة، مدينة نصر' : 'e.g., Cairo, Egypt'}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm"
                  />
                </div>

                <div className="pt-2 border-t border-slate-100">
                  <p className="text-xs font-bold text-[#173D6A] mb-2 inline-flex items-center gap-1.5">
                    <Users className="w-4 h-4 text-[#3185D8]" />
                    <span>{lang === 'ar' ? 'الأبناء المرتبطون بالحساب' : 'Linked Student Accounts'}</span>
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {parentChildren.map((c) => (
                      <div
                        key={String(c.id)}
                        className="px-3 py-2 rounded-xl bg-[#F5F7FA] border border-slate-200 text-xs flex items-center gap-2"
                      >
                        <span className="font-bold text-[#173D6A]">{String(c.child_name)}</span>
                        <span className="font-mono-num text-slate-500">{String(c.student_code)}</span>
                        <span className="px-2 py-0.5 rounded-full bg-white text-[11px] font-semibold text-[#269B69] border border-slate-200">
                          {localizeStatusLabel(String(c.status), lang)}
                        </span>
                      </div>
                    ))}
                    {parentChildren.length === 0 && (
                      <p className="text-xs text-slate-400">
                        {lang === 'ar' ? 'لا يوجد أبناء مرتبطون بعد.' : 'No linked student accounts.'}
                      </p>
                    )}
                  </div>
                </div>

                <div className="flex justify-end pt-1">
                  <button
                    type="submit"
                    disabled={savingParent}
                    className="px-5 py-2.5 rounded-xl bg-[#173D6A] text-white text-xs font-bold hover:bg-[#102c4d] disabled:opacity-60 shadow-xs"
                  >
                    {savingParent
                      ? lang === 'ar'
                        ? 'جاري الحفظ...'
                        : 'Saving...'
                      : lang === 'ar'
                        ? 'حفظ عنوان الإقامة'
                        : 'Save Address'}
                  </button>
                </div>
              </form>
            )}
          </div>
        )}
      </div>

      {/* 3. Unique Referral Link & Rewards Section */}
      <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-xs">
        <button
          type="button"
          onClick={() => toggleSection('referral')}
          className="w-full p-5 text-start flex items-center justify-between gap-3 hover:bg-slate-50/60 transition-colors"
        >
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-purple-50 text-purple-600 flex items-center justify-center shrink-0">
              <Sparkles className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-[#173D6A]">
                {lang === 'ar'
                  ? 'رابط الإحالة الترويجي الفريد ومكافآت النقاط'
                  : 'Unique Referral Link & Reward Points'}
              </h3>
              <p className="text-xs text-slate-500">
                {lang === 'ar'
                  ? 'شارك رابطك الخاص لدعوة أصدقائك واكسب نقاطاً فورية قابلة للتحويل لحصص مجانية.'
                  : 'Share your personal referral link to earn points redeemable for free lessons.'}
              </p>
            </div>
          </div>
          <div className="text-slate-400">
            {openSections.referral ? <ChevronUp className="w-5 h-5" /> : <ChevronDown className="w-5 h-5" />}
          </div>
        </button>

        {openSections.referral && (
          <div className="p-5 pt-1 border-t border-slate-100 space-y-4">
            <div className="p-4 rounded-xl bg-gradient-to-r from-purple-50 to-blue-50 border border-purple-200/80 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span className="text-[11px] font-bold uppercase tracking-wider text-purple-700">
                    {lang === 'ar' ? 'كود الإحالة الفريد الخاص بك' : 'Your Unique Referral Code'}
                  </span>
                  <p className="text-xl font-extrabold text-[#173D6A] font-mono-num tracking-wide mt-0.5">
                    {myReferralCode}
                  </p>
                </div>
                <div className="text-end">
                  <span className="text-[11px] text-slate-500 block">
                    {lang === 'ar' ? 'رصيد نقاطك الحالي' : 'Points Balance'}
                  </span>
                  <span className="text-lg font-bold text-[#269B69] font-mono-num">
                    {user?.pointsBalance ?? 0} {lang === 'ar' ? 'نقطة' : 'Pts'}
                  </span>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  {lang === 'ar' ? 'رابط التسجيل المباشر الخاص بك' : 'Direct Registration Referral URL'}
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    readOnly
                    value={referralLink}
                    className="flex-1 px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-mono-num select-all"
                  />
                  <button
                    type="button"
                    onClick={copyReferralLink}
                    className="px-4 py-2 rounded-xl bg-[#173D6A] hover:bg-[#102A4E] text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-xs transition-colors shrink-0"
                  >
                    <Copy className="w-3.5 h-3.5" />
                    <span>{copiedReferral ? (lang === 'ar' ? 'تم النسخ!' : 'Copied!') : (lang === 'ar' ? 'نسخ الرابط' : 'Copy Link')}</span>
                  </button>
                </div>
              </div>

              <p className="text-[11px] text-slate-600 leading-relaxed">
                {lang === 'ar'
                  ? 'عند دخول أي مستخدم جديد عبر هذا الرابط، يتم تعبئة كود الإحالة تلقائياً وتفعيل المكافأة فور اكتمال التسجيل، حيث يمكنك استبدال النقاط مباشرة إلى رصيد حجز حصص مجانية.'
                  : 'Anyone who clicks your link will have the referral code pre-filled automatically on registration, crediting bonus points for free lessons.'}
              </p>
            </div>
          </div>
        )}
      </div>

      {/* 4. WhatsApp & Notifications Preferences */}
      <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-xs">
        <button
          type="button"
          onClick={() => toggleSection('notifications')}
          className="w-full p-5 text-start flex items-center justify-between gap-3 hover:bg-slate-50/60 transition-colors"
        >
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center shrink-0">
              <Volume2 className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-[#173D6A]">
                {lang === 'ar'
                  ? 'تفضيلات الواتساب والإشعارات واللغة'
                  : 'WhatsApp Alerts, Language & Notifications'}
              </h3>
              <p className="text-xs text-slate-500">
                {lang === 'ar'
                  ? 'تفعيل تنبيهات واتساب، ملخص الجدول اليومي، ساعات الهدوء، ولغة المنصة.'
                  : 'Configure WhatsApp bot, daily schedule digest, and language.'}
              </p>
            </div>
          </div>
          <div className="text-slate-400">
            {openSections.notifications ? <ChevronUp className="w-5 h-5" /> : <ChevronDown className="w-5 h-5" />}
          </div>
        </button>

        {openSections.notifications && (
          <form onSubmit={handleSavePrefs} className="p-5 pt-1 border-t border-slate-100 space-y-4">
            {prefsNotice && (
              <p
                className={`text-xs p-3 rounded-xl font-medium ${
                  prefsNotice.type === 'ok' ? 'bg-emerald-50 text-[#269B69]' : 'bg-red-50 text-red-700'
                }`}
              >
                {prefsNotice.text}
              </p>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  {lang === 'ar' ? 'اللغة الافتراضية المفضلة' : 'Preferred Language'}
                </label>
                <select
                  value={prefsForm.preferredLang}
                  onChange={(e) =>
                    setPrefsForm({ ...prefsForm, preferredLang: e.target.value as 'en' | 'ar' })
                  }
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm bg-white"
                >
                  <option value="ar">{lang === 'ar' ? 'العربية (افتراضي)' : 'Arabic (Default)'}</option>
                  <option value="en">{lang === 'ar' ? 'الإنجليزية' : 'English'}</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  {lang === 'ar' ? 'وقت إرسال الملخص اليومي' : 'Daily Summary Time'}
                </label>
                <input
                  type="time"
                  value={prefsForm.whatsappDailyTime}
                  onChange={(e) => setPrefsForm({ ...prefsForm, whatsappDailyTime: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm bg-white"
                />
              </div>
            </div>

            <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
              <div className="flex flex-wrap gap-5">
                <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={prefsForm.whatsappConsent}
                    onChange={(e) =>
                      setPrefsForm({ ...prefsForm, whatsappConsent: e.target.checked })
                    }
                  />
                  <span>{lang === 'ar' ? 'تفعيل تنبيهات واتساب' : 'Enable WhatsApp alerts'}</span>
                </label>
                <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={prefsForm.whatsappDailySummary}
                    onChange={(e) =>
                      setPrefsForm({ ...prefsForm, whatsappDailySummary: e.target.checked })
                    }
                  />
                  <span>{lang === 'ar' ? 'ملخص الجدول اليومي' : 'Daily schedule digest'}</span>
                </label>
                <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={prefsForm.mfaEnabled}
                    onChange={(e) => setPrefsForm({ ...prefsForm, mfaEnabled: e.target.checked })}
                  />
                  <span>{lang === 'ar' ? 'المصادقة الثنائية' : 'Two-Factor Authentication'}</span>
                </label>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    {lang === 'ar' ? 'بداية ساعات الهدوء (عدم الإزعاج)' : 'Quiet Hours Start'}
                  </label>
                  <input
                    type="time"
                    value={prefsForm.quietHoursStart}
                    onChange={(e) => setPrefsForm({ ...prefsForm, quietHoursStart: e.target.value })}
                    className="w-full px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    {lang === 'ar' ? 'نهاية ساعات الهدوء' : 'Quiet Hours End'}
                  </label>
                  <input
                    type="time"
                    value={prefsForm.quietHoursEnd}
                    onChange={(e) => setPrefsForm({ ...prefsForm, quietHoursEnd: e.target.value })}
                    className="w-full px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-xs"
                  />
                </div>
              </div>
            </div>

            <div className="flex justify-end pt-1">
              <button
                type="submit"
                disabled={savingPrefs}
                className="px-5 py-2.5 rounded-xl bg-[#173D6A] text-white text-xs font-bold hover:bg-[#102c4d] disabled:opacity-60 shadow-xs"
              >
                {savingPrefs
                  ? lang === 'ar'
                    ? 'جاري الحفظ...'
                    : 'Saving...'
                  : lang === 'ar'
                    ? 'حفظ التفضيلات'
                    : 'Save Preferences'}
              </button>
            </div>
          </form>
        )}
      </div>

      {/* 5. Account Security & Password Change Section */}
      <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-xs">
        <button
          type="button"
          onClick={() => toggleSection('security')}
          className="w-full p-5 text-start flex items-center justify-between gap-3 hover:bg-slate-50/60 transition-colors"
        >
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-slate-100 text-[#173D6A] flex items-center justify-center shrink-0">
              <Lock className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-[#173D6A]">
                {lang === 'ar' ? 'الأمان وتغيير كلمة المرور' : 'Account Security & Password'}
              </h3>
              <p className="text-xs text-slate-500">
                {lang === 'ar'
                  ? 'تحديث كلمة المرور لحسابك بعد التحقق من كلمة المرور الحالية.'
                  : 'Update account password securely.'}
              </p>
            </div>
          </div>
          <div className="text-slate-400">
            {openSections.security ? <ChevronUp className="w-5 h-5" /> : <ChevronDown className="w-5 h-5" />}
          </div>
        </button>

        {openSections.security && (
          <form onSubmit={handleChangePassword} className="p-5 pt-1 border-t border-slate-100 space-y-4">
            {passwordNotice && (
              <p
                className={`text-xs p-3 rounded-xl font-medium ${
                  passwordNotice.type === 'ok' ? 'bg-emerald-50 text-[#269B69]' : 'bg-red-50 text-red-700'
                }`}
              >
                {passwordNotice.text}
              </p>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  {lang === 'ar' ? 'كلمة المرور الحالية' : 'Current Password'}
                </label>
                <input
                  type="password"
                  required
                  value={passwordForm.currentPassword}
                  onChange={(e) =>
                    setPasswordForm({ ...passwordForm, currentPassword: e.target.value })
                  }
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm focus:outline-none focus:border-[#3185D8]"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  {lang === 'ar' ? 'كلمة المرور الجديدة' : 'New Password'}
                </label>
                <input
                  type="password"
                  required
                  minLength={8}
                  value={passwordForm.newPassword}
                  onChange={(e) =>
                    setPasswordForm({ ...passwordForm, newPassword: e.target.value })
                  }
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm focus:outline-none focus:border-[#3185D8]"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  {lang === 'ar' ? 'تأكيد كلمة المرور الجديدة' : 'Confirm Password'}
                </label>
                <input
                  type="password"
                  required
                  minLength={8}
                  value={passwordForm.confirmPassword}
                  onChange={(e) =>
                    setPasswordForm({ ...passwordForm, confirmPassword: e.target.value })
                  }
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm focus:outline-none focus:border-[#3185D8]"
                />
              </div>
            </div>

            <div className="flex justify-end pt-1">
              <button
                type="submit"
                disabled={changingPassword}
                className="px-5 py-2.5 rounded-xl bg-[#173D6A] text-white text-xs font-bold hover:bg-[#102c4d] disabled:opacity-60 shadow-xs"
              >
                {changingPassword
                  ? lang === 'ar'
                    ? 'جاري التحديث...'
                    : 'Updating...'
                  : lang === 'ar'
                    ? 'تحديث كلمة المرور'
                    : 'Update Password'}
              </button>
            </div>
          </form>
        )}
      </div>

      {/* 6. Support Tickets Section (Teacher / Parent only) */}
      {shouldShowSupportTickets && (
        <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-xs">
          <button
            type="button"
            onClick={() => toggleSection('support')}
            className="w-full p-5 text-start flex items-center justify-between gap-3 hover:bg-slate-50/60 transition-colors"
          >
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-9 h-9 rounded-xl bg-blue-50 text-[#3185D8] flex items-center justify-center shrink-0">
                <Briefcase className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-[#173D6A]">
                  {lang === 'ar' ? 'الدعم الفني والشكاوى' : 'Support Tickets & Inquiries'}
                </h3>
                <p className="text-xs text-slate-500">
                  {lang === 'ar'
                    ? 'فتح تذاكر ومتابعة الردود من إدارة المنصة.'
                    : 'Submit inquiries and track admin responses.'}
                </p>
              </div>
            </div>
            <div className="text-slate-400">
              {openSections.support ? <ChevronUp className="w-5 h-5" /> : <ChevronDown className="w-5 h-5" />}
            </div>
          </button>

          {openSections.support && (
            <div className="p-5 pt-1 border-t border-slate-100 space-y-4">
              {ticketNotice && (
                <p
                  className={`text-xs p-3 rounded-xl font-medium ${
                    ticketNotice.type === 'ok' ? 'bg-emerald-50 text-[#269B69]' : 'bg-red-50 text-red-700'
                  }`}
                >
                  {ticketNotice.text}
                </p>
              )}

              <form onSubmit={submitTicket} className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                <select
                  value={ticketForm.category}
                  onChange={(e) => setTicketForm({ ...ticketForm, category: e.target.value })}
                  className="px-3 py-2 rounded-xl border border-slate-200 text-sm bg-white"
                >
                  <option value="General">{lang === 'ar' ? 'عام' : 'General'}</option>
                  <option value="Booking">{lang === 'ar' ? 'الحجوزات' : 'Booking'}</option>
                  <option value="Payment">{lang === 'ar' ? 'المدفوعات' : 'Payment'}</option>
                  <option value="Classroom">{lang === 'ar' ? 'الفصل الافتراضي' : 'Classroom'}</option>
                </select>
                <input
                  type="text"
                  required
                  placeholder={lang === 'ar' ? 'عنوان التذكرة' : 'Ticket subject'}
                  value={ticketForm.subject}
                  onChange={(e) => setTicketForm({ ...ticketForm, subject: e.target.value })}
                  className="px-3 py-2 rounded-xl border border-slate-200 text-sm sm:col-span-2"
                />
                <button
                  type="submit"
                  disabled={submittingTicket}
                  className="px-4 py-2 rounded-xl bg-[#3185D8] text-white text-sm font-semibold hover:bg-[#256db6]"
                >
                  {submittingTicket
                    ? lang === 'ar'
                      ? 'جارٍ الإرسال...'
                      : 'Sending...'
                    : lang === 'ar'
                      ? 'فتح تذكرة'
                      : 'Submit'}
                </button>
                <textarea
                  required
                  rows={2}
                  placeholder={lang === 'ar' ? 'تفاصيل المشكلة أو الشكوى...' : 'Describe issue...'}
                  value={ticketForm.description}
                  onChange={(e) => setTicketForm({ ...ticketForm, description: e.target.value })}
                  className="sm:col-span-4 px-3 py-2 rounded-xl border border-slate-200 text-sm"
                />
              </form>

              <div className="space-y-2 pt-2">
                {tickets.map((t) => (
                  <div
                    key={String(t.id)}
                    className="p-3 rounded-xl bg-[#F5F7FA] flex items-center justify-between text-xs"
                  >
                    <div>
                      <p className="font-semibold text-[#173D6A]">
                        {String(t.ticket_ref)} · {String(t.subject)}
                      </p>
                      <p className="text-slate-600 mt-0.5">{String(t.description)}</p>
                    </div>
                    <span className="font-semibold text-[#3185D8]">
                      {localizeStatusLabel(String(t.status), lang)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* ================= 7. SINGLE BOTTOM SIGN OUT BUTTON ================= */}
      {user && (
        <div className="bg-white rounded-2xl border border-red-100 p-5 flex flex-wrap items-center justify-between gap-3 shadow-xs mt-6">
          <div>
            <p className="text-sm font-bold text-[#102A4E]">
              {lang === 'ar' ? 'إدارة الجلسة وتسجيل الخروج' : 'Account Session & Sign Out'}
            </p>
            <p className="text-xs text-slate-500 mt-0.5">
              {lang === 'ar'
                ? 'يمكنك إنهاء جلستك الحالية بأمان في أي وقت من زر تسجيل الخروج.'
                : 'Safely terminate your current NEXORA session at any time.'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => void logout()}
            data-testid="profile-signout-btn"
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs sm:text-sm font-bold transition-colors shadow-xs"
          >
            <LogOut className="w-4 h-4" />
            <span>{lang === 'ar' ? 'تسجيل الخروج' : 'Sign Out'}</span>
          </button>
        </div>
      )}
    </div>
  );
}
