import crypto from 'node:crypto';
import type { Request, Response, NextFunction } from 'express';
import { db } from './db.ts';
import { hasAdminPermission } from '../src/lib/domain.ts';

export interface AuthenticatedUser {
  id: number;
  email: string;
  phone: string;
  role: 'student' | 'teacher' | 'parent' | 'admin';
  subRole: string | null;
  permissions: string[];
  fullName: string;
  avatarUrl: string;
  status: string;
  preferredLang: 'en' | 'ar';
  messagingRestricted: boolean;
}

export interface AuthedRequest extends Request {
  user?: AuthenticatedUser;
  sessionToken?: string;
}

export function createSession(userId: number, ip?: string, userAgent?: string): string {
  const rawToken = crypto.randomBytes(32).toString('hex');
  const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');
  const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
  db.prepare(
    'INSERT INTO sessions (token_hash, user_id, expires_at, ip, user_agent) VALUES (?, ?, ?, ?, ?)'
  ).run(tokenHash, userId, expiresAt, ip ?? '', userAgent ?? '');
  return rawToken;
}

export function setSessionCookie(res: Response, token: string): void {
  res.setHeader(
    'Set-Cookie',
    `nexora_session=${token}; Path=/; HttpOnly; Secure; SameSite=None; Partitioned; Max-Age=${7 * 24 * 60 * 60}`
  );
}

export function clearSessionCookie(res: Response): void {
  res.setHeader(
    'Set-Cookie',
    'nexora_session=; Path=/; HttpOnly; Secure; SameSite=None; Partitioned; Max-Age=0'
  );
}

function parseCookies(cookieHeader?: string): Record<string, string> {
  const out: Record<string, string> = {};
  if (!cookieHeader) return out;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx > 0) {
      const k = part.slice(0, idx).trim();
      const v = part.slice(idx + 1).trim();
      out[k] = decodeURIComponent(v);
    }
  }
  return out;
}

export function extractToken(req: Request): string | null {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    return authHeader.slice(7).trim();
  }
  const cookies = parseCookies(req.headers.cookie);
  return cookies.nexora_session ?? null;
}

export function getUserFromToken(rawToken: string | null): AuthenticatedUser | null {
  if (!rawToken) return null;
  const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');
  const row = db
    .prepare(`
      SELECT u.id, u.email, u.phone, u.role, u.sub_role, u.full_name, u.avatar_url, u.status, u.preferred_lang, u.messaging_restricted, s.expires_at
      FROM sessions s
      JOIN users u ON u.id = s.user_id
      WHERE s.token_hash = ?
    `)
    .get(tokenHash) as
    | {
        id: number;
        email: string;
        phone: string;
        role: 'student' | 'teacher' | 'parent' | 'admin';
        sub_role: string | null;
        full_name: string;
        avatar_url: string;
        status: string;
        preferred_lang: 'en' | 'ar';
        messaging_restricted: number;
        expires_at: string;
      }
    | undefined;

  if (!row) return null;
  if (new Date(row.expires_at).getTime() < Date.now()) {
    db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash);
    return null;
  }

  let permissions: string[] = [];
  if (row.role === 'admin') {
    if (!row.sub_role || row.sub_role === 'Super Admin') {
      permissions = ['*'];
    } else {
      const roleRow = db
        .prepare('SELECT permissions_json FROM admin_roles WHERE name = ?')
        .get(row.sub_role) as { permissions_json: string } | undefined;
      if (roleRow) {
        try {
          permissions = JSON.parse(roleRow.permissions_json) as string[];
        } catch {
          permissions = [];
        }
      }
    }
  }

  return {
    id: row.id,
    email: row.email,
    phone: row.phone,
    role: row.role,
    subRole: row.sub_role,
    permissions,
    fullName: row.full_name,
    avatarUrl: row.avatar_url,
    status: row.status,
    preferredLang: row.preferred_lang,
    messagingRestricted: Boolean(row.messaging_restricted),
  };
}

export function requireAuth(req: AuthedRequest, res: Response, next: NextFunction): void {
  const token = extractToken(req);
  const user = getUserFromToken(token);
  if (!user) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  if (user.status === 'suspended') {
    res.status(403).json({ error: 'Account is suspended. Contact NEXORA Support.' });
    return;
  }
  // CSRF check for cookie-authenticated mutations
  if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method) && !req.headers.authorization) {
    const requestedWith = req.headers['x-requested-with'];
    const origin = req.headers.origin;
    const host = req.headers['x-forwarded-host'] || req.headers.host;
    const originOk = origin && host && origin.includes(String(host));
    if (requestedWith !== 'NEXORA-SPA' && !originOk) {
      res.status(403).json({ error: 'CSRF validation failed.' });
      return;
    }
  }
  req.user = user;
  req.sessionToken = token ?? undefined;
  next();
}

export function requireRole(...roles: Array<'student' | 'teacher' | 'parent' | 'admin'>) {
  return (req: AuthedRequest, res: Response, next: NextFunction): void => {
    if (!req.user) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    if (!roles.includes(req.user.role)) {
      res.status(403).json({ error: 'You do not have access to this workspace.' });
      return;
    }
    next();
  };
}

export function requireAdminPermission(permission: string) {
  return (req: AuthedRequest, res: Response, next: NextFunction): void => {
    if (!req.user || req.user.role !== 'admin') {
      res.status(403).json({ error: 'Administrative authorization required.' });
      return;
    }
    if (!hasAdminPermission(req.user.permissions, permission)) {
      res.status(403).json({ error: `Missing administrative permission: ${permission}` });
      return;
    }
    next();
  };
}
