import { WebSocketServer, WebSocket } from 'ws';
import type { Server } from 'node:http';
import { db } from './db.ts';
import { getUserFromToken } from './auth.ts';
import { inspectAndEnforceCommunication, pickLocalizedSecurityError, setSecurityViolationBroadcaster } from './securityMonitor.ts';

interface RoomClient {
  ws: WebSocket;
  userId: number;
  fullName: string;
  role: string;
  micOn: boolean;
  camOn: boolean;
  screenOn: boolean;
  handRaised: boolean;
}

const rooms = new Map<string, Set<RoomClient>>();
const roomPermissions = new Map<string, { studentCanDraw: boolean; pageCount: number }>();
const supportVisitorSockets = new Map<number, Set<WebSocket>>();
const supportAdminSockets = new Set<WebSocket>();

interface ChatClient {
  ws: WebSocket;
  userId: number;
  fullName: string;
  role: string;
}

const chatClients = new Set<ChatClient>();
const userChatSockets = new Map<number, Set<WebSocket>>();

export function broadcastChatMessage(payload: Record<string, unknown>, targetUserId?: number | null): void {
  const serialized = JSON.stringify(payload);
  if (targetUserId) {
    const senderId = Number(payload.sender_id || (payload.message as Record<string, unknown>)?.sender_id || 0);
    const targetSockets = userChatSockets.get(targetUserId);
    if (targetSockets) {
      for (const sock of targetSockets) {
        if (sock.readyState === WebSocket.OPEN) sock.send(serialized);
      }
    }
    if (senderId && senderId !== targetUserId) {
      const senderSockets = userChatSockets.get(senderId);
      if (senderSockets) {
        for (const sock of senderSockets) {
          if (sock.readyState === WebSocket.OPEN) sock.send(serialized);
        }
      }
    }
  } else {
    for (const c of chatClients) {
      if (c.ws.readyState === WebSocket.OPEN) {
        c.ws.send(serialized);
      }
    }
  }
}

export function broadcastChatDeleted(messageId: number): void {
  const serialized = JSON.stringify({ type: 'chat:deleted', messageId });
  for (const c of chatClients) {
    if (c.ws.readyState === WebSocket.OPEN) {
      c.ws.send(serialized);
    }
  }
}

export function isUserOnlineInChat(userId: number): boolean {
  const s = userChatSockets.get(userId);
  return Boolean(s && s.size > 0);
}

export function broadcastSupportSessionEvent(sessionId: number, payload: Record<string, unknown>): void {
  const serialized = JSON.stringify(payload);
  const visitors = supportVisitorSockets.get(sessionId);
  if (visitors) {
    for (const sock of visitors) {
      if (sock.readyState === WebSocket.OPEN) {
        sock.send(serialized);
      }
    }
  }
  for (const adminSock of supportAdminSockets) {
    if (adminSock.readyState === WebSocket.OPEN) {
      adminSock.send(serialized);
    }
  }
}

export function broadcastSupportAdminAlert(payload: Record<string, unknown>): void {
  const serialized = JSON.stringify(payload);
  for (const adminSock of supportAdminSockets) {
    if (adminSock.readyState === WebSocket.OPEN) {
      adminSock.send(serialized);
    }
  }
}

function ensureRoomState(roomId: string) {
  let row = db.prepare('SELECT * FROM classroom_state WHERE room_id = ?').get(roomId) as
    | {
        room_id: string;
        lesson_id: number | null;
        active_page: number;
        strokes_json: string;
        chat_json: string;
        files_json: string;
        started_at: string | null;
        ended_at: string | null;
        summary: string;
        scheduled_duration_min?: number;
        final_duration_sec?: number;
      }
    | undefined;

  if (!row) {
    const lesson = db.prepare('SELECT id, duration_min FROM lessons WHERE room_id = ?').get(roomId) as
      | { id: number; duration_min: number }
      | undefined;
    const durMin = lesson?.duration_min ?? 60;
    db.prepare(
      'INSERT INTO classroom_state (room_id, lesson_id, active_page, strokes_json, chat_json, files_json, scheduled_duration_min, final_duration_sec) VALUES (?, ?, 0, ?, ?, ?, ?, 0)'
    ).run(roomId, lesson?.id ?? null, '[]', '[]', '[]', durMin);
    row = db.prepare('SELECT * FROM classroom_state WHERE room_id = ?').get(roomId) as typeof row;
  }
  return row!;
}

export function broadcastClassroomEvent(roomId: string, payload: Record<string, unknown>): void {
  broadcastRoom(roomId, payload);
}

function broadcastRoom(roomId: string, payload: Record<string, unknown>, excludeWs?: WebSocket): void {
  const clients = rooms.get(roomId);
  if (!clients) return;
  const serialized = JSON.stringify(payload);
  for (const c of clients) {
    if (c.ws !== excludeWs && c.ws.readyState === WebSocket.OPEN) {
      c.ws.send(serialized);
    }
  }
}

function getParticipantList(roomId: string) {
  const clients = rooms.get(roomId);
  if (!clients) return [];
  return Array.from(clients).map((c) => ({
    userId: c.userId,
    fullName: c.fullName,
    role: c.role,
    micOn: c.micOn,
    camOn: c.camOn,
    screenOn: c.screenOn,
    handRaised: c.handRaised,
  }));
}

export function attachClassroomWebSocket(httpServer: Server): void {
  const wss = new WebSocketServer({ noServer: true });
  const supportWss = new WebSocketServer({ noServer: true });
  const chatWss = new WebSocketServer({ noServer: true });

  setSecurityViolationBroadcaster((violation) => {
    broadcastSupportAdminAlert({
      type: 'security:violation_alert',
      violation,
    });
  });

  httpServer.on('upgrade', (req, socket, head) => {
    const url = new URL(req.url ?? '/', 'http://localhost');
    if (url.pathname === '/ws/classroom') {
      wss.handleUpgrade(req, socket, head, (ws) => {
        wss.emit('connection', ws, req);
      });
    } else if (url.pathname === '/ws/support') {
      supportWss.handleUpgrade(req, socket, head, (ws) => {
        supportWss.emit('connection', ws, req);
      });
    } else if (url.pathname === '/ws/chat') {
      chatWss.handleUpgrade(req, socket, head, (ws) => {
        chatWss.emit('connection', ws, req);
      });
    }
    // Leave other upgrade paths (e.g. Vite HMR if ever used) unhandled here
  });

  supportWss.on('connection', (ws, req) => {
    const url = new URL(req.url ?? '/', 'http://localhost');
    const mode = url.searchParams.get('mode') || 'visitor';
    const token = url.searchParams.get('token') || '';
    const sessionKey = url.searchParams.get('sessionKey') || '';
    const cookieHeader = req.headers.cookie;

    let user = getUserFromToken(token);
    if (!user && cookieHeader) {
      const match = cookieHeader.match(/nexora_session=([^;]+)/);
      if (match?.[1]) {
        user = getUserFromToken(decodeURIComponent(match[1]));
      }
    }

    if (mode === 'admin') {
      if (!user || user.role !== 'admin') {
        ws.close(4003, 'Admin authentication required for support desk');
        return;
      }
      supportAdminSockets.add(ws);
      const waitingCount = (
        db.prepare("SELECT COUNT(*) as c FROM support_chat_sessions WHERE status = 'waiting_human'").get() as { c: number }
      ).c;
      ws.send(JSON.stringify({ type: 'support:admin_init', waitingCount }));

      ws.on('close', () => {
        supportAdminSockets.delete(ws);
      });
      return;
    }

    if (!sessionKey) {
      ws.close(4001, 'Support session key required');
      return;
    }

    const sessionRow = db
      .prepare('SELECT id, user_id FROM support_chat_sessions WHERE session_key = ?')
      .get(sessionKey) as { id: number; user_id: number | null } | undefined;

    if (!sessionRow) {
      ws.close(4004, 'Support chat session not found');
      return;
    }
    if (sessionRow.user_id && (!user || (user.id !== sessionRow.user_id && user.role !== 'admin'))) {
      ws.close(4003, 'Unauthorized support session access');
      return;
    }

    const sid = sessionRow.id;
    if (!supportVisitorSockets.has(sid)) {
      supportVisitorSockets.set(sid, new Set());
    }
    supportVisitorSockets.get(sid)!.add(ws);

    ws.on('close', () => {
      const set = supportVisitorSockets.get(sid);
      if (set) {
        set.delete(ws);
        if (set.size === 0) {
          supportVisitorSockets.delete(sid);
        }
      }
    });
  });

  chatWss.on('connection', (ws, req) => {
    const url = new URL(req.url ?? '/', 'http://localhost');
    const token = url.searchParams.get('token') || '';
    const cookieHeader = req.headers.cookie;

    let user = getUserFromToken(token);
    if (!user && cookieHeader) {
      const match = cookieHeader.match(/nexora_session=([^;]+)/);
      if (match?.[1]) {
        user = getUserFromToken(decodeURIComponent(match[1]));
      }
    }

    if (!user) {
      ws.close(4001, 'Authentication required for chat');
      return;
    }

    const client: ChatClient = {
      ws,
      userId: user.id,
      fullName: user.fullName,
      role: user.role,
    };
    chatClients.add(client);
    if (!userChatSockets.has(user.id)) {
      userChatSockets.set(user.id, new Set());
    }
    userChatSockets.get(user.id)!.add(ws);

    ws.send(JSON.stringify({ type: 'chat:ready', userId: user.id }));

    ws.on('message', (raw) => {
      try {
        const msg = JSON.parse(String(raw)) as Record<string, unknown>;
        const targetUserId = Number(msg.targetUserId || 0);

        if (msg.type === 'call:invite' && targetUserId) {
          const payload = JSON.stringify({
            type: 'call:incoming',
            callerId: client.userId,
            callerName: client.fullName,
            callerRole: client.role,
          });
          const targets = userChatSockets.get(targetUserId);
          if (targets) {
            for (const s of targets) {
              if (s.readyState === WebSocket.OPEN) s.send(payload);
            }
          }
        } else if (msg.type === 'call:accept' && targetUserId) {
          const payload = JSON.stringify({
            type: 'call:accepted',
            fromUserId: client.userId,
            fromName: client.fullName,
          });
          const targets = userChatSockets.get(targetUserId);
          if (targets) {
            for (const s of targets) {
              if (s.readyState === WebSocket.OPEN) s.send(payload);
            }
          }
        } else if (msg.type === 'call:reject' && targetUserId) {
          const payload = JSON.stringify({
            type: 'call:rejected',
            fromUserId: client.userId,
          });
          const targets = userChatSockets.get(targetUserId);
          if (targets) {
            for (const s of targets) {
              if (s.readyState === WebSocket.OPEN) s.send(payload);
            }
          }
        } else if (msg.type === 'call:end' && targetUserId) {
          const payload = JSON.stringify({
            type: 'call:ended',
            fromUserId: client.userId,
          });
          const targets = userChatSockets.get(targetUserId);
          if (targets) {
            for (const s of targets) {
              if (s.readyState === WebSocket.OPEN) s.send(payload);
            }
          }
        } else if (msg.type === 'call:sdp' && targetUserId) {
          const payload = JSON.stringify({
            type: 'call:sdp',
            fromUserId: client.userId,
            sdp: msg.sdp,
          });
          const targets = userChatSockets.get(targetUserId);
          if (targets) {
            for (const s of targets) {
              if (s.readyState === WebSocket.OPEN) s.send(payload);
            }
          }
        } else if (msg.type === 'call:ice' && targetUserId) {
          const payload = JSON.stringify({
            type: 'call:ice',
            fromUserId: client.userId,
            candidate: msg.candidate,
          });
          const targets = userChatSockets.get(targetUserId);
          if (targets) {
            for (const s of targets) {
              if (s.readyState === WebSocket.OPEN) s.send(payload);
            }
          }
        }
      } catch {
        // ignore malformed frame
      }
    });

    ws.on('close', () => {
      chatClients.delete(client);
      const set = userChatSockets.get(user.id);
      if (set) {
        set.delete(ws);
        if (set.size === 0) {
          userChatSockets.delete(user.id);
        }
      }
    });
  });

  wss.on('connection', (ws, req) => {
    const url = new URL(req.url ?? '/', 'http://localhost');
    const roomId = url.searchParams.get('roomId') || '';
    const token = url.searchParams.get('token') || '';
    const cookieHeader = req.headers.cookie;

    let user = getUserFromToken(token);
    if (!user && cookieHeader) {
      const match = cookieHeader.match(/nexora_session=([^;]+)/);
      if (match?.[1]) {
        user = getUserFromToken(decodeURIComponent(match[1]));
      }
    }

    if (!user || !roomId) {
      ws.close(4001, 'Unauthorized classroom socket');
      return;
    }

    const userPreferredLang = user.preferredLang;

    // Verify user is authorized for this lesson/room
    const lesson = db.prepare('SELECT * FROM lessons WHERE room_id = ?').get(roomId) as
      | { id: number; teacher_id: number; status: string; title: string; duration_min?: number }
      | undefined;

    if (user.role === 'student') {
      const booked = lesson
        ? db
            .prepare(
              "SELECT id FROM bookings WHERE lesson_id = ? AND student_id = ? AND payment_status = 'paid' AND booking_status IN ('confirmed','rescheduled','completed')"
            )
            .get(lesson.id, user.id)
        : null;
      if (!booked) {
        ws.close(4003, 'Paid confirmed booking required to access this classroom');
        return;
      }
    } else if (user.role === 'teacher' && lesson && lesson.teacher_id !== user.id) {
      ws.close(4003, 'Only assigned teacher may host this classroom');
      return;
    }

    const client: RoomClient = {
      ws,
      userId: user.id,
      fullName: user.fullName,
      role: user.role,
      micOn: false,
      camOn: false,
      screenOn: false,
      handRaised: false,
    };

    if (!rooms.has(roomId)) {
      rooms.set(roomId, new Set());
    }
    rooms.get(roomId)!.add(client);

    const state = ensureRoomState(roomId);
    const scheduledDur = state.scheduled_duration_min || lesson?.duration_min || 60;
    const sessionStatus = state.ended_at ? 'ended' : state.started_at ? 'started' : 'not_started';
    const roomPerm = roomPermissions.get(roomId) || { studentCanDraw: true, pageCount: 3 };
    if (!roomPermissions.has(roomId)) roomPermissions.set(roomId, roomPerm);

    ws.send(
      JSON.stringify({
        type: 'init',
        activePage: state.active_page,
        pageCount: roomPerm.pageCount,
        studentCanDraw: roomPerm.studentCanDraw,
        strokes: JSON.parse(state.strokes_json),
        chat: JSON.parse(state.chat_json),
        files: JSON.parse(state.files_json),
        startedAt: state.started_at,
        endedAt: state.ended_at,
        scheduledDurationMin: scheduledDur,
        finalDurationSec: state.final_duration_sec || 0,
        sessionStatus,
        summary: state.summary,
        participants: getParticipantList(roomId),
      })
    );

    broadcastRoom(roomId, {
      type: 'participants',
      participants: getParticipantList(roomId),
    });

    ws.on('message', (raw) => {
      try {
        const msg = JSON.parse(String(raw)) as Record<string, unknown>;
        const current = ensureRoomState(roomId);

        const roomPerm = roomPermissions.get(roomId) || { studentCanDraw: true, pageCount: 3 };

        if (msg.type === 'permission:draw:toggle' && (client.role === 'teacher' || client.role === 'admin')) {
          roomPerm.studentCanDraw = Boolean(msg.allowed);
          roomPermissions.set(roomId, roomPerm);
          broadcastRoom(roomId, { type: 'permission:draw', allowed: roomPerm.studentCanDraw });
        } else if (msg.type === 'page:add') {
          roomPerm.pageCount = Math.max(1, (roomPerm.pageCount || 3) + 1);
          roomPermissions.set(roomId, roomPerm);
          broadcastRoom(roomId, { type: 'page:added', pageCount: roomPerm.pageCount, newPage: roomPerm.pageCount - 1 });
        } else if (msg.type === 'page:delete' && (client.role === 'teacher' || client.role === 'admin')) {
          if (roomPerm.pageCount > 1) {
            const pageToDelete = Number(msg.page ?? current.active_page);
            let strokes = JSON.parse(current.strokes_json) as Array<Record<string, unknown>>;
            strokes = strokes
              .filter((s) => Number(s.page ?? 0) !== pageToDelete)
              .map((s) => {
                const p = Number(s.page ?? 0);
                return p > pageToDelete ? { ...s, page: p - 1 } : s;
              });
            roomPerm.pageCount = Math.max(1, roomPerm.pageCount - 1);
            const nextActive = Math.min(
              roomPerm.pageCount - 1,
              Math.max(0, current.active_page >= pageToDelete ? current.active_page - 1 : current.active_page)
            );
            db.prepare("UPDATE classroom_state SET strokes_json = ?, active_page = ?, updated_at = datetime('now') WHERE room_id = ?").run(
              JSON.stringify(strokes),
              nextActive,
              roomId
            );
            roomPermissions.set(roomId, roomPerm);
            broadcastRoom(roomId, {
              type: 'page:deleted',
              pageCount: roomPerm.pageCount,
              activePage: nextActive,
              strokes,
            });
          }
        } else if (msg.type === 'laser:pointer') {
          broadcastRoom(
            roomId,
            {
              type: 'laser:pointer',
              x: Number(msg.x ?? 0),
              y: Number(msg.y ?? 0),
              active: Boolean(msg.active),
              userId: client.userId,
              userName: client.fullName,
              role: client.role,
            },
            ws
          );
        } else if (msg.type === 'strokes:replace') {
          if (client.role === 'student' && !roomPerm.studentCanDraw) {
            ws.send(JSON.stringify({ type: 'permission:denied', reason: 'الكتابة معطلة حالياً من قِبل المعلم' }));
            return;
          }
          if (Array.isArray(msg.strokes)) {
            db.prepare("UPDATE classroom_state SET strokes_json = ?, updated_at = datetime('now') WHERE room_id = ?").run(
              JSON.stringify(msg.strokes),
              roomId
            );
            broadcastRoom(roomId, { type: 'strokes:replace', strokes: msg.strokes }, ws);
          }
        } else if (msg.type === 'stroke:add' && msg.stroke) {
          if (client.role === 'student' && !roomPerm.studentCanDraw) {
            ws.send(JSON.stringify({ type: 'permission:denied', reason: 'الكتابة معطلة حالياً من قِبل المعلم' }));
            return;
          }
          const strokes = JSON.parse(current.strokes_json) as Array<Record<string, unknown>>;
          const stroke = msg.stroke as Record<string, unknown>;
          if ((stroke.tool === 'text' || stroke.tool === 'math') && typeof stroke.text === 'string') {
            const check = inspectAndEnforceCommunication({
              userId: client.userId,
              userName: client.fullName,
              userRole: client.role,
              surface: 'classroom_whiteboard',
              texts: [stroke.text],
            });
            if (!check.allowed) {
              ws.send(
                JSON.stringify({
                  type: 'security:blocked',
                  surface: 'classroom_whiteboard',
                  errorEn: check.errorEn,
                  errorAr: check.errorAr,
                  categories: check.categories || [],
                  autoRestricted: Boolean(check.autoRestricted || check.restricted),
                  localizedError: pickLocalizedSecurityError(check, userPreferredLang, userPreferredLang),
                })
              );
              ws.send(JSON.stringify({ type: 'strokes:replace', strokes }));
              return;
            }
          }
          if (!strokes.some((s) => s.id === stroke.id)) {
            strokes.push(stroke);
            db.prepare("UPDATE classroom_state SET strokes_json = ?, updated_at = datetime('now') WHERE room_id = ?").run(
              JSON.stringify(strokes),
              roomId
            );
            broadcastRoom(roomId, { type: 'stroke:add', stroke }, ws);
          }
        } else if (msg.type === 'stroke:undo') {
          if (client.role === 'student' && !roomPerm.studentCanDraw) return;
          const strokes = JSON.parse(current.strokes_json) as Array<Record<string, unknown>>;
          const page = Number(msg.page ?? current.active_page);
          const idx = [...strokes].reverse().findIndex((s) => Number(s.page ?? 0) === page);
          if (idx !== -1) {
            strokes.splice(strokes.length - 1 - idx, 1);
            db.prepare("UPDATE classroom_state SET strokes_json = ?, updated_at = datetime('now') WHERE room_id = ?").run(
              JSON.stringify(strokes),
              roomId
            );
            broadcastRoom(roomId, { type: 'strokes:replace', strokes });
          }
        } else if (msg.type === 'board:clear') {
          if (client.role === 'student' && !roomPerm.studentCanDraw) return;
          const page = Number(msg.page ?? current.active_page);
          const strokes = (JSON.parse(current.strokes_json) as Array<Record<string, unknown>>).filter(
            (s) => Number(s.page ?? 0) !== page
          );
          db.prepare("UPDATE classroom_state SET strokes_json = ?, updated_at = datetime('now') WHERE room_id = ?").run(
            JSON.stringify(strokes),
            roomId
          );
          broadcastRoom(roomId, { type: 'strokes:replace', strokes });
        } else if (msg.type === 'page:change') {
          const page = Math.max(0, Number(msg.page ?? 0));
          db.prepare("UPDATE classroom_state SET active_page = ?, updated_at = datetime('now') WHERE room_id = ?").run(
            page,
            roomId
          );
          broadcastRoom(roomId, { type: 'page:change', page }, ws);
        } else if (msg.type === 'chat:send' && typeof msg.text === 'string') {
          const trimmed = msg.text.slice(0, 1000).trim();
          if (!trimmed) return;
          const check = inspectAndEnforceCommunication({
            userId: client.userId,
            userName: client.fullName,
            userRole: client.role,
            surface: 'classroom_chat',
            texts: [trimmed],
          });
          if (!check.allowed) {
            ws.send(
              JSON.stringify({
                type: 'security:blocked',
                surface: 'classroom_chat',
                errorEn: check.errorEn,
                errorAr: check.errorAr,
                categories: check.categories || [],
                autoRestricted: Boolean(check.autoRestricted || check.restricted),
                localizedError: pickLocalizedSecurityError(check, userPreferredLang, userPreferredLang),
              })
            );
            return;
          }
          const chat = JSON.parse(current.chat_json) as Array<Record<string, unknown>>;
          const entry = {
            id: `${Date.now()}-${client.userId}`,
            userId: client.userId,
            senderName: client.fullName,
            role: client.role,
            text: trimmed,
            createdAt: new Date().toISOString(),
          };
          chat.push(entry);
          db.prepare("UPDATE classroom_state SET chat_json = ?, updated_at = datetime('now') WHERE room_id = ?").run(
            JSON.stringify(chat),
            roomId
          );
          broadcastRoom(roomId, { type: 'chat:new', entry });
        } else if (msg.type === 'file:share' && typeof msg.name === 'string') {
          const rawUrl = typeof msg.url === 'string' ? msg.url : '';
          const check = inspectAndEnforceCommunication({
            userId: client.userId,
            userName: client.fullName,
            userRole: client.role,
            surface: 'classroom_file',
            texts: [msg.name, rawUrl === '#' ? '' : rawUrl],
          });
          if (!check.allowed) {
            ws.send(
              JSON.stringify({
                type: 'security:blocked',
                surface: 'classroom_file',
                errorEn: check.errorEn,
                errorAr: check.errorAr,
                categories: check.categories || [],
                autoRestricted: Boolean(check.autoRestricted || check.restricted),
                localizedError: pickLocalizedSecurityError(check, userPreferredLang, userPreferredLang),
              })
            );
            return;
          }
          const files = JSON.parse(current.files_json) as Array<Record<string, unknown>>;
          const fileEntry = {
            id: `${Date.now()}`,
            name: msg.name,
            senderName: client.fullName,
            url: rawUrl || '#',
            createdAt: new Date().toISOString(),
          };
          files.push(fileEntry);
          db.prepare("UPDATE classroom_state SET files_json = ?, updated_at = datetime('now') WHERE room_id = ?").run(
            JSON.stringify(files),
            roomId
          );
          broadcastRoom(roomId, { type: 'file:new', file: fileEntry });
        } else if (msg.type === 'media:toggle') {
          if (typeof msg.micOn === 'boolean') client.micOn = msg.micOn;
          if (typeof msg.camOn === 'boolean') client.camOn = msg.camOn;
          if (typeof msg.screenOn === 'boolean') client.screenOn = msg.screenOn;
          if (typeof msg.handRaised === 'boolean') client.handRaised = msg.handRaised;
          broadcastRoom(roomId, { type: 'participants', participants: getParticipantList(roomId) });
        } else if (msg.type === 'rtc:offer' || msg.type === 'rtc:answer' || msg.type === 'rtc:ice') {
          const targetId = Number(msg.targetUserId || 0);
          const relayPayload = {
            ...msg,
            fromUserId: client.userId,
            fromName: client.fullName,
          };
          const clients = rooms.get(roomId);
          if (clients) {
            const serialized = JSON.stringify(relayPayload);
            for (const c of clients) {
              if (c.ws !== ws && c.ws.readyState === WebSocket.OPEN && (!targetId || c.userId === targetId)) {
                c.ws.send(serialized);
              }
            }
          }
        } else if (msg.type === 'rtc:relay-video' && typeof msg.dataUrl === 'string') {
          if (msg.dataUrl.length <= 150_000 && msg.dataUrl.startsWith('data:image/')) {
            broadcastRoom(
              roomId,
              {
                type: 'rtc:relay-video',
                fromUserId: client.userId,
                dataUrl: msg.dataUrl,
              },
              ws
            );
          }
        } else if (msg.type === 'rtc:relay-audio' && typeof msg.pcm === 'string') {
          if (msg.pcm.length <= 64_000) {
            broadcastRoom(
              roomId,
              {
                type: 'rtc:relay-audio',
                fromUserId: client.userId,
                pcm: msg.pcm,
                sampleRate: Math.min(48000, Math.max(8000, Number(msg.sampleRate || 16000))),
              },
              ws
            );
          }
        } else if (msg.type === 'lesson:start' && (client.role === 'teacher' || client.role === 'admin')) {
          let startedAt = current.started_at;
          const scheduledDur = current.scheduled_duration_min || lesson?.duration_min || 60;
          if (!startedAt) {
            startedAt = new Date().toISOString();
            db.prepare("UPDATE classroom_state SET started_at = ?, updated_at = datetime('now') WHERE room_id = ?").run(
              startedAt,
              roomId
            );
            if (lesson) {
              db.prepare("UPDATE lessons SET status = 'live', started_at = ? WHERE id = ?").run(startedAt, lesson.id);
            }
          }
          broadcastRoom(roomId, {
            type: 'lesson:started',
            startedAt,
            scheduledDurationMin: scheduledDur,
            sessionStatus: 'started',
          });
        } else if (msg.type === 'lesson:end' && (client.role === 'teacher' || client.role === 'admin')) {
          if (current.started_at && !current.ended_at) {
            const endedAt = new Date().toISOString();
            const startMs = new Date(current.started_at).getTime();
            const finalDurationSec = Math.max(0, Math.round((new Date(endedAt).getTime() - startMs) / 1000));
            const summary = typeof msg.summary === 'string' ? msg.summary : '';
            db.prepare(
              "UPDATE classroom_state SET ended_at = ?, final_duration_sec = ?, summary = ?, updated_at = datetime('now') WHERE room_id = ?"
            ).run(endedAt, finalDurationSec, summary, roomId);
            if (lesson) {
              db.prepare(
                "UPDATE lessons SET status = 'completed', ended_at = ?, final_duration_sec = ?, summary = ? WHERE id = ?"
              ).run(endedAt, finalDurationSec, summary, lesson.id);
              db.prepare(
                "UPDATE bookings SET booking_status = 'completed' WHERE lesson_id = ? AND booking_status = 'confirmed' AND payment_status = 'paid'"
              ).run(lesson.id);
              // Move pending earnings for this completed lesson into available bucket
              db.prepare(`
                UPDATE teacher_earnings_ledger
                SET balance_bucket = 'available', eligibility_status = 'eligible', eligible_at = datetime('now')
                WHERE booking_id IN (SELECT id FROM bookings WHERE lesson_id = ?) AND balance_bucket = 'pending'
              `).run(lesson.id);
            }
            broadcastRoom(roomId, {
              type: 'lesson:ended',
              endedAt,
              finalDurationSec,
              summary,
              sessionStatus: 'ended',
            });
          }
        }
      } catch {
        // Ignore malformed messages
      }
    });

    ws.on('close', () => {
      const set = rooms.get(roomId);
      if (set) {
        set.delete(client);
        const stillConnected = Array.from(set).some((other) => other.userId === client.userId);
        if (set.size === 0) {
          rooms.delete(roomId);
        } else {
          if (!stillConnected) {
            broadcastRoom(roomId, { type: 'rtc:peer-left', userId: client.userId });
          }
          broadcastRoom(roomId, { type: 'participants', participants: getParticipantList(roomId) });
        }
      }
    });
  });
}
