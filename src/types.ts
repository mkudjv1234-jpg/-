export type UserRole = 'user' | 'super_admin';
export type UserAccountStatus = 'active' | 'banned';
export type RequestStatus = 'pending' | 'approved' | 'rejected' | 'verified';
export type MessageKind = 'text' | 'image' | 'video' | 'file';
export type DeliveryStatus = 'sent' | 'delivered' | 'read';
export type PrivacyLevel = 'all' | 'contacts' | 'only_me';
export type MemberRole = 'owner' | 'admin' | 'member';
export type ReportStatus = 'open' | 'reviewed' | 'resolved' | 'dismissed';

export interface PublicUser {
  id: string;
  name: string;
  phone?: string;
  bio: string;
  avatarUrl: string;
  role: UserRole;
  status: UserAccountStatus;
  isOnline: boolean;
  lastSeenAt: string;
  hasPin?: boolean;
  privacy: {
    showPhone: boolean;
    showLastSeen: boolean;
    showReadReceipts: boolean;
    statusPrivacy: PrivacyLevel;
  };
  createdAt: string;
}

export interface ConversationMemberInfo {
  userId: string;
  name: string;
  avatarUrl: string;
  role: MemberRole;
  isOnline: boolean;
  phone?: string;
}

export interface ChatMessage {
  id: string;
  conversationId: string;
  senderId: string;
  senderName: string;
  kind: MessageKind;
  text: string;
  mediaUrl?: string;
  fileName?: string;
  fileSize?: number;
  deleted: boolean;
  status: DeliveryStatus;
  createdAt: string;
}

export interface ConversationSummary {
  id: string;
  type: 'direct' | 'group';
  title: string;
  avatarUrl: string;
  onlyAdminsSend: boolean;
  createdBy: string;
  myRole: MemberRole;
  members: ConversationMemberInfo[];
  lastMessage: {
    text: string;
    kind: MessageKind;
    senderName: string;
    createdAt: string;
    deleted: boolean;
    status: DeliveryStatus;
    senderId: string;
  } | null;
  unreadCount: number;
  updatedAt: string;
}

export interface StatusViewer {
  userId: string;
  name: string;
  viewedAt: string;
}

export interface StatusItem {
  id: string;
  authorId: string;
  authorName: string;
  authorAvatarUrl: string;
  kind: 'text' | 'image' | 'video';
  text: string;
  mediaUrl?: string;
  bgTone?: string;
  privacy: PrivacyLevel;
  createdAt: string;
  expiresAtMs: number;
  views: StatusViewer[];
  viewedByMe: boolean;
}

export interface RegistrationRequestItem {
  id: string;
  name: string;
  phone: string;
  status: RequestStatus;
  type: 'register' | 'login';
  hasActiveCode: boolean;
  codeExpiresAtMs?: number;
  attempts: number;
  createdAt: string;
  updatedAt: string;
}

export interface ReportItem {
  id: string;
  reporterId: string;
  reporterName: string;
  targetType: 'user' | 'group' | 'message' | 'status';
  targetId: string;
  targetLabel: string;
  reason: string;
  status: ReportStatus;
  createdAt: string;
}

export interface AppConfig {
  appName: string;
  logoUrl: string;
  allowRegistrations: boolean;
  otpExpiryMinutes: number;
  maxFileSizeMb: number;
  updatedAt: string;
}

export interface AdminBootstrapStatus {
  needsSetup: boolean;
  envPasscodeConfigured: boolean;
  superAdminPhone: string;
  superAdminEmail: string;
  smsProviderConfigured: boolean;
  whatsappProviderConfigured: boolean;
  logoUrl: string;
  appName: string;
  allowRegistrations: boolean;
}

export interface AdminOverviewData {
  stats: {
    totalUsers: number;
    activeUsers: number;
    bannedUsers: number;
    pendingRequests: number;
    totalGroups: number;
    openReports: number;
    onlineNow: number;
  };
  requests: RegistrationRequestItem[];
  users: PublicUser[];
  groups: ConversationSummary[];
  reports: ReportItem[];
  config: AppConfig;
  providers: {
    smsConfigured: boolean;
    whatsappConfigured: boolean;
    firebaseProjectId: string;
  };
}

export interface AppNotification {
  id: string;
  title: string;
  body: string;
  conversationId?: string;
  createdAt: string;
  read: boolean;
}
