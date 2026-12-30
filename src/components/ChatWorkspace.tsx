import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  Check,
  CheckCheck,
  FileText,
  Flag,
  Paperclip,
  Plus,
  Search,
  Send,
  Settings,
  Shield,
  Trash2,
  UserMinus,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { apiRequest, formatRelativeArabic, formatTimeArabic, uploadMediaFile } from '../lib/api';
import { ChatMessage, ConversationSummary, PublicUser } from '../types';
import { UserAvatar } from './BrandLogo';

interface ChatWorkspaceProps {
  me: PublicUser;
  conversations: ConversationSummary[];
  activeConversationId: string | null;
  messages: ChatMessage[];
  typingText: string;
  onSelectConversation: (id: string | null) => void;
  onMessagesChange: (updater: (prev: ChatMessage[]) => ChatMessage[]) => void;
  onRefreshConversations: () => void;
  onSendTyping: (conversationId: string) => void;
  onNotify: (msg: string) => void;
}

export const ChatWorkspace: React.FC<ChatWorkspaceProps> = ({
  me,
  conversations,
  activeConversationId,
  messages,
  typingText,
  onSelectConversation,
  onMessagesChange,
  onRefreshConversations,
  onSendTyping,
  onNotify,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<PublicUser[]>([]);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [showNewGroup, setShowNewGroup] = useState(false);
  const [showGroupInfo, setShowGroupInfo] = useState(false);
  const [showReport, setShowReport] = useState<{
    targetType: 'user' | 'group' | 'message';
    targetId: string;
    targetLabel: string;
  } | null>(null);
  const [reportReason, setReportReason] = useState('');

  // New group modal
  const [groupTitle, setGroupTitle] = useState('');
  const [groupOnlyAdmins, setGroupOnlyAdmins] = useState(false);
  const [allUsers, setAllUsers] = useState<PublicUser[]>([]);
  const [selectedMembers, setSelectedMembers] = useState<string[]>([]);

  // Edit group info
  const [editTitle, setEditTitle] = useState('');
  const [editOnlyAdmins, setEditOnlyAdmins] = useState(false);
  const [addMemberId, setAddMemberId] = useState('');

  const fileInputRef = useRef<HTMLInputElement>(null);
  const groupAvatarInputRef = useRef<HTMLInputElement>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const typingCooldownRef = useRef(0);

  const activeConv = conversations.find((c) => c.id === activeConversationId) || null;
  const canManageGroup =
    activeConv?.type === 'group' &&
    (me.role === 'super_admin' || activeConv.myRole === 'owner' || activeConv.myRole === 'admin');
  const canSendInActive =
    !activeConv ||
    activeConv.type === 'direct' ||
    !activeConv.onlyAdminsSend ||
    canManageGroup;

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, activeConversationId]);

  useEffect(() => {
    if (activeConv?.type === 'group') {
      setEditTitle(activeConv.title);
      setEditOnlyAdmins(activeConv.onlyAdminsSend);
    }
  }, [activeConv?.id, activeConv?.title, activeConv?.onlyAdminsSend, activeConv?.type]);

  useEffect(() => {
    if (!searchQuery.trim()) {
      setSearchResults([]);
      return;
    }
    const timer = setTimeout(() => {
      apiRequest<{ users: PublicUser[] }>(`/api/users/search?q=${encodeURIComponent(searchQuery)}`)
        .then((res) => setSearchResults(res.users))
        .catch(() => {});
    }, 220);
    return () => clearTimeout(timer);
  }, [searchQuery]);

  const loadUsersForGroup = async () => {
    try {
      const res = await apiRequest<{ users: PublicUser[] }>('/api/users/search?q=');
      setAllUsers(res.users);
    } catch {
      // Ignore
    }
  };

  const handleOpenNewGroup = () => {
    setShowNewGroup(true);
    void loadUsersForGroup();
  };

  const handleOpenGroupInfo = () => {
    setShowGroupInfo(true);
    void loadUsersForGroup();
  };

  const startDirectChat = async (targetUserId: string) => {
    try {
      const res = await apiRequest<{ conversation: ConversationSummary }>('/api/conversations/direct', {
        method: 'POST',
        body: JSON.stringify({ targetUserId }),
      });
      setSearchQuery('');
      setSearchResults([]);
      onRefreshConversations();
      onSelectConversation(res.conversation.id);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'تعذر بدء المحادثة.');
    }
  };

  const handleCreateGroup = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await apiRequest<{ conversation: ConversationSummary }>('/api/conversations/group', {
        method: 'POST',
        body: JSON.stringify({
          title: groupTitle,
          memberIds: selectedMembers,
          onlyAdminsSend: groupOnlyAdmins,
        }),
      });
      setShowNewGroup(false);
      setGroupTitle('');
      setGroupOnlyAdmins(false);
      setSelectedMembers([]);
      onRefreshConversations();
      onSelectConversation(res.conversation.id);
      onNotify('تم إنشاء المجموعة بنجاح.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'تعذر إنشاء المجموعة.');
    }
  };

  const handleSendText = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeConv || !draft.trim() || sending) return;
    setSending(true);
    const text = draft.trim();
    setDraft('');
    try {
      const res = await apiRequest<{ message: ChatMessage }>(
        `/api/conversations/${activeConv.id}/messages`,
        {
          method: 'POST',
          body: JSON.stringify({ kind: 'text', text }),
        },
      );
      onMessagesChange((prev) =>
        prev.some((m) => m.id === res.message.id) ? prev : [...prev, res.message],
      );
      onRefreshConversations();
    } catch (err) {
      setDraft(text);
      onNotify(err instanceof Error ? err.message : 'تعذر إرسال الرسالة.');
    } finally {
      setSending(false);
    }
  };

  const handleFileSend = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !activeConv) return;
    e.target.value = '';
    setUploading(true);
    try {
      const up = await uploadMediaFile(file);
      const res = await apiRequest<{ message: ChatMessage }>(
        `/api/conversations/${activeConv.id}/messages`,
        {
          method: 'POST',
          body: JSON.stringify({
            kind: up.kind,
            text: draft.trim(),
            mediaUrl: up.url,
            fileName: up.fileName,
            fileSize: up.fileSize,
          }),
        },
      );
      setDraft('');
      onMessagesChange((prev) =>
        prev.some((m) => m.id === res.message.id) ? prev : [...prev, res.message],
      );
      onRefreshConversations();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'تعذر إرسال الملف.');
    } finally {
      setUploading(false);
    }
  };

  const handleDeleteMessage = async (messageId: string) => {
    try {
      await apiRequest(`/api/messages/${messageId}`, { method: 'DELETE' });
      onMessagesChange((prev) =>
        prev.map((m) => (m.id === messageId ? { ...m, deleted: true, text: 'تم حذف هذه الرسالة', mediaUrl: undefined } : m)),
      );
      onRefreshConversations();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'تعذر حذف الرسالة.');
    }
  };

  const handleUpdateGroup = async () => {
    if (!activeConv) return;
    try {
      await apiRequest(`/api/conversations/${activeConv.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ title: editTitle, onlyAdminsSend: editOnlyAdmins }),
      });
      onRefreshConversations();
      onNotify('تم تحديث إعدادات المجموعة.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'تعذر تحديث المجموعة.');
    }
  };

  const handleGroupAvatarUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !activeConv) return;
    try {
      const up = await uploadMediaFile(file);
      if (up.kind !== 'image') {
        onNotify('يرجى اختيار صورة صالحة.');
        return;
      }
      await apiRequest(`/api/conversations/${activeConv.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ avatarUrl: up.url }),
      });
      onRefreshConversations();
      onNotify('تم تحديث صورة المجموعة.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'تعذر رفع صورة المجموعة.');
    }
  };

  const handleAddMember = async () => {
    if (!activeConv || !addMemberId) return;
    try {
      await apiRequest(`/api/conversations/${activeConv.id}/members`, {
        method: 'POST',
        body: JSON.stringify({ userId: addMemberId }),
      });
      setAddMemberId('');
      onRefreshConversations();
      onNotify('تمت إضافة العضو.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'تعذر إضافة العضو.');
    }
  };

  const handleToggleMemberRole = async (memberId: string, currentRole: string) => {
    if (!activeConv) return;
    try {
      await apiRequest(`/api/conversations/${activeConv.id}/members/${memberId}`, {
        method: 'PATCH',
        body: JSON.stringify({ role: currentRole === 'admin' ? 'member' : 'admin' }),
      });
      onRefreshConversations();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'تعذر تعديل الدور.');
    }
  };

  const handleRemoveMember = async (memberId: string) => {
    if (!activeConv) return;
    try {
      await apiRequest(`/api/conversations/${activeConv.id}/members/${memberId}`, {
        method: 'DELETE',
      });
      if (memberId === me.id) {
        setShowGroupInfo(false);
        onSelectConversation(null);
      }
      onRefreshConversations();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'تعذر إزالة العضو.');
    }
  };

  const handleSubmitReport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!showReport) return;
    try {
      await apiRequest('/api/reports', {
        method: 'POST',
        body: JSON.stringify({
          targetType: showReport.targetType,
          targetId: showReport.targetId,
          targetLabel: showReport.targetLabel,
          reason: reportReason,
        }),
      });
      setShowReport(null);
      setReportReason('');
      onNotify('تم إرسال البلاغ إلى الإدارة للمراجعة.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'تعذر إرسال البلاغ.');
    }
  };

  const filteredConversations = conversations.filter((c) => {
    if (!searchQuery.trim()) return true;
    return c.title.toLowerCase().includes(searchQuery.toLowerCase());
  });

  const otherDirectUser =
    activeConv?.type === 'direct'
      ? activeConv.members.find((m) => m.userId !== me.id) || activeConv.members[0]
      : null;

  const renderTicks = (status: ChatMessage['status']) => {
    if (status === 'read') return <CheckCheck className="w-3.5 h-3.5 text-[#F1F3F6]" />;
    if (status === 'delivered') return <CheckCheck className="w-3.5 h-3.5 text-[#8F96A3]" />;
    return <Check className="w-3.5 h-3.5 text-[#6E7482]" />;
  };

  return (
    <div className="h-full flex overflow-hidden">
      {/* Conversations List Pane */}
      <section
        className={`w-full lg:w-80 xl:w-96 shrink-0 border-l border-[#202029] bg-[#0C0C10] flex flex-col ${
          activeConversationId ? 'hidden lg:flex' : 'flex'
        }`}
      >
        <div className="p-4 border-b border-[#1E1E26] space-y-3">
          <div className="flex items-center justify-between">
            <h1 className="text-lg font-semibold text-[#F1F3F6]">المحادثات</h1>
            <button
              type="button"
              onClick={handleOpenNewGroup}
              className="h-9 px-3 rounded-xl border border-[#323240] bg-[#16161D] text-xs font-medium text-[#E6E8EC] hover:border-[#8F96A3] flex items-center gap-1.5 whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>مجموعة جديدة</span>
            </button>
          </div>
          <div className="relative">
            <Search className="w-4 h-4 text-[#6E7482] absolute right-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="ابحث عن محادثة أو مستخدم..."
              className="w-full h-10 rounded-xl bg-[#131318] border border-[#252530] pr-9 pl-3 text-sm text-[#F1F3F6] placeholder:text-[#5F6673] focus:outline-none focus:border-[#7B8290]"
            />
          </div>
        </div>

        <div className="flex-1 overflow-y-auto pb-20 lg:pb-4">
          {searchResults.length > 0 && (
            <div className="border-b border-[#1F1F28] py-2">
              <div className="px-4 py-1 text-xs text-[#8F96A3]">بدء محادثة جديدة</div>
              {searchResults.map((u) => (
                <button
                  key={u.id}
                  type="button"
                  onClick={() => startDirectChat(u.id)}
                  className="w-full px-4 py-2.5 flex items-center gap-3 hover:bg-[#15151C] text-right transition-colors"
                >
                  <UserAvatar name={u.name} url={u.avatarUrl} size="sm" online={u.isOnline} />
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-medium text-[#F1F3F6] truncate">{u.name}</div>
                    <div className="text-xs text-[#6E7482] truncate">
                      {u.phone ? <span dir="ltr" className="font-mono">{u.phone}</span> : u.bio || 'عضو مفعّل'}
                    </div>
                  </div>
                </button>
              ))}
            </div>
          )}

          {filteredConversations.length === 0 ? (
            <div className="p-8 text-center">
              <p className="text-sm text-[#8F96A3]">لا توجد محادثات بعد.</p>
              <p className="mt-1.5 text-xs text-[#636976]">
                ابحث عن اسم عضو مفعّل في الأعلى لبدء محادثة خاصة أو أنشئ مجموعة جديدة.
              </p>
            </div>
          ) : (
            filteredConversations.map((conv) => {
              const isActive = conv.id === activeConversationId;
              const isOnline =
                conv.type === 'direct' &&
                conv.members.some((m) => m.userId !== me.id && m.isOnline);
              return (
                <button
                  key={conv.id}
                  type="button"
                  onClick={() => onSelectConversation(conv.id)}
                  className={`w-full px-4 py-3.5 flex items-center gap-3 border-b border-[#181820] text-right transition-colors ${
                    isActive ? 'bg-[#181821]' : 'hover:bg-[#131319]'
                  }`}
                >
                  <UserAvatar name={conv.title} url={conv.avatarUrl} size="md" online={isOnline} />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-semibold text-[#F1F3F6] truncate">
                        {conv.title}
                      </span>
                      <span className="text-[11px] text-[#6E7482] shrink-0 tabular-nums">
                        {conv.lastMessage ? formatRelativeArabic(conv.lastMessage.createdAt) : ''}
                      </span>
                    </div>
                    <div className="mt-1 flex items-center justify-between gap-2">
                      <span className="text-xs text-[#8F96A3] truncate flex items-center gap-1">
                        {conv.lastMessage?.senderId === me.id && renderTicks(conv.lastMessage.status)}
                        {conv.lastMessage
                          ? conv.lastMessage.kind === 'image'
                            ? 'صورة'
                            : conv.lastMessage.kind === 'video'
                              ? 'فيديو'
                              : conv.lastMessage.kind === 'file'
                                ? 'ملف مرفق'
                                : conv.lastMessage.text
                          : conv.type === 'group'
                            ? `${conv.members.length} أعضاء`
                            : 'ابدأ المحادثة'}
                      </span>
                      {conv.unreadCount > 0 && (
                        <span className="min-w-[20px] h-5 px-1.5 rounded-full bg-[#E6E8EC] text-[#09090C] text-[11px] font-semibold flex items-center justify-center tabular-nums shrink-0">
                          {conv.unreadCount}
                        </span>
                      )}
                    </div>
                  </div>
                </button>
              );
            })
          )}
        </div>
      </section>

      {/* Active Conversation Pane */}
      <section
        className={`relative flex-1 flex flex-col bg-[#08080A] min-w-0 ${
          !activeConversationId ? 'hidden lg:flex' : 'flex'
        }`}
      >
        {!activeConv ? (
          <div className="relative flex-1 flex flex-col items-center justify-center p-8 text-center overflow-hidden">
            <img
              src="/src/assets/images/chat_subtle_wallpaper_1798612965076.jpg"
              alt=""
              className="absolute inset-0 w-full h-full object-cover opacity-35"
            />
            <div className="relative z-10 max-w-sm">
              <h2
                dir="ltr"
                className="text-2xl font-semibold tracking-[0.14em] silver-gradient-text"
                style={{ fontFamily: 'var(--font-display)' }}
              >
                ALSHUKRI PLUS
              </h2>
              <p className="mt-3 text-sm text-[#8F96A3] leading-relaxed">
                اختر محادثة أو مجموعة من القائمة للبدء بالتواصل الفوري وإرسال الصور والفيديوهات والملفات.
              </p>
            </div>
          </div>
        ) : (
          <>
            {/* Conversation Header */}
            <header className="h-16 px-4 border-b border-[#1E1E26] bg-[#0D0D12]/95 backdrop-blur-md flex items-center justify-between gap-3 shrink-0 z-10">
              <div className="flex items-center gap-3 min-w-0">
                <button
                  type="button"
                  onClick={() => onSelectConversation(null)}
                  className="lg:hidden p-2 -mr-2 text-[#C8CDD6]"
                  aria-label="العودة"
                >
                  <ArrowRight className="w-5 h-5" />
                </button>
                <UserAvatar
                  name={activeConv.title}
                  url={activeConv.avatarUrl}
                  size="sm"
                  online={Boolean(otherDirectUser?.isOnline)}
                />
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-[#F1F3F6] truncate">
                    {activeConv.title}
                  </div>
                  <div className="text-xs text-[#8F96A3] truncate">
                    {typingText
                      ? typingText
                      : activeConv.type === 'group'
                        ? `${activeConv.members.length} أعضاء${activeConv.onlyAdminsSend ? ' · الإرسال للمشرفين' : ''}`
                        : otherDirectUser?.isOnline
                          ? 'متصل الآن'
                          : 'محادثة خاصة'}
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                {activeConv.type === 'group' && (
                  <button
                    type="button"
                    onClick={handleOpenGroupInfo}
                    className="h-9 px-3 rounded-xl border border-[#2C2C38] bg-[#14141B] text-xs text-[#E6E8EC] hover:border-[#8F96A3] flex items-center gap-1.5"
                  >
                    <Settings className="w-4 h-4" />
                    <span className="hidden sm:inline">إدارة</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() =>
                    setShowReport({
                      targetType: activeConv.type === 'group' ? 'group' : 'user',
                      targetId: activeConv.type === 'group' ? activeConv.id : otherDirectUser?.userId || activeConv.id,
                      targetLabel: activeConv.title,
                    })
                  }
                  className="p-2 rounded-xl border border-[#2C2C38] bg-[#14141B] text-[#8F96A3] hover:text-[#F1F3F6]"
                  aria-label="إبلاغ"
                >
                  <Flag className="w-4 h-4" />
                </button>
              </div>
            </header>

            {/* Messages Area */}
            <div className="relative flex-1 overflow-hidden">
              <img
                src="/src/assets/images/chat_subtle_wallpaper_1798612965076.jpg"
                alt=""
                className="pointer-events-none absolute inset-0 w-full h-full object-cover opacity-30"
              />
              <div className="relative z-10 h-full overflow-y-auto px-4 py-5">
                <div className="max-w-3xl mx-auto space-y-3">
                {messages.length === 0 ? (
                  <div className="text-center py-12 text-xs text-[#6E7482]">
                    لا توجد رسائل في هذه المحادثة بعد.
                  </div>
                ) : (
                  messages.map((msg) => {
                    const isMine = msg.senderId === me.id;
                    const canDelete = !msg.deleted && (isMine || canManageGroup || me.role === 'super_admin');
                    return (
                      <div key={msg.id} className={`flex ${isMine ? 'justify-start' : 'justify-end'}`}>
                        <div
                          className={`group relative max-w-[82%] sm:max-w-[70%] rounded-2xl px-4 py-2.5 border ${
                            msg.deleted
                              ? 'bg-[#101015]/80 border-[#23232C] text-[#6E7482] italic'
                              : isMine
                                ? 'bg-[#1D1E26] border-[#383A47] text-[#F1F3F6]'
                                : 'bg-[#121218] border-[#262630] text-[#E6E8EC]'
                          }`}
                        >
                          {!isMine && activeConv.type === 'group' && !msg.deleted && (
                            <div className="text-[11px] font-medium text-[#A4AAB6] mb-1">
                              {msg.senderName}
                            </div>
                          )}

                          {!msg.deleted && msg.kind === 'image' && msg.mediaUrl && (
                            <a href={msg.mediaUrl} target="_blank" rel="noreferrer" className="block mb-2">
                              <img
                                src={msg.mediaUrl}
                                alt={msg.fileName || 'صورة'}
                                className="max-h-72 rounded-xl object-cover"
                              />
                            </a>
                          )}

                          {!msg.deleted && msg.kind === 'video' && msg.mediaUrl && (
                            <video src={msg.mediaUrl} controls className="max-h-72 rounded-xl mb-2 w-full" />
                          )}

                          {!msg.deleted && msg.kind === 'file' && msg.mediaUrl && (
                            <a
                              href={msg.mediaUrl}
                              download={msg.fileName}
                              className="flex items-center gap-2.5 rounded-xl bg-[#0D0D12] border border-[#2C2C38] px-3 py-2 mb-2 text-xs text-[#E6E8EC] hover:border-[#8F96A3]"
                            >
                              <FileText className="w-4 h-4 shrink-0 text-[#C8CDD6]" />
                              <span className="truncate">{msg.fileName || 'ملف مرفق'}</span>
                            </a>
                          )}

                          {msg.text && (
                            <p className="text-sm leading-relaxed whitespace-pre-wrap break-words">
                              {msg.text}
                            </p>
                          )}

                          <div className="mt-1.5 flex items-center justify-between gap-4 text-[11px] text-[#7D8492]">
                            <span className="flex items-center gap-1 tabular-nums">
                              {formatTimeArabic(msg.createdAt)}
                              {isMine && !msg.deleted && renderTicks(msg.status)}
                            </span>
                            {canDelete && (
                              <button
                                type="button"
                                onClick={() => handleDeleteMessage(msg.id)}
                                className="opacity-0 group-hover:opacity-100 focus:opacity-100 text-[#8F96A3] hover:text-red-300 transition-opacity"
                                aria-label="حذف الرسالة"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })
                )}
                <div ref={messagesEndRef} />
                </div>
              </div>
            </div>

            {/* Composer */}
            <footer className="p-3 sm:p-4 border-t border-[#1E1E26] bg-[#0D0D12] shrink-0 pb-safe">
              {!canSendInActive ? (
                <div className="text-center text-xs text-[#8F96A3] py-2">
                  الإرسال في هذه المجموعة مقصور على المشرفين فقط.
                </div>
              ) : (
                <form onSubmit={handleSendText} className="max-w-3xl mx-auto flex items-center gap-2">
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/*,video/*,.pdf,.doc,.docx,.txt,.zip"
                    onChange={handleFileSend}
                    className="hidden"
                  />
                  <button
                    type="button"
                    disabled={uploading}
                    onClick={() => fileInputRef.current?.click()}
                    className="w-11 h-11 rounded-xl border border-[#2C2C38] bg-[#14141B] text-[#C8CDD6] hover:border-[#8F96A3] flex items-center justify-center shrink-0"
                    aria-label="إرفاق صورة أو فيديو أو ملف"
                  >
                    <Paperclip className="w-4 h-4" />
                  </button>
                  <input
                    type="text"
                    value={draft}
                    onChange={(e) => {
                      setDraft(e.target.value);
                      if (activeConv && Date.now() - typingCooldownRef.current > 2000) {
                        typingCooldownRef.current = Date.now();
                        onSendTyping(activeConv.id);
                      }
                    }}
                    placeholder={uploading ? 'جارٍ رفع الملف...' : 'اكتب رسالتك...'}
                    className="flex-1 h-11 rounded-xl bg-[#131319] border border-[#282834] px-4 text-sm text-[#F1F3F6] placeholder:text-[#5F6673] focus:outline-none focus:border-[#9CA3AF]"
                  />
                  <button
                    type="submit"
                    disabled={sending || uploading || !draft.trim()}
                    className="w-11 h-11 rounded-xl silver-btn flex items-center justify-center shrink-0"
                    aria-label="إرسال"
                  >
                    <Send className="w-4 h-4" />
                  </button>
                </form>
              )}
            </footer>
          </>
        )}
      </section>

      {/* New Group Modal */}
      {showNewGroup && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4">
          <form
            onSubmit={handleCreateGroup}
            className="w-full max-w-md rounded-2xl border border-[#2C2C38] bg-[#131318] p-6 space-y-4 max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-[#F1F3F6] flex items-center gap-2">
                <Users className="w-4 h-4" />
                <span>إنشاء مجموعة جديدة</span>
              </h3>
              <button type="button" onClick={() => setShowNewGroup(false)} className="p-1.5 text-[#8F96A3]">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div>
              <label className="block text-xs text-[#A4AAB6] mb-1.5">اسم المجموعة</label>
              <input
                type="text"
                required
                minLength={2}
                maxLength={100}
                value={groupTitle}
                onChange={(e) => setGroupTitle(e.target.value)}
                placeholder="مثال: فريق الإدارة"
                className="w-full h-11 rounded-xl bg-[#0B0B0F] border border-[#292935] px-3.5 text-sm text-[#F1F3F6]"
              />
            </div>
            <label className="flex items-center justify-between text-xs text-[#C8CDD6]">
              <span>السماح للمشرفين فقط بإرسال الرسائل</span>
              <input
                type="checkbox"
                checked={groupOnlyAdmins}
                onChange={(e) => setGroupOnlyAdmins(e.target.checked)}
                className="accent-[#D4D8DF]"
              />
            </label>
            <div>
              <div className="text-xs text-[#A4AAB6] mb-2">اختيار الأعضاء ({selectedMembers.length})</div>
              <div className="max-h-48 overflow-y-auto rounded-xl border border-[#24242E] divide-y divide-[#1D1D25]">
                {allUsers.length === 0 ? (
                  <div className="p-4 text-xs text-[#6E7482] text-center">لا يوجد مستخدمون آخرون مفعّلون حالياً.</div>
                ) : (
                  allUsers.map((u) => {
                    const checked = selectedMembers.includes(u.id);
                    return (
                      <label key={u.id} className="flex items-center gap-3 px-3 py-2.5 cursor-pointer hover:bg-[#181821]">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() =>
                            setSelectedMembers((prev) =>
                              checked ? prev.filter((id) => id !== u.id) : [...prev, u.id],
                            )
                          }
                          className="accent-[#D4D8DF]"
                        />
                        <UserAvatar name={u.name} url={u.avatarUrl} size="xs" />
                        <span className="text-sm text-[#E6E8EC] truncate">{u.name}</span>
                      </label>
                    );
                  })
                )}
              </div>
            </div>
            <button type="submit" className="w-full h-11 rounded-xl silver-btn text-sm font-semibold">
              إنشاء المجموعة
            </button>
          </form>
        </div>
      )}

      {/* Group Info & Moderation Modal */}
      {showGroupInfo && activeConv?.type === 'group' && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4">
          <div className="w-full max-w-md rounded-2xl border border-[#2C2C38] bg-[#131318] p-6 space-y-5 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-[#F1F3F6]">إعدادات المجموعة</h3>
              <button type="button" onClick={() => setShowGroupInfo(false)} className="p-1.5 text-[#8F96A3]">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex items-center gap-3">
              <UserAvatar name={activeConv.title} url={activeConv.avatarUrl} size="lg" />
              {canManageGroup && (
                <>
                  <input ref={groupAvatarInputRef} type="file" accept="image/*" onChange={handleGroupAvatarUpload} className="hidden" />
                  <button
                    type="button"
                    onClick={() => groupAvatarInputRef.current?.click()}
                    className="h-9 px-3 rounded-xl border border-[#343442] text-xs text-[#E6E8EC]"
                  >
                    تغيير صورة المجموعة
                  </button>
                </>
              )}
            </div>

            {canManageGroup && (
              <div className="space-y-3 border-t border-[#22222B] pt-4">
                <input
                  type="text"
                  value={editTitle}
                  onChange={(e) => setEditTitle(e.target.value)}
                  className="w-full h-10 rounded-xl bg-[#0B0B0F] border border-[#292935] px-3 text-sm text-[#F1F3F6]"
                />
                <label className="flex items-center justify-between text-xs text-[#C8CDD6]">
                  <span>حصر الإرسال على المشرفين</span>
                  <input
                    type="checkbox"
                    checked={editOnlyAdmins}
                    onChange={(e) => setEditOnlyAdmins(e.target.checked)}
                    className="accent-[#D4D8DF]"
                  />
                </label>
                <button
                  type="button"
                  onClick={handleUpdateGroup}
                  className="w-full h-10 rounded-xl silver-btn text-xs font-semibold"
                >
                  حفظ تعديلات المجموعة
                </button>
              </div>
            )}

            {canManageGroup && (
              <div className="flex gap-2 border-t border-[#22222B] pt-4">
                <select
                  value={addMemberId}
                  onChange={(e) => setAddMemberId(e.target.value)}
                  className="flex-1 h-10 rounded-xl bg-[#0B0B0F] border border-[#292935] px-3 text-xs text-[#F1F3F6]"
                >
                  <option value="">إضافة عضو...</option>
                  {allUsers
                    .filter((u) => !activeConv.members.some((m) => m.userId === u.id))
                    .map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.name}
                      </option>
                    ))}
                </select>
                <button
                  type="button"
                  disabled={!addMemberId}
                  onClick={handleAddMember}
                  className="h-10 px-4 rounded-xl border border-[#383846] text-xs text-[#F1F3F6] disabled:opacity-40 flex items-center gap-1"
                >
                  <UserPlus className="w-3.5 h-3.5" />
                  <span>إضافة</span>
                </button>
              </div>
            )}

            <div className="border-t border-[#22222B] pt-4 space-y-2">
              <div className="text-xs text-[#8F96A3]">الأعضاء ({activeConv.members.length})</div>
              {activeConv.members.map((m) => (
                <div key={m.userId} className="flex items-center justify-between gap-2 py-1.5">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <UserAvatar name={m.name} url={m.avatarUrl} size="xs" online={m.isOnline} />
                    <div className="min-w-0">
                      <div className="text-sm text-[#E6E8EC] truncate">{m.name}</div>
                      <div className="text-[11px] text-[#6E7482]">
                        {m.role === 'owner' ? 'مالك المجموعة' : m.role === 'admin' ? 'مشرف' : 'عضو'}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {(me.role === 'super_admin' || activeConv.myRole === 'owner') && m.role !== 'owner' && (
                      <button
                        type="button"
                        onClick={() => handleToggleMemberRole(m.userId, m.role)}
                        className="p-1.5 rounded-lg border border-[#2C2C38] text-[#C8CDD6] hover:border-[#8F96A3]"
                        title={m.role === 'admin' ? 'إلغاء الإشراف' : 'ترقية لمشرف'}
                      >
                        <Shield className="w-3.5 h-3.5" />
                      </button>
                    )}
                    {(canManageGroup || m.userId === me.id) && m.role !== 'owner' && (
                      <button
                        type="button"
                        onClick={() => handleRemoveMember(m.userId)}
                        className="p-1.5 rounded-lg border border-[#2C2C38] text-red-300 hover:bg-red-950/30"
                        title={m.userId === me.id ? 'مغادرة المجموعة' : 'إزالة العضو'}
                      >
                        <UserMinus className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Report Modal */}
      {showReport && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4">
          <form
            onSubmit={handleSubmitReport}
            className="w-full max-w-sm rounded-2xl border border-[#2C2C38] bg-[#131318] p-6 space-y-4"
          >
            <h3 className="text-base font-semibold text-[#F1F3F6]">إرسال بلاغ للإدارة</h3>
            <p className="text-xs text-[#8F96A3]">الهدف: {showReport.targetLabel}</p>
            <textarea
              required
              minLength={4}
              maxLength={500}
              rows={3}
              value={reportReason}
              onChange={(e) => setReportReason(e.target.value)}
              placeholder="وضح سبب البلاغ..."
              className="w-full rounded-xl bg-[#0B0B0F] border border-[#292935] p-3 text-sm text-[#F1F3F6]"
            />
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setShowReport(null)}
                className="flex-1 h-10 rounded-xl border border-[#2E2E3B] text-xs text-[#A4AAB6]"
              >
                إلغاء
              </button>
              <button type="submit" className="flex-1 h-10 rounded-xl silver-btn text-xs font-semibold">
                إرسال البلاغ
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
