import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import dotenv from 'dotenv';
import express, { NextFunction, Request, Response } from 'express';
import multer from 'multer';
import { WebSocket, WebSocketServer } from 'ws';
import { z } from 'zod';

dotenv.config();

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

// Load Firebase client config (public identifiers only, never private keys)
const firebaseConfigPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
const firebaseConfig: { projectId?: string; apiKey?: string } = fs.existsSync(firebaseConfigPath)
  ? JSON.parse(fs.readFileSync(firebaseConfigPath, 'utf8'))
  : {};

const SUPER_ADMIN_PHONE = normalizePhone(process.env.SUPER_ADMIN_PHONE || '+249116758993') || '+249116758993';
const SUPER_ADMIN_EMAIL = (process.env.SUPER_ADMIN_EMAIL || 'Mndhrmhmd696@gmail.com').trim();
const ALLOWED_ADMIN_EMAILS = new Set(
  [SUPER_ADMIN_EMAIL, 'mkudjv1234@gmail.com'].map((e) => e.toLowerCase()),
);

// Signing secret (process.env or strong ephemeral fallback)
const SESSION_SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');
const ENV_ADMIN_PASSCODE = (process.env.ADMIN_PASSCODE || '').trim();
const SMS_CONFIGURED = Boolean(
  process.env.TWILIO_ACCOUNT_SID && process.env.TWILIO_AUTH_TOKEN && process.env.TWILIO_PHONE_NUMBER,
);
const WHATSAPP_CONFIGURED = Boolean(
  process.env.WHATSAPP_CLOUD_TOKEN && process.env.WHATSAPP_PHONE_NUMBER_ID,
);

const DATA_DIR = path.resolve(process.cwd(), 'data');
const STORE_PATH = path.join(DATA_DIR, 'alshukri-store.json');
const UPLOADS_DIR = path.resolve(process.cwd(), 'uploads');
fs.mkdirSync(DATA_DIR, { recursive: true });
fs.mkdirSync(UPLOADS_DIR, { recursive: true });

// ---- Data Types ----
interface StoredUser {
  id: string;
  name: string;
  phone: string;
  bio: string;
  avatarUrl: string;
  role: 'user' | 'super_admin';
  status: 'active' | 'banned';
  lastSeenAt: string;
  pinHash?: string;
  pinAttempts?: number;
  pinLockedUntilMs?: number;
  privacy: {
    showPhone: boolean;
    showLastSeen: boolean;
    showReadReceipts: boolean;
    statusPrivacy: 'all' | 'contacts' | 'only_me';
  };
  createdAt: string;
}

interface StoredRequest {
  id: string;
  name: string;
  phone: string;
  status: 'pending' | 'approved' | 'rejected' | 'verified';
  type: 'register' | 'login';
  targetUserId?: string;
  otpHash?: string;
  otpExpiresAtMs?: number;
  otpUsed?: boolean;
  otpAttempts: number;
  otpLockedUntilMs?: number;
  createdAt: string;
  updatedAt: string;
}

interface StoredMember {
  userId: string;
  role: 'owner' | 'admin' | 'member';
  joinedAt: string;
  lastReadAtMs: number;
}

interface StoredConversation {
  id: string;
  type: 'direct' | 'group';
  title: string;
  avatarUrl: string;
  onlyAdminsSend: boolean;
  createdBy: string;
  members: StoredMember[];
  createdAt: string;
  updatedAt: string;
}

interface StoredMessage {
  id: string;
  conversationId: string;
  senderId: string;
  kind: 'text' | 'image' | 'video' | 'file';
  text: string;
  mediaUrl?: string;
  fileName?: string;
  fileSize?: number;
  deleted: boolean;
  deliveredTo: string[];
  readBy: string[];
  createdAt: string;
}

interface StoredStatus {
  id: string;
  authorId: string;
  kind: 'text' | 'image' | 'video';
  text: string;
  mediaUrl?: string;
  bgTone: string;
  privacy: 'all' | 'contacts' | 'only_me';
  views: { userId: string; viewedAt: string }[];
  createdAt: string;
  expiresAtMs: number;
}

interface StoredReport {
  id: string;
  reporterId: string;
  targetType: 'user' | 'group' | 'message' | 'status';
  targetId: string;
  targetLabel: string;
  reason: string;
  status: 'open' | 'reviewed' | 'resolved' | 'dismissed';
  createdAt: string;
}

interface StoreData {
  adminPasscodeHash?: string;
  config: {
    appName: string;
    logoUrl: string;
    allowRegistrations: boolean;
    otpExpiryMinutes: number;
    maxFileSizeMb: number;
    updatedAt: string;
  };
  users: StoredUser[];
  requests: StoredRequest[];
  conversations: StoredConversation[];
  messages: StoredMessage[];
  statuses: StoredStatus[];
  reports: StoredReport[];
}

function nowIso(): string {
  return new Date().toISOString();
}

function genId(prefix: string): string {
  return `${prefix}_${crypto.randomBytes(8).toString('hex')}`;
}

function hashSecret(secret: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(secret, salt, 32).toString('hex');
  return `${salt}:${derived}`;
}

function verifySecret(secret: string, storedHash?: string): boolean {
  if (!storedHash || !storedHash.includes(':')) return false;
  const [salt, expectedHex] = storedHash.split(':');
  if (!salt || !expectedHex) return false;
  const derived = crypto.scryptSync(secret, salt, 32);
  const expected = Buffer.from(expectedHex, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

function safeEqualStrings(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function normalizeArabicDigits(input: string): string {
  const arabic = '٠١٢٣٤٥٦٧٨٩';
  const persian = '۰۱۲۳۴۵۶۷۸۹';
  return input
    .split('')
    .map((ch) => {
      const idxA = arabic.indexOf(ch);
      if (idxA !== -1) return String(idxA);
      const idxP = persian.indexOf(ch);
      if (idxP !== -1) return String(idxP);
      return ch;
    })
    .join('');
}

function normalizePhone(raw: string): string | null {
  const converted = normalizeArabicDigits(String(raw || '')).trim();
  const stripped = converted.replace(/[\s\-()]/g, '');
  let normalized = stripped;
  if (normalized.startsWith('00')) {
    normalized = `+${normalized.slice(2)}`;
  } else if (/^0\d{9}$/.test(normalized)) {
    // Local Sudan mobile format fallback (+249)
    normalized = `+249${normalized.slice(1)}`;
  } else if (!normalized.startsWith('+') && /^\d{8,15}$/.test(normalized)) {
    normalized = `+${normalized}`;
  }
  if (!/^\+[1-9][0-9]{6,15}$/.test(normalized)) return null;
  return normalized;
}

function sanitizeText(input: unknown, maxLen: number): string {
  if (typeof input !== 'string') return '';
  return input.trim().slice(0, maxLen);
}

function isSafeUrl(url: string): boolean {
  if (!url) return true;
  if (url.startsWith('/api/media/') || url.startsWith('/')) return !url.includes('..');
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

// ---- Token Signing (HMAC-SHA256) ----
interface SessionPayload {
  uid: string;
  role: 'user' | 'super_admin';
  exp: number;
}

function signToken(payload: SessionPayload): string {
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(body).digest('base64url');
  return `${body}.${sig}`;
}

function verifyToken(token?: string | null): SessionPayload | null {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [body, sig] = parts;
  const expectedSig = crypto.createHmac('sha256', SESSION_SECRET).update(body).digest('base64url');
  if (!safeEqualStrings(sig, expectedSig)) return null;
  try {
    const payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as SessionPayload;
    if (!payload.uid || !payload.role || Date.now() > payload.exp) return null;
    return payload;
  } catch {
    return null;
  }
}

// ---- Persistent Store ----
function createInitialStore(): StoreData {
  const ts = nowIso();
  return {
    config: {
      appName: 'ALSHUKRI PLUS',
      logoUrl: '',
      allowRegistrations: true,
      otpExpiryMinutes: 15,
      maxFileSizeMb: 20,
      updatedAt: ts,
    },
    users: [
      {
        id: 'admin_super',
        name: 'المدير الرئيسي',
        phone: SUPER_ADMIN_PHONE,
        bio: 'الإدارة الرسمية لمنصة ALSHUKRI PLUS',
        avatarUrl: '',
        role: 'super_admin',
        status: 'active',
        lastSeenAt: ts,
        privacy: {
          showPhone: true,
          showLastSeen: true,
          showReadReceipts: true,
          statusPrivacy: 'all',
        },
        createdAt: ts,
      },
    ],
    requests: [],
    conversations: [],
    messages: [],
    statuses: [],
    reports: [],
  };
}

function loadStore(): StoreData {
  try {
    if (fs.existsSync(STORE_PATH)) {
      const parsed = JSON.parse(fs.readFileSync(STORE_PATH, 'utf8')) as StoreData;
      // Ensure Super Admin record always exists with configured phone
      if (!parsed.users.some((u) => u.id === 'admin_super')) {
        parsed.users.unshift(createInitialStore().users[0]);
      }
      return parsed;
    }
  } catch (err) {
    console.error('Failed to read store, initializing fresh store:', err);
  }
  const fresh = createInitialStore();
  saveStore(fresh);
  return fresh;
}

function saveStore(data: StoreData): void {
  const tmpPath = `${STORE_PATH}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), 'utf8');
  fs.renameSync(tmpPath, STORE_PATH);
}

const store = loadStore();

// Cleanup expired statuses periodically
function purgeExpiredStatuses(): boolean {
  const now = Date.now();
  const before = store.statuses.length;
  store.statuses = store.statuses.filter((s) => s.expiresAtMs > now);
  if (store.statuses.length !== before) {
    saveStore(store);
    return true;
  }
  return false;
}
purgeExpiredStatuses();
setInterval(purgeExpiredStatuses, 15 * 60 * 1000).unref();

// ---- Rate Limiting (in-memory anti-abuse) ----
const rateLimits = new Map<string, { count: number; resetAt: number }>();
function checkRateLimit(key: string, max: number, windowMs: number): boolean {
  const now = Date.now();
  const entry = rateLimits.get(key);
  if (!entry || now > entry.resetAt) {
    rateLimits.set(key, { count: 1, resetAt: now + windowMs });
    return true;
  }
  if (entry.count >= max) return false;
  entry.count += 1;
  return true;
}

function getClientIp(req: Request): string {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string') return forwarded.split(',')[0].trim();
  return req.socket.remoteAddress || 'unknown';
}

// ---- WebSocket Presence & Broadcast ----
const userSockets = new Map<string, Set<WebSocket>>();
const adminSockets = new Set<WebSocket>();

function isUserOnline(userId: string): boolean {
  const set = userSockets.get(userId);
  return Boolean(set && set.size > 0);
}

function sendJson(ws: WebSocket, payload: unknown): void {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

function emitToUser(userId: string, event: string, data: unknown): void {
  const sockets = userSockets.get(userId);
  if (!sockets) return;
  const payload = { event, data };
  sockets.forEach((ws) => sendJson(ws, payload));
}

function emitToUsers(userIds: string[], event: string, data: unknown): void {
  const unique = new Set(userIds);
  unique.forEach((uid) => emitToUser(uid, event, data));
}

function emitToAdmins(event: string, data: unknown): void {
  const payload = { event, data };
  adminSockets.forEach((ws) => sendJson(ws, payload));
}

function broadcastPresence(userId: string, isOnline: boolean): void {
  const user = store.users.find((u) => u.id === userId);
  if (!user) return;
  const visible = user.privacy.showLastSeen;
  userSockets.forEach((sockets, viewerId) => {
    const isAdminViewer = viewerId === 'admin_super';
    if (!visible && viewerId !== userId && !isAdminViewer) return;
    sockets.forEach((ws) =>
      sendJson(ws, {
        event: 'presence:update',
        data: { userId, isOnline, lastSeenAt: user.lastSeenAt },
      }),
    );
  });
}

function disconnectUserSockets(userId: string, reason: string): void {
  const sockets = userSockets.get(userId);
  if (!sockets) return;
  sockets.forEach((ws) => {
    sendJson(ws, { event: 'user:banned', data: { reason } });
    ws.close(4003, 'banned');
  });
  userSockets.delete(userId);
}

// ---- Serialization Helpers ----
function toPublicUser(user: StoredUser, viewerId: string, viewerIsAdmin: boolean) {
  const showPhone = viewerIsAdmin || viewerId === user.id || user.privacy.showPhone;
  const showLastSeen = viewerIsAdmin || viewerId === user.id || user.privacy.showLastSeen;
  return {
    id: user.id,
    name: user.name,
    ...(showPhone ? { phone: user.phone } : {}),
    bio: user.bio,
    avatarUrl: user.avatarUrl,
    role: user.role,
    status: user.status,
    isOnline: showLastSeen ? isUserOnline(user.id) : false,
    lastSeenAt: showLastSeen ? user.lastSeenAt : '',
    ...(viewerId === user.id ? { hasPin: Boolean(user.pinHash) } : {}),
    privacy: user.privacy,
    createdAt: user.createdAt,
  };
}

function toConversationSummary(conv: StoredConversation, viewerId: string, viewerIsAdmin: boolean) {
  const member = conv.members.find((m) => m.userId === viewerId);
  const myRole = member?.role || (viewerIsAdmin ? 'admin' : 'member');
  const membersInfo = conv.members
    .map((m) => {
      const u = store.users.find((item) => item.id === m.userId);
      if (!u) return null;
      const showPhone = viewerIsAdmin || viewerId === u.id || u.privacy.showPhone;
      const showLastSeen = viewerIsAdmin || viewerId === u.id || u.privacy.showLastSeen;
      return {
        userId: u.id,
        name: u.name,
        avatarUrl: u.avatarUrl,
        role: m.role,
        isOnline: showLastSeen ? isUserOnline(u.id) : false,
        ...(showPhone ? { phone: u.phone } : {}),
      };
    })
    .filter(Boolean);

  let title = conv.title;
  let avatarUrl = conv.avatarUrl;
  if (conv.type === 'direct') {
    const other = membersInfo.find((m) => m!.userId !== viewerId) || membersInfo[0];
    title = other?.name || 'محادثة خاصة';
    avatarUrl = other?.avatarUrl || '';
  }

  const convMessages = store.messages.filter((m) => m.conversationId === conv.id);
  const last = convMessages[convMessages.length - 1] || null;
  const lastSender = last ? store.users.find((u) => u.id === last.senderId) : null;
  const otherMemberIds = conv.members.map((m) => m.userId).filter((id) => id !== last?.senderId);

  let lastStatus: 'sent' | 'delivered' | 'read' = 'sent';
  if (last) {
    if (otherMemberIds.length > 0 && otherMemberIds.every((id) => last.readBy.includes(id))) {
      lastStatus = 'read';
    } else if (otherMemberIds.some((id) => last.deliveredTo.includes(id))) {
      lastStatus = 'delivered';
    }
  }

  const unreadCount = member
    ? convMessages.filter(
        (m) => m.senderId !== viewerId && !m.deleted && !m.readBy.includes(viewerId),
      ).length
    : 0;

  return {
    id: conv.id,
    type: conv.type,
    title,
    avatarUrl,
    onlyAdminsSend: conv.onlyAdminsSend,
    createdBy: conv.createdBy,
    myRole,
    members: membersInfo,
    lastMessage: last
      ? {
          text: last.deleted ? 'تم حذف هذه الرسالة' : last.text,
          kind: last.kind,
          senderName: lastSender?.name || 'مستخدم',
          createdAt: last.createdAt,
          deleted: last.deleted,
          status: lastStatus,
          senderId: last.senderId,
        }
      : null,
    unreadCount,
    updatedAt: conv.updatedAt,
  };
}

function toChatMessage(msg: StoredMessage, conv: StoredConversation) {
  const sender = store.users.find((u) => u.id === msg.senderId);
  const otherMemberIds = conv.members.map((m) => m.userId).filter((id) => id !== msg.senderId);
  let status: 'sent' | 'delivered' | 'read' = 'sent';
  if (otherMemberIds.length > 0 && otherMemberIds.every((id) => msg.readBy.includes(id))) {
    status = 'read';
  } else if (otherMemberIds.some((id) => msg.deliveredTo.includes(id))) {
    status = 'delivered';
  }
  return {
    id: msg.id,
    conversationId: msg.conversationId,
    senderId: msg.senderId,
    senderName: sender?.name || 'مستخدم',
    kind: msg.kind,
    text: msg.deleted ? 'تم حذف هذه الرسالة' : msg.text,
    ...(msg.deleted ? {} : { mediaUrl: msg.mediaUrl, fileName: msg.fileName, fileSize: msg.fileSize }),
    deleted: msg.deleted,
    status,
    createdAt: msg.createdAt,
  };
}

function areContacts(userA: string, userB: string): boolean {
  if (userA === userB) return true;
  return store.conversations.some(
    (c) => c.members.some((m) => m.userId === userA) && c.members.some((m) => m.userId === userB),
  );
}

function toStatusItem(s: StoredStatus, viewerId: string, viewerIsAdmin: boolean) {
  const author = store.users.find((u) => u.id === s.authorId);
  return {
    id: s.id,
    authorId: s.authorId,
    authorName: author?.name || 'مستخدم',
    authorAvatarUrl: author?.avatarUrl || '',
    kind: s.kind,
    text: s.text,
    mediaUrl: s.mediaUrl,
    bgTone: s.bgTone,
    privacy: s.privacy,
    createdAt: s.createdAt,
    expiresAtMs: s.expiresAtMs,
    views:
      viewerId === s.authorId || viewerIsAdmin
        ? s.views.map((v) => ({
            userId: v.userId,
            name: store.users.find((u) => u.id === v.userId)?.name || 'مستخدم',
            viewedAt: v.viewedAt,
          }))
        : [],
    viewedByMe: s.views.some((v) => v.userId === viewerId),
  };
}

function toRequestItem(r: StoredRequest) {
  return {
    id: r.id,
    name: r.name,
    phone: r.phone,
    status: r.status,
    type: r.type,
    hasActiveCode: Boolean(r.otpHash && !r.otpUsed && r.otpExpiresAtMs && r.otpExpiresAtMs > Date.now()),
    codeExpiresAtMs: r.otpExpiresAtMs,
    attempts: r.otpAttempts,
    createdAt: r.createdAt,
    updatedAt: r.updatedAt,
  };
}

function buildAdminOverview() {
  const users = store.users.map((u) => toPublicUser(u, 'admin_super', true));
  const groups = store.conversations
    .filter((c) => c.type === 'group')
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    .map((g) => toConversationSummary(g, 'admin_super', true));
  const requests = [...store.requests]
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .map(toRequestItem);
  const reports = [...store.reports]
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .map((r) => ({
      id: r.id,
      reporterId: r.reporterId,
      reporterName: store.users.find((u) => u.id === r.reporterId)?.name || 'مستخدم',
      targetType: r.targetType,
      targetId: r.targetId,
      targetLabel: r.targetLabel,
      reason: r.reason,
      status: r.status,
      createdAt: r.createdAt,
    }));

  return {
    stats: {
      totalUsers: store.users.length,
      activeUsers: store.users.filter((u) => u.status === 'active').length,
      bannedUsers: store.users.filter((u) => u.status === 'banned').length,
      pendingRequests: store.requests.filter((r) => r.status === 'pending').length,
      totalGroups: groups.length,
      openReports: store.reports.filter((r) => r.status === 'open').length,
      onlineNow: Array.from(userSockets.keys()).filter((uid) => isUserOnline(uid)).length,
    },
    requests,
    users,
    groups,
    reports,
    config: store.config,
    providers: {
      smsConfigured: SMS_CONFIGURED,
      whatsappConfigured: WHATSAPP_CONFIGURED,
      firebaseProjectId: firebaseConfig.projectId || '',
    },
  };
}

// ---- Express Setup ----
const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);
app.use(express.json({ limit: '1mb' }));

// Security headers
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});

// ---- Auth Middleware ----
interface AuthedRequest extends Request {
  auth?: { user: StoredUser; role: 'user' | 'super_admin' };
}

function getBearer(req: Request): string | null {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) return null;
  return header.slice(7).trim();
}

function requireAuth(req: AuthedRequest, res: Response, next: NextFunction): void {
  const payload = verifyToken(getBearer(req));
  if (!payload) {
    res.status(401).json({ error: 'يرجى تسجيل الدخول أولاً.' });
    return;
  }
  const user = store.users.find((u) => u.id === payload.uid);
  if (!user) {
    res.status(401).json({ error: 'الحساب غير موجود.' });
    return;
  }
  if (user.status === 'banned' && user.role !== 'super_admin') {
    res.status(403).json({ error: 'تم حظر هذا الحساب من قِبل الإدارة.' });
    return;
  }
  req.auth = { user, role: user.role };
  next();
}

function requireAdmin(req: AuthedRequest, res: Response, next: NextFunction): void {
  const payload = verifyToken(getBearer(req));
  if (!payload || payload.role !== 'super_admin') {
    res.status(403).json({ error: 'هذه العملية مخصصة للمدير الرئيسي فقط.' });
    return;
  }
  const user = store.users.find((u) => u.id === payload.uid && u.role === 'super_admin');
  if (!user) {
    res.status(403).json({ error: 'صلاحيات الإدارة غير صالحة.' });
    return;
  }
  req.auth = { user, role: 'super_admin' };
  next();
}

// ---- Secure File Upload ----
const ALLOWED_MIME_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
  'video/mp4',
  'video/webm',
  'video/quicktime',
  'application/pdf',
  'text/plain',
  'application/zip',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
]);

const EXT_BY_MIME: Record<string, string> = {
  'image/png': '.png',
  'image/jpeg': '.jpg',
  'image/webp': '.webp',
  'image/gif': '.gif',
  'image/svg+xml': '.svg',
  'video/mp4': '.mp4',
  'video/webm': '.webm',
  'video/quicktime': '.mov',
  'application/pdf': '.pdf',
  'text/plain': '.txt',
  'application/zip': '.zip',
  'application/msword': '.doc',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': '.docx',
};

const mediaUpload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, UPLOADS_DIR),
    filename: (_req, file, cb) => {
      const ext = EXT_BY_MIME[file.mimetype] || '.bin';
      cb(null, `${crypto.randomUUID()}${ext}`);
    },
  }),
  limits: { fileSize: 25 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (!ALLOWED_MIME_TYPES.has(file.mimetype)) {
      cb(new Error('نوع الملف غير مدعوم.'));
      return;
    }
    cb(null, true);
  },
});

const logoUpload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, UPLOADS_DIR),
    filename: (_req, file, cb) => {
      const ext = EXT_BY_MIME[file.mimetype] || '.png';
      cb(null, `brand_logo_${Date.now()}${ext}`);
    },
  }),
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (!['image/png', 'image/jpeg', 'image/webp', 'image/svg+xml'].includes(file.mimetype)) {
      cb(new Error('يرجى رفع صورة شعار بصيغة PNG أو JPEG أو WebP أو SVG.'));
      return;
    }
    cb(null, true);
  },
});

// Safe static media handler with strict path confinement
app.get('/api/media/:filename', (req, res) => {
  const filename = String(req.params.filename || '');
  if (!/^[a-zA-Z0-9_\-]+\.[a-zA-Z0-9]+$/.test(filename)) {
    res.status(400).json({ error: 'اسم ملف غير صالح.' });
    return;
  }
  const resolved = path.resolve(UPLOADS_DIR, filename);
  if (!resolved.startsWith(UPLOADS_DIR + path.sep) || !fs.existsSync(resolved)) {
    res.status(404).json({ error: 'الملف غير موجود.' });
    return;
  }
  res.setHeader('X-Content-Type-Options', 'nosniff');
  if (resolved.endsWith('.svg')) {
    res.setHeader('Content-Security-Policy', "default-src 'none'");
  }
  res.sendFile(resolved);
});

app.post('/api/upload', requireAuth, (req: AuthedRequest, res: Response) => {
  mediaUpload.single('file')(req, res, (err) => {
    if (err) {
      res.status(400).json({ error: err.message || 'تعذر رفع الملف.' });
      return;
    }
    const file = req.file;
    if (!file) {
      res.status(400).json({ error: 'لم يتم اختيار أي ملف.' });
      return;
    }
    const maxBytes = store.config.maxFileSizeMb * 1024 * 1024;
    if (file.size > maxBytes) {
      fs.unlink(file.path, () => {});
      res.status(400).json({ error: `حجم الملف يتجاوز الحد المسموح (${store.config.maxFileSizeMb} ميجابايت).` });
      return;
    }
    let kind: 'image' | 'video' | 'file' = 'file';
    if (file.mimetype.startsWith('image/')) kind = 'image';
    else if (file.mimetype.startsWith('video/')) kind = 'video';

    res.json({
      url: `/api/media/${file.filename}`,
      kind,
      fileName: sanitizeText(file.originalname, 180) || file.filename,
      fileSize: file.size,
    });
  });
});

// ---- Public Config ----
app.get('/api/public/config', (_req, res) => {
  res.json({
    appName: store.config.appName,
    logoUrl: store.config.logoUrl,
    allowRegistrations: store.config.allowRegistrations,
    maxFileSizeMb: store.config.maxFileSizeMb,
    otpExpiryMinutes: store.config.otpExpiryMinutes,
    smsProviderConfigured: SMS_CONFIGURED,
    whatsappProviderConfigured: WHATSAPP_CONFIGURED,
    firebaseConfigured: Boolean(firebaseConfig.projectId),
  });
});

// ---- User Registration & Verification Routes (Phone + Name Only!) ----
const RegisterSchema = z.object({
  name: z.string().trim().min(2, 'الاسم يجب أن يكون حرفين على الأقل.').max(80),
  phone: z.string().trim().min(8).max(24),
});

app.post('/api/auth/register', (req, res) => {
  const ip = getClientIp(req);
  if (!checkRateLimit(`reg:${ip}`, 12, 15 * 60 * 1000)) {
    res.status(429).json({ error: 'تم تجاوز عدد محاولات التسجيل. يرجى المحاولة لاحقاً.' });
    return;
  }
  if (!store.config.allowRegistrations) {
    res.status(403).json({ error: 'التسجيل مغلق مؤقتاً من قِبل الإدارة.' });
    return;
  }
  const parsed = RegisterSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'بيانات غير صالحة.' });
    return;
  }
  const phone = normalizePhone(parsed.data.phone);
  if (!phone) {
    res.status(400).json({ error: 'يرجى إدخال رقم هاتف دولي صحيح مثل +249116758993.' });
    return;
  }
  const duplicateUser = store.users.find((u) => u.phone === phone);
  if (duplicateUser) {
    res.status(409).json({ error: 'رقم الهاتف مسجل مسبقاً في التطبيق.' });
    return;
  }
  const duplicatePending = store.requests.find(
    (r) => r.phone === phone && r.type === 'register' && (r.status === 'pending' || r.status === 'approved'),
  );
  if (duplicatePending) {
    res.status(409).json({
      error:
        duplicatePending.status === 'approved'
          ? 'تمت الموافقة على هذا الرقم مسبقاً. يرجى إدخال رمز التحقق المرسل لك.'
          : 'يوجد طلب تسجيل قيد المراجعة لهذا الرقم بالفعل.',
      status: duplicatePending.status,
    });
    return;
  }

  const ts = nowIso();
  const reqItem: StoredRequest = {
    id: genId('req'),
    name: parsed.data.name,
    phone,
    status: 'pending',
    type: 'register',
    otpAttempts: 0,
    createdAt: ts,
    updatedAt: ts,
  };
  store.requests.push(reqItem);
  saveStore(store);

  emitToAdmins('admin:request_updated', toRequestItem(reqItem));
  res.status(201).json({
    ok: true,
    status: 'pending',
    message: 'تم إرسال طلب التسجيل إلى إدارة ALSHUKRI PLUS بنجاح. لا يمكنك الدخول قبل الموافقة وتفعيل رمز التحقق.',
  });
});

app.get('/api/auth/status', (req, res) => {
  const ip = getClientIp(req);
  if (!checkRateLimit(`status:${ip}`, 30, 5 * 60 * 1000)) {
    res.status(429).json({ error: 'يرجى الانتظار قليلاً قبل إعادة المحاولة.' });
    return;
  }
  const phone = normalizePhone(String(req.query.phone || ''));
  if (!phone) {
    res.status(400).json({ error: 'رقم الهاتف غير صالح.' });
    return;
  }
  const existingUser = store.users.find((u) => u.phone === phone);
  if (existingUser) {
    if (existingUser.status === 'banned') {
      res.json({ status: 'banned', hasPin: false });
      return;
    }
    const pendingLogin = store.requests.find(
      (r) => r.phone === phone && r.type === 'login' && (r.status === 'pending' || r.status === 'approved'),
    );
    res.json({
      status: pendingLogin?.status === 'approved' ? 'approved' : 'registered',
      hasPin: Boolean(existingUser.pinHash),
    });
    return;
  }
  const latest = [...store.requests]
    .filter((r) => r.phone === phone && r.type === 'register')
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
  if (!latest) {
    res.json({ status: 'none' });
    return;
  }
  res.json({
    status: latest.status,
    hasActiveCode: Boolean(
      latest.otpHash && !latest.otpUsed && latest.otpExpiresAtMs && latest.otpExpiresAtMs > Date.now(),
    ),
  });
});

app.post('/api/auth/request-login-code', (req, res) => {
  const ip = getClientIp(req);
  if (!checkRateLimit(`loginreq:${ip}`, 8, 15 * 60 * 1000)) {
    res.status(429).json({ error: 'تم تجاوز عدد الطلبات. يرجى الانتظار.' });
    return;
  }
  const phone = normalizePhone(String(req.body?.phone || ''));
  if (!phone) {
    res.status(400).json({ error: 'يرجى إدخال رقم هاتف صحيح.' });
    return;
  }
  const user = store.users.find((u) => u.phone === phone);
  if (!user) {
    res.status(404).json({ error: 'رقم الهاتف غير مسجل. يمكنك إرسال طلب تسجيل جديد.' });
    return;
  }
  if (user.status === 'banned') {
    res.status(403).json({ error: 'هذا الحساب محظور من قِبل الإدارة.' });
    return;
  }
  if (user.role === 'super_admin') {
    res.status(403).json({ error: 'حساب المدير الرئيسي يتم الدخول إليه عبر بوابة الإدارة المحمية فقط.' });
    return;
  }
  const existingReq = store.requests.find(
    (r) => r.phone === phone && r.type === 'login' && (r.status === 'pending' || r.status === 'approved'),
  );
  if (existingReq) {
    res.json({
      ok: true,
      status: existingReq.status,
      message: 'طلب رمز الدخول موجود بالفعل لدى الإدارة.',
    });
    return;
  }
  const ts = nowIso();
  const reqItem: StoredRequest = {
    id: genId('req'),
    name: user.name,
    phone: user.phone,
    status: 'pending',
    type: 'login',
    targetUserId: user.id,
    otpAttempts: 0,
    createdAt: ts,
    updatedAt: ts,
  };
  store.requests.push(reqItem);
  saveStore(store);
  emitToAdmins('admin:request_updated', toRequestItem(reqItem));
  res.status(201).json({
    ok: true,
    status: 'pending',
    message: 'تم إرسال طلب رمز دخول إلى الإدارة. سيصلك الرمز يدوياً عبر SMS أو WhatsApp بعد الموافقة.',
  });
});

app.post('/api/auth/verify', (req, res) => {
  const ip = getClientIp(req);
  if (!checkRateLimit(`verify:${ip}`, 20, 15 * 60 * 1000)) {
    res.status(429).json({ error: 'محاولات كثيرة جداً. يرجى المحاولة بعد 15 دقيقة.' });
    return;
  }
  const phone = normalizePhone(String(req.body?.phone || ''));
  const code = normalizeArabicDigits(String(req.body?.code || '')).trim();
  if (!phone || !/^\d{6}$/.test(code)) {
    res.status(400).json({ error: 'يرجى إدخال رقم هاتف صحيح ورمز تحقق مكون من 6 أرقام.' });
    return;
  }

  const reqItem = [...store.requests]
    .filter((r) => r.phone === phone && r.status === 'approved')
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0];

  if (!reqItem) {
    res.status(403).json({ error: 'لا يوجد طلب موافَق عليه لهذا الرقم. يرجى انتظار موافقة الإدارة.' });
    return;
  }
  if (reqItem.otpLockedUntilMs && Date.now() < reqItem.otpLockedUntilMs) {
    res.status(429).json({ error: 'تم قفل التحقق مؤقتاً بسبب محاولات خاطئة متكررة. حاول بعد 15 دقيقة.' });
    return;
  }
  if (!reqItem.otpHash || reqItem.otpUsed) {
    res.status(400).json({ error: 'لا يوجد رمز تحقق فعال أو تم استخدام الرمز مسبقاً. اطلب رمزاً جديداً من الإدارة.' });
    return;
  }
  if (!reqItem.otpExpiresAtMs || Date.now() > reqItem.otpExpiresAtMs) {
    res.status(400).json({ error: 'انتهت صلاحية رمز التحقق. يرجى طلب رمز جديد من الإدارة.' });
    return;
  }

  const isValid = verifySecret(code, reqItem.otpHash);
  if (!isValid) {
    reqItem.otpAttempts += 1;
    if (reqItem.otpAttempts >= 5) {
      reqItem.otpLockedUntilMs = Date.now() + 15 * 60 * 1000;
    }
    reqItem.updatedAt = nowIso();
    saveStore(store);
    res.status(401).json({
      error:
        reqItem.otpAttempts >= 5
          ? 'تم قفل الرمز مؤقتاً بسبب تجاوز الحد الأقصى للمحاولات.'
          : `رمز التحقق غير صحيح. المحاولات المتبقية: ${Math.max(0, 5 - reqItem.otpAttempts)}.`,
    });
    return;
  }

  // Mark OTP single-use consumed
  reqItem.otpUsed = true;
  reqItem.status = 'verified';
  reqItem.updatedAt = nowIso();

  let user: StoredUser | undefined;
  if (reqItem.type === 'login' && reqItem.targetUserId) {
    user = store.users.find((u) => u.id === reqItem.targetUserId);
  } else {
    user = store.users.find((u) => u.phone === phone);
  }

  if (!user) {
    const ts = nowIso();
    user = {
      id: genId('usr'),
      name: reqItem.name,
      phone: reqItem.phone,
      bio: '',
      avatarUrl: '',
      role: 'user',
      status: 'active',
      lastSeenAt: ts,
      privacy: {
        showPhone: false,
        showLastSeen: true,
        showReadReceipts: true,
        statusPrivacy: 'all',
      },
      createdAt: ts,
    };
    store.users.push(user);
  }

  if (user.status === 'banned') {
    saveStore(store);
    res.status(403).json({ error: 'تم حظر هذا الحساب من قِبل الإدارة.' });
    return;
  }

  user.lastSeenAt = nowIso();
  saveStore(store);
  emitToAdmins('admin:request_updated', toRequestItem(reqItem));

  const token = signToken({
    uid: user.id,
    role: user.role,
    exp: Date.now() + 7 * 24 * 60 * 60 * 1000,
  });

  res.json({
    token,
    user: toPublicUser(user, user.id, user.role === 'super_admin'),
  });
});

app.post('/api/auth/login-pin', (req, res) => {
  const ip = getClientIp(req);
  if (!checkRateLimit(`pin:${ip}`, 15, 15 * 60 * 1000)) {
    res.status(429).json({ error: 'محاولات كثيرة جداً. يرجى المحاولة لاحقاً.' });
    return;
  }
  const phone = normalizePhone(String(req.body?.phone || ''));
  const pin = normalizeArabicDigits(String(req.body?.pin || '')).trim();
  if (!phone || !/^\d{6}$/.test(pin)) {
    res.status(400).json({ error: 'يرجى إدخال رقم الهاتف ورمز الدخول المكون من 6 أرقام.' });
    return;
  }
  const user = store.users.find((u) => u.phone === phone);
  if (!user || !user.pinHash || user.role === 'super_admin') {
    res.status(401).json({ error: 'بيانات الدخول غير صحيحة أو لم يتم تفعيل رمز دخول خاص.' });
    return;
  }
  if (user.status === 'banned') {
    res.status(403).json({ error: 'هذا الحساب محظور من قِبل الإدارة.' });
    return;
  }
  if (user.pinLockedUntilMs && Date.now() < user.pinLockedUntilMs) {
    res.status(429).json({ error: 'تم قفل الدخول برمز PIN مؤقتاً لمدة 15 دقيقة.' });
    return;
  }
  if (!verifySecret(pin, user.pinHash)) {
    user.pinAttempts = (user.pinAttempts || 0) + 1;
    if (user.pinAttempts >= 5) {
      user.pinLockedUntilMs = Date.now() + 15 * 60 * 1000;
    }
    saveStore(store);
    res.status(401).json({ error: 'رمز الدخول غير صحيح.' });
    return;
  }
  user.pinAttempts = 0;
  user.pinLockedUntilMs = undefined;
  user.lastSeenAt = nowIso();
  saveStore(store);

  const token = signToken({
    uid: user.id,
    role: user.role,
    exp: Date.now() + 7 * 24 * 60 * 60 * 1000,
  });
  res.json({ token, user: toPublicUser(user, user.id, false) });
});

// ---- Authenticated User Profile Routes ----
app.get('/api/me', requireAuth, (req: AuthedRequest, res: Response) => {
  const user = req.auth!.user;
  res.json({ user: toPublicUser(user, user.id, user.role === 'super_admin') });
});

const UpdateMeSchema = z.object({
  name: z.string().trim().min(2).max(80).optional(),
  bio: z.string().trim().max(240).optional(),
  avatarUrl: z.string().trim().max(600).optional(),
  privacy: z
    .object({
      showPhone: z.boolean().optional(),
      showLastSeen: z.boolean().optional(),
      showReadReceipts: z.boolean().optional(),
      statusPrivacy: z.enum(['all', 'contacts', 'only_me']).optional(),
    })
    .optional(),
});

app.patch('/api/me', requireAuth, (req: AuthedRequest, res: Response) => {
  const parsed = UpdateMeSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'بيانات التعديل غير صالحة.' });
    return;
  }
  const user = req.auth!.user;
  if (parsed.data.name) user.name = parsed.data.name;
  if (parsed.data.bio !== undefined) user.bio = parsed.data.bio;
  if (parsed.data.avatarUrl !== undefined) {
    if (!isSafeUrl(parsed.data.avatarUrl)) {
      res.status(400).json({ error: 'رابط الصورة غير آمن.' });
      return;
    }
    user.avatarUrl = parsed.data.avatarUrl;
  }
  if (parsed.data.privacy) {
    user.privacy = { ...user.privacy, ...parsed.data.privacy };
  }
  saveStore(store);
  res.json({ user: toPublicUser(user, user.id, user.role === 'super_admin') });
});

app.post('/api/me/pin', requireAuth, (req: AuthedRequest, res: Response) => {
  const pin = normalizeArabicDigits(String(req.body?.pin || '')).trim();
  if (!/^\d{6}$/.test(pin)) {
    res.status(400).json({ error: 'رمز الدخول السريع يجب أن يتكون من 6 أرقام.' });
    return;
  }
  const user = req.auth!.user;
  user.pinHash = hashSecret(pin);
  user.pinAttempts = 0;
  user.pinLockedUntilMs = undefined;
  saveStore(store);
  res.json({ ok: true });
});

app.get('/api/users/search', requireAuth, (req: AuthedRequest, res: Response) => {
  const me = req.auth!.user;
  const q = sanitizeText(req.query.q, 80).toLowerCase();
  const isAdminViewer = me.role === 'super_admin';
  const results = store.users
    .filter((u) => u.id !== me.id && u.status === 'active')
    .filter((u) => {
      if (!q) return true;
      const phoneMatch = (isAdminViewer || u.privacy.showPhone) && u.phone.toLowerCase().includes(q);
      return u.name.toLowerCase().includes(q) || phoneMatch;
    })
    .slice(0, 40)
    .map((u) => toPublicUser(u, me.id, isAdminViewer));
  res.json({ users: results });
});

// ---- Conversations & Groups Routes ----
app.get('/api/conversations', requireAuth, (req: AuthedRequest, res: Response) => {
  const me = req.auth!.user;
  const isAdminViewer = me.role === 'super_admin';
  const list = store.conversations
    .filter((c) => c.members.some((m) => m.userId === me.id))
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    .map((c) => toConversationSummary(c, me.id, isAdminViewer));
  res.json({ conversations: list });
});

app.post('/api/conversations/direct', requireAuth, (req: AuthedRequest, res: Response) => {
  const me = req.auth!.user;
  const targetUserId = sanitizeText(req.body?.targetUserId, 128);
  const target = store.users.find((u) => u.id === targetUserId && u.status === 'active');
  if (!target || target.id === me.id) {
    res.status(404).json({ error: 'المستخدم غير متوفر.' });
    return;
  }
  let conv = store.conversations.find(
    (c) =>
      c.type === 'direct' &&
      c.members.length === 2 &&
      c.members.some((m) => m.userId === me.id) &&
      c.members.some((m) => m.userId === target.id),
  );
  if (!conv) {
    const ts = nowIso();
    conv = {
      id: genId('conv'),
      type: 'direct',
      title: '',
      avatarUrl: '',
      onlyAdminsSend: false,
      createdBy: me.id,
      members: [
        { userId: me.id, role: 'member', joinedAt: ts, lastReadAtMs: Date.now() },
        { userId: target.id, role: 'member', joinedAt: ts, lastReadAtMs: 0 },
      ],
      createdAt: ts,
      updatedAt: ts,
    };
    store.conversations.push(conv);
    saveStore(store);
    emitToUser(me.id, 'conversation:created', toConversationSummary(conv, me.id, me.role === 'super_admin'));
    emitToUser(
      target.id,
      'conversation:created',
      toConversationSummary(conv, target.id, target.role === 'super_admin'),
    );
  }
  res.json({ conversation: toConversationSummary(conv, me.id, me.role === 'super_admin') });
});

const CreateGroupSchema = z.object({
  title: z.string().trim().min(2, 'اسم المجموعة قصير جداً.').max(100),
  avatarUrl: z.string().trim().max(600).optional(),
  memberIds: z.array(z.string().trim().min(1).max(128)).max(100),
  onlyAdminsSend: z.boolean().optional(),
});

app.post('/api/conversations/group', requireAuth, (req: AuthedRequest, res: Response) => {
  const me = req.auth!.user;
  const parsed = CreateGroupSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'بيانات المجموعة غير صالحة.' });
    return;
  }
  if (parsed.data.avatarUrl && !isSafeUrl(parsed.data.avatarUrl)) {
    res.status(400).json({ error: 'رابط صورة المجموعة غير آمن.' });
    return;
  }
  const uniqueIds = Array.from(new Set([me.id, ...parsed.data.memberIds])).filter((id) =>
    store.users.some((u) => u.id === id && u.status === 'active'),
  );
  const ts = nowIso();
  const conv: StoredConversation = {
    id: genId('grp'),
    type: 'group',
    title: parsed.data.title,
    avatarUrl: parsed.data.avatarUrl || '',
    onlyAdminsSend: Boolean(parsed.data.onlyAdminsSend),
    createdBy: me.id,
    members: uniqueIds.map((uid) => ({
      userId: uid,
      role: uid === me.id ? 'owner' : 'member',
      joinedAt: ts,
      lastReadAtMs: uid === me.id ? Date.now() : 0,
    })),
    createdAt: ts,
    updatedAt: ts,
  };
  store.conversations.push(conv);
  saveStore(store);

  conv.members.forEach((m) => {
    const u = store.users.find((item) => item.id === m.userId);
    emitToUser(m.userId, 'conversation:created', toConversationSummary(conv, m.userId, u?.role === 'super_admin'));
  });
  res.status(201).json({ conversation: toConversationSummary(conv, me.id, me.role === 'super_admin') });
});

app.patch('/api/conversations/:id', requireAuth, (req: AuthedRequest, res: Response) => {
  const me = req.auth!.user;
  const conv = store.conversations.find((c) => c.id === req.params.id && c.type === 'group');
  if (!conv) {
    res.status(404).json({ error: 'المجموعة غير موجودة.' });
    return;
  }
  const member = conv.members.find((m) => m.userId === me.id);
  const canEdit = me.role === 'super_admin' || member?.role === 'owner' || member?.role === 'admin';
  if (!canEdit) {
    res.status(403).json({ error: 'صلاحيات المشرف مطلوبة لتعديل إعدادات المجموعة.' });
    return;
  }
  if (typeof req.body?.title === 'string') {
    const t = sanitizeText(req.body.title, 100);
    if (t.length >= 2) conv.title = t;
  }
  if (typeof req.body?.avatarUrl === 'string' && isSafeUrl(req.body.avatarUrl)) {
    conv.avatarUrl = req.body.avatarUrl.trim().slice(0, 600);
  }
  if (typeof req.body?.onlyAdminsSend === 'boolean') {
    conv.onlyAdminsSend = req.body.onlyAdminsSend;
  }
  conv.updatedAt = nowIso();
  saveStore(store);

  conv.members.forEach((m) => {
    const u = store.users.find((item) => item.id === m.userId);
    emitToUser(m.userId, 'conversation:updated', toConversationSummary(conv, m.userId, u?.role === 'super_admin'));
  });
  res.json({ conversation: toConversationSummary(conv, me.id, me.role === 'super_admin') });
});

app.post('/api/conversations/:id/members', requireAuth, (req: AuthedRequest, res: Response) => {
  const me = req.auth!.user;
  const conv = store.conversations.find((c) => c.id === req.params.id && c.type === 'group');
  if (!conv) {
    res.status(404).json({ error: 'المجموعة غير موجودة.' });
    return;
  }
  const member = conv.members.find((m) => m.userId === me.id);
  if (me.role !== 'super_admin' && member?.role !== 'owner' && member?.role !== 'admin') {
    res.status(403).json({ error: 'فقط مشرفو المجموعة يمكنهم إضافة أعضاء.' });
    return;
  }
  const targetUserId = sanitizeText(req.body?.userId, 128);
  const target = store.users.find((u) => u.id === targetUserId && u.status === 'active');
  if (!target) {
    res.status(404).json({ error: 'المستخدم غير موجود.' });
    return;
  }
  if (!conv.members.some((m) => m.userId === target.id)) {
    conv.members.push({ userId: target.id, role: 'member', joinedAt: nowIso(), lastReadAtMs: 0 });
    conv.updatedAt = nowIso();
    saveStore(store);
  }
  conv.members.forEach((m) => {
    const u = store.users.find((item) => item.id === m.userId);
    emitToUser(m.userId, 'conversation:updated', toConversationSummary(conv, m.userId, u?.role === 'super_admin'));
  });
  res.json({ conversation: toConversationSummary(conv, me.id, me.role === 'super_admin') });
});

app.patch('/api/conversations/:id/members/:memberId', requireAuth, (req: AuthedRequest, res: Response) => {
  const me = req.auth!.user;
  const conv = store.conversations.find((c) => c.id === req.params.id && c.type === 'group');
  if (!conv) {
    res.status(404).json({ error: 'المجموعة غير موجودة.' });
    return;
  }
  const myMember = conv.members.find((m) => m.userId === me.id);
  if (me.role !== 'super_admin' && myMember?.role !== 'owner') {
    res.status(403).json({ error: 'فقط مالك المجموعة أو المدير الرئيسي يمكنه تعيين المشرفين.' });
    return;
  }
  const target = conv.members.find((m) => m.userId === req.params.memberId);
  if (!target || target.role === 'owner') {
    res.status(400).json({ error: 'لا يمكن تعديل دور هذا العضو.' });
    return;
  }
  const role = req.body?.role === 'admin' ? 'admin' : 'member';
  target.role = role;
  conv.updatedAt = nowIso();
  saveStore(store);
  conv.members.forEach((m) => {
    const u = store.users.find((item) => item.id === m.userId);
    emitToUser(m.userId, 'conversation:updated', toConversationSummary(conv, m.userId, u?.role === 'super_admin'));
  });
  res.json({ conversation: toConversationSummary(conv, me.id, me.role === 'super_admin') });
});

app.delete('/api/conversations/:id/members/:memberId', requireAuth, (req: AuthedRequest, res: Response) => {
  const me = req.auth!.user;
  const conv = store.conversations.find((c) => c.id === req.params.id && c.type === 'group');
  if (!conv) {
    res.status(404).json({ error: 'المجموعة غير موجودة.' });
    return;
  }
  const myMember = conv.members.find((m) => m.userId === me.id);
  const targetId = req.params.memberId;
  const isSelf = targetId === me.id;
  const canRemove = isSelf || me.role === 'super_admin' || myMember?.role === 'owner' || myMember?.role === 'admin';
  if (!canRemove) {
    res.status(403).json({ error: 'ليس لديك صلاحية لإزالة هذا العضو.' });
    return;
  }
  conv.members = conv.members.filter((m) => m.userId !== targetId);
  conv.updatedAt = nowIso();
  saveStore(store);
  emitToUser(targetId, 'conversation:removed', { conversationId: conv.id });
  conv.members.forEach((m) => {
    const u = store.users.find((item) => item.id === m.userId);
    emitToUser(m.userId, 'conversation:updated', toConversationSummary(conv, m.userId, u?.role === 'super_admin'));
  });
  res.json({ ok: true });
});

// ---- Messages Routes ----
app.get('/api/conversations/:id/messages', requireAuth, (req: AuthedRequest, res: Response) => {
  const me = req.auth!.user;
  const conv = store.conversations.find((c) => c.id === req.params.id);
  if (!conv) {
    res.status(404).json({ error: 'المحادثة غير موجودة.' });
    return;
  }
  const isMember = conv.members.some((m) => m.userId === me.id);
  if (!isMember && me.role !== 'super_admin') {
    res.status(403).json({ error: 'غير مصرح لك بالوصول إلى هذه المحادثة.' });
    return;
  }
  const limit = Math.min(200, Math.max(10, Number(req.query.limit || 100)));
  const convMsgs = store.messages.filter((m) => m.conversationId === conv.id).slice(-limit);

  let changed = false;
  const updatedIds: string[] = [];
  if (isMember) {
    convMsgs.forEach((m) => {
      if (m.senderId !== me.id) {
        if (!m.deliveredTo.includes(me.id)) {
          m.deliveredTo.push(me.id);
          changed = true;
          updatedIds.push(m.id);
        }
        if (me.privacy.showReadReceipts && !m.readBy.includes(me.id)) {
          m.readBy.push(me.id);
          changed = true;
          updatedIds.push(m.id);
        }
      }
    });
  }
  if (changed) {
    saveStore(store);
    const memberIds = conv.members.map((m) => m.userId);
    emitToUsers(memberIds, 'message:status', {
      conversationId: conv.id,
      messageIds: Array.from(new Set(updatedIds)),
      status: me.privacy.showReadReceipts ? 'read' : 'delivered',
      userId: me.id,
    });
  }
  res.json({ messages: convMsgs.map((m) => toChatMessage(m, conv)) });
});

const SendMessageSchema = z.object({
  kind: z.enum(['text', 'image', 'video', 'file']).default('text'),
  text: z.string().max(4000).optional(),
  mediaUrl: z.string().max(600).optional(),
  fileName: z.string().max(180).optional(),
  fileSize: z.number().max(30 * 1024 * 1024).optional(),
});

app.post('/api/conversations/:id/messages', requireAuth, (req: AuthedRequest, res: Response) => {
  const me = req.auth!.user;
  const conv = store.conversations.find((c) => c.id === req.params.id);
  if (!conv) {
    res.status(404).json({ error: 'المحادثة غير موجودة.' });
    return;
  }
  const member = conv.members.find((m) => m.userId === me.id);
  if (!member) {
    res.status(403).json({ error: 'لست عضواً في هذه المحادثة.' });
    return;
  }
  if (
    conv.type === 'group' &&
    conv.onlyAdminsSend &&
    member.role === 'member' &&
    me.role !== 'super_admin'
  ) {
    res.status(403).json({ error: 'الإرسال في هذه المجموعة متاح للمشرفين فقط.' });
    return;
  }
  const parsed = SendMessageSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'محتوى الرسالة غير صالح.' });
    return;
  }
  const text = sanitizeText(parsed.data.text, 4000);
  const mediaUrl = parsed.data.mediaUrl?.trim() || '';
  if (mediaUrl && !isSafeUrl(mediaUrl)) {
    res.status(400).json({ error: 'رابط الوسائط غير صالح.' });
    return;
  }
  if (parsed.data.kind === 'text' && !text) {
    res.status(400).json({ error: 'لا يمكن إرسال رسالة فارغة.' });
    return;
  }
  if (parsed.data.kind !== 'text' && !mediaUrl) {
    res.status(400).json({ error: 'يرجى إرفاق ملف صالح.' });
    return;
  }

  const ts = nowIso();
  const onlineRecipients = conv.members
    .map((m) => m.userId)
    .filter((uid) => uid !== me.id && isUserOnline(uid));

  const msg: StoredMessage = {
    id: genId('msg'),
    conversationId: conv.id,
    senderId: me.id,
    kind: parsed.data.kind,
    text,
    ...(mediaUrl ? { mediaUrl } : {}),
    ...(parsed.data.fileName ? { fileName: sanitizeText(parsed.data.fileName, 180) } : {}),
    ...(parsed.data.fileSize ? { fileSize: parsed.data.fileSize } : {}),
    deleted: false,
    deliveredTo: onlineRecipients,
    readBy: [],
    createdAt: ts,
  };
  store.messages.push(msg);
  conv.updatedAt = ts;
  saveStore(store);

  const chatMsg = toChatMessage(msg, conv);
  const memberIds = conv.members.map((m) => m.userId);
  emitToUsers(memberIds, 'message:new', chatMsg);

  conv.members.forEach((m) => {
    const u = store.users.find((item) => item.id === m.userId);
    emitToUser(m.userId, 'conversation:updated', toConversationSummary(conv, m.userId, u?.role === 'super_admin'));
    if (m.userId !== me.id) {
      emitToUser(m.userId, 'notification:new', {
        id: genId('ntf'),
        title: conv.type === 'group' ? conv.title : me.name,
        body:
          msg.kind === 'text'
            ? msg.text.slice(0, 90)
            : msg.kind === 'image'
              ? 'صورة جديدة'
              : msg.kind === 'video'
                ? 'فيديو جديد'
                : msg.fileName || 'ملف جديد',
        conversationId: conv.id,
        createdAt: ts,
        read: false,
      });
    }
  });

  res.status(201).json({ message: chatMsg });
});

app.post('/api/conversations/:id/read', requireAuth, (req: AuthedRequest, res: Response) => {
  const me = req.auth!.user;
  const conv = store.conversations.find((c) => c.id === req.params.id);
  if (!conv || !conv.members.some((m) => m.userId === me.id)) {
    res.status(404).json({ error: 'المحادثة غير موجودة.' });
    return;
  }
  const updatedIds: string[] = [];
  store.messages
    .filter((m) => m.conversationId === conv.id && m.senderId !== me.id)
    .forEach((m) => {
      if (!m.deliveredTo.includes(me.id)) m.deliveredTo.push(me.id);
      if (me.privacy.showReadReceipts && !m.readBy.includes(me.id)) {
        m.readBy.push(me.id);
        updatedIds.push(m.id);
      }
    });
  if (updatedIds.length > 0) {
    saveStore(store);
    emitToUsers(
      conv.members.map((m) => m.userId),
      'message:status',
      { conversationId: conv.id, messageIds: updatedIds, status: 'read', userId: me.id },
    );
  }
  res.json({ ok: true });
});

app.delete('/api/messages/:messageId', requireAuth, (req: AuthedRequest, res: Response) => {
  const me = req.auth!.user;
  const msg = store.messages.find((m) => m.id === req.params.messageId);
  if (!msg) {
    res.status(404).json({ error: 'الرسالة غير موجودة.' });
    return;
  }
  const conv = store.conversations.find((c) => c.id === msg.conversationId);
  if (!conv) {
    res.status(404).json({ error: 'المحادثة غير موجودة.' });
    return;
  }
  const member = conv.members.find((m) => m.userId === me.id);
  const canDelete =
    me.role === 'super_admin' ||
    msg.senderId === me.id ||
    (conv.type === 'group' && (member?.role === 'owner' || member?.role === 'admin'));
  if (!canDelete) {
    res.status(403).json({ error: 'لا يمكنك حذف هذه الرسالة.' });
    return;
  }
  msg.deleted = true;
  msg.text = '';
  msg.mediaUrl = undefined;
  msg.fileName = undefined;
  saveStore(store);

  emitToUsers(
    conv.members.map((m) => m.userId),
    'message:deleted',
    { conversationId: conv.id, messageId: msg.id },
  );
  res.json({ ok: true });
});

// ---- Statuses Routes (24h Expiring) ----
app.get('/api/statuses', requireAuth, (req: AuthedRequest, res: Response) => {
  purgeExpiredStatuses();
  const me = req.auth!.user;
  const isAdminViewer = me.role === 'super_admin';
  const visible = store.statuses
    .filter((s) => {
      if (isAdminViewer || s.authorId === me.id) return true;
      if (s.privacy === 'all') return true;
      if (s.privacy === 'contacts') return areContacts(me.id, s.authorId);
      return false;
    })
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .map((s) => toStatusItem(s, me.id, isAdminViewer));
  res.json({ statuses: visible });
});

const CreateStatusSchema = z.object({
  kind: z.enum(['text', 'image', 'video']),
  text: z.string().max(700).optional(),
  mediaUrl: z.string().max(600).optional(),
  bgTone: z.string().max(40).optional(),
  privacy: z.enum(['all', 'contacts', 'only_me']).default('all'),
});

app.post('/api/statuses', requireAuth, (req: AuthedRequest, res: Response) => {
  const me = req.auth!.user;
  const parsed = CreateStatusSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'بيانات الحالة غير صالحة.' });
    return;
  }
  const text = sanitizeText(parsed.data.text, 700);
  const mediaUrl = parsed.data.mediaUrl?.trim() || '';
  if (mediaUrl && !isSafeUrl(mediaUrl)) {
    res.status(400).json({ error: 'رابط الوسائط غير آمن.' });
    return;
  }
  if (parsed.data.kind === 'text' && !text) {
    res.status(400).json({ error: 'يرجى كتابة نص الحالة.' });
    return;
  }
  if (parsed.data.kind !== 'text' && !mediaUrl) {
    res.status(400).json({ error: 'يرجى إرفاق صورة أو فيديو.' });
    return;
  }

  const ts = nowIso();
  const status: StoredStatus = {
    id: genId('st'),
    authorId: me.id,
    kind: parsed.data.kind,
    text,
    ...(mediaUrl ? { mediaUrl } : {}),
    bgTone: parsed.data.bgTone || 'obsidian',
    privacy: parsed.data.privacy,
    views: [],
    createdAt: ts,
    expiresAtMs: Date.now() + 24 * 60 * 60 * 1000,
  };
  store.statuses.push(status);
  saveStore(store);

  userSockets.forEach((sockets, viewerId) => {
    const canSee =
      viewerId === 'admin_super' ||
      viewerId === me.id ||
      status.privacy === 'all' ||
      (status.privacy === 'contacts' && areContacts(viewerId, me.id));
    if (!canSee) return;
    const item = toStatusItem(status, viewerId, viewerId === 'admin_super');
    sockets.forEach((ws) => sendJson(ws, { event: 'status:new', data: item }));
  });

  res.status(201).json({ status: toStatusItem(status, me.id, me.role === 'super_admin') });
});

app.post('/api/statuses/:id/view', requireAuth, (req: AuthedRequest, res: Response) => {
  purgeExpiredStatuses();
  const me = req.auth!.user;
  const status = store.statuses.find((s) => s.id === req.params.id);
  if (!status) {
    res.status(404).json({ error: 'الحالة غير موجودة أو انتهت صلاحيتها.' });
    return;
  }
  if (status.authorId !== me.id && !status.views.some((v) => v.userId === me.id)) {
    status.views.push({ userId: me.id, viewedAt: nowIso() });
    saveStore(store);
    emitToUser(status.authorId, 'status:viewed', {
      statusId: status.id,
      viewer: { userId: me.id, name: me.name, viewedAt: nowIso() },
    });
  }
  res.json({ ok: true });
});

app.delete('/api/statuses/:id', requireAuth, (req: AuthedRequest, res: Response) => {
  const me = req.auth!.user;
  const idx = store.statuses.findIndex((s) => s.id === req.params.id);
  if (idx === -1) {
    res.status(404).json({ error: 'الحالة غير موجودة.' });
    return;
  }
  const item = store.statuses[idx];
  if (item.authorId !== me.id && me.role !== 'super_admin') {
    res.status(403).json({ error: 'لا يمكنك حذف حالة مستخدم آخر.' });
    return;
  }
  store.statuses.splice(idx, 1);
  saveStore(store);
  userSockets.forEach((sockets) => {
    sockets.forEach((ws) => sendJson(ws, { event: 'status:deleted', data: { statusId: item.id } }));
  });
  res.json({ ok: true });
});

// ---- Reports ----
const CreateReportSchema = z.object({
  targetType: z.enum(['user', 'group', 'message', 'status']),
  targetId: z.string().trim().min(1).max(128),
  targetLabel: z.string().trim().max(120).optional(),
  reason: z.string().trim().min(4, 'يرجى كتابة سبب البلاغ بوضوح.').max(500),
});

app.post('/api/reports', requireAuth, (req: AuthedRequest, res: Response) => {
  const me = req.auth!.user;
  const parsed = CreateReportSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'بيانات البلاغ غير صالحة.' });
    return;
  }
  const report: StoredReport = {
    id: genId('rep'),
    reporterId: me.id,
    targetType: parsed.data.targetType,
    targetId: parsed.data.targetId,
    targetLabel: parsed.data.targetLabel || parsed.data.targetId,
    reason: parsed.data.reason,
    status: 'open',
    createdAt: nowIso(),
  };
  store.reports.push(report);
  saveStore(store);
  emitToAdmins('admin:report_new', {
    ...report,
    reporterName: me.name,
  });
  res.status(201).json({ ok: true, reportId: report.id });
});

// ---- Super Admin Auth & Management Routes ----
app.get('/api/admin/bootstrap-status', (_req, res) => {
  res.json({
    needsSetup: !ENV_ADMIN_PASSCODE && !store.adminPasscodeHash,
    envPasscodeConfigured: Boolean(ENV_ADMIN_PASSCODE),
    superAdminPhone: SUPER_ADMIN_PHONE,
    superAdminEmail: SUPER_ADMIN_EMAIL,
    smsProviderConfigured: SMS_CONFIGURED,
    whatsappProviderConfigured: WHATSAPP_CONFIGURED,
    logoUrl: store.config.logoUrl,
    appName: store.config.appName,
    allowRegistrations: store.config.allowRegistrations,
  });
});

app.post('/api/admin/setup', (req, res) => {
  if (ENV_ADMIN_PASSCODE) {
    res.status(403).json({ error: 'تم ضبط كلمة مرور الإدارة عبر إعدادات الخادم (ADMIN_PASSCODE).' });
    return;
  }
  if (store.adminPasscodeHash) {
    res.status(409).json({ error: 'تم إعداد حساب المدير الرئيسي مسبقاً.' });
    return;
  }
  const passcode = String(req.body?.passcode || '').trim();
  const phone = normalizePhone(String(req.body?.phone || ''));
  if (phone !== SUPER_ADMIN_PHONE) {
    res.status(403).json({ error: 'رقم هاتف المدير الرئيسي غير مطابق.' });
    return;
  }
  if (passcode.length < 8 || passcode.length > 128) {
    res.status(400).json({ error: 'يجب أن تتكون كلمة مرور الإدارة من 8 أحرف على الأقل.' });
    return;
  }
  store.adminPasscodeHash = hashSecret(passcode);
  saveStore(store);

  const adminUser = store.users.find((u) => u.id === 'admin_super')!;
  const token = signToken({
    uid: adminUser.id,
    role: 'super_admin',
    exp: Date.now() + 24 * 60 * 60 * 1000,
  });
  res.status(201).json({
    token,
    user: toPublicUser(adminUser, adminUser.id, true),
  });
});

app.post('/api/admin/login', (req, res) => {
  const ip = getClientIp(req);
  if (!checkRateLimit(`adminlogin:${ip}`, 6, 15 * 60 * 1000)) {
    res.status(429).json({ error: 'تم قفل تسجيل دخول الإدارة مؤقتاً بسبب محاولات خاطئة متكررة.' });
    return;
  }
  const passcode = String(req.body?.passcode || '').trim();
  if (!passcode) {
    res.status(400).json({ error: 'يرجى إدخال كلمة مرور الإدارة.' });
    return;
  }
  let valid = false;
  if (ENV_ADMIN_PASSCODE) {
    valid = safeEqualStrings(passcode, ENV_ADMIN_PASSCODE);
  } else if (store.adminPasscodeHash) {
    valid = verifySecret(passcode, store.adminPasscodeHash);
  } else {
    res.status(400).json({ error: 'لم يتم إعداد كلمة مرور الإدارة بعد.' });
    return;
  }
  if (!valid) {
    res.status(401).json({ error: 'بيانات دخول الإدارة غير صحيحة.' });
    return;
  }
  const adminUser = store.users.find((u) => u.id === 'admin_super')!;
  adminUser.lastSeenAt = nowIso();
  saveStore(store);
  const token = signToken({
    uid: adminUser.id,
    role: 'super_admin',
    exp: Date.now() + 24 * 60 * 60 * 1000,
  });
  res.json({ token, user: toPublicUser(adminUser, adminUser.id, true) });
});

app.post('/api/admin/login-google', async (req, res) => {
  const ip = getClientIp(req);
  if (!checkRateLimit(`admingoogle:${ip}`, 10, 15 * 60 * 1000)) {
    res.status(429).json({ error: 'محاولات كثيرة جداً. يرجى الانتظار.' });
    return;
  }
  const idToken = String(req.body?.idToken || '').trim();
  if (!idToken || !firebaseConfig.apiKey) {
    res.status(400).json({ error: 'تعذر التحقق من رمز Google / Firebase.' });
    return;
  }
  try {
    const verifyRes = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(firebaseConfig.apiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken }),
      },
    );
    if (!verifyRes.ok) {
      res.status(401).json({ error: 'رمز المصادقة غير صالح أو منتهي الصلاحية.' });
      return;
    }
    const data = (await verifyRes.json()) as {
      users?: { email?: string; emailVerified?: boolean; localId?: string }[];
    };
    const fbUser = data.users?.[0];
    const email = fbUser?.email?.toLowerCase();
    if (!fbUser || !fbUser.emailVerified || !email || !ALLOWED_ADMIN_EMAILS.has(email)) {
      res.status(403).json({ error: 'هذا البريد غير مصرح له بالدخول إلى لوحة الإدارة.' });
      return;
    }
    const adminUser = store.users.find((u) => u.id === 'admin_super')!;
    adminUser.lastSeenAt = nowIso();
    saveStore(store);
    const token = signToken({
      uid: adminUser.id,
      role: 'super_admin',
      exp: Date.now() + 24 * 60 * 60 * 1000,
    });
    res.json({ token, user: toPublicUser(adminUser, adminUser.id, true), verifiedEmail: fbUser.email });
  } catch (err) {
    console.error('Google admin token verification error:', err);
    res.status(500).json({ error: 'حدث خطأ أثناء التحقق من حساب Google.' });
  }
});

app.get('/api/admin/overview', requireAdmin, (_req, res) => {
  res.json(buildAdminOverview());
});

app.post('/api/admin/requests/:id/approve', requireAdmin, (req, res) => {
  const item = store.requests.find((r) => r.id === req.params.id);
  if (!item) {
    res.status(404).json({ error: 'الطلب غير موجود.' });
    return;
  }
  item.status = 'approved';
  item.updatedAt = nowIso();
  saveStore(store);
  emitToAdmins('admin:request_updated', toRequestItem(item));
  res.json({ request: toRequestItem(item) });
});

app.post('/api/admin/requests/:id/reject', requireAdmin, (req, res) => {
  const item = store.requests.find((r) => r.id === req.params.id);
  if (!item) {
    res.status(404).json({ error: 'الطلب غير موجود.' });
    return;
  }
  item.status = 'rejected';
  item.otpHash = undefined;
  item.otpUsed = true;
  item.updatedAt = nowIso();
  saveStore(store);
  emitToAdmins('admin:request_updated', toRequestItem(item));
  res.json({ request: toRequestItem(item) });
});

app.post('/api/admin/requests/:id/generate-code', requireAdmin, (req, res) => {
  const item = store.requests.find((r) => r.id === req.params.id);
  if (!item) {
    res.status(404).json({ error: 'الطلب غير موجود.' });
    return;
  }
  if (item.status === 'rejected') {
    res.status(400).json({ error: 'لا يمكن إنشاء رمز لطلب مرفوض.' });
    return;
  }
  item.status = 'approved';
  const code = String(crypto.randomInt(100000, 999999));
  const expiresAtMs = Date.now() + store.config.otpExpiryMinutes * 60 * 1000;
  item.otpHash = hashSecret(code);
  item.otpExpiresAtMs = expiresAtMs;
  item.otpUsed = false;
  item.otpAttempts = 0;
  item.otpLockedUntilMs = undefined;
  item.updatedAt = nowIso();
  saveStore(store);

  emitToAdmins('admin:request_updated', toRequestItem(item));

  const messageText = `مرحباً ${item.name}، رمز التحقق الخاص بك في تطبيق ALSHUKRI PLUS هو: ${code} (صالح لمدة ${store.config.otpExpiryMinutes} دقيقة ولمرة واحدة فقط).`;
  const digitsOnly = item.phone.replace(/\+/g, '');

  // Plaintext code returned ONCE for manual admin handoff via SMS or WhatsApp
  res.json({
    code,
    phone: item.phone,
    name: item.name,
    expiresAtMs,
    messageText,
    whatsappUrl: `https://wa.me/${digitsOnly}?text=${encodeURIComponent(messageText)}`,
    smsUrl: `sms:${item.phone}?body=${encodeURIComponent(messageText)}`,
    deliveryMode: 'manual',
    request: toRequestItem(item),
  });
});

app.post('/api/admin/users/:id/generate-login-code', requireAdmin, (req, res) => {
  const user = store.users.find((u) => u.id === req.params.id);
  if (!user || user.role === 'super_admin') {
    res.status(404).json({ error: 'المستخدم غير موجود.' });
    return;
  }
  if (user.status === 'banned') {
    res.status(400).json({ error: 'يجب إلغاء حظر المستخدم قبل إصدار رمز دخول.' });
    return;
  }
  const ts = nowIso();
  let reqItem = store.requests.find(
    (r) => r.phone === user.phone && r.type === 'login' && (r.status === 'pending' || r.status === 'approved'),
  );
  if (!reqItem) {
    reqItem = {
      id: genId('req'),
      name: user.name,
      phone: user.phone,
      status: 'approved',
      type: 'login',
      targetUserId: user.id,
      otpAttempts: 0,
      createdAt: ts,
      updatedAt: ts,
    };
    store.requests.push(reqItem);
  }
  const code = String(crypto.randomInt(100000, 999999));
  const expiresAtMs = Date.now() + store.config.otpExpiryMinutes * 60 * 1000;
  reqItem.status = 'approved';
  reqItem.otpHash = hashSecret(code);
  reqItem.otpExpiresAtMs = expiresAtMs;
  reqItem.otpUsed = false;
  reqItem.otpAttempts = 0;
  reqItem.otpLockedUntilMs = undefined;
  reqItem.updatedAt = ts;
  saveStore(store);

  const messageText = `مرحباً ${user.name}، رمز الدخول الخاص بك في تطبيق ALSHUKRI PLUS هو: ${code} (صالح لمدة ${store.config.otpExpiryMinutes} دقيقة ولمرة واحدة فقط).`;
  const digitsOnly = user.phone.replace(/\+/g, '');

  res.json({
    code,
    phone: user.phone,
    name: user.name,
    expiresAtMs,
    messageText,
    whatsappUrl: `https://wa.me/${digitsOnly}?text=${encodeURIComponent(messageText)}`,
    smsUrl: `sms:${user.phone}?body=${encodeURIComponent(messageText)}`,
    deliveryMode: 'manual',
    request: toRequestItem(reqItem),
  });
});

app.post('/api/admin/users/:id/ban', requireAdmin, (req, res) => {
  const user = store.users.find((u) => u.id === req.params.id);
  if (!user || user.role === 'super_admin') {
    res.status(400).json({ error: 'لا يمكن حظر هذا الحساب.' });
    return;
  }
  user.status = 'banned';
  saveStore(store);
  disconnectUserSockets(user.id, 'تم حظر حسابك من قِبل الإدارة.');
  res.json({ user: toPublicUser(user, 'admin_super', true) });
});

app.post('/api/admin/users/:id/unban', requireAdmin, (req, res) => {
  const user = store.users.find((u) => u.id === req.params.id);
  if (!user) {
    res.status(404).json({ error: 'المستخدم غير موجود.' });
    return;
  }
  user.status = 'active';
  saveStore(store);
  res.json({ user: toPublicUser(user, 'admin_super', true) });
});

app.delete('/api/admin/groups/:id', requireAdmin, (req, res) => {
  const idx = store.conversations.findIndex((c) => c.id === req.params.id && c.type === 'group');
  if (idx === -1) {
    res.status(404).json({ error: 'المجموعة غير موجودة.' });
    return;
  }
  const conv = store.conversations[idx];
  const memberIds = conv.members.map((m) => m.userId);
  store.conversations.splice(idx, 1);
  store.messages = store.messages.filter((m) => m.conversationId !== conv.id);
  saveStore(store);
  emitToUsers(memberIds, 'conversation:removed', { conversationId: conv.id });
  res.json({ ok: true });
});

app.patch('/api/admin/reports/:id', requireAdmin, (req, res) => {
  const report = store.reports.find((r) => r.id === req.params.id);
  if (!report) {
    res.status(404).json({ error: 'البلاغ غير موجود.' });
    return;
  }
  const allowed = ['open', 'reviewed', 'resolved', 'dismissed'];
  if (!allowed.includes(req.body?.status)) {
    res.status(400).json({ error: 'حالة البلاغ غير صالحة.' });
    return;
  }
  report.status = req.body.status;
  saveStore(store);
  res.json({ report });
});

const AdminConfigSchema = z.object({
  appName: z.string().trim().min(2).max(80).optional(),
  logoUrl: z.string().trim().max(600).optional(),
  allowRegistrations: z.boolean().optional(),
  otpExpiryMinutes: z.number().min(2).max(60).optional(),
  maxFileSizeMb: z.number().min(1).max(25).optional(),
});

app.patch('/api/admin/config', requireAdmin, (req, res) => {
  const parsed = AdminConfigSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'إعدادات غير صالحة.' });
    return;
  }
  if (parsed.data.logoUrl !== undefined && !isSafeUrl(parsed.data.logoUrl)) {
    res.status(400).json({ error: 'رابط الشعار غير صالح.' });
    return;
  }
  store.config = {
    ...store.config,
    ...parsed.data,
    updatedAt: nowIso(),
  };
  saveStore(store);
  res.json({ config: store.config });
});

app.post('/api/admin/upload-logo', requireAdmin, (req: AuthedRequest, res: Response) => {
  logoUpload.single('file')(req, res, (err) => {
    if (err || !req.file) {
      res.status(400).json({ error: err?.message || 'تعذر رفع ملف الشعار.' });
      return;
    }
    const url = `/api/media/${req.file.filename}`;
    store.config.logoUrl = url;
    store.config.updatedAt = nowIso();
    saveStore(store);
    res.json({ logoUrl: url, config: store.config });
  });
});

// ---- HTTP + WebSocket Server + Vite Integration ----
async function startServer() {
  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: '/ws' });

  wss.on('connection', (ws) => {
    let authedUserId: string | null = null;
    let isAdmin = false;

    const authTimeout = setTimeout(() => {
      if (!authedUserId) ws.close(4001, 'auth timeout');
    }, 10000);

    ws.on('message', (raw) => {
      try {
        const msg = JSON.parse(raw.toString()) as { type?: string; token?: string; conversationId?: string };
        if (msg.type === 'auth') {
          const payload = verifyToken(msg.token);
          if (!payload) {
            ws.close(4001, 'unauthorized');
            return;
          }
          const user = store.users.find((u) => u.id === payload.uid);
          if (!user || (user.status === 'banned' && user.role !== 'super_admin')) {
            ws.close(4003, 'forbidden');
            return;
          }
          clearTimeout(authTimeout);
          authedUserId = user.id;
          isAdmin = user.role === 'super_admin';
          if (!userSockets.has(user.id)) userSockets.set(user.id, new Set());
          userSockets.get(user.id)!.add(ws);
          if (isAdmin) adminSockets.add(ws);
          user.lastSeenAt = nowIso();
          sendJson(ws, { event: 'auth:ok', data: { userId: user.id, role: user.role } });
          broadcastPresence(user.id, true);
          return;
        }
        if (!authedUserId) return;
        if (msg.type === 'typing' && msg.conversationId) {
          const conv = store.conversations.find((c) => c.id === msg.conversationId);
          if (conv && conv.members.some((m) => m.userId === authedUserId)) {
            const sender = store.users.find((u) => u.id === authedUserId);
            emitToUsers(
              conv.members.map((m) => m.userId).filter((uid) => uid !== authedUserId),
              'typing:update',
              { conversationId: conv.id, userId: authedUserId, name: sender?.name || '' },
            );
          }
        }
      } catch {
        // Ignore malformed client frames
      }
    });

    ws.on('close', () => {
      clearTimeout(authTimeout);
      if (authedUserId) {
        const set = userSockets.get(authedUserId);
        if (set) {
          set.delete(ws);
          if (set.size === 0) {
            userSockets.delete(authedUserId);
            const user = store.users.find((u) => u.id === authedUserId);
            if (user) {
              user.lastSeenAt = nowIso();
              saveStore(store);
            }
            broadcastPresence(authedUserId, false);
          }
        }
      }
      if (isAdmin) adminSockets.delete(ws);
    });
  });

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`ALSHUKRI PLUS server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Server boot error:', err);
  process.exit(1);
});
