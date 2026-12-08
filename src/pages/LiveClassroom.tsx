import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Camera,
  CameraOff,
  CheckCircle2,
  Eraser,
  FilePlus2,
  FileDown,
  Hand,
  Mic,
  MicOff,
  MonitorUp,
  Pen,
  Plus,
  Square,
  Circle,
  Triangle,
  Minus,
  ArrowUpRight,
  Trash2,
  Type,
  Undo2,
  Redo2,
  Sigma,
  ShieldAlert,
  X,
  AlertCircle,
  AlertTriangle,
  Clock,
  Play,
  Printer,
  Download,
  Check,
  Users,
  Settings,
  ZoomIn,
  ZoomOut,
  RotateCcw,
  Sparkles,
  ChevronLeft,
  ChevronRight,
  Layers,
  Lock,
  Unlock,
  Volume2,
  SwitchCamera,
} from 'lucide-react';
import { useApp } from '../contexts/AppContext';
import { apiFetch, getAuthToken } from '../lib/api';

interface Stroke {
  id: string;
  page: number;
  tool: 'pen' | 'brush' | 'eraser' | 'rect' | 'circle' | 'triangle' | 'arrow' | 'line' | 'text' | 'math' | 'laser';
  color: string;
  width: number;
  points: Array<{ x: number; y: number }>;
  text?: string;
}

interface ChatEntry {
  id: string;
  userId: number;
  senderName: string;
  role: string;
  text: string;
  createdAt: string;
}

interface Participant {
  userId: number;
  fullName: string;
  role: string;
  micOn: boolean;
  camOn: boolean;
  screenOn?: boolean;
  handRaised: boolean;
}

interface PeerEntry {
  pc: RTCPeerConnection;
  makingOffer: boolean;
  ignoreOffer: boolean;
  isSettingRemoteAnswerPending: boolean;
  pendingIce: RTCIceCandidateInit[];
  remoteStream: MediaStream;
}

const RTC_CONFIG: RTCConfiguration = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
    { urls: 'stun:stun2.l.google.com:19302' },
    { urls: 'stun:stun3.l.google.com:19302' },
    { urls: 'stun:stun4.l.google.com:19302' },
    { urls: 'stun:global.stun.twilio.com:3478' },
  ],
  iceCandidatePoolSize: 6,
};

export function LiveClassroom({ roomId }: { roomId: string }) {
  const { user, lang, navigate } = useApp();
  const [lesson, setLesson] = useState<Record<string, unknown> | null>(null);
  const [error, setError] = useState('');

  // WebSocket & collaborative state
  const wsRef = useRef<WebSocket | null>(null);
  const [wsState, setWsState] = useState<'connecting' | 'connected' | 'disconnected'>('connecting');
  const [strokes, setStrokes] = useState<Stroke[]>([]);
  const [activePage, setActivePage] = useState(0);
  const [pageCount, setPageCount] = useState(3);
  const [chat, setChat] = useState<ChatEntry[]>([]);
  const [files, setFiles] = useState<Array<{ id: string; name: string; senderName: string; url: string }>>([]);
  const [participants, setParticipants] = useState<Participant[]>([]);
  const [startedAt, setStartedAt] = useState<string | null>(null);
  const [endedAt, setEndedAt] = useState<string | null>(null);
  const [scheduledDurationMin, setScheduledDurationMin] = useState<number>(60);
  const [finalDurationSec, setFinalDurationSec] = useState<number>(0);
  const [sessionStatus, setSessionStatus] = useState<'not_started' | 'started' | 'ended'>('not_started');
  const [summary, setSummary] = useState('');
  const [elapsedSec, setElapsedSec] = useState(0);
  const [showEndConfirmModal, setShowEndConfirmModal] = useState(false);
  const [showExportModal, setShowExportModal] = useState(false);
  const [exportedImageUrl, setExportedImageUrl] = useState<string | null>(null);
  const [redoStack, setRedoStack] = useState<Stroke[]>([]);
  const [zoomLevel, setZoomLevel] = useState<number>(1);
  const [studentCanDraw, setStudentCanDraw] = useState<boolean>(true);
  const [remoteLaser, setRemoteLaser] = useState<{ x: number; y: number; active: boolean; userName: string; role: string } | null>(null);
  const [localLaser, setLocalLaser] = useState<{ x: number; y: number; active: boolean } | null>(null);
  const [showClearConfirmModal, setShowClearConfirmModal] = useState<boolean>(false);
  const [showDeletePageConfirmModal, setShowDeletePageConfirmModal] = useState<boolean>(false);
  const [showAttendeesModal, setShowAttendeesModal] = useState<boolean>(false);
  const [showSettingsModal, setShowSettingsModal] = useState<boolean>(false);
  const [showThumbnailsDrawer, setShowThumbnailsDrawer] = useState<boolean>(false);
  const [exportMode, setExportMode] = useState<'all' | 'current'>('all');
  const [exportedPages, setExportedPages] = useState<Array<{ pageNum: number; dataUrl: string }>>([]);
  const [isExporting, setIsExporting] = useState<boolean>(false);
  const [shapeType, setShapeType] = useState<'rect' | 'circle' | 'triangle' | 'arrow' | 'line'>('rect');

  // Media, microphone level, screen share & WebRTC peer state
  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const localVideoMobileRef = useRef<HTMLVideoElement | null>(null);
  const remoteVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteVideoMobileRef = useRef<HTMLVideoElement | null>(null);
  const remoteAudioRef = useRef<HTMLAudioElement | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const screenStreamRef = useRef<MediaStream | null>(null);
  const remoteStreamRef = useRef<MediaStream | null>(null);
  const peerEntriesRef = useRef<Map<number, PeerEntry>>(new Map());
  const micAnalyserTimerRef = useRef<number | null>(null);
  const micAudioCtxRef = useRef<AudioContext | null>(null);
  const micOnRef = useRef(false);
  const camOnRef = useRef(false);
  const screenOnRef = useRef(false);
  const langRef = useRef(lang);
  langRef.current = lang;

  // Hybrid relay fallback state (activates only when P2P UDP ICE cannot connect)
  const p2pConnectedRef = useRef(false);
  const relayFallbackActiveRef = useRef(false);
  const iceFallbackTimerRef = useRef<number | null>(null);
  const participantsCountRef = useRef(0);
  const relayVideoCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const relayVideoStreamRef = useRef<MediaStream | null>(null);
  const relayVideoActiveRef = useRef(false);
  const relayImgBusyRef = useRef(false);
  const relaySenderCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const relayVideoTimerRef = useRef<number | null>(null);
  const relayAudioInCtxRef = useRef<AudioContext | null>(null);
  const relayAudioInProcessorRef = useRef<ScriptProcessorNode | null>(null);
  const relayAudioOutCtxRef = useRef<AudioContext | null>(null);
  const relayAudioDestRef = useRef<MediaStreamAudioDestinationNode | null>(null);
  const relayAudioStreamRef = useRef<MediaStream | null>(null);
  const relayAudioActiveRef = useRef(false);
  const relayAudioNextTimeRef = useRef(0);
  const lastVideoTrackKeyRef = useRef('');
  const lastAudioTrackKeyRef = useRef('');

  const [micOn, setMicOn] = useState(false);
  const [camOn, setCamOn] = useState(false);
  const [screenOn, setScreenOn] = useState(false);
  const [handRaised, setHandRaised] = useState(false);
  const [micLevel, setMicLevel] = useState(0);
  const [rtcConnectionState, setRtcConnectionState] = useState<string>('idle');
  const [audioUnlockNeeded, setAudioUnlockNeeded] = useState(false);
  const [mediaNotice, setMediaNotice] = useState<string | null>(null);
  const [localStreamVersion, setLocalStreamVersion] = useState(0);
  const [remoteStreamVersion, setRemoteStreamVersion] = useState(0);
  const [cameraFacing, setCameraFacing] = useState<'user' | 'environment'>('user');
  const [isFlippingCam, setIsFlippingCam] = useState(false);

  // Whiteboard drawing (both mobile and desktop canvas surfaces)
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const canvasMobileRef = useRef<HTMLCanvasElement | null>(null);
  const [tool, setTool] = useState<Stroke['tool']>('pen');
  const [color, setColor] = useState('#173D6A');
  const [lineWidth, setLineWidth] = useState(3);
  const [drawing, setDrawing] = useState(false);
  const activeStrokeRef = useRef<Stroke | null>(null);
  const [textInput, setTextInput] = useState('');
  const [fileNameInput, setFileNameInput] = useState('');
  const [summaryInput, setSummaryInput] = useState('');
  const [securityAlert, setSecurityAlert] = useState<string | null>(null);

  const sendWs = useCallback((payload: Record<string, unknown>) => {
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify(payload));
    }
  }, []);

  const formatMediaError = useCallback(
    (err: unknown, target: 'mic' | 'cam' | 'screen') => {
      const name = err instanceof DOMException ? err.name : '';
      if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
        return lang === 'ar'
          ? target === 'mic'
            ? 'تم رفض إذن الميكروفون من المتصفح. يرجى السماح بالوصول للميكروفون من شريط العنوان.'
            : target === 'cam'
              ? 'تم رفض إذن الكاميرا من المتصفح. يرجى السماح بالوصول للكاميرا من شريط العنوان.'
              : 'تم إلغاء مشاركة الشاشة.'
          : target === 'mic'
            ? 'Microphone permission was denied. Please allow microphone access in your browser.'
            : target === 'cam'
              ? 'Camera permission was denied. Please allow camera access in your browser.'
              : 'Screen sharing permission was cancelled.';
      }
      if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
        return lang === 'ar'
          ? target === 'mic'
            ? 'لم يتم العثور على ميكروفون متصل بهذا الجهاز.'
            : 'لم يتم العثور على كاميرا متصلة بهذا الجهاز.'
          : target === 'mic'
            ? 'No microphone device was detected on this device.'
            : 'No camera device was detected on this device.';
      }
      if (name === 'NotReadableError') {
        return lang === 'ar'
          ? 'الجهاز قيد الاستخدام بواسطة تطبيق آخر حالياً.'
          : 'Camera or microphone is currently busy in another application.';
      }
      return lang === 'ar'
        ? 'تعذر تشغيل الوسائط في المتصفح. تأكد من دعم WebRTC وتوصيل الجهاز.'
        : 'Unable to start media device. Ensure camera/mic permissions are supported.';
    },
    [lang]
  );

  const stopMicMeter = useCallback(() => {
    if (micAnalyserTimerRef.current !== null) {
      window.clearInterval(micAnalyserTimerRef.current);
      micAnalyserTimerRef.current = null;
    }
    if (micAudioCtxRef.current) {
      void micAudioCtxRef.current.close().catch(() => {});
      micAudioCtxRef.current = null;
    }
    setMicLevel(0);
  }, []);

  const startMicMeter = useCallback(
    (stream: MediaStream) => {
      stopMicMeter();
      const audioTracks = stream.getAudioTracks();
      if (!audioTracks.length) return;
      try {
        const AudioCtor =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (!AudioCtor) return;
        const ctx = new AudioCtor();
        micAudioCtxRef.current = ctx;
        const source = ctx.createMediaStreamSource(new MediaStream([audioTracks[0]]));
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 256;
        source.connect(analyser);
        const data = new Uint8Array(analyser.frequencyBinCount);
        micAnalyserTimerRef.current = window.setInterval(() => {
          analyser.getByteFrequencyData(data);
          let sum = 0;
          for (let i = 0; i < data.length; i++) sum += data[i];
          const avg = Math.min(100, Math.round((sum / data.length / 128) * 100));
          setMicLevel(avg);
        }, 120);
      } catch {
        // AudioContext unsupported in headless environment
      }
    },
    [stopMicMeter]
  );

  const getActiveAudioTrack = useCallback((): MediaStreamTrack | null => {
    if (!micOnRef.current) return null;
    return mediaStreamRef.current?.getAudioTracks().find((t) => t.readyState === 'live') ?? null;
  }, []);

  const getActiveVideoTrack = useCallback((): MediaStreamTrack | null => {
    if (screenOnRef.current) {
      return screenStreamRef.current?.getVideoTracks().find((t) => t.readyState === 'live') ?? null;
    }
    if (camOnRef.current) {
      return mediaStreamRef.current?.getVideoTracks().find((t) => t.readyState === 'live') ?? null;
    }
    return null;
  }, []);

  const stopRelaySenders = useCallback(() => {
    if (relayVideoTimerRef.current !== null) {
      window.clearInterval(relayVideoTimerRef.current);
      relayVideoTimerRef.current = null;
    }
    if (relayAudioInProcessorRef.current) {
      try {
        relayAudioInProcessorRef.current.disconnect();
      } catch {
        // ignore
      }
      relayAudioInProcessorRef.current = null;
    }
    if (relayAudioInCtxRef.current) {
      void relayAudioInCtxRef.current.close().catch(() => {});
      relayAudioInCtxRef.current = null;
    }
  }, []);

  const ensureRelayVideoStream = useCallback(() => {
    if (!relayVideoCanvasRef.current) {
      const c = document.createElement('canvas');
      c.width = 320;
      c.height = 180;
      relayVideoCanvasRef.current = c;
      const ctx = c.getContext('2d');
      if (ctx) {
        ctx.fillStyle = '#0b1f38';
        ctx.fillRect(0, 0, 320, 180);
      }
      if (typeof c.captureStream === 'function') {
        relayVideoStreamRef.current = c.captureStream(15);
      }
    }
    return {
      canvas: relayVideoCanvasRef.current,
      stream: relayVideoStreamRef.current,
    };
  }, []);

  const ensureRelayAudioOutput = useCallback(() => {
    try {
      const AudioCtor =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtor) return null;
      if (!relayAudioOutCtxRef.current || relayAudioOutCtxRef.current.state === 'closed') {
        const ctx = new AudioCtor();
        const dest = ctx.createMediaStreamDestination();
        relayAudioOutCtxRef.current = ctx;
        relayAudioDestRef.current = dest;
        relayAudioStreamRef.current = dest.stream;
        relayAudioNextTimeRef.current = ctx.currentTime;
      }
      if (relayAudioOutCtxRef.current.state === 'suspended') {
        void relayAudioOutCtxRef.current.resume().catch(() => {});
      }
      return {
        ctx: relayAudioOutCtxRef.current,
        dest: relayAudioDestRef.current!,
        stream: relayAudioStreamRef.current!,
      };
    } catch {
      return null;
    }
  }, []);

  const syncRelaySenders = useCallback(() => {
    const shouldRelay =
      !p2pConnectedRef.current &&
      relayFallbackActiveRef.current &&
      participantsCountRef.current > 1 &&
      wsRef.current?.readyState === WebSocket.OPEN;

    // Video relay timer
    const wantVideoRelay = shouldRelay && (camOnRef.current || screenOnRef.current);
    if (!wantVideoRelay && relayVideoTimerRef.current !== null) {
      window.clearInterval(relayVideoTimerRef.current);
      relayVideoTimerRef.current = null;
    } else if (wantVideoRelay && relayVideoTimerRef.current === null) {
      if (!relaySenderCanvasRef.current) {
        const c = document.createElement('canvas');
        c.width = 320;
        c.height = 180;
        relaySenderCanvasRef.current = c;
      }
      const captureAndSend = () => {
        if (
          p2pConnectedRef.current ||
          !relayFallbackActiveRef.current ||
          !(camOnRef.current || screenOnRef.current) ||
          participantsCountRef.current <= 1
        ) {
          return;
        }
        const ws = wsRef.current;
        if (!ws || ws.readyState !== WebSocket.OPEN || ws.bufferedAmount > 120_000) return;
        const videoEl =
          localVideoRef.current && localVideoRef.current.videoWidth > 0
            ? localVideoRef.current
            : localVideoMobileRef.current || localVideoRef.current;
        const canvas = relaySenderCanvasRef.current;
        if (!videoEl || !canvas || videoEl.readyState < 2 || videoEl.videoWidth === 0) return;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        ctx.drawImage(videoEl, 0, 0, canvas.width, canvas.height);
        const dataUrl = canvas.toDataURL('image/jpeg', 0.62);
        if (dataUrl.length <= 145_000) {
          ws.send(JSON.stringify({ type: 'rtc:relay-video', dataUrl }));
        }
      };
      captureAndSend();
      relayVideoTimerRef.current = window.setInterval(captureAndSend, 115);
    }

    // Audio relay PCM sender
    const audioTrack = getActiveAudioTrack();
    const wantAudioRelay = shouldRelay && Boolean(audioTrack);
    if (!wantAudioRelay && relayAudioInProcessorRef.current) {
      try {
        relayAudioInProcessorRef.current.disconnect();
      } catch {
        // ignore
      }
      relayAudioInProcessorRef.current = null;
      if (relayAudioInCtxRef.current) {
        void relayAudioInCtxRef.current.close().catch(() => {});
        relayAudioInCtxRef.current = null;
      }
    } else if (wantAudioRelay && audioTrack && !relayAudioInProcessorRef.current) {
      try {
        const AudioCtor =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (AudioCtor) {
          const ctx = new AudioCtor({ sampleRate: 16000 });
          relayAudioInCtxRef.current = ctx;
          const src = ctx.createMediaStreamSource(new MediaStream([audioTrack]));
          const processor = ctx.createScriptProcessor(2048, 1, 1);
          const silentGain = ctx.createGain();
          silentGain.gain.value = 0;
          processor.onaudioprocess = (ev) => {
            if (
              p2pConnectedRef.current ||
              !relayFallbackActiveRef.current ||
              !micOnRef.current ||
              participantsCountRef.current <= 1
            ) {
              return;
            }
            const ws = wsRef.current;
            if (!ws || ws.readyState !== WebSocket.OPEN || ws.bufferedAmount > 96_000) return;
            const ch = ev.inputBuffer.getChannelData(0);
            const pcm = new Int16Array(ch.length);
            for (let i = 0; i < ch.length; i++) {
              const clamped = Math.max(-1, Math.min(1, ch[i]));
              pcm[i] = clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff;
            }
            const bytes = new Uint8Array(pcm.buffer);
            let bin = '';
            for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
            ws.send(
              JSON.stringify({
                type: 'rtc:relay-audio',
                pcm: btoa(bin),
                sampleRate: ctx.sampleRate,
              })
            );
          };
          src.connect(processor);
          processor.connect(silentGain);
          silentGain.connect(ctx.destination);
          relayAudioInProcessorRef.current = processor;
        }
      } catch {
        // AudioContext blocked before gesture
      }
    }
  }, [getActiveAudioTrack]);

  const attachLocalStream = useCallback(() => {
    const stream = screenOnRef.current && screenStreamRef.current
      ? screenStreamRef.current
      : camOnRef.current && mediaStreamRef.current
        ? mediaStreamRef.current
        : null;

    const elements = [localVideoRef.current, localVideoMobileRef.current];
    for (const el of elements) {
      if (el) {
        if (el.srcObject !== stream) {
          el.srcObject = stream;
        }
        if (stream) {
          void el.play().catch(() => {});
        }
      }
    }
  }, []);

  const remoteParticipant = participants.find((p) => p.userId !== user?.id);
  const remoteLiveVideoTracks =
    remoteStreamRef.current?.getVideoTracks().filter((t) => t.readyState === 'live') ?? [];
  const remoteLiveAudioTracks =
    remoteStreamRef.current?.getAudioTracks().filter((t) => t.readyState === 'live') ?? [];

  const remoteHasVideo = Boolean(
    remoteParticipant?.camOn ||
      remoteParticipant?.screenOn ||
      remoteLiveVideoTracks.length > 0 ||
      (relayVideoActiveRef.current && relayVideoStreamRef.current)
  );

  const remoteHasAudio = Boolean(
    remoteParticipant?.micOn ||
      remoteLiveAudioTracks.length > 0 ||
      (relayAudioActiveRef.current && relayAudioStreamRef.current)
  );

  const attachRemoteStream = useCallback(() => {
    const p2pStream = remoteStreamRef.current;
    const relayStream = relayVideoStreamRef.current;
    const p2pHasLiveVideo = p2pStream?.getVideoTracks().some((t) => t.readyState === 'live') ?? false;
    const streamToUse = p2pHasLiveVideo
      ? p2pStream
      : relayVideoActiveRef.current && relayStream
        ? relayStream
        : p2pStream;

    const videoElements = [remoteVideoRef.current, remoteVideoMobileRef.current];
    for (const el of videoElements) {
      if (el) {
        if (remoteHasVideo && streamToUse) {
          if (el.srcObject !== streamToUse) {
            el.srcObject = streamToUse;
          }
          void el.play().catch(() => {});
        } else if (!remoteHasVideo) {
          el.srcObject = null;
        }
      }
    }

    const audioEl = remoteAudioRef.current;
    if (audioEl) {
      if (p2pStream && p2pStream.getAudioTracks().some((t) => t.readyState === 'live')) {
        if (audioEl.srcObject !== p2pStream) {
          audioEl.srcObject = p2pStream;
        }
        audioEl
          .play()
          .then(() => setAudioUnlockNeeded(false))
          .catch(() => setAudioUnlockNeeded(true));
      } else if (!remoteHasAudio) {
        audioEl.srcObject = null;
        setAudioUnlockNeeded(false);
      }
    }
  }, [remoteHasVideo, remoteHasAudio]);

  const syncTracksToPeers = useCallback(async () => {
    const activeVideoTrack = getActiveVideoTrack();
    const activeAudioTrack = getActiveAudioTrack();
    const outgoingStream = new MediaStream();
    if (activeAudioTrack) outgoingStream.addTrack(activeAudioTrack);
    if (activeVideoTrack) outgoingStream.addTrack(activeVideoTrack);

    for (const [peerUserId, entry] of peerEntriesRef.current.entries()) {
      const { pc } = entry;
      if (pc.connectionState === 'closed') continue;
      const transceivers = pc.getTransceivers();
      let audioTransceiver = transceivers.find(
        (t) => t.receiver.track?.kind === 'audio' || t.sender.track?.kind === 'audio'
      );
      let videoTransceiver = transceivers.find(
        (t) => t.receiver.track?.kind === 'video' || t.sender.track?.kind === 'video'
      );

      let renegotiate = false;

      try {
        if (!audioTransceiver && typeof pc.addTransceiver === 'function') {
          audioTransceiver = pc.addTransceiver(activeAudioTrack || 'audio', {
            direction: 'sendrecv',
            streams: [outgoingStream],
          });
          renegotiate = true;
        } else if (audioTransceiver) {
          if (audioTransceiver.direction !== 'sendrecv') {
            audioTransceiver.direction = 'sendrecv';
            renegotiate = true;
          }
          await audioTransceiver.sender.replaceTrack(activeAudioTrack);
          if (activeAudioTrack && typeof audioTransceiver.sender.setStreams === 'function') {
            audioTransceiver.sender.setStreams(outgoingStream);
          }
        }

        if (!videoTransceiver && typeof pc.addTransceiver === 'function') {
          videoTransceiver = pc.addTransceiver(activeVideoTrack || 'video', {
            direction: 'sendrecv',
            streams: [outgoingStream],
          });
          renegotiate = true;
        } else if (videoTransceiver) {
          if (videoTransceiver.direction !== 'sendrecv') {
            videoTransceiver.direction = 'sendrecv';
            renegotiate = true;
          }
          await videoTransceiver.sender.replaceTrack(activeVideoTrack);
          if (activeVideoTrack && typeof videoTransceiver.sender.setStreams === 'function') {
            videoTransceiver.sender.setStreams(outgoingStream);
          }
        }
      } catch {
        // ignore transient replaceTrack errors during teardown
      }

      if (renegotiate && pc.signalingState === 'stable' && !entry.makingOffer) {
        try {
          entry.makingOffer = true;
          const offer = await pc.createOffer();
          await pc.setLocalDescription(offer);
          if (pc.localDescription) {
            sendWs({ type: 'rtc:offer', targetUserId: peerUserId, sdp: pc.localDescription });
          }
        } catch {
          // ignore transient offer race
        } finally {
          entry.makingOffer = false;
        }
      }
    }
    syncRelaySenders();
  }, [getActiveAudioTrack, getActiveVideoTrack, sendWs, syncRelaySenders]);

  const getOrCreatePeerEntry = useCallback(
    (peerUserId: number, isInitiator: boolean): PeerEntry => {
      const existing = peerEntriesRef.current.get(peerUserId);
      if (existing && existing.pc.connectionState !== 'closed' && existing.pc.connectionState !== 'failed') {
        return existing;
      }
      if (existing) {
        existing.pc.close();
        peerEntriesRef.current.delete(peerUserId);
      }

      const pc = new RTCPeerConnection(RTC_CONFIG);
      const remoteStream = new MediaStream();
      const entry: PeerEntry = {
        pc,
        makingOffer: false,
        ignoreOffer: false,
        isSettingRemoteAnswerPending: false,
        pendingIce: [],
        remoteStream,
      };
      peerEntriesRef.current.set(peerUserId, entry);

      pc.onicecandidate = (event) => {
        if (event.candidate) {
          sendWs({ type: 'rtc:ice', targetUserId: peerUserId, candidate: event.candidate });
        }
      };

      pc.onnegotiationneeded = async () => {
        try {
          entry.makingOffer = true;
          const offer = await pc.createOffer();
          await pc.setLocalDescription(offer);
          if (pc.localDescription) {
            sendWs({ type: 'rtc:offer', targetUserId: peerUserId, sdp: pc.localDescription });
          }
        } catch {
          // ignore transient negotiation errors
        } finally {
          entry.makingOffer = false;
        }
      };

      pc.ontrack = (event) => {
        const target = entry.remoteStream;
        const incoming = event.streams?.[0]?.getTracks() ?? [event.track];
        for (const tr of incoming) {
          if (!target.getTracks().some((t) => t.id === tr.id)) {
            target.addTrack(tr);
          }
        }
        if (event.track && !target.getTracks().some((t) => t.id === event.track.id)) {
          target.addTrack(event.track);
        }
        remoteStreamRef.current = target;
        setRemoteStreamVersion((v) => v + 1);
        event.track.onunmute = () => {
          setRemoteStreamVersion((v) => v + 1);
          attachRemoteStream();
        };
        event.track.onmute = () => setRemoteStreamVersion((v) => v + 1);
        event.track.onended = () => setRemoteStreamVersion((v) => v + 1);
        attachRemoteStream();
      };

      const syncConnState = () => {
        const cState = pc.connectionState;
        const iState = pc.iceConnectionState;
        const isUp = cState === 'connected' || iState === 'connected' || iState === 'completed';
        if (isUp) {
          p2pConnectedRef.current = true;
          relayFallbackActiveRef.current = false;
          stopRelaySenders();
          setRtcConnectionState('connected');
          setRemoteStreamVersion((v) => v + 1);
          attachRemoteStream();
        } else if (cState === 'failed' || iState === 'failed') {
          p2pConnectedRef.current = false;
          if (participantsCountRef.current > 1 && wsRef.current?.readyState === WebSocket.OPEN) {
            relayFallbackActiveRef.current = true;
            setRtcConnectionState('connected');
            syncRelaySenders();
            attachRemoteStream();
          } else {
            setRtcConnectionState('failed');
          }
        } else if (!relayFallbackActiveRef.current) {
          setRtcConnectionState(cState || iState || 'connecting');
        }
        if (cState === 'closed' || cState === 'failed') {
          if (peerEntriesRef.current.get(peerUserId) === entry) {
            peerEntriesRef.current.delete(peerUserId);
          }
        }
      };

      pc.onconnectionstatechange = syncConnState;
      pc.oniceconnectionstatechange = syncConnState;

      if (isInitiator) {
        const outgoing = new MediaStream();
        const activeAudio = getActiveAudioTrack();
        const activeVideo = getActiveVideoTrack();
        if (activeAudio) outgoing.addTrack(activeAudio);
        if (activeVideo) outgoing.addTrack(activeVideo);

        pc.addTransceiver(activeAudio ?? 'audio', { direction: 'sendrecv', streams: [outgoing] });
        pc.addTransceiver(activeVideo ?? 'video', { direction: 'sendrecv', streams: [outgoing] });
      }

      return entry;
    },
    [getActiveAudioTrack, getActiveVideoTrack, sendWs, stopRelaySenders, syncRelaySenders, attachRemoteStream]
  );

  // Attach local media/screen stream to both mobile and desktop video elements
  useEffect(() => {
    attachLocalStream();
    syncRelaySenders();
  }, [camOn, screenOn, localStreamVersion, attachLocalStream, syncRelaySenders]);

  // Attach remote stream to both mobile and desktop video elements
  useEffect(() => {
    attachRemoteStream();
  }, [remoteStreamVersion, remoteHasVideo, remoteHasAudio, attachRemoteStream]);

  useEffect(() => {
    apiFetch<{ lesson: Record<string, unknown> }>(`/api/classroom/${encodeURIComponent(roomId)}`)
      .then((res) => {
        setLesson(res.lesson);
        if (res.lesson.started_at) setStartedAt(String(res.lesson.started_at));
        if (res.lesson.ended_at) setEndedAt(String(res.lesson.ended_at));
        if (res.lesson.scheduled_duration_min) setScheduledDurationMin(Number(res.lesson.scheduled_duration_min));
        if (res.lesson.final_duration_sec) setFinalDurationSec(Number(res.lesson.final_duration_sec));
        if (res.lesson.session_status) setSessionStatus(String(res.lesson.session_status) as 'not_started' | 'started' | 'ended');
        if (res.lesson.summary) setSummary(String(res.lesson.summary));
      })
      .catch((err) =>
        setError(
          err instanceof Error
            ? err.message
            : langRef.current === 'ar'
              ? 'تعذر تحميل الفصل الافتراضي.'
              : 'Unable to load classroom.'
        )
      );
  }, [roomId]);

  useEffect(() => {
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const token = getAuthToken() || '';
    const ws = new WebSocket(
      `${proto}//${window.location.host}/ws/classroom?roomId=${encodeURIComponent(roomId)}&token=${encodeURIComponent(token)}`
    );
    wsRef.current = ws;

    ws.onopen = () => setWsState('connected');
    ws.onclose = () => {
      setWsState('disconnected');
      stopRelaySenders();
    };

    const handleParticipantList = (list: Participant[]) => {
      setParticipants(list);
      participantsCountRef.current = list.length;
      const hasOther = list.some((p) => p.userId !== user?.id);

      for (const p of list) {
        if (p.userId !== user?.id && (user?.id ?? 0) > p.userId) {
          getOrCreatePeerEntry(p.userId, true);
        }
      }

      if (hasOther) {
        if (iceFallbackTimerRef.current === null && !p2pConnectedRef.current) {
          iceFallbackTimerRef.current = window.setTimeout(() => {
            iceFallbackTimerRef.current = null;
            if (!p2pConnectedRef.current && participantsCountRef.current > 1 && wsRef.current?.readyState === WebSocket.OPEN) {
              relayFallbackActiveRef.current = true;
              setRtcConnectionState('connected');
              syncRelaySenders();
            }
          }, 1200);
        }
      } else {
        if (iceFallbackTimerRef.current !== null) {
          window.clearTimeout(iceFallbackTimerRef.current);
          iceFallbackTimerRef.current = null;
        }
        relayFallbackActiveRef.current = false;
        p2pConnectedRef.current = false;
        stopRelaySenders();
        setRtcConnectionState('idle');
      }

      const remoteP = list.find((p) => p.userId !== user?.id);
      if (remoteP?.micOn && relayFallbackActiveRef.current && !relayAudioActiveRef.current) {
        const out = ensureRelayAudioOutput();
        if (out) {
          relayAudioActiveRef.current = true;
        }
      }
      syncRelaySenders();
      setRemoteStreamVersion((v) => v + 1);
    };

    ws.onmessage = async (ev) => {
      try {
        const msg = JSON.parse(String(ev.data)) as Record<string, unknown>;
        if (msg.type === 'init') {
          setStrokes((msg.strokes as Stroke[]) || []);
          setActivePage(Number(msg.activePage || 0));
          if (msg.pageCount) setPageCount(Number(msg.pageCount));
          if (msg.studentCanDraw !== undefined) setStudentCanDraw(Boolean(msg.studentCanDraw));
          setChat((msg.chat as ChatEntry[]) || []);
          setFiles((msg.files as typeof files) || []);
          handleParticipantList((msg.participants as Participant[]) || []);
          setStartedAt((msg.startedAt as string) || null);
          setEndedAt((msg.endedAt as string) || null);
          if (msg.scheduledDurationMin) setScheduledDurationMin(Number(msg.scheduledDurationMin));
          if (msg.finalDurationSec) setFinalDurationSec(Number(msg.finalDurationSec));
          if (msg.sessionStatus) setSessionStatus(String(msg.sessionStatus) as 'not_started' | 'started' | 'ended');
          setSummary(String(msg.summary || ''));
        } else if (msg.type === 'stroke:add' && msg.stroke) {
          const st = msg.stroke as Stroke;
          setStrokes((prev) => (prev.some((x) => x.id === st.id) ? prev : [...prev, st]));
        } else if (msg.type === 'strokes:replace') {
          setStrokes((msg.strokes as Stroke[]) || []);
        } else if (msg.type === 'page:change') {
          setActivePage(Number(msg.page || 0));
        } else if (msg.type === 'chat:new' && msg.entry) {
          const entry = msg.entry as ChatEntry;
          setChat((prev) => (prev.some((c) => c.id === entry.id) ? prev : [...prev, entry]));
        } else if (msg.type === 'file:new' && msg.file) {
          const f = msg.file as { id: string; name: string; senderName: string; url: string };
          setFiles((prev) => [...prev, f]);
        } else if (msg.type === 'participants') {
          handleParticipantList((msg.participants as Participant[]) || []);
        } else if (msg.type === 'rtc:peer-left' && msg.userId) {
          const leftId = Number(msg.userId);
          const entry = peerEntriesRef.current.get(leftId);
          if (entry) {
            entry.pc.close();
            peerEntriesRef.current.delete(leftId);
          }
          if (peerEntriesRef.current.size === 0) {
            remoteStreamRef.current = null;
            p2pConnectedRef.current = false;
            relayFallbackActiveRef.current = false;
            relayVideoActiveRef.current = false;
            relayAudioActiveRef.current = false;
            stopRelaySenders();
            setRtcConnectionState('idle');
            setRemoteStreamVersion((v) => v + 1);
          }
        } else if (msg.type === 'rtc:offer' && msg.fromUserId && msg.sdp) {
          const fromId = Number(msg.fromUserId);
          const entry = getOrCreatePeerEntry(fromId, false);
          const pc = entry.pc;
          const polite = (user?.id ?? 0) < fromId;
          const readyForOffer =
            !entry.makingOffer &&
            (pc.signalingState === 'stable' || entry.isSettingRemoteAnswerPending);
          const offerCollision = !readyForOffer;
          entry.ignoreOffer = !polite && offerCollision;
          if (entry.ignoreOffer) return;

          await pc.setRemoteDescription(new RTCSessionDescription(msg.sdp as RTCSessionDescriptionInit));
          const activeAudio = getActiveAudioTrack();
          const activeVideo = getActiveVideoTrack();
          const outStream = new MediaStream();
          if (activeAudio) outStream.addTrack(activeAudio);
          if (activeVideo) outStream.addTrack(activeVideo);
          for (const tr of pc.getTransceivers()) {
            if (tr.direction === 'recvonly' || tr.direction === 'inactive') {
              tr.direction = 'sendrecv';
            }
            if (tr.receiver.track?.kind === 'audio') {
              await tr.sender.replaceTrack(activeAudio).catch(() => {});
              if (activeAudio && typeof tr.sender.setStreams === 'function') {
                tr.sender.setStreams(outStream);
              }
            } else if (tr.receiver.track?.kind === 'video') {
              await tr.sender.replaceTrack(activeVideo).catch(() => {});
              if (activeVideo && typeof tr.sender.setStreams === 'function') {
                tr.sender.setStreams(outStream);
              }
            }
          }
          while (entry.pendingIce.length > 0) {
            const ice = entry.pendingIce.shift()!;
            await pc.addIceCandidate(new RTCIceCandidate(ice)).catch(() => {});
          }
          const answer = await pc.createAnswer();
          await pc.setLocalDescription(answer);
          if (pc.localDescription) {
            sendWs({ type: 'rtc:answer', targetUserId: fromId, sdp: pc.localDescription });
          }
          attachRemoteStream();
        } else if (msg.type === 'rtc:answer' && msg.fromUserId && msg.sdp) {
          const entry = peerEntriesRef.current.get(Number(msg.fromUserId));
          if (entry) {
            entry.isSettingRemoteAnswerPending = true;
            try {
              await entry.pc.setRemoteDescription(new RTCSessionDescription(msg.sdp as RTCSessionDescriptionInit));
              while (entry.pendingIce.length > 0) {
                const ice = entry.pendingIce.shift()!;
                await entry.pc.addIceCandidate(new RTCIceCandidate(ice)).catch(() => {});
              }
              attachRemoteStream();
            } finally {
              entry.isSettingRemoteAnswerPending = false;
            }
          }
        } else if (msg.type === 'rtc:ice' && msg.fromUserId && msg.candidate) {
          const fromId = Number(msg.fromUserId);
          const entry = getOrCreatePeerEntry(fromId, (user?.id ?? 0) > fromId);
          const candidate = msg.candidate as RTCIceCandidateInit;
          if (entry.pc.remoteDescription && entry.pc.remoteDescription.type) {
            await entry.pc.addIceCandidate(new RTCIceCandidate(candidate)).catch(() => {});
          } else {
            entry.pendingIce.push(candidate);
          }
        } else if (msg.type === 'rtc:relay-video' && typeof msg.dataUrl === 'string') {
          if (p2pConnectedRef.current) return;
          relayFallbackActiveRef.current = true;
          setRtcConnectionState('connected');
          const { canvas } = ensureRelayVideoStream();
          if (!relayImgBusyRef.current) {
            relayImgBusyRef.current = true;
            const img = new Image();
            img.onload = () => {
              relayImgBusyRef.current = false;
              const ctx = canvas.getContext('2d');
              if (ctx) {
                ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
              }
              if (!relayVideoActiveRef.current) {
                relayVideoActiveRef.current = true;
                setRemoteStreamVersion((v) => v + 1);
              }
            };
            img.onerror = () => {
              relayImgBusyRef.current = false;
            };
            img.src = msg.dataUrl;
          }
        } else if (msg.type === 'rtc:relay-audio' && typeof msg.pcm === 'string') {
          if (p2pConnectedRef.current) return;
          relayFallbackActiveRef.current = true;
          setRtcConnectionState('connected');
          const out = ensureRelayAudioOutput();
          if (out) {
            if (!relayAudioActiveRef.current) {
              relayAudioActiveRef.current = true;
              setRemoteStreamVersion((v) => v + 1);
            }
            const bin = atob(msg.pcm);
            const bytes = new Uint8Array(bin.length);
            for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
            const pcm = new Int16Array(bytes.buffer);
            const sr = Math.min(48000, Math.max(8000, Number(msg.sampleRate || 16000)));
            const buf = out.ctx.createBuffer(1, pcm.length, sr);
            const ch = buf.getChannelData(0);
            for (let i = 0; i < pcm.length; i++) ch[i] = pcm[i] / 0x8000;
            const src = out.ctx.createBufferSource();
            src.buffer = buf;
            src.connect(out.dest);
            const now = out.ctx.currentTime;
            if (relayAudioNextTimeRef.current < now || relayAudioNextTimeRef.current > now + 0.35) {
              relayAudioNextTimeRef.current = now + 0.02;
            }
            src.start(relayAudioNextTimeRef.current);
            relayAudioNextTimeRef.current += buf.duration;
          }
        } else if (msg.type === 'lesson:started') {
          setStartedAt(String(msg.startedAt));
          if (msg.scheduledDurationMin) setScheduledDurationMin(Number(msg.scheduledDurationMin));
          setSessionStatus('started');
        } else if (msg.type === 'lesson:ended') {
          setEndedAt(String(msg.endedAt));
          if (msg.finalDurationSec) setFinalDurationSec(Number(msg.finalDurationSec));
          setSessionStatus('ended');
          setSummary(String(msg.summary || ''));
        } else if (msg.type === 'security:blocked') {
          const text =
            langRef.current === 'ar'
              ? String(msg.errorAr || msg.localizedError || 'تم حظر المحتوى بواسطة نظام الأمان لمنع التواصل خارج المنصة.')
              : String(msg.errorEn || msg.localizedError || 'Blocked by NEXORA anti-circumvention security policy.');
          setSecurityAlert(text);
        } else if (msg.type === 'permission:draw') {
          setStudentCanDraw(Boolean(msg.allowed));
        } else if (msg.type === 'permission:denied') {
          setMediaNotice(String(msg.reason || 'صلاحية الرسم معطلة حالياً من قِبل المعلم'));
        } else if (msg.type === 'page:added') {
          setPageCount(Number(msg.pageCount));
          if (msg.newPage !== undefined) setActivePage(Number(msg.newPage));
        } else if (msg.type === 'page:deleted') {
          setPageCount(Number(msg.pageCount));
          if (msg.activePage !== undefined) setActivePage(Number(msg.activePage));
          if (msg.strokes) setStrokes((msg.strokes as Stroke[]) || []);
        } else if (msg.type === 'laser:pointer') {
          setRemoteLaser({
            x: Number(msg.x ?? 0),
            y: Number(msg.y ?? 0),
            active: Boolean(msg.active),
            userName: String(msg.userName || ''),
            role: String(msg.role || ''),
          });
        }
      } catch {
        // ignore malformed frames
      }
    };

    return () => {
      if (iceFallbackTimerRef.current !== null) {
        window.clearTimeout(iceFallbackTimerRef.current);
        iceFallbackTimerRef.current = null;
      }
      ws.close();
      stopMicMeter();
      stopRelaySenders();
      if (relayAudioOutCtxRef.current) {
        void relayAudioOutCtxRef.current.close().catch(() => {});
        relayAudioOutCtxRef.current = null;
      }
      mediaStreamRef.current?.getTracks().forEach((t) => t.stop());
      screenStreamRef.current?.getTracks().forEach((t) => t.stop());
      for (const entry of peerEntriesRef.current.values()) {
        entry.pc.close();
      }
      peerEntriesRef.current.clear();
      remoteStreamRef.current = null;
    };
  }, [
    roomId,
    user?.id,
    getActiveAudioTrack,
    getActiveVideoTrack,
    getOrCreatePeerEntry,
    sendWs,
    stopMicMeter,
    stopRelaySenders,
    syncRelaySenders,
    ensureRelayVideoStream,
    ensureRelayAudioOutput,
  ]);

  useEffect(() => {
    if (!startedAt) {
      setElapsedSec(0);
      return;
    }
    if (endedAt) {
      if (finalDurationSec > 0) {
        setElapsedSec(finalDurationSec);
      } else {
        const startMs = new Date(startedAt).getTime();
        const endMs = new Date(endedAt).getTime();
        setElapsedSec(Math.max(0, Math.floor((endMs - startMs) / 1000)));
      }
      return;
    }
    const update = () => {
      setElapsedSec(Math.max(0, Math.floor((Date.now() - new Date(startedAt).getTime()) / 1000)));
    };
    update();
    const timer = setInterval(update, 1000);
    return () => clearInterval(timer);
  }, [startedAt, endedAt, finalDurationSec]);

  // Math symbols palette & formula templates
  const MATH_SYMBOLS = [
    '√', 'π', 'θ', '∑', '∫', '²', '³', '±', '≤', '≥', '÷', '×', '∞', 'α', 'β', 'Δ', '≠', '≈', '½', '¼', '∂', '∇'
  ];
  const MATH_TEMPLATES = [
    'f(x) = ',
    'a² + b² = c²',
    '∫ f(x)dx',
    'lim(x→0)',
    'E = mc²',
    'sin(θ) + cos(θ)',
    '√x + √y = r',
  ];

  const PALETTE_COLORS = [
    '#173D6A', // NEXORA Deep Navy
    '#3185D8', // NEXORA Primary Blue
    '#269B69', // Success Emerald
    '#DC2626', // Bright Crimson
    '#EA580C', // Vibrant Orange
    '#7C3AED', // Royal Violet
    '#0F172A', // Slate Dark
  ];

  const STROKE_WIDTHS = [
    { value: 2, labelAr: 'رفيع (2px)', labelEn: 'Thin (2px)' },
    { value: 4, labelAr: 'متوسط (4px)', labelEn: 'Medium (4px)' },
    { value: 6, labelAr: 'سميك (6px)', labelEn: 'Thick (6px)' },
    { value: 10, labelAr: 'عريض (10px)', labelEn: 'Bold (10px)' },
  ];

  // Helper to render whiteboard strokes to any 2D canvas context (used for live board & PDF/image export)
  const renderStrokesToContext = useCallback(
    (
      ctx: CanvasRenderingContext2D,
      pageStrokes: Stroke[],
      width: number,
      height: number,
      options?: {
        remoteLaser?: { x: number; y: number; active: boolean; userName: string; role: string } | null;
        localLaser?: { x: number; y: number; active: boolean } | null;
        drawGrid?: boolean;
        headerBanner?: { title: string; teacherName: string; studentName: string; pageNum: number; totalPages: number };
      }
    ) => {
      // 1. White Background
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, width, height);

      // 2. Optional dot grid for writing guidance
      if (options?.drawGrid !== false) {
        ctx.fillStyle = '#E2E8F0';
        for (let x = 24; x < width; x += 24) {
          for (let y = 24; y < height; y += 24) {
            ctx.fillRect(x, y, 1.5, 1.5);
          }
        }
      }

      // 3. Render all strokes for this page
      for (const s of pageStrokes) {
        ctx.save();
        ctx.strokeStyle = s.tool === 'eraser' ? '#FFFFFF' : s.color;
        ctx.fillStyle = s.color;
        ctx.lineWidth = s.tool === 'eraser' ? s.width * 5 : s.tool === 'brush' ? s.width * 2.5 : s.width;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';

        if ((s.tool === 'pen' || s.tool === 'brush' || s.tool === 'eraser') && s.points.length > 0) {
          ctx.beginPath();
          ctx.moveTo(s.points[0].x, s.points[0].y);
          for (let i = 1; i < s.points.length; i++) {
            ctx.lineTo(s.points[i].x, s.points[i].y);
          }
          ctx.stroke();
        } else if (s.tool === 'rect' && s.points.length >= 2) {
          const p0 = s.points[0];
          const p1 = s.points[s.points.length - 1];
          ctx.strokeRect(p0.x, p0.y, p1.x - p0.x, p1.y - p0.y);
        } else if (s.tool === 'circle' && s.points.length >= 2) {
          const p0 = s.points[0];
          const p1 = s.points[s.points.length - 1];
          const rx = Math.abs(p1.x - p0.x) / 2;
          const ry = Math.abs(p1.y - p0.y) / 2;
          const cx = Math.min(p0.x, p1.x) + rx;
          const cy = Math.min(p0.y, p1.y) + ry;
          ctx.beginPath();
          ctx.ellipse(cx, cy, Math.max(1, rx), Math.max(1, ry), 0, 0, Math.PI * 2);
          ctx.stroke();
        } else if (s.tool === 'triangle' && s.points.length >= 2) {
          const p0 = s.points[0];
          const p1 = s.points[s.points.length - 1];
          ctx.beginPath();
          ctx.moveTo((p0.x + p1.x) / 2, p0.y);
          ctx.lineTo(p1.x, p1.y);
          ctx.lineTo(p0.x, p1.y);
          ctx.closePath();
          ctx.stroke();
        } else if (s.tool === 'line' && s.points.length >= 2) {
          const p0 = s.points[0];
          const p1 = s.points[s.points.length - 1];
          ctx.beginPath();
          ctx.moveTo(p0.x, p0.y);
          ctx.lineTo(p1.x, p1.y);
          ctx.stroke();
        } else if (s.tool === 'arrow' && s.points.length >= 2) {
          const p0 = s.points[0];
          const p1 = s.points[s.points.length - 1];
          ctx.beginPath();
          ctx.moveTo(p0.x, p0.y);
          ctx.lineTo(p1.x, p1.y);
          ctx.stroke();
          const angle = Math.atan2(p1.y - p0.y, p1.x - p0.x);
          const headLen = Math.max(12, s.width * 3.5);
          ctx.beginPath();
          ctx.moveTo(p1.x, p1.y);
          ctx.lineTo(p1.x - headLen * Math.cos(angle - Math.PI / 6), p1.y - headLen * Math.sin(angle - Math.PI / 6));
          ctx.lineTo(p1.x - headLen * Math.cos(angle + Math.PI / 6), p1.y - headLen * Math.sin(angle + Math.PI / 6));
          ctx.closePath();
          ctx.fillStyle = s.color;
          ctx.fill();
        } else if ((s.tool === 'text' || s.tool === 'math') && s.points.length > 0 && s.text) {
          ctx.font = s.tool === 'math' ? 'italic 700 20px Georgia, "Times New Roman", serif' : '600 17px Inter, system-ui, sans-serif';
          ctx.fillStyle = s.color;
          ctx.fillText(s.text, s.points[0].x, s.points[0].y);
        }
        ctx.restore();
      }

      // 4. Remote Laser Pointer
      if (options?.remoteLaser?.active) {
        const { x, y, userName } = options.remoteLaser;
        ctx.save();
        ctx.beginPath();
        ctx.arc(x, y, 7, 0, Math.PI * 2);
        ctx.fillStyle = '#EF4444';
        ctx.shadowColor = '#EF4444';
        ctx.shadowBlur = 12;
        ctx.fill();
        ctx.shadowBlur = 0;
        ctx.font = '600 11px Inter, sans-serif';
        ctx.fillStyle = '#DC2626';
        ctx.fillText(`📍 ${userName}`, x + 10, y - 5);
        ctx.restore();
      }

      // 5. Local Laser Pointer
      if (options?.localLaser?.active) {
        const { x, y } = options.localLaser;
        ctx.save();
        ctx.beginPath();
        ctx.arc(x, y, 6, 0, Math.PI * 2);
        ctx.fillStyle = '#3185D8';
        ctx.shadowColor = '#3185D8';
        ctx.shadowBlur = 10;
        ctx.fill();
        ctx.restore();
      }

      // 6. Header Banner for PDF Export
      if (options?.headerBanner) {
        const { title, teacherName, studentName, pageNum, totalPages } = options.headerBanner;
        ctx.save();
        ctx.fillStyle = '#173D6A';
        ctx.fillRect(0, 0, width, 48);
        ctx.fillStyle = '#FFFFFF';
        ctx.font = 'bold 15px Inter, system-ui, sans-serif';
        ctx.fillText(`NEXORA · ${title}`, 20, 30);
        ctx.font = '12px Inter, system-ui, sans-serif';
        ctx.fillStyle = '#94A3B8';
        const sub = `${teacherName} & ${studentName}  |  صفحة ${pageNum} من ${totalPages}`;
        ctx.fillText(sub, width - ctx.measureText(sub).width - 20, 30);
        ctx.restore();
      }
    },
    []
  );

  // Redraw canvas whenever strokes, activePage, or laser moves (updates both desktop and mobile canvases)
  useEffect(() => {
    const pageStrokes = strokes.filter((s) => (s.page ?? 0) === activePage);
    for (const canvas of [canvasRef.current, canvasMobileRef.current]) {
      if (!canvas) continue;
      const ctx = canvas.getContext('2d');
      if (!ctx) continue;
      renderStrokesToContext(ctx, pageStrokes, canvas.width, canvas.height, {
        remoteLaser,
        localLaser,
        drawGrid: true,
      });
    }
  }, [strokes, activePage, remoteLaser, localLaser, renderStrokesToContext]);

  const toggleMic = async () => {
    setMediaNotice(null);
    if (micOn) {
      mediaStreamRef.current?.getAudioTracks().forEach((t) => {
        t.enabled = false;
      });
      micOnRef.current = false;
      stopMicMeter();
      setMicOn(false);
      sendWs({ type: 'media:toggle', micOn: false });
      void syncTracksToPeers();
      return;
    }

    const existingAudio = mediaStreamRef.current?.getAudioTracks().filter((t) => t.readyState === 'live') || [];
    if (existingAudio.length > 0) {
      existingAudio.forEach((t) => {
        t.enabled = true;
      });
      micOnRef.current = true;
      setMicOn(true);
      if (mediaStreamRef.current) startMicMeter(mediaStreamRef.current);
      sendWs({ type: 'media:toggle', micOn: true });
      void syncTracksToPeers();
      return;
    }

    if (!navigator.mediaDevices?.getUserMedia) {
      setMediaNotice(
        lang === 'ar'
          ? 'المتصفح لا يدعم الوصول للميكروفون في هذا الوضع.'
          : 'Browser microphone access is not supported in this context.'
      );
      return;
    }

    try {
      const audioStream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const base = mediaStreamRef.current || new MediaStream();
      for (const track of audioStream.getAudioTracks()) {
        base.addTrack(track);
      }
      mediaStreamRef.current = base;
      micOnRef.current = true;
      setMicOn(true);
      startMicMeter(base);
      setLocalStreamVersion((v) => v + 1);
      sendWs({ type: 'media:toggle', micOn: true });
      void syncTracksToPeers();
    } catch (err) {
      micOnRef.current = false;
      setMediaNotice(formatMediaError(err, 'mic'));
      setMicOn(false);
    }
  };

  const toggleCamera = async () => {
    setMediaNotice(null);
    if (camOn) {
      if (mediaStreamRef.current) {
        for (const t of mediaStreamRef.current.getVideoTracks()) {
          t.stop();
          mediaStreamRef.current.removeTrack(t);
        }
      }
      camOnRef.current = false;
      setCamOn(false);
      setLocalStreamVersion((v) => v + 1);
      sendWs({ type: 'media:toggle', camOn: false });
      void syncTracksToPeers();
      return;
    }

    if (!navigator.mediaDevices?.getUserMedia) {
      setMediaNotice(
        lang === 'ar'
          ? 'المتصفح لا يدعم الوصول للكاميرا في هذا الوضع.'
          : 'Browser camera access is not supported in this context.'
      );
      return;
    }

    try {
      const camStream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: cameraFacing }, width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: false,
      });
      const base = mediaStreamRef.current || new MediaStream();
      for (const track of camStream.getVideoTracks()) {
        base.addTrack(track);
      }
      mediaStreamRef.current = base;
      camOnRef.current = true;
      setCamOn(true);
      setLocalStreamVersion((v) => v + 1);
      sendWs({ type: 'media:toggle', camOn: true });
      attachLocalStream();
      void syncTracksToPeers();
    } catch (err) {
      camOnRef.current = false;
      setMediaNotice(formatMediaError(err, 'cam'));
      setCamOn(false);
    }
  };

  const flipCamera = async () => {
    if (!camOn || isFlippingCam) return;
    if (!navigator.mediaDevices?.getUserMedia) return;
    setIsFlippingCam(true);
    const nextFacing = cameraFacing === 'user' ? 'environment' : 'user';

    try {
      const newStream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: nextFacing }, width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: false,
      });
      const newVideoTrack = newStream.getVideoTracks()[0];
      if (!newVideoTrack) {
        setIsFlippingCam(false);
        return;
      }

      // Stop old video tracks
      if (mediaStreamRef.current) {
        for (const oldTrack of mediaStreamRef.current.getVideoTracks()) {
          oldTrack.stop();
          mediaStreamRef.current.removeTrack(oldTrack);
        }
        mediaStreamRef.current.addTrack(newVideoTrack);
      } else {
        mediaStreamRef.current = new MediaStream([newVideoTrack]);
      }

      setCameraFacing(nextFacing);
      setLocalStreamVersion((v) => v + 1);

      // Replace track on all active peer connections
      for (const entry of peerEntriesRef.current.values()) {
        const transceivers = entry.pc.getTransceivers();
        const videoTransceiver = transceivers.find(
          (t) => t.sender.track?.kind === 'video' || t.receiver.track?.kind === 'video'
        );
        if (videoTransceiver) {
          await videoTransceiver.sender.replaceTrack(newVideoTrack).catch(() => {});
        }
      }

      attachLocalStream();
      setMediaNotice(
        lang === 'ar'
          ? nextFacing === 'environment'
            ? 'تم التبديل إلى الكاميرا الخلفية بنجاح'
            : 'تم التبديل إلى الكاميرا الأمامية بنجاح'
          : nextFacing === 'environment'
            ? 'Switched to rear camera'
            : 'Switched to front camera'
      );
      setTimeout(() => setMediaNotice(null), 3000);
    } catch (err) {
      setMediaNotice(formatMediaError(err, 'cam'));
    } finally {
      setIsFlippingCam(false);
    }
  };

  const toggleScreenShare = async () => {
    setMediaNotice(null);
    if (screenOn) {
      screenStreamRef.current?.getTracks().forEach((t) => t.stop());
      screenStreamRef.current = null;
      screenOnRef.current = false;
      setScreenOn(false);
      setLocalStreamVersion((v) => v + 1);
      sendWs({ type: 'media:toggle', screenOn: false });
      void syncTracksToPeers();
      return;
    }

    if (!navigator.mediaDevices?.getDisplayMedia) {
      setMediaNotice(
        lang === 'ar'
          ? 'مشاركة الشاشة غير مدعومة في هذا المتصفح.'
          : 'Screen sharing is not supported in this browser.'
      );
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false });
      const videoTrack = stream.getVideoTracks()[0];
      if (videoTrack) {
        videoTrack.onended = () => {
          screenStreamRef.current = null;
          screenOnRef.current = false;
          setScreenOn(false);
          setLocalStreamVersion((v) => v + 1);
          sendWs({ type: 'media:toggle', screenOn: false });
          void syncTracksToPeers();
        };
      }
      screenStreamRef.current = stream;
      screenOnRef.current = true;
      setScreenOn(true);
      setLocalStreamVersion((v) => v + 1);
      sendWs({ type: 'media:toggle', screenOn: true });
      void syncTracksToPeers();
    } catch (err) {
      screenOnRef.current = false;
      setMediaNotice(formatMediaError(err, 'screen'));
      setScreenOn(false);
    }
  };

  const isTeacher = user?.role === 'teacher' || user?.role === 'admin';
  const isStarted = Boolean(startedAt);
  const isEnded = Boolean(endedAt);
  const scheduledDurationSec = scheduledDurationMin * 60;
  const isExpired = Boolean(isStarted && !isEnded && elapsedSec >= scheduledDurationSec);
  const overtimeSec = isExpired ? elapsedSec - scheduledDurationSec : 0;

  // Resolve Real Account Profile Names (Never generic "Teacher" or "Student")
  const teacherParticipant = participants.find((p) => p.role === 'teacher' || p.userId === Number(lesson?.teacher_id));
  const studentParticipant = participants.find(
    (p) => p.role === 'student' || p.userId === Number(lesson?.student_id) || (p.userId !== Number(lesson?.teacher_id) && p.role !== 'teacher')
  );

  const teacherFullName =
    teacherParticipant?.fullName ||
    (lesson?.teacher_name as string) ||
    (user?.role === 'teacher' ? user.fullName : (lang === 'ar' ? 'د. طارق المنشاوي' : 'Dr. Tarek'));

  const studentFullName =
    studentParticipant?.fullName ||
    (lesson?.student_name as string) ||
    (user?.role === 'student' ? user.fullName : (lang === 'ar' ? 'سارة أحمد' : 'Sara Ahmed'));

  // Coordinate normalization that handles zoom and DPR perfectly
  const getCanvasPoint = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = e.currentTarget || canvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    return {
      x: Math.round(((e.clientX - rect.left) / rect.width) * canvas.width),
      y: Math.round(((e.clientY - rect.top) / rect.height) * canvas.height),
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!isTeacher && !studentCanDraw) {
      setMediaNotice(
        lang === 'ar'
          ? 'وضع المشاهدة فقط: صلاحية الرسم مقيدة حالياً من قِبل المعلم.'
          : 'View-only mode: Drawing is disabled by the teacher.'
      );
      return;
    }
    const pt = getCanvasPoint(e);

    if (tool === 'laser') {
      setLocalLaser({ x: pt.x, y: pt.y, active: true });
      sendWs({
        type: 'laser:pointer',
        x: pt.x,
        y: pt.y,
        active: true,
        userName: user?.fullName || (isTeacher ? teacherFullName : studentFullName),
        role: user?.role || (isTeacher ? 'teacher' : 'student'),
      });
      return;
    }

    if (tool === 'text' || tool === 'math') {
      const val = textInput.trim() || (tool === 'math' ? '∫ f(x) dx' : (lang === 'ar' ? 'نص جديد' : 'New Note'));
      const stroke: Stroke = {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        page: activePage,
        tool,
        color,
        width: lineWidth,
        points: [pt],
        text: val,
      };
      setStrokes((prev) => [...prev, stroke]);
      setRedoStack([]);
      sendWs({ type: 'stroke:add', stroke });
      return;
    }

    setDrawing(true);
    const stroke: Stroke = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      page: activePage,
      tool,
      color,
      width: lineWidth,
      points: tool === 'pen' || tool === 'brush' || tool === 'eraser' ? [pt] : [pt, pt],
    };
    activeStrokeRef.current = stroke;
    setStrokes((prev) => [...prev, stroke]);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const pt = getCanvasPoint(e);

    if (tool === 'laser' && localLaser?.active) {
      setLocalLaser({ x: pt.x, y: pt.y, active: true });
      sendWs({
        type: 'laser:pointer',
        x: pt.x,
        y: pt.y,
        active: true,
        userName: user?.fullName || (isTeacher ? teacherFullName : studentFullName),
        role: user?.role || (isTeacher ? 'teacher' : 'student'),
      });
      return;
    }

    if (!drawing || !activeStrokeRef.current) return;
    const current = activeStrokeRef.current;
    if (tool === 'pen' || tool === 'brush' || tool === 'eraser') {
      const updated: Stroke = {
        ...current,
        points: [...current.points, pt],
      };
      activeStrokeRef.current = updated;
      setStrokes((prev) => prev.map((s) => (s.id === updated.id ? updated : s)));
    } else {
      // Shape dragging: rect, circle, triangle, line, arrow
      const updated: Stroke = {
        ...current,
        points: [current.points[0], pt],
      };
      activeStrokeRef.current = updated;
      setStrokes((prev) => prev.map((s) => (s.id === updated.id ? updated : s)));
    }
  };

  const handlePointerUp = () => {
    if (tool === 'laser') {
      if (localLaser?.active) {
        setLocalLaser(null);
        sendWs({ type: 'laser:pointer', active: false });
      }
      return;
    }
    if (!drawing || !activeStrokeRef.current) return;
    setDrawing(false);
    sendWs({ type: 'stroke:add', stroke: activeStrokeRef.current });
    activeStrokeRef.current = null;
    setRedoStack([]);
  };

  // Undo & Redo Handlers
  const handleUndo = () => {
    if (!isTeacher && !studentCanDraw) return;
    const pageStrokes = strokes.filter((s) => (s.page ?? 0) === activePage);
    if (pageStrokes.length === 0) return;
    const lastStroke = pageStrokes[pageStrokes.length - 1];
    setStrokes((prev) => prev.filter((s) => s.id !== lastStroke.id));
    setRedoStack((prev) => [...prev, lastStroke]);
    sendWs({ type: 'stroke:undo', page: activePage });
  };

  const handleRedo = () => {
    if (!isTeacher && !studentCanDraw) return;
    if (redoStack.length === 0) return;
    const strokeToRestore = redoStack[redoStack.length - 1];
    setRedoStack((prev) => prev.slice(0, -1));
    setStrokes((prev) => [...prev, strokeToRestore]);
    sendWs({ type: 'stroke:add', stroke: strokeToRestore });
  };

  // Clear Page Handlers
  const handleConfirmClearPage = () => {
    if (!isTeacher && !studentCanDraw) return;
    setStrokes((prev) => prev.filter((s) => (s.page ?? 0) !== activePage));
    setRedoStack([]);
    sendWs({ type: 'board:clear', page: activePage });
    setShowClearConfirmModal(false);
  };

  // Delete Page Handlers
  const handleConfirmDeletePage = () => {
    if (!isTeacher) return;
    if (pageCount <= 1) {
      handleConfirmClearPage();
      setShowDeletePageConfirmModal(false);
      return;
    }
    sendWs({ type: 'page:delete', page: activePage });
    setStrokes((prev) =>
      prev
        .filter((s) => (s.page ?? 0) !== activePage)
        .map((s) => ((s.page ?? 0) > activePage ? { ...s, page: (s.page ?? 0) - 1 } : s))
    );
    const newPageCount = Math.max(1, pageCount - 1);
    setPageCount(newPageCount);
    setActivePage((curr) => (curr >= newPageCount ? newPageCount - 1 : curr));
    setShowDeletePageConfirmModal(false);
  };

  // Add Page Handler
  const handleAddPage = () => {
    sendWs({ type: 'page:add' });
    const newCount = pageCount + 1;
    setPageCount(newCount);
    const newIndex = newCount - 1;
    setActivePage(newIndex);
    sendWs({ type: 'page:change', page: newIndex });
  };

  // Zoom Handlers
  const handleZoomIn = () => {
    setZoomLevel((z) => Math.min(2, Number((z + 0.25).toFixed(2))));
  };
  const handleZoomOut = () => {
    setZoomLevel((z) => Math.max(0.75, Number((z - 0.25).toFixed(2))));
  };
  const handleResetZoom = () => {
    setZoomLevel(1);
  };

  // PDF Multi-Page Export Handler
  const handlePrepareExport = (mode: 'all' | 'current') => {
    setIsExporting(true);
    setExportMode(mode);
    const targetPages = mode === 'current' ? [activePage] : Array.from({ length: pageCount }, (_, i) => i);
    const pagesData: Array<{ pageNum: number; dataUrl: string }> = [];

    const offscreen = document.createElement('canvas');
    offscreen.width = 1280;
    offscreen.height = 720;
    const offCtx = offscreen.getContext('2d');

    if (offCtx) {
      for (const pIdx of targetPages) {
        const pageStrokes = strokes.filter((s) => (s.page ?? 0) === pIdx);
        renderStrokesToContext(offCtx, pageStrokes, 1280, 720, {
          drawGrid: false,
          headerBanner: {
            title: String(lesson?.title || (lang === 'ar' ? 'فصل نكسورا الافتراضي' : 'NEXORA Virtual Classroom')),
            teacherName: teacherFullName,
            studentName: studentFullName,
            pageNum: pIdx + 1,
            totalPages: pageCount,
          },
        });
        pagesData.push({
          pageNum: pIdx + 1,
          dataUrl: offscreen.toDataURL('image/png'),
        });
      }
    }

    setExportedPages(pagesData);
    if (pagesData.length > 0) {
      setExportedImageUrl(pagesData[0].dataUrl);
    }
    setIsExporting(false);
    setShowExportModal(true);
  };

  const handleStartClass = async () => {
    sendWs({ type: 'lesson:start' });
    try {
      await apiFetch(`/api/classroom/${encodeURIComponent(roomId)}/start`, { method: 'POST' });
    } catch {
      // WS handles state sync
    }
  };

  const handleConfirmEndClass = async () => {
    const finalSum = summaryInput.trim() || (lang === 'ar' ? 'تم إتمام الحصة بنجاح.' : 'Lesson completed successfully.');
    setShowEndConfirmModal(false);
    sendWs({ type: 'lesson:end', summary: finalSum });
    try {
      await apiFetch(`/api/classroom/${encodeURIComponent(roomId)}/end`, {
        method: 'POST',
        body: JSON.stringify({ summary: finalSum }),
      });
    } catch {
      // WS handles sync
    }
  };

  const formatTimer = (sec: number) => {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  };

  if (error) {
    return (
      <div className="min-h-screen bg-[#F5F7FA] flex items-center justify-center p-6" dir={lang === 'ar' ? 'rtl' : 'ltr'}>
        <div className="bg-white rounded-2xl border border-slate-200 p-6 max-w-md text-center space-y-4">
          <p className="text-sm font-semibold text-red-700">{error}</p>
          <button
            type="button"
            onClick={() => navigate(user ? `/${user.role}` : '/')}
            className="px-4 py-2 rounded-xl bg-[#173D6A] text-white text-sm font-semibold hover:bg-[#112d4e]"
          >
            {lang === 'ar' ? 'الصفحة الرئيسية' : 'Dashboard Home'}
          </button>
        </div>
      </div>
    );
  }

  // Audio elements
  return (
    <div
      className="min-h-screen bg-[#173D6A] text-white flex flex-col select-none overflow-x-hidden"
      dir={lang === 'ar' ? 'rtl' : 'ltr'}
      data-rtc-state={rtcConnectionState}
    >
      {/* Remote Audio Stream */}
      <audio ref={remoteAudioRef} autoPlay playsInline data-testid="classroom-remote-audio" className="hidden" />

      {/* TOP HEADER BAR: Session Metadata, Duration & Synchronized Controls */}
      <header className="h-14 px-3 sm:px-6 bg-[#102c4d] border-b border-white/10 flex items-center justify-between gap-3 shrink-0 z-20">
        <div className="flex items-center gap-3 min-w-0">
          <div className="min-w-0">
            <h1 className="text-sm font-bold truncate">
              {String(lesson?.title || (lang === 'ar' ? 'الفصل الافتراضي المباشر' : 'NEXORA Live Classroom'))}
            </h1>
            <p className="text-[11px] text-slate-300 truncate">
              {String((lang === 'ar' ? lesson?.subject_ar : lesson?.subject_en) || lesson?.subject_en || '')} ·{' '}
              {lang === 'ar' ? 'المعلم' : 'Teacher'}: <span className="font-semibold text-white">{teacherFullName}</span> ·{' '}
              {lang === 'ar' ? 'الطالب' : 'Student'}: <span className="font-semibold text-white">{studentFullName}</span> ·{' '}
              {wsState === 'connected' ? (
                <span className="text-emerald-400 font-medium">
                  ● {lang === 'ar' ? 'متصل' : 'Connected'}
                </span>
              ) : (
                <span className="text-amber-300">
                  {lang === 'ar' ? 'جارٍ الاتصال...' : 'Connecting...'}
                </span>
              )}
            </p>
          </div>
        </div>

        {/* Top Header Lifecycle Status */}
        <div className="flex items-center gap-2 shrink-0">
          {/* 1. Before Session Starts */}
          {!isStarted && !isEnded && (
            <>
              <span className="hidden sm:inline text-xs bg-white/10 text-slate-200 border border-white/15 px-2.5 py-1 rounded-lg">
                {lang === 'ar' ? `المخطط: ${scheduledDurationMin} دقيقة` : `Planned: ${scheduledDurationMin}m`}
              </span>
              {isTeacher ? (
                <button
                  type="button"
                  data-testid="classroom-start-btn"
                  onClick={() => void handleStartClass()}
                  className="px-3.5 py-1.5 rounded-lg bg-[#269B69] text-white text-xs font-semibold hover:bg-[#1f8358] shadow-sm flex items-center gap-1.5 transition-all"
                >
                  <Play className="w-3.5 h-3.5 fill-current" />
                  <span>{lang === 'ar' ? 'بدء الحصة' : 'Start Class'}</span>
                </button>
              ) : (
                <span className="text-xs text-amber-200 bg-amber-500/20 border border-amber-400/30 px-2.5 py-1 rounded-lg font-medium">
                  {lang === 'ar' ? 'في انتظار بدء المعلم' : 'Waiting for teacher'}
                </span>
              )}
            </>
          )}

          {/* 2. In Progress (Live) */}
          {isStarted && !isExpired && !isEnded && (
            <div className="flex items-center gap-2">
              <span className="inline-flex items-center gap-1.5 bg-[#269B69]/20 text-emerald-300 border border-emerald-400/40 px-2.5 py-1 rounded-lg text-xs font-semibold">
                <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
                <span>{lang === 'ar' ? 'مباشر' : 'Live'}</span>
              </span>
              <span className="font-mono-num text-xs font-semibold bg-[#269B69] text-white px-2.5 py-1 rounded-lg shadow-xs">
                {formatTimer(elapsedSec)} / {formatTimer(scheduledDurationSec)}
              </span>
            </div>
          )}

          {/* 3. Duration Expired (Overtime continues freely) */}
          {isExpired && !isEnded && (
            <div className="flex items-center gap-2">
              <span className="bg-amber-500/20 text-amber-200 border border-amber-400/40 px-2.5 py-1 rounded-lg text-xs font-semibold flex items-center gap-1.5">
                <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                <span className="hidden sm:inline">
                  {lang === 'ar' ? `انتهى الوقت (${scheduledDurationMin} د)` : `Expired (${scheduledDurationMin}m)`}
                </span>
                <span className="font-mono-num text-amber-300">+{formatTimer(overtimeSec)}</span>
              </span>
              {isTeacher && (
                <button
                  type="button"
                  data-testid="classroom-end-btn"
                  onClick={() => setShowEndConfirmModal(true)}
                  className="px-3 py-1.5 rounded-lg bg-red-600 text-white text-xs font-semibold hover:bg-red-700 shadow-sm flex items-center gap-1.5 transition-all"
                >
                  <Clock className="w-3.5 h-3.5" />
                  <span>{lang === 'ar' ? 'إنهاء الحصة' : 'End Class'}</span>
                </button>
              )}
            </div>
          )}

          {/* 4. After Session Ended */}
          {isEnded && (
            <div className="flex items-center gap-2">
              <span className="bg-[#269B69] text-white text-xs font-semibold px-3 py-1 rounded-lg flex items-center gap-1.5">
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>
                  {lang === 'ar'
                    ? `منتهية · ${Math.round((finalDurationSec || elapsedSec) / 60)} دقيقة`
                    : `Ended · ${Math.round((finalDurationSec || elapsedSec) / 60)}m`}
                </span>
              </span>
              <button
                type="button"
                onClick={() => navigate(user ? `/${user.role}` : '/')}
                className="px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-xs font-semibold"
              >
                {lang === 'ar' ? 'خروج' : 'Exit'}
              </button>
            </div>
          )}
        </div>
      </header>

      {/* VIEWPORT 1: MOBILE VIEW (< lg)
          Strict requirement: Smart Whiteboard at top with max area, Teacher and Student video streams side-by-side underneath, neither ever hidden! */}
      <div className="lg:hidden flex-1 flex flex-col p-2 gap-2 overflow-hidden">
        {/* Top: Smart Whiteboard Mobile Stage */}
        <div className="flex-1 min-h-[280px] bg-white text-[#173D6A] rounded-2xl border border-slate-200 flex flex-col overflow-hidden shadow-xs">
          {/* Whiteboard Compact Toolbar for Mobile */}
          <div className="px-2 py-1.5 border-b border-slate-200 bg-[#F5F7FA] flex items-center justify-between gap-1 shrink-0 overflow-x-auto">
            {/* Primary Tools */}
            <div className="flex items-center gap-1 shrink-0">
              {(
                [
                  ['pen', <Pen key="pen" className="w-3.5 h-3.5" />, lang === 'ar' ? 'قلم' : 'Pen'],
                  ['brush', <Sparkles key="brush" className="w-3.5 h-3.5" />, lang === 'ar' ? 'فرشاة' : 'Brush'],
                  ['eraser', <Eraser key="eraser" className="w-3.5 h-3.5" />, lang === 'ar' ? 'ممحاة' : 'Eraser'],
                  ['laser', <Sparkles key="laser" className="w-3.5 h-3.5 text-red-500" />, lang === 'ar' ? 'ليزر' : 'Laser'],
                  ['rect', <Square key="rect" className="w-3.5 h-3.5" />, lang === 'ar' ? 'مستطيل' : 'Rect'],
                  ['circle', <Circle key="circle" className="w-3.5 h-3.5" />, lang === 'ar' ? 'دائرة' : 'Circle'],
                  ['triangle', <Triangle key="triangle" className="w-3.5 h-3.5" />, lang === 'ar' ? 'مثلث' : 'Triangle'],
                  ['arrow', <ArrowUpRight key="arrow" className="w-3.5 h-3.5" />, lang === 'ar' ? 'سهم' : 'Arrow'],
                  ['line', <Minus key="line" className="w-3.5 h-3.5" />, lang === 'ar' ? 'خط' : 'Line'],
                  ['text', <Type key="text" className="w-3.5 h-3.5" />, lang === 'ar' ? 'نص' : 'Text'],
                  ['math', <Sigma key="math" className="w-3.5 h-3.5" />, lang === 'ar' ? 'معادلة' : 'Math'],
                ] as const
              ).map(([id, icon, label]) => (
                <button
                  key={id}
                  type="button"
                  aria-label={label}
                  onClick={() => setTool(id)}
                  className={`p-1.5 rounded-lg text-xs font-semibold flex items-center transition-all ${
                    tool === id ? 'bg-[#173D6A] text-white shadow-xs' : 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-50'
                  }`}
                  title={label}
                >
                  {icon}
                </button>
              ))}

              <div className="h-4 w-px bg-slate-300 mx-0.5" />

              {/* High Contrast Colors */}
              {PALETTE_COLORS.slice(0, 5).map((c) => (
                <button
                  key={c}
                  type="button"
                  aria-label={lang === 'ar' ? `لون ${c}` : `Color ${c}`}
                  onClick={() => setColor(c)}
                  className={`w-5 h-5 rounded-full border-2 transition-all ${
                    color === c ? 'border-slate-900 scale-110 shadow-xs' : 'border-white'
                  }`}
                  style={{ backgroundColor: c }}
                />
              ))}

              {/* Stroke Width Selector */}
              <select
                aria-label={lang === 'ar' ? 'سمك الخط' : 'Stroke width'}
                value={lineWidth}
                onChange={(e) => setLineWidth(Number(e.target.value))}
                className="px-1.5 py-1 rounded-md border border-slate-200 bg-white text-[11px] text-slate-700"
              >
                {STROKE_WIDTHS.map((w) => (
                  <option key={w.value} value={w.value}>
                    {lang === 'ar' ? w.labelAr : w.labelEn}
                  </option>
                ))}
              </select>
            </div>

            {/* Quick Actions (Undo, Redo, Clear, Zoom) */}
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={handleUndo}
                aria-label={lang === 'ar' ? 'تراجع' : 'Undo'}
                className="p-1.5 rounded-lg bg-white border border-slate-200 text-slate-700 hover:bg-slate-100"
                title={lang === 'ar' ? 'تراجع' : 'Undo'}
              >
                <Undo2 className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={handleRedo}
                disabled={redoStack.length === 0}
                aria-label={lang === 'ar' ? 'إعادة' : 'Redo'}
                className="p-1.5 rounded-lg bg-white border border-slate-200 text-slate-700 hover:bg-slate-100 disabled:opacity-40"
                title={lang === 'ar' ? 'إعادة' : 'Redo'}
              >
                <Redo2 className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setShowClearConfirmModal(true)}
                aria-label={lang === 'ar' ? 'مسح الصفحة' : 'Clear page'}
                className="p-1.5 rounded-lg bg-white border border-slate-200 text-red-600 hover:bg-red-50"
                title={lang === 'ar' ? 'مسح الصفحة بالكامل' : 'Clear page'}
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {/* Math & Formula Bar when Math Tool Active */}
          {tool === 'math' && (
            <div className="px-2 py-1 bg-blue-50/70 border-b border-blue-200 flex items-center gap-1 overflow-x-auto text-xs shrink-0">
              <span className="font-semibold text-[#173D6A] text-[11px] shrink-0">
                {lang === 'ar' ? 'رموز رياضية:' : 'Math:'}
              </span>
              {MATH_SYMBOLS.map((sym) => (
                <button
                  key={sym}
                  type="button"
                  onClick={() => setTextInput((prev) => prev + sym)}
                  className="px-1.5 py-0.5 rounded bg-white border border-blue-200 font-serif font-bold text-slate-800 hover:bg-blue-100 text-xs shrink-0"
                >
                  {sym}
                </button>
              ))}
              <div className="h-4 w-px bg-blue-300 mx-1 shrink-0" />
              {MATH_TEMPLATES.map((tmpl) => (
                <button
                  key={tmpl}
                  type="button"
                  onClick={() => setTextInput(tmpl)}
                  className="px-2 py-0.5 rounded bg-white border border-blue-200 font-serif italic text-slate-800 hover:bg-blue-100 text-xs shrink-0"
                >
                  {tmpl}
                </button>
              ))}
            </div>
          )}

          {/* Text/Math Input Bar */}
          {(tool === 'text' || tool === 'math') && (
            <div className="px-2 py-1 bg-slate-50 border-b border-slate-200 flex items-center gap-2 shrink-0">
              <input
                type="text"
                value={textInput}
                onChange={(e) => setTextInput(e.target.value)}
                placeholder={
                  tool === 'math'
                    ? lang === 'ar'
                      ? 'اختر الرمز أو اكتب المعادلة ثم انقر على السبورة'
                      : 'Type formula and click board'
                    : lang === 'ar'
                      ? 'اكتب النص ثم انقر على السبورة'
                      : 'Type note and click board'
                }
                className="flex-1 px-2.5 py-1 rounded-lg border border-slate-200 bg-white text-xs text-slate-800"
              />
            </div>
          )}

          {/* Whiteboard Canvas Surface with Zoom Container */}
          <div className="relative flex-1 bg-white overflow-hidden flex items-center justify-center">
            {/* Student View-Only Badge if drawing disabled */}
            {!isTeacher && !studentCanDraw && (
              <div className="absolute top-2 left-2 z-30 bg-amber-500/90 text-white text-[11px] font-semibold px-2.5 py-1 rounded-lg shadow-sm flex items-center gap-1 backdrop-blur-xs">
                <Lock className="w-3 h-3" />
                <span>{lang === 'ar' ? 'وضع المشاهدة فقط (الرسم مقيد بواسطة المعلم)' : 'View-Only Mode'}</span>
              </div>
            )}

            <div
              className="w-full h-full flex items-center justify-center transition-transform duration-150"
              style={{ transform: `scale(${zoomLevel})`, transformOrigin: 'center center' }}
            >
              <canvas
                ref={canvasMobileRef}
                width={960}
                height={540}
                data-testid="classroom-whiteboard"
                onPointerDown={handlePointerDown}
                onPointerMove={handlePointerMove}
                onPointerUp={handlePointerUp}
                onPointerLeave={handlePointerUp}
                className="w-full h-full touch-none cursor-crosshair block"
              />
            </div>
          </div>

          {/* Mobile Page Navigator & Zoom Footer */}
          <div className="px-2 py-1.5 border-t border-slate-200 bg-[#F5F7FA] flex items-center justify-between text-xs shrink-0">
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => {
                  const prev = Math.max(0, activePage - 1);
                  setActivePage(prev);
                  sendWs({ type: 'page:change', page: prev });
                }}
                disabled={activePage === 0}
                className="p-1 rounded bg-white border border-slate-200 text-slate-700 disabled:opacity-40"
              >
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
              <span className="font-semibold text-slate-800 text-[11px] px-1">
                {lang === 'ar' ? `صفحة ${activePage + 1} من ${pageCount}` : `Page ${activePage + 1} of ${pageCount}`}
              </span>
              <button
                type="button"
                onClick={() => {
                  const next = Math.min(pageCount - 1, activePage + 1);
                  setActivePage(next);
                  sendWs({ type: 'page:change', page: next });
                }}
                disabled={activePage === pageCount - 1}
                className="p-1 rounded bg-white border border-slate-200 text-slate-700 disabled:opacity-40"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={handleAddPage}
                className="p-1 rounded bg-white border border-slate-200 text-[#173D6A] font-bold"
                title={lang === 'ar' ? 'إضافة صفحة' : 'Add page'}
              >
                <Plus className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setShowDeletePageConfirmModal(true)}
                disabled={pageCount <= 1}
                className="p-1 rounded bg-white border border-slate-200 text-red-600 disabled:opacity-40"
                title={lang === 'ar' ? 'حذف الصفحة' : 'Delete page'}
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>

            {/* Zoom Controls */}
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={handleZoomOut}
                className="p-1 rounded bg-white border border-slate-200 text-slate-700"
                title={lang === 'ar' ? 'تصغير' : 'Zoom out'}
              >
                <ZoomOut className="w-3 h-3" />
              </button>
              <span className="text-[10px] font-mono-num font-semibold text-slate-700 min-w-[32px] text-center">
                {Math.round(zoomLevel * 100)}%
              </span>
              <button
                type="button"
                onClick={handleZoomIn}
                className="p-1 rounded bg-white border border-slate-200 text-slate-700"
                title={lang === 'ar' ? 'تكبير' : 'Zoom in'}
              >
                <ZoomIn className="w-3 h-3" />
              </button>
              <button
                type="button"
                onClick={handleResetZoom}
                className="p-1 rounded bg-white border border-slate-200 text-slate-700"
                title={lang === 'ar' ? 'إعادة ضبط' : 'Reset zoom'}
              >
                <RotateCcw className="w-3 h-3" />
              </button>
            </div>
          </div>
        </div>

        {/* Mobile Audio Unlock Notice */}
        {audioUnlockNeeded && remoteHasAudio && (
          <button
            type="button"
            onClick={() => {
              if (relayAudioOutCtxRef.current?.state === 'suspended') {
                void relayAudioOutCtxRef.current.resume().catch(() => {});
              }
              void remoteAudioRef.current?.play().then(() => setAudioUnlockNeeded(false)).catch(() => {});
            }}
            className="w-full py-1.5 px-3 rounded-xl bg-[#269B69] text-white text-xs font-semibold hover:bg-[#1f8358] transition-all flex items-center justify-center gap-1.5 shadow-sm shrink-0"
          >
            <Volume2 className="w-3.5 h-3.5" />
            <span>{lang === 'ar' ? 'اضغط هنا لتفعيل صوت الطرف الآخر' : 'Tap to Enable Audio'}</span>
          </button>
        )}

        {/* Bottom of Mobile: Teacher and Student Video Tiles Side-by-Side (h-24 sm:h-28)
            Strict requirement: Both visible simultaneously at all times on mobile! */}
        <div className="h-24 sm:h-28 grid grid-cols-2 gap-2 shrink-0">
          {/* Teacher Camera Tile Mobile */}
          <div
            data-testid="classroom-teacher-tile"
            className="relative rounded-xl bg-[#0b1f38] overflow-hidden flex flex-col justify-between border border-white/15 shadow-sm"
          >
            <video
              ref={isTeacher ? localVideoMobileRef : remoteVideoMobileRef}
              data-testid="classroom-teacher-video"
              autoPlay
              playsInline
              muted={isTeacher}
              className={
                (isTeacher ? camOn || screenOn : remoteHasVideo)
                  ? 'absolute inset-0 w-full h-full object-cover z-0'
                  : 'opacity-0 pointer-events-none absolute inset-0 w-full h-full object-cover'
              }
            />

            {/* Quick Flip Camera Button for Teacher on Mobile */}
            {isTeacher && camOn && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  void flipCamera();
                }}
                disabled={isFlippingCam}
                className="absolute top-1.5 end-1.5 z-20 p-1 rounded-lg bg-black/60 hover:bg-black/80 text-white backdrop-blur-xs transition-all shadow-xs"
                title={lang === 'ar' ? 'تبديل الكاميرا (أمامية/خلفية)' : 'Flip Camera'}
              >
                <SwitchCamera className={`w-3.5 h-3.5 ${isFlippingCam ? 'animate-spin' : ''}`} />
              </button>
            )}

            {/* Placeholder when Teacher camera is off */}
            {!(isTeacher ? camOn || screenOn : remoteHasVideo) && (
              <div className="relative z-10 m-auto text-center px-1">
                <div className="w-8 h-8 rounded-full bg-[#173D6A] border border-white/20 text-white font-bold flex items-center justify-center mx-auto text-xs shadow-xs">
                  {teacherFullName.slice(0, 1)}
                </div>
                <p className="text-[11px] font-bold text-white truncate max-w-[120px]">{teacherFullName}</p>
                <span className="text-[9px] text-[#93c5fd] font-semibold">{lang === 'ar' ? 'معلم معتمد' : 'Teacher'}</span>
              </div>
            )}

            {/* Tile Label */}
            <div className="relative z-20 mt-auto bg-gradient-to-t from-black/85 via-black/55 to-transparent px-2 py-1 flex items-center justify-between text-[10px]">
              <div className="min-w-0 flex items-center gap-1">
                <span className="font-bold text-white truncate max-w-[85px]">{teacherFullName}</span>
                <span className="px-1 py-0.2 rounded bg-[#3185D8]/30 text-[#93c5fd] text-[8px] font-semibold">
                  {lang === 'ar' ? 'معلم' : 'Teacher'}
                </span>
              </div>
              <div>
                {isTeacher ? (
                  micOn ? (
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 inline-block animate-pulse" />
                  ) : (
                    <MicOff className="w-2.5 h-2.5 text-red-400" />
                  )
                ) : (teacherParticipant?.micOn ?? remoteHasAudio) ? (
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 inline-block animate-pulse" />
                ) : (
                  <MicOff className="w-2.5 h-2.5 text-slate-400" />
                )}
              </div>
            </div>
          </div>

          {/* Student Camera Tile Mobile */}
          <div
            data-testid="classroom-student-tile"
            className="relative rounded-xl bg-[#0b1f38] overflow-hidden flex flex-col justify-between border border-white/15 shadow-sm"
          >
            <video
              ref={isTeacher ? remoteVideoMobileRef : localVideoMobileRef}
              data-testid="classroom-student-video"
              autoPlay
              playsInline
              muted={!isTeacher}
              className={
                (!isTeacher ? camOn || screenOn : remoteHasVideo)
                  ? 'absolute inset-0 w-full h-full object-cover z-0'
                  : 'opacity-0 pointer-events-none absolute inset-0 w-full h-full object-cover'
              }
            />

            {/* Quick Flip Camera Button for Student on Mobile */}
            {!isTeacher && camOn && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  void flipCamera();
                }}
                disabled={isFlippingCam}
                className="absolute top-1.5 end-1.5 z-20 p-1 rounded-lg bg-black/60 hover:bg-black/80 text-white backdrop-blur-xs transition-all shadow-xs"
                title={lang === 'ar' ? 'تبديل الكاميرا (أمامية/خلفية)' : 'Flip Camera'}
              >
                <SwitchCamera className={`w-3.5 h-3.5 ${isFlippingCam ? 'animate-spin' : ''}`} />
              </button>
            )}

            {/* Placeholder when Student camera is off */}
            {(!isTeacher ? !(camOn || screenOn) : !remoteHasVideo) && (
              <div className="relative z-10 m-auto text-center px-1">
                <div className="w-8 h-8 rounded-full bg-emerald-900/70 border border-emerald-400/30 text-emerald-300 font-bold flex items-center justify-center mx-auto text-xs shadow-xs">
                  {studentFullName.slice(0, 1)}
                </div>
                <p className="text-[11px] font-bold text-white truncate max-w-[120px]">{studentFullName}</p>
                <span className="text-[9px] text-emerald-300 font-semibold">{lang === 'ar' ? 'طالب الحصة' : 'Student'}</span>
              </div>
            )}

            {/* Tile Label */}
            <div className="relative z-20 mt-auto bg-gradient-to-t from-black/85 via-black/55 to-transparent px-2 py-1 flex items-center justify-between text-[10px]">
              <div className="min-w-0 flex items-center gap-1">
                <span className="font-bold text-white truncate max-w-[85px]">{studentFullName}</span>
                <span className="px-1 py-0.2 rounded bg-emerald-500/30 text-emerald-300 text-[8px] font-semibold">
                  {lang === 'ar' ? 'طالب' : 'Student'}
                </span>
              </div>
              <div className="flex items-center gap-1">
                {(!isTeacher ? handRaised : studentParticipant?.handRaised) && <span className="text-amber-400">✋</span>}
                {!isTeacher ? (
                  micOn ? (
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 inline-block animate-pulse" />
                  ) : (
                    <MicOff className="w-2.5 h-2.5 text-red-400" />
                  )
                ) : (studentParticipant?.micOn ?? remoteHasAudio) ? (
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 inline-block animate-pulse" />
                ) : (
                  <MicOff className="w-2.5 h-2.5 text-slate-400" />
                )}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* VIEWPORT 2: DESKTOP & TABLET VIEW (lg and above)
          Strict requirement: Large Smart Whiteboard stage on left, Teacher & Student camera streams in sidebar on right, visible simultaneously! */}
      <div className="hidden lg:grid lg:grid-cols-12 flex-1 gap-3 p-3 overflow-hidden">
        {/* Left: Smart Whiteboard Main Stage (8 cols / 9 cols on xl) */}
        <div className="lg:col-span-8 xl:col-span-9 bg-white text-[#173D6A] rounded-2xl border border-slate-200 flex flex-col overflow-hidden shadow-xs">
          {/* Whiteboard Complete 12-Tool Desktop Bar */}
          <div className="px-3 py-2 border-b border-slate-200 bg-[#F5F7FA] flex flex-wrap items-center justify-between gap-2 shrink-0">
            <div className="flex flex-wrap items-center gap-1.5">
              {/* Tool Selector Buttons */}
              {(
                [
                  ['pen', <Pen key="pen" className="w-4 h-4" />, lang === 'ar' ? 'قلم' : 'Pen'],
                  ['brush', <Sparkles key="brush" className="w-4 h-4" />, lang === 'ar' ? 'فرشاة رسم' : 'Brush'],
                  ['eraser', <Eraser key="eraser" className="w-4 h-4" />, lang === 'ar' ? 'ممحاة' : 'Eraser'],
                  ['laser', <Sparkles key="laser" className="w-4 h-4 text-red-500" />, lang === 'ar' ? 'مؤشر ليزر' : 'Laser'],
                  ['rect', <Square key="rect" className="w-4 h-4" />, lang === 'ar' ? 'مستطيل' : 'Rectangle'],
                  ['circle', <Circle key="circle" className="w-4 h-4" />, lang === 'ar' ? 'دائرة' : 'Circle'],
                  ['triangle', <Triangle key="triangle" className="w-4 h-4" />, lang === 'ar' ? 'مثلث' : 'Triangle'],
                  ['arrow', <ArrowUpRight key="arrow" className="w-4 h-4" />, lang === 'ar' ? 'سهم' : 'Arrow'],
                  ['line', <Minus key="line" className="w-4 h-4" />, lang === 'ar' ? 'خط مستقيم' : 'Line'],
                  ['text', <Type key="text" className="w-4 h-4" />, lang === 'ar' ? 'نص' : 'Text'],
                  ['math', <Sigma key="math" className="w-4 h-4" />, lang === 'ar' ? 'معادلات ورموز' : 'Math'],
                ] as const
              ).map(([id, icon, label]) => (
                <button
                  key={id}
                  type="button"
                  aria-label={label}
                  onClick={() => setTool(id)}
                  className={`p-2 rounded-lg text-xs font-semibold flex items-center gap-1 transition-all ${
                    tool === id ? 'bg-[#173D6A] text-white shadow-xs' : 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-50'
                  }`}
                  title={label}
                >
                  {icon}
                </button>
              ))}

              <div className="h-5 w-px bg-slate-300 mx-1" />

              {/* 7 High-Contrast Colors Palette */}
              {PALETTE_COLORS.map((c) => (
                <button
                  key={c}
                  type="button"
                  aria-label={lang === 'ar' ? `لون ${c}` : `Color ${c}`}
                  onClick={() => setColor(c)}
                  className={`w-6 h-6 rounded-full border-2 transition-all ${
                    color === c ? 'border-slate-900 scale-110 shadow-xs' : 'border-white'
                  }`}
                  style={{ backgroundColor: c }}
                />
              ))}

              <div className="h-5 w-px bg-slate-300 mx-1" />

              {/* 4 Stroke Widths Selector */}
              <select
                aria-label={lang === 'ar' ? 'سمك الخط' : 'Stroke width'}
                value={lineWidth}
                onChange={(e) => setLineWidth(Number(e.target.value))}
                className="px-2 py-1 rounded-lg border border-slate-200 bg-white text-xs text-slate-700 font-medium"
              >
                {STROKE_WIDTHS.map((w) => (
                  <option key={w.value} value={w.value}>
                    {lang === 'ar' ? w.labelAr : w.labelEn}
                  </option>
                ))}
              </select>
            </div>

            {/* Quick Actions (Undo, Redo, Clear Page, Zoom) */}
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={handleUndo}
                aria-label={lang === 'ar' ? 'تراجع' : 'Undo'}
                className="p-2 rounded-lg bg-white border border-slate-200 text-slate-700 hover:bg-slate-100 transition-all"
                title={lang === 'ar' ? 'تراجع (Undo)' : 'Undo'}
              >
                <Undo2 className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={handleRedo}
                disabled={redoStack.length === 0}
                aria-label={lang === 'ar' ? 'إعادة الإجراء' : 'Redo'}
                className="p-2 rounded-lg bg-white border border-slate-200 text-slate-700 hover:bg-slate-100 disabled:opacity-40 transition-all"
                title={lang === 'ar' ? 'إعادة الإجراء (Redo)' : 'Redo'}
              >
                <Redo2 className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setShowClearConfirmModal(true)}
                aria-label={lang === 'ar' ? 'مسح الصفحة' : 'Clear page'}
                className="p-2 rounded-lg bg-white border border-slate-200 text-red-600 hover:bg-red-50 transition-all"
                title={lang === 'ar' ? 'مسح الصفحة بالكامل' : 'Clear board'}
              >
                <Trash2 className="w-4 h-4" />
              </button>

              <div className="h-5 w-px bg-slate-300 mx-1" />

              {/* Zoom Controls */}
              <div className="flex items-center gap-1 bg-white border border-slate-200 rounded-lg p-0.5">
                <button
                  type="button"
                  onClick={handleZoomOut}
                  className="p-1 rounded text-slate-700 hover:bg-slate-100"
                  title={lang === 'ar' ? 'تصغير' : 'Zoom out'}
                >
                  <ZoomOut className="w-3.5 h-3.5" />
                </button>
                <span className="text-xs font-mono-num font-semibold text-slate-700 px-1 min-w-[36px] text-center">
                  {Math.round(zoomLevel * 100)}%
                </span>
                <button
                  type="button"
                  onClick={handleZoomIn}
                  className="p-1 rounded text-slate-700 hover:bg-slate-100"
                  title={lang === 'ar' ? 'تكبير' : 'Zoom in'}
                >
                  <ZoomIn className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={handleResetZoom}
                  className="p-1 rounded text-slate-700 hover:bg-slate-100"
                  title={lang === 'ar' ? 'إعادة ضبط 100%' : 'Reset 100%'}
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </div>

          {/* Math Equations & Symbols Palette Bar */}
          {tool === 'math' && (
            <div className="px-3 py-1.5 bg-blue-50/70 border-b border-blue-200 flex items-center gap-1.5 overflow-x-auto text-xs shrink-0">
              <span className="font-bold text-[#173D6A] shrink-0">
                {lang === 'ar' ? 'الرموز الرياضية:' : 'Math Symbols:'}
              </span>
              {MATH_SYMBOLS.map((sym) => (
                <button
                  key={sym}
                  type="button"
                  onClick={() => setTextInput((prev) => prev + sym)}
                  className="px-2 py-0.5 rounded-md bg-white border border-blue-200 font-serif font-bold text-slate-800 hover:bg-blue-100 text-sm shrink-0 shadow-2xs"
                >
                  {sym}
                </button>
              ))}
              <div className="h-5 w-px bg-blue-300 mx-1 shrink-0" />
              <span className="font-bold text-[#173D6A] shrink-0">
                {lang === 'ar' ? 'قوالب جاهزة:' : 'Templates:'}
              </span>
              {MATH_TEMPLATES.map((tmpl) => (
                <button
                  key={tmpl}
                  type="button"
                  onClick={() => setTextInput(tmpl)}
                  className="px-2.5 py-0.5 rounded-md bg-white border border-blue-200 font-serif italic text-slate-800 hover:bg-blue-100 text-xs shrink-0 shadow-2xs"
                >
                  {tmpl}
                </button>
              ))}
            </div>
          )}

          {/* Text/Formula Input Bar */}
          {(tool === 'text' || tool === 'math') && (
            <div className="px-3 py-1.5 bg-slate-50 border-b border-slate-200 flex items-center gap-2 shrink-0">
              <span className="text-xs font-semibold text-slate-600 shrink-0">
                {tool === 'math' ? (lang === 'ar' ? 'نص المعادلة:' : 'Formula:') : (lang === 'ar' ? 'نص الملاحظة:' : 'Note text:')}
              </span>
              <input
                type="text"
                value={textInput}
                onChange={(e) => setTextInput(e.target.value)}
                placeholder={
                  tool === 'math'
                    ? lang === 'ar'
                      ? 'اختر الرموز أو اكتب المعادلة ثم انقر على السبورة لوضعها'
                      : 'Type formula or pick symbols, then click canvas'
                    : lang === 'ar'
                      ? 'اكتب النص ثم انقر على السبورة لوضعه مباشرة'
                      : 'Type note and click canvas to place'
                }
                className="flex-1 px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-xs text-slate-800 focus:outline-none focus:ring-1 focus:ring-[#3185D8]"
              />
            </div>
          )}

          {/* Main Desktop Canvas Surface */}
          <div className="relative flex-1 min-h-[380px] bg-white overflow-hidden flex items-center justify-center">
            {/* Student View-Only Banner */}
            {!isTeacher && !studentCanDraw && (
              <div className="absolute top-3 left-3 z-30 bg-amber-500/95 text-white text-xs font-semibold px-3 py-1.5 rounded-xl shadow-md flex items-center gap-1.5 backdrop-blur-xs">
                <Lock className="w-3.5 h-3.5" />
                <span>{lang === 'ar' ? 'وضع المشاهدة فقط (الرسم مقيد من قبل المعلم)' : 'View-Only Mode (Drawing disabled)'}</span>
              </div>
            )}

            <div
              className="w-full h-full flex items-center justify-center transition-transform duration-150"
              style={{ transform: `scale(${zoomLevel})`, transformOrigin: 'center center' }}
            >
              <canvas
                ref={canvasRef}
                width={960}
                height={540}
                data-testid="classroom-whiteboard"
                onPointerDown={handlePointerDown}
                onPointerMove={handlePointerMove}
                onPointerUp={handlePointerUp}
                onPointerLeave={handlePointerUp}
                className="w-full h-full touch-none cursor-crosshair block"
              />
            </div>
          </div>

          {/* Desktop Page Navigation Bar */}
          <div className="px-3 py-2 border-t border-slate-200 bg-[#F5F7FA] flex items-center justify-between shrink-0">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  const prev = Math.max(0, activePage - 1);
                  setActivePage(prev);
                  sendWs({ type: 'page:change', page: prev });
                }}
                disabled={activePage === 0}
                className="px-2.5 py-1 rounded-lg bg-white border border-slate-200 text-slate-700 hover:bg-slate-50 disabled:opacity-40 text-xs font-semibold flex items-center gap-1"
              >
                <ChevronRight className="w-3.5 h-3.5" />
                <span>{lang === 'ar' ? 'السابقة' : 'Prev'}</span>
              </button>

              <span className="font-semibold text-slate-800 text-xs px-2">
                {lang === 'ar' ? `صفحة ${activePage + 1} من ${pageCount}` : `Page ${activePage + 1} of ${pageCount}`}
              </span>

              <button
                type="button"
                onClick={() => {
                  const next = Math.min(pageCount - 1, activePage + 1);
                  setActivePage(next);
                  sendWs({ type: 'page:change', page: next });
                }}
                disabled={activePage === pageCount - 1}
                className="px-2.5 py-1 rounded-lg bg-white border border-slate-200 text-slate-700 hover:bg-slate-50 disabled:opacity-40 text-xs font-semibold flex items-center gap-1"
              >
                <span>{lang === 'ar' ? 'التالية' : 'Next'}</span>
                <ChevronLeft className="w-3.5 h-3.5" />
              </button>

              <div className="h-4 w-px bg-slate-300 mx-1" />

              <button
                type="button"
                onClick={handleAddPage}
                className="px-2.5 py-1 rounded-lg bg-white border border-slate-200 text-[#173D6A] hover:bg-slate-50 text-xs font-semibold flex items-center gap-1"
                title={lang === 'ar' ? 'إضافة صفحة جديدة' : 'Add page'}
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{lang === 'ar' ? 'صفحة جديدة' : 'New Page'}</span>
              </button>

              <button
                type="button"
                onClick={() => setShowDeletePageConfirmModal(true)}
                disabled={pageCount <= 1}
                className="px-2 py-1 rounded-lg bg-white border border-slate-200 text-red-600 hover:bg-red-50 disabled:opacity-40 text-xs font-semibold flex items-center gap-1"
                title={lang === 'ar' ? 'حذف الصفحة الحالية' : 'Delete current page'}
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>{lang === 'ar' ? 'حذف الصفحة' : 'Delete'}</span>
              </button>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setShowThumbnailsDrawer(true)}
                className="px-2.5 py-1 rounded-lg bg-white border border-slate-200 text-slate-700 hover:bg-slate-50 text-xs font-semibold flex items-center gap-1.5"
              >
                <Layers className="w-3.5 h-3.5 text-[#3185D8]" />
                <span>{lang === 'ar' ? 'مصغرات الصفحات' : 'Thumbnails'}</span>
              </button>

              <button
                type="button"
                data-testid="classroom-export-pdf-btn"
                onClick={() => handlePrepareExport('all')}
                className="px-3 py-1 rounded-lg bg-[#173D6A] text-white hover:bg-[#112d4e] text-xs font-semibold flex items-center gap-1.5 shadow-2xs"
              >
                <FileDown className="w-3.5 h-3.5 text-blue-300" />
                <span>{lang === 'ar' ? 'حفظ السبورة كملف PDF' : 'Export PDF'}</span>
              </button>
            </div>
          </div>
        </div>

        {/* Right Stage: Participant Camera Tiles & Session Cards (4 cols / 3 cols on xl)
            Strict requirement: Both Teacher and Student camera streams visible simultaneously! */}
        <div className="lg:col-span-4 xl:col-span-3 flex flex-col gap-3 overflow-y-auto">
          {/* Camera Tiles Container */}
          <div className="bg-[#102c4d] rounded-2xl border border-white/10 p-3 space-y-3 shadow-xs">
            <div className="grid grid-cols-2 gap-2.5">
              {/* Teacher Camera Tile Desktop */}
              <div
                data-testid="classroom-teacher-tile"
                className="relative aspect-video rounded-xl bg-[#0b1f38] overflow-hidden flex flex-col justify-between border border-white/15 shadow-inner"
              >
                <video
                  ref={isTeacher ? localVideoRef : remoteVideoRef}
                  data-testid="classroom-teacher-video"
                  autoPlay
                  playsInline
                  muted={isTeacher}
                  className={
                    (isTeacher ? camOn || screenOn : remoteHasVideo)
                      ? 'absolute inset-0 w-full h-full object-cover z-0'
                      : 'opacity-0 pointer-events-none absolute inset-0 w-full h-full object-cover'
                  }
                />

                {/* Placeholder when Teacher camera is off */}
                {!(isTeacher ? camOn || screenOn : remoteHasVideo) && (
                  <div className="relative z-10 m-auto text-center px-2 py-2">
                    <div className="w-9 h-9 rounded-full bg-[#173D6A] border border-white/20 text-white font-bold flex items-center justify-center mx-auto mb-1 text-xs shadow-xs">
                      {teacherFullName.slice(0, 1)}
                    </div>
                    <p className="text-xs font-bold text-white truncate max-w-[120px]">{teacherFullName}</p>
                    <span className="inline-block px-1.5 py-0.5 rounded bg-[#3185D8]/25 text-[#93c5fd] text-[9px] font-semibold">
                      {lang === 'ar' ? 'معلم معتمد' : 'Certified Teacher'}
                    </span>
                  </div>
                )}

                {/* Real Account Name Label */}
                <div className="relative z-20 mt-auto bg-gradient-to-t from-black/85 via-black/55 to-transparent px-2 py-1.5 flex items-center justify-between text-[11px]">
                  <div className="min-w-0 flex items-center gap-1.5">
                    <span className="font-bold text-white truncate max-w-[90px]">{teacherFullName}</span>
                    <span className="px-1 py-0.2 rounded bg-[#3185D8]/30 text-[#93c5fd] text-[9px] font-semibold shrink-0">
                      {lang === 'ar' ? 'معلم' : 'Teacher'}
                    </span>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    {isTeacher ? (
                      micOn ? (
                        <span className="flex items-center gap-1 text-emerald-400">
                          <Mic className="w-3 h-3" />
                          <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                        </span>
                      ) : (
                        <MicOff className="w-3 h-3 text-red-400" />
                      )
                    ) : (teacherParticipant?.micOn ?? remoteHasAudio) ? (
                      <span className="flex items-center gap-1 text-emerald-400">
                        <Mic className="w-3 h-3" />
                        <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                      </span>
                    ) : (
                      <MicOff className="w-3 h-3 text-slate-400" />
                    )}
                  </div>
                </div>
              </div>

              {/* Student Camera Tile Desktop */}
              <div
                data-testid="classroom-student-tile"
                className="relative aspect-video rounded-xl bg-[#0b1f38] overflow-hidden flex flex-col justify-between border border-white/15 shadow-inner"
              >
                <video
                  ref={isTeacher ? remoteVideoRef : localVideoRef}
                  data-testid="classroom-student-video"
                  autoPlay
                  playsInline
                  muted={!isTeacher}
                  className={
                    (!isTeacher ? camOn || screenOn : remoteHasVideo)
                      ? 'absolute inset-0 w-full h-full object-cover z-0'
                      : 'opacity-0 pointer-events-none absolute inset-0 w-full h-full object-cover'
                  }
                />

                {/* Placeholder when Student camera is off */}
                {(!isTeacher ? !(camOn || screenOn) : !remoteHasVideo) && (
                  <div className="relative z-10 m-auto text-center px-2 py-2">
                    <div className="w-9 h-9 rounded-full bg-emerald-900/60 border border-emerald-400/30 text-emerald-300 font-bold flex items-center justify-center mx-auto mb-1 text-xs shadow-xs">
                      {studentFullName.slice(0, 1)}
                    </div>
                    <p className="text-xs font-bold text-white truncate max-w-[120px]">{studentFullName}</p>
                    <span className="inline-block px-1.5 py-0.5 rounded bg-emerald-500/25 text-emerald-300 text-[9px] font-semibold">
                      {lang === 'ar' ? 'طالب الحصة' : 'Student'}
                    </span>
                  </div>
                )}

                {/* Real Account Name Label */}
                <div className="relative z-20 mt-auto bg-gradient-to-t from-black/85 via-black/55 to-transparent px-2 py-1.5 flex items-center justify-between text-[11px]">
                  <div className="min-w-0 flex items-center gap-1.5">
                    <span className="font-bold text-white truncate max-w-[90px]">{studentFullName}</span>
                    <span className="px-1 py-0.2 rounded bg-emerald-500/30 text-emerald-300 text-[9px] font-semibold shrink-0">
                      {lang === 'ar' ? 'طالب' : 'Student'}
                    </span>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    {(!isTeacher ? handRaised : studentParticipant?.handRaised) && (
                      <span className="text-amber-400 font-bold" title={lang === 'ar' ? 'اليد مرفوعة' : 'Hand Raised'}>
                        ✋
                      </span>
                    )}
                    {!isTeacher ? (
                      micOn ? (
                        <span className="flex items-center gap-1 text-emerald-400">
                          <Mic className="w-3 h-3" />
                          <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                        </span>
                      ) : (
                        <MicOff className="w-3 h-3 text-red-400" />
                      )
                    ) : (studentParticipant?.micOn ?? remoteHasAudio) ? (
                      <span className="flex items-center gap-1 text-emerald-400">
                        <Mic className="w-3 h-3" />
                        <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                      </span>
                    ) : (
                      <MicOff className="w-3 h-3 text-slate-400" />
                    )}
                  </div>
                </div>
              </div>
            </div>

            {/* Audio Unlock Button if Autoplay was restricted */}
            {audioUnlockNeeded && remoteHasAudio && (
              <button
                type="button"
                onClick={() => {
                  if (relayAudioOutCtxRef.current?.state === 'suspended') {
                    void relayAudioOutCtxRef.current.resume().catch(() => {});
                  }
                  void remoteAudioRef.current?.play().then(() => setAudioUnlockNeeded(false)).catch(() => {});
                }}
                className="w-full py-1.5 px-3 rounded-xl bg-[#269B69] text-white text-xs font-semibold hover:bg-[#1f8358] transition-all"
              >
                {lang === 'ar' ? 'اضغط لتشغيل صوت الطرف الآخر' : 'Click to Enable Remote Audio'}
              </button>
            )}

            {mediaNotice && (
              <div
                role="alert"
                className="rounded-xl bg-amber-500/20 border border-amber-300/40 px-3 py-2 text-[11px] text-amber-100 flex items-start justify-between gap-2"
              >
                <div className="flex items-start gap-2">
                  <AlertCircle className="w-3.5 h-3.5 text-amber-300 shrink-0 mt-0.5" />
                  <span>{mediaNotice}</span>
                </div>
                <button
                  type="button"
                  onClick={() => setMediaNotice(null)}
                  aria-label={lang === 'ar' ? 'إغلاق التنبيه' : 'Dismiss media notice'}
                  className="text-amber-200 hover:text-white"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
          </div>

          {/* Session Lifecycle Card */}
          <div className="bg-white text-[#173D6A] rounded-2xl border border-slate-200 p-4 space-y-3 shadow-xs">
            <div className="flex items-center justify-between border-b border-slate-100 pb-2.5">
              <span className="text-xs font-bold text-slate-800">
                {lang === 'ar' ? 'حالة الحصة الدراسية' : 'Classroom Session Status'}
              </span>
              <span className="text-xs font-mono-num font-semibold text-[#3185D8] bg-[#3185D8]/10 px-2.5 py-0.5 rounded-full">
                {lang === 'ar' ? `المدة: ${scheduledDurationMin} دقيقة` : `Duration: ${scheduledDurationMin} min`}
              </span>
            </div>

            {/* State A: Before Session Starts */}
            {!isStarted && !isEnded && (
              <div className="bg-[#F5F7FA] rounded-xl p-3 border border-slate-200 text-center space-y-2">
                <p className="text-xs font-semibold text-slate-700">
                  {lang === 'ar' ? 'الحصة في انتظار البدء' : 'Session Ready to Start'}
                </p>
                <p className="text-[11px] text-slate-500 leading-relaxed">
                  {isTeacher
                    ? lang === 'ar'
                      ? 'اضغط على زر "بدء الحصة" لبدء الحصة وتفعيل المؤقت الزمني.'
                      : 'Click "Start Class" when ready to begin and start the session timer.'
                    : lang === 'ar'
                      ? 'في انتظار قيام المعلم ببدء الحصة... سيتم تشغيل المؤقت تلقائياً عند البدء.'
                      : 'Waiting for teacher to start the session...'}
                </p>
                {isTeacher && (
                  <button
                    type="button"
                    onClick={() => void handleStartClass()}
                    className="w-full py-2 rounded-xl bg-[#269B69] text-white text-xs font-bold hover:bg-[#1f8358] shadow-xs flex items-center justify-center gap-1.5 transition-all"
                  >
                    <Play className="w-3.5 h-3.5 fill-current" />
                    <span>{lang === 'ar' ? 'بدء الحصة الآن' : 'Start Class Now'}</span>
                  </button>
                )}
              </div>
            )}

            {/* State B: In Progress (Live) */}
            {isStarted && !isExpired && !isEnded && (
              <div className="bg-emerald-50/70 border border-emerald-200 rounded-xl p-3 space-y-2.5">
                <div className="flex items-center justify-between text-xs font-semibold">
                  <span className="text-emerald-800 flex items-center gap-1.5">
                    <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                    {lang === 'ar' ? 'الحصة قيد البث المباشر' : 'Class Session Active'}
                  </span>
                  <span className="font-mono-num text-emerald-900 font-bold">
                    {formatTimer(elapsedSec)} / {formatTimer(scheduledDurationSec)}
                  </span>
                </div>

                <div className="w-full h-2 rounded-full bg-emerald-200 overflow-hidden">
                  <div
                    className="h-full bg-emerald-600 transition-all duration-500 rounded-full"
                    style={{
                      width: `${Math.min(100, Math.round((elapsedSec / Math.max(1, scheduledDurationSec)) * 100))}%`,
                    }}
                  />
                </div>

                <div className="flex items-center justify-between text-[11px] text-slate-500">
                  <span>
                    {lang === 'ar'
                      ? `الوقت المتبقي: ${formatTimer(Math.max(0, scheduledDurationSec - elapsedSec))}`
                      : `Remaining: ${formatTimer(Math.max(0, scheduledDurationSec - elapsedSec))}`}
                  </span>
                  <span className="text-slate-400">
                    {lang === 'ar' ? 'الإنهاء متاح عند انتهاء الوقت' : 'End unlocks at duration'}
                  </span>
                </div>
              </div>
            )}

            {/* State C: Time Expired (Session continues until teacher ends it) */}
            {isExpired && !isEnded && (
              <div className="bg-amber-50 border border-amber-300 rounded-xl p-3 space-y-2.5">
                <div className="flex items-center justify-between text-xs font-bold text-amber-900">
                  <span className="flex items-center gap-1.5">
                    <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                    <span>
                      {lang === 'ar'
                        ? `انتهى الوقت المحدد للحصة (${scheduledDurationMin} دقيقة)`
                        : `Duration Expired (${scheduledDurationMin}m)`}
                    </span>
                  </span>
                  <span className="font-mono-num text-amber-700 bg-amber-100 px-2 py-0.5 rounded-md">
                    +{formatTimer(overtimeSec)}
                  </span>
                </div>

                <p className="text-[11px] text-amber-800 leading-relaxed">
                  {lang === 'ar'
                    ? 'الحصة مستمرة بدون انقطاع، ويمكن للمعلم والطالب متابعة الشرح كما يشاءان حتى يقرر المعلم إنهاء الحصة.'
                    : 'The session continues without interruption. Teacher and student may continue freely until the teacher chooses to end class.'}
                </p>

                {isTeacher && (
                  <button
                    type="button"
                    onClick={() => setShowEndConfirmModal(true)}
                    className="w-full py-2 rounded-xl bg-red-600 text-white text-xs font-bold hover:bg-red-700 shadow-xs flex items-center justify-center gap-1.5 transition-all"
                  >
                    <Clock className="w-3.5 h-3.5" />
                    <span>{lang === 'ar' ? 'إنهاء الحصة الدراسية (تأكيد)' : 'End Class Session (Confirm)'}</span>
                  </button>
                )}
              </div>
            )}

            {/* State D: Session Ended */}
            {isEnded && (
              <div className="bg-emerald-50 border border-emerald-300 rounded-xl p-3 space-y-2 text-xs">
                <div className="flex items-center gap-2 text-emerald-800 font-bold">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span>
                    {lang === 'ar' ? 'تم إنهاء الحصة الدراسية بنجاح' : 'Classroom Session Completed'}
                  </span>
                </div>
                <p className="text-[11px] text-slate-600">
                  {lang === 'ar'
                    ? `المدة الفعلية: ${formatTimer(finalDurationSec || elapsedSec)} (${Math.round((finalDurationSec || elapsedSec) / 60)} دقيقة) · تم اعتماد الأرباح للمحفظة.`
                    : `Final Duration: ${formatTimer(finalDurationSec || elapsedSec)} (${Math.round((finalDurationSec || elapsedSec) / 60)} min) · Earnings released.`}
                </p>
                {summary && (
                  <div className="bg-white rounded-lg p-2 border border-emerald-200 text-slate-700 text-[11px]">
                    <strong>{lang === 'ar' ? 'الملخص:' : 'Summary:'}</strong> {summary}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Shared Classroom Files (Preserved on single screen, strictly NO text chat) */}
          <div className="bg-white text-[#173D6A] rounded-2xl border border-slate-200 p-3.5 space-y-3 flex-1 flex flex-col justify-between shadow-xs min-h-[160px]">
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs font-bold text-slate-800 border-b border-slate-100 pb-2">
                <span>{lang === 'ar' ? `ملفات ومذكرات الحصة (${files.length})` : `Classroom Files (${files.length})`}</span>
              </div>
              <div className="space-y-1.5 max-h-[120px] overflow-y-auto">
                {files.map((f) => (
                  <div key={f.id} className="p-2 rounded-xl bg-[#F5F7FA] text-xs flex items-center justify-between border border-slate-100">
                    <span className="font-semibold text-[#173D6A] truncate">{f.name}</span>
                    <span className="text-[10px] text-slate-400">{f.senderName}</span>
                  </div>
                ))}
                {files.length === 0 && (
                  <p className="text-[11px] text-slate-400 text-center py-3">
                    {lang === 'ar' ? 'لا توجد أوراق عمل مشتركة بعد.' : 'No shared worksheets yet.'}
                  </p>
                )}
              </div>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!fileNameInput.trim()) return;
                setSecurityAlert(null);
                sendWs({ type: 'file:share', name: fileNameInput.trim(), url: '#' });
                setFileNameInput('');
              }}
              className="pt-2 border-t border-slate-200 flex gap-2"
            >
              <input
                type="text"
                value={fileNameInput}
                onChange={(e) => setFileNameInput(e.target.value)}
                placeholder={lang === 'ar' ? 'مشاركة ورقة عمل...' : 'Share worksheet...'}
                className="flex-1 px-2.5 py-1.5 rounded-xl border border-slate-200 text-xs text-slate-800 focus:outline-none focus:ring-1 focus:ring-[#3185D8]"
              />
              <button
                type="submit"
                className="px-3 py-1.5 rounded-xl bg-[#173D6A] text-white text-xs font-semibold inline-flex items-center gap-1 hover:bg-[#112d4e] transition-all"
              >
                <FilePlus2 className="w-3.5 h-3.5" />
                <span>{lang === 'ar' ? 'مشاركة' : 'Share'}</span>
              </button>
            </form>
          </div>

          {/* Silent Security Alert Banner (Displayed ONLY when off-platform contact occurs) */}
          {securityAlert && (
            <div
              role="alert"
              data-testid="classroom-security-alert"
              className="bg-red-600 text-white rounded-xl px-3 py-2.5 text-xs font-semibold flex items-start justify-between gap-2 shadow-sm animate-in fade-in"
            >
              <div className="flex items-start gap-2">
                <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{securityAlert}</span>
              </div>
              <button
                type="button"
                aria-label={lang === 'ar' ? 'إغلاق تنبيه الأمان' : 'Dismiss security alert'}
                onClick={() => setSecurityAlert(null)}
                className="p-0.5 rounded hover:bg-white/20"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
        </div>
      </div>

      {/* BOTTOM CONTROL BAR: Responsive for Touch & Desktop */}
      <footer className="h-14 px-3 sm:px-6 bg-[#102c4d] border-t border-white/10 flex items-center justify-between gap-2 shrink-0 z-30">
        {/* Left: Media Toggles */}
        <div className="flex items-center gap-1.5 sm:gap-2">
          {/* Mic */}
          <button
            type="button"
            data-testid="classroom-mic-btn"
            onClick={() => void toggleMic()}
            className={`p-2 sm:px-3 sm:py-1.5 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 transition-all ${
              micOn ? 'bg-[#269B69] text-white shadow-xs' : 'bg-red-600/90 text-white'
            }`}
            title={micOn ? (lang === 'ar' ? 'كتم الميكروفون' : 'Mute Mic') : (lang === 'ar' ? 'تشغيل الميكروفون' : 'Unmute Mic')}
          >
            {micOn ? <Mic className="w-4 h-4" /> : <MicOff className="w-4 h-4" />}
            <span className="hidden sm:inline">{micOn ? (lang === 'ar' ? 'المايك يعمل' : 'Mic On') : (lang === 'ar' ? 'المايك مكتوم' : 'Muted')}</span>
          </button>

          {/* Camera */}
          <button
            type="button"
            data-testid="classroom-cam-btn"
            onClick={() => void toggleCamera()}
            className={`p-2 sm:px-3 sm:py-1.5 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 transition-all ${
              camOn ? 'bg-[#3185D8] text-white shadow-xs' : 'bg-white/10 text-slate-300 hover:bg-white/20'
            }`}
            title={camOn ? (lang === 'ar' ? 'إيقاف الكاميرا' : 'Turn Off Cam') : (lang === 'ar' ? 'تشغيل الكاميرا' : 'Turn On Cam')}
          >
            {camOn ? <Camera className="w-4 h-4" /> : <CameraOff className="w-4 h-4" />}
            <span className="hidden sm:inline">{camOn ? (lang === 'ar' ? 'الكاميرا تعمل' : 'Cam On') : (lang === 'ar' ? 'الكاميرا متوقفة' : 'Cam Off')}</span>
          </button>

          {/* Flip / Switch Camera Button (Mobile/Device) */}
          {camOn && (
            <button
              type="button"
              data-testid="classroom-flip-cam-btn"
              onClick={() => void flipCamera()}
              disabled={isFlippingCam}
              className="p-2 sm:px-3 sm:py-1.5 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 bg-blue-600/80 hover:bg-blue-600 text-white transition-all shadow-xs"
              title={
                cameraFacing === 'user'
                  ? (lang === 'ar' ? 'تبديل للكاميرا الخلفية' : 'Switch to Back Camera')
                  : (lang === 'ar' ? 'تبديل للكاميرا الأمامية' : 'Switch to Front Camera')
              }
            >
              <SwitchCamera className={`w-4 h-4 ${isFlippingCam ? 'animate-spin' : ''}`} />
              <span className="hidden sm:inline">
                {cameraFacing === 'user'
                  ? (lang === 'ar' ? 'تبديل الكاميرا' : 'Flip Cam')
                  : (lang === 'ar' ? 'الكاميرا الأمامية' : 'Front Cam')}
              </span>
            </button>
          )}

          {/* Screen Share */}
          <button
            type="button"
            data-testid="classroom-share-btn"
            onClick={() => void toggleScreenShare()}
            className={`p-2 sm:px-3 sm:py-1.5 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 transition-all ${
              screenOn ? 'bg-[#269B69] text-white shadow-xs' : 'bg-white/10 text-slate-300 hover:bg-white/20'
            }`}
            title={screenOn ? (lang === 'ar' ? 'إيقاف مشاركة الشاشة' : 'Stop Share') : (lang === 'ar' ? 'مشاركة الشاشة' : 'Share Screen')}
          >
            <MonitorUp className="w-4 h-4" />
            <span className="hidden md:inline">{screenOn ? (lang === 'ar' ? 'إيقاف المشاركة' : 'Sharing') : (lang === 'ar' ? 'مشاركة الشاشة' : 'Share Screen')}</span>
          </button>

          {/* Raise Hand */}
          <button
            type="button"
            onClick={() => {
              const next = !handRaised;
              setHandRaised(next);
              sendWs({ type: 'media:toggle', handRaised: next });
            }}
            className={`p-2 sm:px-3 sm:py-1.5 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 transition-all ${
              handRaised ? 'bg-amber-500 text-white shadow-xs' : 'bg-white/10 text-slate-300 hover:bg-white/20'
            }`}
            title={lang === 'ar' ? 'رفع اليد للتفاعل' : 'Raise Hand'}
          >
            <Hand className="w-4 h-4" />
            <span className="hidden md:inline">{handRaised ? (lang === 'ar' ? 'تم رفع اليد' : 'Hand Raised') : (lang === 'ar' ? 'رفع اليد' : 'Raise Hand')}</span>
          </button>
        </div>

        {/* Center: Collaboration Tools & Modals */}
        <div className="flex items-center gap-1.5 sm:gap-2">
          {/* Attendees List */}
          <button
            type="button"
            onClick={() => setShowAttendeesModal(true)}
            className="p-2 sm:px-3 sm:py-1.5 rounded-xl bg-white/10 text-slate-200 hover:bg-white/20 text-xs font-semibold inline-flex items-center gap-1.5 transition-all"
            title={lang === 'ar' ? 'قائمة الحاضرين' : 'Attendees'}
          >
            <Users className="w-4 h-4 text-emerald-400" />
            <span className="hidden sm:inline">{lang === 'ar' ? 'الحاضرون' : 'Attendees'}</span>
            <span className="bg-white/20 px-1.5 py-0.2 rounded-full text-[10px]">
              {Math.max(2, participants.length)}
            </span>
          </button>

          {/* AV Settings */}
          <button
            type="button"
            onClick={() => setShowSettingsModal(true)}
            className="p-2 sm:px-3 sm:py-1.5 rounded-xl bg-white/10 text-slate-200 hover:bg-white/20 text-xs font-semibold inline-flex items-center gap-1.5 transition-all"
            title={lang === 'ar' ? 'إعدادات الصوت والفيديو' : 'AV Settings'}
          >
            <Settings className="w-4 h-4 text-blue-300" />
            <span className="hidden md:inline">{lang === 'ar' ? 'إعدادات' : 'Settings'}</span>
          </button>

          {/* Page Thumbnails */}
          <button
            type="button"
            onClick={() => setShowThumbnailsDrawer(true)}
            className="p-2 sm:px-3 sm:py-1.5 rounded-xl bg-white/10 text-slate-200 hover:bg-white/20 text-xs font-semibold inline-flex items-center gap-1.5 transition-all"
            title={lang === 'ar' ? 'مصغرات صفحات السبورة' : 'Thumbnails'}
          >
            <Layers className="w-4 h-4 text-purple-300" />
            <span className="hidden md:inline">{lang === 'ar' ? 'المصغرات' : 'Thumbnails'}</span>
          </button>

          {/* PDF Export */}
          <button
            type="button"
            onClick={() => handlePrepareExport('all')}
            className="p-2 sm:px-3 sm:py-1.5 rounded-xl bg-[#3185D8] text-white hover:bg-[#256bb0] text-xs font-semibold inline-flex items-center gap-1.5 transition-all shadow-xs"
            title={lang === 'ar' ? 'تصدير السبورة كملف PDF' : 'Export Whiteboard PDF'}
          >
            <FileDown className="w-4 h-4" />
            <span className="hidden sm:inline">{lang === 'ar' ? 'تصدير PDF' : 'Export PDF'}</span>
          </button>
        </div>

        {/* Right: Lifecycle Button */}
        <div className="flex items-center gap-2">
          {isTeacher && isExpired && !isEnded && (
            <button
              type="button"
              onClick={() => setShowEndConfirmModal(true)}
              className="px-3 sm:px-4 py-1.5 rounded-xl bg-red-600 text-white text-xs font-bold hover:bg-red-700 shadow-sm flex items-center gap-1.5 transition-all"
            >
              <Clock className="w-3.5 h-3.5" />
              <span>{lang === 'ar' ? 'إنهاء الحصة' : 'End Class'}</span>
            </button>
          )}

          {isEnded && (
            <button
              type="button"
              onClick={() => navigate(user ? `/${user.role}` : '/')}
              className="px-3 sm:px-4 py-1.5 rounded-xl bg-white/20 text-white text-xs font-semibold hover:bg-white/30"
            >
              {lang === 'ar' ? 'مغادرة الفصل' : 'Leave Class'}
            </button>
          )}
        </div>
      </footer>

      {/* MODAL 1: Clear Page Confirmation */}
      {showClearConfirmModal && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white text-[#173D6A] rounded-2xl max-w-sm w-full p-5 shadow-2xl border border-slate-200 space-y-4">
            <div className="flex items-center gap-2 text-red-600">
              <AlertTriangle className="w-5 h-5 shrink-0" />
              <h3 className="text-sm font-bold text-[#173D6A]">
                {lang === 'ar' ? 'تأكيد مسح الصفحة بالكامل' : 'Confirm Clear Whiteboard Page'}
              </h3>
            </div>
            <p className="text-xs text-slate-600 leading-relaxed">
              {lang === 'ar'
                ? `هل أنت متأكد من مسح جميع الرسومات والملاحظات في صفحة ${activePage + 1}؟ لا يمكن التراجع عن هذا الإجراء.`
                : `Are you sure you want to clear all drawings on page ${activePage + 1}? This action cannot be undone.`}
            </p>
            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setShowClearConfirmModal(false)}
                className="px-3 py-1.5 rounded-xl border border-slate-300 text-slate-700 text-xs font-semibold hover:bg-slate-50"
              >
                {lang === 'ar' ? 'إلغاء' : 'Cancel'}
              </button>
              <button
                type="button"
                onClick={handleConfirmClearPage}
                className="px-3.5 py-1.5 rounded-xl bg-red-600 text-white text-xs font-semibold hover:bg-red-700"
              >
                {lang === 'ar' ? 'مسح الصفحة الآن' : 'Clear Now'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL 2: Delete Page Confirmation */}
      {showDeletePageConfirmModal && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white text-[#173D6A] rounded-2xl max-w-sm w-full p-5 shadow-2xl border border-slate-200 space-y-4">
            <div className="flex items-center gap-2 text-red-600">
              <AlertTriangle className="w-5 h-5 shrink-0" />
              <h3 className="text-sm font-bold text-[#173D6A]">
                {lang === 'ar' ? 'تأكيد حذف الصفحة' : 'Confirm Delete Page'}
              </h3>
            </div>
            <p className="text-xs text-slate-600 leading-relaxed">
              {lang === 'ar'
                ? `هل أنت متأكد من حذف صفحة ${activePage + 1} بالكامل؟ سيتم حذف جميع محتويات هذه الصفحة وإعادة ترقيم الصفحات المتبقية.`
                : `Are you sure you want to delete page ${activePage + 1}? All drawings on this page will be deleted.`}
            </p>
            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setShowDeletePageConfirmModal(false)}
                className="px-3 py-1.5 rounded-xl border border-slate-300 text-slate-700 text-xs font-semibold hover:bg-slate-50"
              >
                {lang === 'ar' ? 'إلغاء' : 'Cancel'}
              </button>
              <button
                type="button"
                onClick={handleConfirmDeletePage}
                className="px-3.5 py-1.5 rounded-xl bg-red-600 text-white text-xs font-semibold hover:bg-red-700"
              >
                {lang === 'ar' ? 'حذف الصفحة' : 'Delete Page'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL 3: End Class Confirmation */}
      {showEndConfirmModal && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white text-[#173D6A] rounded-2xl max-w-md w-full p-6 shadow-2xl border border-slate-200 space-y-4">
            <div className="flex items-center gap-3 text-red-600">
              <AlertTriangle className="w-6 h-6 shrink-0" />
              <h3 className="text-base font-bold text-[#173D6A]">
                {lang === 'ar' ? 'تأكيد إنهاء الحصة الدراسية' : 'Confirm Ending Classroom Session'}
              </h3>
            </div>
            <p className="text-xs text-slate-600 leading-relaxed">
              {lang === 'ar'
                ? 'هل أنت متأكد من رغبتك في إنهاء هذه الحصة الآن؟ سيتم حفظ المدة النهائية للحصة واعتماد إتاحة أرباح الحصة للمعلم في المحفظة.'
                : 'Are you sure you want to end this classroom session now? The final session duration will be recorded and teacher earnings released.'}
            </p>

            <div className="bg-[#F5F7FA] rounded-xl p-3 text-xs space-y-1.5 border border-slate-200">
              <div className="flex justify-between text-slate-600">
                <span>{lang === 'ar' ? 'المدة المخططة:' : 'Scheduled Duration:'}</span>
                <span className="font-semibold">{scheduledDurationMin} {lang === 'ar' ? 'دقيقة' : 'min'}</span>
              </div>
              <div className="flex justify-between text-slate-600">
                <span>{lang === 'ar' ? 'المدة الفعلية المستغرقة:' : 'Elapsed Duration:'}</span>
                <span className="font-semibold text-[#269B69]">
                  {formatTimer(elapsedSec)} ({Math.round(elapsedSec / 60)} {lang === 'ar' ? 'دقيقة' : 'min'})
                </span>
              </div>
              {isExpired && (
                <div className="flex justify-between text-amber-700 font-semibold">
                  <span>{lang === 'ar' ? 'الوقت الإضافي:' : 'Overtime:'}</span>
                  <span>+{formatTimer(overtimeSec)}</span>
                </div>
              )}
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                {lang === 'ar' ? 'ملخص أو ملاحظات ختامية للحصة (اختياري):' : 'Lesson Summary / Final Notes (Optional):'}
              </label>
              <textarea
                rows={2}
                value={summaryInput}
                onChange={(e) => setSummaryInput(e.target.value)}
                placeholder={lang === 'ar' ? 'اكتب ملخصاً لما تم إنجازه أو الواجبات المطلوبة...' : 'Summary of topics covered, homework assigned...'}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs focus:outline-none focus:ring-2 focus:ring-[#3185D8]"
              />
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-200">
              <button
                type="button"
                onClick={() => setShowEndConfirmModal(false)}
                className="px-4 py-2 rounded-xl border border-slate-300 text-slate-700 text-xs font-semibold hover:bg-slate-100 transition-all"
              >
                {lang === 'ar' ? 'إلغاء ومتابعة الحصة' : 'Cancel & Continue'}
              </button>
              <button
                type="button"
                data-testid="classroom-modal-confirm-end-btn"
                onClick={() => void handleConfirmEndClass()}
                className="px-4 py-2 rounded-xl bg-red-600 text-white text-xs font-semibold hover:bg-red-700 flex items-center gap-1.5 shadow-xs transition-all"
              >
                <Check className="w-3.5 h-3.5" />
                <span>{lang === 'ar' ? 'تأكيد الإنهاء الآن' : 'Confirm End Lesson'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL 4: Whiteboard PDF Export Preview */}
      {showExportModal && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white text-[#173D6A] rounded-2xl max-w-2xl w-full p-5 shadow-2xl border border-slate-200 space-y-4 max-h-[90vh] flex flex-col">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200 shrink-0">
              <div className="flex items-center gap-2">
                <FileDown className="w-5 h-5 text-[#3185D8]" />
                <h3 className="text-sm font-bold text-[#173D6A]">
                  {lang === 'ar' ? 'تصدير سبورة الفصل الافتراضي كـ PDF' : 'Export Virtual Classroom Whiteboard to PDF'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowExportModal(false)}
                className="p-1 rounded-lg hover:bg-slate-100 text-slate-500"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Export Scope Selector */}
            <div className="flex items-center gap-3 shrink-0">
              <button
                type="button"
                onClick={() => handlePrepareExport('all')}
                className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-all ${
                  exportMode === 'all'
                    ? 'bg-[#173D6A] text-white shadow-xs'
                    : 'bg-[#F5F7FA] border border-slate-200 text-slate-700 hover:bg-slate-100'
                }`}
              >
                {lang === 'ar' ? `تصدير جميع الصفحات (${pageCount} صفحات)` : `Export All Pages (${pageCount} pages)`}
              </button>
              <button
                type="button"
                onClick={() => handlePrepareExport('current')}
                className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-all ${
                  exportMode === 'current'
                    ? 'bg-[#173D6A] text-white shadow-xs'
                    : 'bg-[#F5F7FA] border border-slate-200 text-slate-700 hover:bg-slate-100'
                }`}
              >
                {lang === 'ar' ? `تصدير الصفحة الحالية فقط (صفحة ${activePage + 1})` : `Current Page Only (Page ${activePage + 1})`}
              </button>
            </div>

            {/* Pages Preview Carousel / Scroll */}
            <div className="flex-1 overflow-y-auto space-y-4 p-2 bg-[#F5F7FA] rounded-xl border border-slate-200">
              {exportedPages.map((p) => (
                <div key={p.pageNum} className="bg-white rounded-lg p-2 border border-slate-300 shadow-xs print-page">
                  <div className="flex items-center justify-between text-[11px] text-slate-500 mb-1 px-1">
                    <span className="font-semibold text-slate-700">
                      {lang === 'ar' ? `صفحة ${p.pageNum} من ${pageCount}` : `Page ${p.pageNum} of ${pageCount}`}
                    </span>
                    <span>{teacherFullName} & {studentFullName}</span>
                  </div>
                  <img
                    src={p.dataUrl}
                    alt={`Page ${p.pageNum}`}
                    className="w-full h-auto object-contain rounded border border-slate-100"
                  />
                </div>
              ))}
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-200 shrink-0">
              <button
                type="button"
                onClick={() => setShowExportModal(false)}
                className="px-4 py-2 rounded-xl border border-slate-300 text-slate-700 text-xs font-semibold hover:bg-slate-100 transition-all"
              >
                {lang === 'ar' ? 'إغلاق' : 'Close'}
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="px-4 py-2 rounded-xl bg-slate-800 text-white text-xs font-semibold hover:bg-slate-900 inline-flex items-center gap-1.5 shadow-xs transition-all"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>{lang === 'ar' ? 'طباعة / حفظ كملف PDF' : 'Print / Save PDF'}</span>
              </button>
              {exportedPages.length > 0 && (
                <a
                  href={exportedPages[0].dataUrl}
                  download={`NEXORA_Whiteboard_Page_${exportedPages[0].pageNum}.png`}
                  className="px-4 py-2 rounded-xl bg-[#173D6A] text-white text-xs font-semibold hover:bg-[#112d4e] inline-flex items-center gap-1.5 shadow-xs transition-all"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>{lang === 'ar' ? 'تحميل صورة HD' : 'Download HD PNG'}</span>
                </a>
              )}
            </div>
          </div>
        </div>
      )}

      {/* MODAL 5: Attendees List & Permissions */}
      {showAttendeesModal && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white text-[#173D6A] rounded-2xl max-w-md w-full p-5 shadow-2xl border border-slate-200 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200">
              <div className="flex items-center gap-2">
                <Users className="w-5 h-5 text-[#269B69]" />
                <h3 className="text-sm font-bold text-[#173D6A]">
                  {lang === 'ar' ? 'قائمة الحاضرين في الفصل' : 'Classroom Attendees'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowAttendeesModal(false)}
                className="p-1 rounded-lg hover:bg-slate-100 text-slate-500"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-2">
              {/* Teacher Row */}
              <div className="p-3 rounded-xl bg-[#F5F7FA] border border-slate-200 flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-full bg-[#173D6A] text-white font-bold flex items-center justify-center text-xs">
                    {teacherFullName.slice(0, 1)}
                  </div>
                  <div>
                    <p className="text-xs font-bold text-slate-800">{teacherFullName}</p>
                    <span className="text-[10px] text-[#3185D8] font-semibold">{lang === 'ar' ? 'معلم معتمد' : 'Teacher'}</span>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-xs text-emerald-600 bg-emerald-100 px-2 py-0.5 rounded-full font-medium">
                    {lang === 'ar' ? 'مقدم الدرس' : 'Host'}
                  </span>
                </div>
              </div>

              {/* Student Row */}
              <div className="p-3 rounded-xl bg-[#F5F7FA] border border-slate-200 flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-full bg-emerald-800 text-emerald-200 font-bold flex items-center justify-center text-xs">
                    {studentFullName.slice(0, 1)}
                  </div>
                  <div>
                    <p className="text-xs font-bold text-slate-800">{studentFullName}</p>
                    <span className="text-[10px] text-emerald-600 font-semibold">{lang === 'ar' ? 'طالب الحصة' : 'Student'}</span>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  {(!isTeacher ? handRaised : studentParticipant?.handRaised) && (
                    <span className="text-xs bg-amber-100 text-amber-800 px-2 py-0.5 rounded-full font-semibold">
                      ✋ {lang === 'ar' ? 'اليد مرفوعة' : 'Hand Raised'}
                    </span>
                  )}
                </div>
              </div>
            </div>

            {/* Teacher Drawing Permission Toggle for Student */}
            {isTeacher && (
              <div className="p-3 rounded-xl bg-blue-50/70 border border-blue-200 space-y-2">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    {studentCanDraw ? <Unlock className="w-4 h-4 text-emerald-600" /> : <Lock className="w-4 h-4 text-amber-600" />}
                    <span className="text-xs font-bold text-slate-800">
                      {lang === 'ar' ? 'صلاحية رسم الطالب على السبورة' : 'Student Drawing Permission'}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      const next = !studentCanDraw;
                      setStudentCanDraw(next);
                      sendWs({ type: 'permission:draw:toggle', enabled: next });
                    }}
                    className={`px-3 py-1 rounded-lg text-xs font-semibold transition-all ${
                      studentCanDraw ? 'bg-[#269B69] text-white' : 'bg-slate-300 text-slate-700'
                    }`}
                  >
                    {studentCanDraw ? (lang === 'ar' ? 'مفعلة' : 'Enabled') : (lang === 'ar' ? 'معطلة' : 'Disabled')}
                  </button>
                </div>
                <p className="text-[11px] text-slate-500 leading-relaxed">
                  {studentCanDraw
                    ? lang === 'ar'
                      ? 'يمكن للطالب الرسم والكتابة واستخدام الأدوات على السبورة.'
                      : 'Student can actively draw and write on the board.'
                    : lang === 'ar'
                      ? 'تم تقييد رسم الطالب، ويظهر له وضع المشاهدة فقط.'
                      : 'Student is restricted to view-only mode.'}
                </p>
              </div>
            )}

            <div className="flex items-center justify-end pt-2 border-t border-slate-200">
              <button
                type="button"
                onClick={() => setShowAttendeesModal(false)}
                className="px-4 py-2 rounded-xl bg-[#173D6A] text-white text-xs font-semibold hover:bg-[#112d4e]"
              >
                {lang === 'ar' ? 'إغلاق' : 'Close'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL 6: Audio & Video Settings */}
      {showSettingsModal && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white text-[#173D6A] rounded-2xl max-w-md w-full p-5 shadow-2xl border border-slate-200 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200">
              <div className="flex items-center gap-2">
                <Settings className="w-5 h-5 text-[#3185D8]" />
                <h3 className="text-sm font-bold text-[#173D6A]">
                  {lang === 'ar' ? 'إعدادات الصوت والفيديو' : 'Audio & Video Settings'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowSettingsModal(false)}
                className="p-1 rounded-lg hover:bg-slate-100 text-slate-500"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Mic Meter */}
            <div className="p-3 rounded-xl bg-[#F5F7FA] border border-slate-200 space-y-2">
              <div className="flex items-center justify-between text-xs font-semibold">
                <span className="flex items-center gap-1.5 text-slate-700">
                  <Volume2 className="w-4 h-4 text-emerald-600" />
                  {lang === 'ar' ? 'مستوى التقاط الميكروفون:' : 'Microphone Input Level:'}
                </span>
                <span className="text-[11px] font-mono-num text-slate-500">{Math.round(micLevel)}%</span>
              </div>
              <div className="w-full h-2 rounded-full bg-slate-200 overflow-hidden">
                <div
                  className="h-full bg-emerald-500 transition-all duration-75 rounded-full"
                  style={{ width: `${Math.min(100, micLevel)}%` }}
                />
              </div>
            </div>

            {/* Connection Diagnostics */}
            <div className="p-3 rounded-xl bg-[#F5F7FA] border border-slate-200 text-xs space-y-1.5 text-slate-600">
              <div className="flex justify-between">
                <span>{lang === 'ar' ? 'حالة التزامن:' : 'Sync Gateway:'}</span>
                <span className="font-semibold text-emerald-600">{wsState}</span>
              </div>
              <div className="flex justify-between">
                <span>{lang === 'ar' ? 'اتصال WebRTC P2P:' : 'P2P Connection:'}</span>
                <span className="font-semibold">{rtcConnectionState}</span>
              </div>
              <div className="flex justify-between">
                <span>{lang === 'ar' ? 'جودة البث الصوتي:' : 'Audio Relay:'}</span>
                <span className="font-semibold text-[#3185D8]">HD 48kHz (Optimized)</span>
              </div>
            </div>

            <div className="flex items-center justify-end pt-2 border-t border-slate-200">
              <button
                type="button"
                onClick={() => setShowSettingsModal(false)}
                className="px-4 py-2 rounded-xl bg-[#173D6A] text-white text-xs font-semibold hover:bg-[#112d4e]"
              >
                {lang === 'ar' ? 'تم' : 'Done'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL 7: Page Thumbnails Drawer / Modal */}
      {showThumbnailsDrawer && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white text-[#173D6A] rounded-2xl max-w-xl w-full p-5 shadow-2xl border border-slate-200 space-y-4 max-h-[85vh] flex flex-col">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200 shrink-0">
              <div className="flex items-center gap-2">
                <Layers className="w-5 h-5 text-[#3185D8]" />
                <h3 className="text-sm font-bold text-[#173D6A]">
                  {lang === 'ar' ? 'مصغرات صفحات السبورة الذكية' : 'Whiteboard Page Thumbnails'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowThumbnailsDrawer(false)}
                className="p-1 rounded-lg hover:bg-slate-100 text-slate-500"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Grid of Pages */}
            <div className="flex-1 overflow-y-auto grid grid-cols-2 sm:grid-cols-3 gap-3 p-1">
              {Array.from({ length: pageCount }).map((_, idx) => {
                const pageStrokesCount = strokes.filter((s) => (s.page ?? 0) === idx).length;
                const isCurrent = activePage === idx;
                return (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => {
                      setActivePage(idx);
                      sendWs({ type: 'page:change', page: idx });
                      setShowThumbnailsDrawer(false);
                    }}
                    className={`p-3 rounded-xl border text-center transition-all flex flex-col items-center justify-center gap-2 ${
                      isCurrent
                        ? 'border-[#3185D8] bg-blue-50/70 shadow-sm ring-2 ring-[#3185D8]'
                        : 'border-slate-200 bg-white hover:bg-slate-50'
                    }`}
                  >
                    <div className="w-full aspect-video rounded-lg bg-[#F5F7FA] border border-slate-200 flex flex-col items-center justify-center p-1 text-slate-400">
                      <span className="font-bold text-sm text-[#173D6A]">{idx + 1}</span>
                      <span className="text-[10px] text-slate-500">
                        {pageStrokesCount} {lang === 'ar' ? 'عنصر' : 'strokes'}
                      </span>
                    </div>
                    <span className="text-xs font-bold text-slate-800">
                      {lang === 'ar' ? `صفحة ${idx + 1}` : `Page ${idx + 1}`}
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="flex items-center justify-between pt-3 border-t border-slate-200 shrink-0">
              <button
                type="button"
                onClick={() => {
                  handleAddPage();
                  setShowThumbnailsDrawer(false);
                }}
                className="px-3 py-1.5 rounded-xl bg-white border border-slate-300 text-[#173D6A] text-xs font-semibold hover:bg-slate-50 inline-flex items-center gap-1.5"
              >
                <Plus className="w-4 h-4" />
                <span>{lang === 'ar' ? 'إضافة صفحة جديدة' : 'Add New Page'}</span>
              </button>

              <button
                type="button"
                onClick={() => setShowThumbnailsDrawer(false)}
                className="px-4 py-2 rounded-xl bg-[#173D6A] text-white text-xs font-semibold hover:bg-[#112d4e]"
              >
                {lang === 'ar' ? 'إغلاق' : 'Close'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

