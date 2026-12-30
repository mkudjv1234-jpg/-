import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Bell, CircleDot, MessageSquare, ShieldCheck, User } from 'lucide-react';
import { apiRequest, getSessionToken, setSessionToken } from './lib/api';
import { AuthGate } from './components/AuthGate';
import { AdminDashboard } from './components/AdminDashboard';
import { BrandLogo, UserAvatar } from './components/BrandLogo';
import { ChatWorkspace } from './components/ChatWorkspace';
import { ErrorBoundary } from './components/ErrorBoundary';
import { OfflineIndicator } from './components/PWAInstall';
import { ProfileSettingsView } from './components/ProfileSettingsView';
import { StatusesView } from './components/StatusesView';
import {
  AppConfig,
  AppNotification,
  ChatMessage,
  ConversationSummary,
  PublicUser,
  StatusItem,
} from './types';

type AppTab = 'chats' | 'statuses' | 'profile' | 'admin';

function MainApp() {
  const [publicConfig, setPublicConfig] = useState<{ appName: string; logoUrl: string }>({
    appName: 'ALSHUKRI PLUS',
    logoUrl: '',
  });
  const [user, setUser] = useState<PublicUser | null>(null);
  const [tab, setTab] = useState<AppTab>('chats');
  const [conversations, setConversations] = useState<ConversationSummary[]>([]);
  const [activeConversationId, setActiveConversationId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [statuses, setStatuses] = useState<StatusItem[]>([]);
  const [typingMap, setTypingMap] = useState<Record<string, string>>({});
  const [toast, setToast] = useState<string>('');
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [showNotifications, setShowNotifications] = useState(false);

  const wsRef = useRef<WebSocket | null>(null);
  const activeConvRef = useRef<string | null>(null);
  activeConvRef.current = activeConversationId;

  const notify = useCallback((msg: string) => {
    setToast(msg);
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(''), 4000);
    return () => clearTimeout(t);
  }, [toast]);

  useEffect(() => {
    apiRequest<{ appName: string; logoUrl: string }>('/api/public/config')
      .then((cfg) => setPublicConfig({ appName: cfg.appName, logoUrl: cfg.logoUrl }))
      .catch(() => {});
  }, []);

  const refreshConversations = useCallback(async () => {
    if (!getSessionToken()) return;
    try {
      const res = await apiRequest<{ conversations: ConversationSummary[] }>('/api/conversations');
      setConversations(res.conversations);
    } catch {
      // Ignore
    }
  }, []);

  const refreshStatuses = useCallback(async () => {
    if (!getSessionToken()) return;
    try {
      const res = await apiRequest<{ statuses: StatusItem[] }>('/api/statuses');
      setStatuses(res.statuses);
    } catch {
      // Ignore
    }
  }, []);

  const loadMessages = useCallback(async (conversationId: string) => {
    try {
      const res = await apiRequest<{ messages: ChatMessage[] }>(
        `/api/conversations/${conversationId}/messages`,
      );
      setMessages(res.messages);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'تعذر تحميل الرسائل.');
    }
  }, [notify]);

  useEffect(() => {
    if (!user) return;
    void refreshConversations();
    void refreshStatuses();
  }, [user, refreshConversations, refreshStatuses]);

  useEffect(() => {
    if (!activeConversationId || !user) {
      setMessages([]);
      return;
    }
    void loadMessages(activeConversationId);
  }, [activeConversationId, user, loadMessages]);

  // Real-time WebSocket connection
  useEffect(() => {
    if (!user) return;
    const token = getSessionToken();
    if (!token) return;

    let cancelled = false;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;

    const connect = () => {
      if (cancelled) return;
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const ws = new WebSocket(`${proto}//${window.location.host}/ws`);
      wsRef.current = ws;

      ws.onopen = () => {
        ws.send(JSON.stringify({ type: 'auth', token }));
      };

      ws.onmessage = (evt) => {
        try {
          const payload = JSON.parse(evt.data) as { event: string; data: unknown };
          if (payload.event === 'message:new') {
            const msg = payload.data as ChatMessage;
            if (msg.conversationId === activeConvRef.current) {
              setMessages((prev) => (prev.some((m) => m.id === msg.id) ? prev : [...prev, msg]));
              if (msg.senderId !== user.id) {
                void apiRequest(`/api/conversations/${msg.conversationId}/read`, { method: 'POST' });
              }
            }
          } else if (payload.event === 'message:status') {
            const st = payload.data as {
              conversationId: string;
              messageIds: string[];
              status: 'delivered' | 'read';
            };
            if (st.conversationId === activeConvRef.current) {
              setMessages((prev) =>
                prev.map((m) =>
                  st.messageIds.includes(m.id) ? { ...m, status: st.status } : m,
                ),
              );
            }
          } else if (payload.event === 'message:deleted') {
            const del = payload.data as { conversationId: string; messageId: string };
            if (del.conversationId === activeConvRef.current) {
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === del.messageId
                    ? { ...m, deleted: true, text: 'تم حذف هذه الرسالة', mediaUrl: undefined }
                    : m,
                ),
              );
            }
            void refreshConversations();
          } else if (
            payload.event === 'conversation:created' ||
            payload.event === 'conversation:updated'
          ) {
            void refreshConversations();
          } else if (payload.event === 'conversation:removed') {
            const rm = payload.data as { conversationId: string };
            setConversations((prev) => prev.filter((c) => c.id !== rm.conversationId));
            if (activeConvRef.current === rm.conversationId) {
              setActiveConversationId(null);
            }
          } else if (payload.event === 'typing:update') {
            const tp = payload.data as { conversationId: string; name: string };
            setTypingMap((prev) => ({
              ...prev,
              [tp.conversationId]: `${tp.name} يكتب الآن...`,
            }));
            setTimeout(() => {
              setTypingMap((prev) => {
                const next = { ...prev };
                delete next[tp.conversationId];
                return next;
              });
            }, 3000);
          } else if (
            payload.event === 'status:new' ||
            payload.event === 'status:deleted' ||
            payload.event === 'status:viewed'
          ) {
            void refreshStatuses();
          } else if (payload.event === 'notification:new') {
            const ntf = payload.data as AppNotification;
            setNotifications((prev) => [ntf, ...prev].slice(0, 20));
            if (ntf.conversationId !== activeConvRef.current) {
              notify(`${ntf.title}: ${ntf.body}`);
            }
          } else if (payload.event === 'admin:request_updated') {
            notify('تم تحديث طلب تسجيل جديد في لوحة الإدارة.');
          } else if (payload.event === 'admin:report_new') {
            notify('وصل بلاغ جديد إلى لوحة الإدارة.');
          } else if (payload.event === 'user:banned') {
            setSessionToken(null);
            setUser(null);
            notify('تم حظر هذا الحساب من قِبل الإدارة.');
          }
        } catch {
          // Ignore malformed message
        }
      };

      ws.onclose = () => {
        if (!cancelled) {
          reconnectTimer = setTimeout(connect, 3000);
        }
      };
    };

    connect();
    return () => {
      cancelled = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      wsRef.current?.close();
    };
  }, [user, notify, refreshConversations, refreshStatuses]);

  const handleAuthenticated = (authedUser: PublicUser, token: string) => {
    setSessionToken(token);
    setUser(authedUser);
    setTab(authedUser.role === 'super_admin' ? 'admin' : 'chats');
  };

  const handleLogout = () => {
    wsRef.current?.close();
    setSessionToken(null);
    setUser(null);
    setConversations([]);
    setActiveConversationId(null);
    setMessages([]);
    setStatuses([]);
    setNotifications([]);
  };

  const handleSendTyping = (conversationId: string) => {
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: 'typing', conversationId }));
    }
  };

  const handleConfigUpdated = (cfg: AppConfig) => {
    setPublicConfig({ appName: cfg.appName, logoUrl: cfg.logoUrl });
  };

  if (!user) {
    return (
      <>
        <AuthGate
          logoUrl={publicConfig.logoUrl}
          appName={publicConfig.appName}
          onAuthenticated={handleAuthenticated}
        />
        <OfflineIndicator />
      </>
    );
  }

  const totalUnread = conversations.reduce((sum, c) => sum + c.unreadCount, 0);
  const unreadNotifs = notifications.filter((n) => !n.read).length;

  const navItems: { id: AppTab; label: string; icon: React.ReactNode; badge?: number }[] = [
    { id: 'chats', label: 'المحادثات', icon: <MessageSquare className="w-5 h-5" />, badge: totalUnread },
    { id: 'statuses', label: 'الحالات', icon: <CircleDot className="w-5 h-5" /> },
    { id: 'profile', label: 'حسابي', icon: <User className="w-5 h-5" /> },
    ...(user.role === 'super_admin'
      ? [{ id: 'admin' as AppTab, label: 'الإدارة', icon: <ShieldCheck className="w-5 h-5" /> }]
      : []),
  ];

  return (
    <div dir="rtl" className="h-[100dvh] flex flex-col lg:flex-row bg-[#08080A] text-[#E6E8EC] overflow-hidden">
      {/* Desktop Navigation Rail */}
      <aside className="hidden lg:flex w-[84px] xl:w-[220px] shrink-0 flex-col border-l border-[#1E1E26] bg-[#0B0B0F] justify-between p-3 xl:p-4">
        <div className="space-y-6">
          <div className="px-1">
            <BrandLogo logoUrl={publicConfig.logoUrl} appName={publicConfig.appName} size="sm" showWordmark={false} />
            <div
              dir="ltr"
              className="hidden xl:block mt-2 text-xs tracking-[0.18em] silver-gradient-text font-semibold"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              {publicConfig.appName}
            </div>
          </div>

          <nav className="space-y-1.5">
            {navItems.map((item) => {
              const active = tab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setTab(item.id)}
                  className={`w-full h-11 px-3 rounded-xl flex items-center justify-center xl:justify-between gap-2.5 text-sm transition-colors ${
                    active
                      ? 'bg-[#1D1D26] text-[#F1F3F6] border border-[#323240]'
                      : 'text-[#8F96A3] hover:text-[#E6E8EC] hover:bg-[#131319] border border-transparent'
                  }`}
                >
                  <span className="flex items-center gap-2.5">
                    {item.icon}
                    <span className="hidden xl:inline whitespace-nowrap">{item.label}</span>
                  </span>
                  {item.badge && item.badge > 0 ? (
                    <span className="hidden xl:flex min-w-[20px] h-5 px-1.5 rounded-full bg-[#E6E8EC] text-[#09090C] text-[11px] font-semibold items-center justify-center tabular-nums">
                      {item.badge}
                    </span>
                  ) : null}
                </button>
              );
            })}
          </nav>
        </div>

        <div className="space-y-2 border-t border-[#1D1D26] pt-3">
          <button
            type="button"
            onClick={() => {
              setShowNotifications((v) => !v);
              setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
            }}
            className="w-full h-10 px-3 rounded-xl flex items-center justify-center xl:justify-between gap-2 text-xs text-[#A4AAB6] hover:bg-[#131319]"
          >
            <span className="flex items-center gap-2">
              <Bell className="w-4 h-4" />
              <span className="hidden xl:inline">الإشعارات</span>
            </span>
            {unreadNotifs > 0 && (
              <span className="tabular-nums text-[#F1F3F6] font-semibold">{unreadNotifs}</span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setTab('profile')}
            className="w-full p-2 rounded-xl flex items-center justify-center xl:justify-start gap-2.5 hover:bg-[#131319]"
          >
            <UserAvatar name={user.name} url={user.avatarUrl} size="xs" online={user.isOnline} />
            <span className="hidden xl:block text-xs text-[#E6E8EC] truncate">{user.name}</span>
          </button>
        </div>
      </aside>

      {/* Main Content Area */}
      <main className="flex-1 min-w-0 min-h-0 overflow-hidden">
        {tab === 'chats' && (
          <ChatWorkspace
            me={user}
            conversations={conversations}
            activeConversationId={activeConversationId}
            messages={messages}
            typingText={activeConversationId ? typingMap[activeConversationId] || '' : ''}
            onSelectConversation={setActiveConversationId}
            onMessagesChange={setMessages}
            onRefreshConversations={refreshConversations}
            onSendTyping={handleSendTyping}
            onNotify={notify}
          />
        )}
        {tab === 'statuses' && (
          <StatusesView
            me={user}
            statuses={statuses}
            onRefresh={refreshStatuses}
            onNotify={notify}
          />
        )}
        {tab === 'profile' && (
          <ProfileSettingsView
            me={user}
            onUpdated={setUser}
            onLogout={handleLogout}
            onNotify={notify}
          />
        )}
        {tab === 'admin' && user.role === 'super_admin' && (
          <AdminDashboard onConfigUpdated={handleConfigUpdated} onNotify={notify} />
        )}
      </main>

      {/* Mobile Bottom Thumb-Zone Navigation (Hidden when inside an active chat) */}
      {!(tab === 'chats' && activeConversationId) && (
        <nav
          className="lg:hidden fixed bottom-0 left-0 right-0 z-30 bg-[#0C0C10]/95 backdrop-blur-md border-t border-[#1E1E26] pb-safe"
          aria-label="التنقل الرئيسي"
        >
          <div className={`grid ${navItems.length === 4 ? 'grid-cols-4' : 'grid-cols-3'} h-16 items-center`}>
            {navItems.map((item) => {
              const active = tab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setTab(item.id)}
                  className={`flex flex-col items-center justify-center gap-1 min-h-[44px] ${
                    active ? 'text-[#F1F3F6]' : 'text-[#757C8A]'
                  }`}
                >
                  {item.icon}
                  <span className="text-[10px] font-medium">{item.label}</span>
                </button>
              );
            })}
          </div>
        </nav>
      )}

      {/* Notifications Drawer */}
      {showNotifications && (
        <div className="fixed bottom-16 left-4 lg:right-24 xl:right-60 z-40 w-72 rounded-2xl border border-[#2C2C38] bg-[#131318] shadow-2xl overflow-hidden">
          <div className="px-4 py-3 border-b border-[#22222B] flex items-center justify-between text-xs font-semibold text-[#F1F3F6]">
            <span>الإشعارات</span>
            <button type="button" onClick={() => setShowNotifications(false)} className="text-[#8F96A3]">
              إغلاق
            </button>
          </div>
          <div className="max-h-72 overflow-y-auto divide-y divide-[#1D1D26]">
            {notifications.length === 0 ? (
              <div className="p-5 text-center text-xs text-[#6E7482]">لا توجد إشعارات جديدة.</div>
            ) : (
              notifications.map((n) => (
                <button
                  key={n.id}
                  type="button"
                  onClick={() => {
                    if (n.conversationId) {
                      setTab('chats');
                      setActiveConversationId(n.conversationId);
                    }
                    setShowNotifications(false);
                  }}
                  className="w-full p-3.5 text-right hover:bg-[#1A1A22]"
                >
                  <div className="text-xs font-semibold text-[#F1F3F6]">{n.title}</div>
                  <div className="mt-0.5 text-xs text-[#8F96A3] truncate">{n.body}</div>
                </button>
              ))
            )}
          </div>
        </div>
      )}

      {/* Toast Notification */}
      {toast && (
        <div className="fixed top-4 left-1/2 -translate-x-1/2 z-50 max-w-sm rounded-xl border border-[#3C3E4A] bg-[#16161E] px-4 py-2.5 text-xs text-[#F1F3F6] shadow-2xl text-center">
          {toast}
        </div>
      )}

      <OfflineIndicator />
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <MainApp />
    </ErrorBoundary>
  );
}
