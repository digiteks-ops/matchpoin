"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import {
  ArrowLeft,
  Loader2,
  MapPin,
  Maximize2,
  MessageSquare,
  Search,
  Send,
  Swords,
  Users,
  X,
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { ERROR_GENERIC, ERROR_LOAD } from "@/lib/errors";
import { OPEN_CHAT_EVENT, consumePendingOpenChat, type OpenChatDetail } from "./floating-chat-events";

/**
 * Floating chat widget.
 *
 * Available on every page through the root layout: a launcher button above the
 * WhatsApp float opens a compact panel with the player's conversations, a
 * player/host search to start a new chat, and the message thread itself. All
 * reads and writes go through the same `/api/chat` endpoints as the full
 * `/chat` pages, so membership and RLS rules are unchanged.
 */

type ConversationKind = "match" | "dm";
type SearchRole = "all" | "host";

interface ConversationSummary {
  conversationId: string;
  kind: ConversationKind;
  title: string;
  subtitle: string | null;
  lastMessagePreview: string | null;
  lastMessageAt: string | null;
  memberCount: number;
  hasUnread: boolean;
}

interface ChatMessage {
  id: string;
  conversationId: string;
  senderId: string;
  senderName: string;
  senderRating: number | null;
  content: string;
  type: string;
  createdAt: string;
}

interface ConversationDetail extends ConversationSummary {
  matchId: string | null;
  members: Array<{ userId: string; name: string; rating: number | null; isOrganizer: boolean }>;
  messages: ChatMessage[];
}

interface SearchTarget {
  userId: string;
  name: string;
  rating: number | null;
  avatarUrl: string | null;
  cityName: string | null;
  isHost: boolean;
}

const SEARCH_DEBOUNCE_MS = 300;
const THREAD_POLL_MS = 5000;
const LIST_POLL_MS = 45000;

function formatRelative(value: string | null): string {
  if (!value) return "";
  const time = new Date(value).getTime();
  if (Number.isNaN(time)) return "";
  const diff = Date.now() - time;
  if (diff < 60_000) return "Baru saja";
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)}m`;
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)}j`;
  if (diff < 604_800_000) return `${Math.floor(diff / 86_400_000)}h`;
  return new Intl.DateTimeFormat("id-ID", { day: "numeric", month: "short" }).format(new Date(time));
}

function formatTime(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("id-ID", { timeStyle: "short" }).format(date);
}

function formatDay(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("id-ID", { dateStyle: "medium" }).format(date);
}

/** Initials for a name, ignoring the "(rating)" suffix added by PlayerName. */
function initialsOf(name: string): string {
  const cleaned = name.replace(/\([^)]*\)/g, " ");
  const letters = cleaned
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("");
  return letters || "P";
}

function Avatar({
  label,
  imageUrl,
  kind,
  className = "",
}: {
  label: string;
  imageUrl?: string | null;
  kind?: ConversationKind;
  className?: string;
}) {
  if (imageUrl) {
    return (
      <Image
        src={imageUrl}
        alt=""
        width={40}
        height={40}
        className={`h-10 w-10 shrink-0 rounded-full object-cover ${className}`}
      />
    );
  }
  if (kind === "match") {
    return (
      <span
        className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-matchpoin-navy-50 text-matchpoin-navy ${className}`}
      >
        <Swords className="h-5 w-5" />
      </span>
    );
  }
  return (
    <span
      className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-slate-100 text-xs font-bold text-slate-500 ${className}`}
    >
      {initialsOf(label)}
    </span>
  );
}

export function FloatingChatWidget() {
  const [isEnabled, setIsEnabled] = useState(false);
  const [viewerId, setViewerId] = useState<string | null>(null);
  const [isOpen, setIsOpen] = useState(false);
  const [view, setView] = useState<"list" | "search" | "thread">("list");

  const [conversations, setConversations] = useState<ConversationSummary[]>([]);
  const [isLoadingList, setIsLoadingList] = useState(false);
  const [listError, setListError] = useState<string | null>(null);

  const [query, setQuery] = useState("");
  const [role, setRole] = useState<SearchRole>("all");
  const [results, setResults] = useState<SearchTarget[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [startingUserId, setStartingUserId] = useState<string | null>(null);

  const [activeId, setActiveId] = useState<string | null>(null);
  const [conversation, setConversation] = useState<ConversationDetail | null>(null);
  const [isLoadingThread, setIsLoadingThread] = useState(false);
  const [threadError, setThreadError] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [isSending, setIsSending] = useState(false);

  const messageListRef = useRef<HTMLDivElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const applySession = useCallback((user: { id: string } | null) => {
    setViewerId(user?.id ?? null);
    setIsEnabled(Boolean(user));
    if (!user) {
      setIsOpen(false);
      setConversations([]);
      setConversation(null);
      setActiveId(null);
      setView("list");
      setQuery("");
      setResults([]);
    }
  }, []);

  useEffect(() => {
    const supabase = createClient();
    void supabase.auth.getSession().then(({ data }) => applySession(data.session?.user ?? null));
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      applySession(session?.user ?? null);
    });
    return () => {
      subscription.unsubscribe();
    };
  }, [applySession]);

  const loadConversations = useCallback(async (silent = false) => {
    if (!silent) setIsLoadingList(true);
    try {
      const response = await fetch("/api/chat", { cache: "no-store" });
      const result = (await response.json().catch(() => ({}))) as {
        success?: boolean;
        conversations?: ConversationSummary[];
        message?: string;
      };
      if (!response.ok || !result.success) {
        throw new Error(result.message || ERROR_LOAD);
      }
      setConversations(result.conversations ?? []);
      setListError(null);
    } catch (err) {
      if (!silent) setListError(err instanceof Error ? err.message : ERROR_LOAD);
    } finally {
      if (!silent) setIsLoadingList(false);
    }
  }, []);

  // Keep the unread badge fresh while the player stays on any page.
  useEffect(() => {
    if (!isEnabled) return;
    void loadConversations(true);
    const interval = setInterval(() => {
      if (typeof document !== "undefined" && document.visibilityState === "visible") {
        void loadConversations(true);
      }
    }, LIST_POLL_MS);
    const onFocus = () => void loadConversations(true);
    window.addEventListener("focus", onFocus);
    return () => {
      clearInterval(interval);
      window.removeEventListener("focus", onFocus);
    };
  }, [isEnabled, loadConversations]);

  const openThread = useCallback((conversationId: string) => {
    setActiveId(conversationId);
    setConversation(null);
    setThreadError(null);
    setDraft("");
    setView("thread");
  }, []);

  // Navbar / match pages open the widget with a window event.
  const applyOpenDetail = useCallback(
    (detail: OpenChatDetail) => {
      setIsOpen(true);
      if (detail.conversationId) {
        openThread(detail.conversationId);
      } else {
        setView(detail.view === "search" ? "search" : "list");
        void loadConversations();
      }
    },
    [loadConversations, openThread]
  );

  useEffect(() => {
    const handleOpen = (event: Event) => {
      const detail = ((event as CustomEvent<OpenChatDetail>).detail ?? {}) as OpenChatDetail;
      consumePendingOpenChat();
      applyOpenDetail(detail);
    };
    window.addEventListener(OPEN_CHAT_EVENT, handleOpen);
    // A click that happened before this lazily loaded chunk mounted is kept by
    // `openChatWidget` and replayed here.
    const pending = consumePendingOpenChat();
    if (pending) applyOpenDetail(pending);
    return () => window.removeEventListener(OPEN_CHAT_EVENT, handleOpen);
  }, [applyOpenDetail]);

  useEffect(() => {
    if (!isOpen) return;
    const handler = (event: KeyboardEvent) => {
      if (event.key === "Escape") setIsOpen(false);
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [isOpen]);

  useEffect(() => {
    if (isOpen && view === "search") searchInputRef.current?.focus();
  }, [isOpen, view]);

  const loadThread = useCallback(
    async (conversationId: string, silent = false) => {
      if (!silent) setIsLoadingThread(true);
      try {
        const response = await fetch(`/api/chat/${conversationId}/messages`, { cache: "no-store" });
        const result = (await response.json().catch(() => ({}))) as {
          success?: boolean;
          conversation?: ConversationDetail;
          message?: string;
        };
        if (!response.ok || !result.success || !result.conversation) {
          throw new Error(
            response.status === 404
              ? "Percakapan tidak ditemukan."
              : result.message || ERROR_LOAD
          );
        }
        const detail = result.conversation;
        setConversation(detail);
        setThreadError(null);
        // Reading the thread clears the unread dot for this conversation.
        setConversations((prev) =>
          prev.map((item) =>
            item.conversationId === conversationId
              ? {
                  ...item,
                  hasUnread: false,
                  lastMessagePreview: detail.lastMessagePreview ?? item.lastMessagePreview,
                  lastMessageAt: detail.lastMessageAt ?? item.lastMessageAt,
                }
              : item
          )
        );
      } catch (err) {
        if (!silent) setThreadError(err instanceof Error ? err.message : ERROR_LOAD);
      } finally {
        if (!silent) setIsLoadingThread(false);
      }
    },
    []
  );

  useEffect(() => {
    if (!isOpen || view !== "thread" || !activeId) return;
    void loadThread(activeId, false);
    const interval = setInterval(() => {
      if (document.visibilityState === "visible") void loadThread(activeId, true);
    }, THREAD_POLL_MS);
    return () => clearInterval(interval);
  }, [activeId, isOpen, loadThread, view]);

  useEffect(() => {
    if (!isOpen || view !== "search") return;
    const keyword = query.trim();
    if (keyword.length < 2) {
      setResults([]);
      setIsSearching(false);
      setSearchError(null);
      return;
    }

    const controller = new AbortController();
    setIsSearching(true);
    setSearchError(null);
    const timer = setTimeout(async () => {
      try {
        const params = new URLSearchParams({ q: keyword, role, limit: "20" });
        const response = await fetch(`/api/chat/search?${params.toString()}`, {
          cache: "no-store",
          signal: controller.signal,
        });
        const result = (await response.json().catch(() => ({}))) as {
          success?: boolean;
          results?: SearchTarget[];
          message?: string;
        };
        if (!response.ok || !result.success) {
          throw new Error(result.message || ERROR_LOAD);
        }
        setResults(Array.isArray(result.results) ? result.results : []);
        setSearchError(null);
      } catch (err) {
        if (controller.signal.aborted) return;
        setResults([]);
        setSearchError(err instanceof Error ? err.message : ERROR_LOAD);
      } finally {
        if (!controller.signal.aborted) setIsSearching(false);
      }
    }, SEARCH_DEBOUNCE_MS);

    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [isOpen, query, role, view]);

  const startChat = useCallback(
    async (target: SearchTarget) => {
      if (startingUserId) return;
      setStartingUserId(target.userId);
      setSearchError(null);
      try {
        const response = await fetch("/api/chat", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ userId: target.userId }),
        });
        const result = (await response.json().catch(() => ({}))) as {
          success?: boolean;
          conversationId?: string;
          message?: string;
        };
        if (!response.ok || !result.success || typeof result.conversationId !== "string") {
          throw new Error(
            typeof result.message === "string" && result.message ? result.message : ERROR_GENERIC
          );
        }
        setQuery("");
        setResults([]);
        openThread(result.conversationId);
        void loadConversations(true);
      } catch (err) {
        setSearchError(err instanceof Error ? err.message : ERROR_GENERIC);
      } finally {
        setStartingUserId(null);
      }
    },
    [loadConversations, openThread, startingUserId]
  );

  const handleSend = useCallback(
    async (event: React.FormEvent) => {
      event.preventDefault();
      const content = draft.trim();
      if (!content || !activeId || isSending) return;

      setIsSending(true);
      setThreadError(null);
      try {
        const response = await fetch(`/api/chat/${activeId}/messages`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ content }),
        });
        const result = (await response.json().catch(() => ({}))) as {
          success?: boolean;
          message?: ChatMessage | string;
        };
        if (!response.ok || !result.success) {
          throw new Error(
            typeof result.message === "string" && result.message ? result.message : ERROR_GENERIC
          );
        }

        const sent = typeof result.message === "object" && result.message ? result.message : null;
        setDraft("");
        if (sent) {
          setConversation((prev) =>
            prev ? { ...prev, messages: [...prev.messages, sent] } : prev
          );
          const now = new Date().toISOString();
          setConversations((prev) =>
            prev.map((item) =>
              item.conversationId === activeId
                ? { ...item, hasUnread: false, lastMessagePreview: content, lastMessageAt: now }
                : item
            )
          );
        } else {
          await loadThread(activeId, true);
        }
      } catch (err) {
        setThreadError(err instanceof Error ? err.message : ERROR_GENERIC);
      } finally {
        setIsSending(false);
      }
    },
    [activeId, draft, isSending, loadThread]
  );

  useEffect(() => {
    if (view !== "thread") return;
    const node = messageListRef.current;
    if (node) node.scrollTop = node.scrollHeight;
  }, [conversation?.messages.length, isOpen, view]);

  const sortedConversations = useMemo(
    () =>
      [...conversations].sort((a, b) => {
        const left = a.lastMessageAt ?? "";
        const right = b.lastMessageAt ?? "";
        if (left === right) return a.title.localeCompare(b.title);
        return right.localeCompare(left);
      }),
    [conversations]
  );

  const totalUnread = useMemo(
    () => conversations.reduce((count, item) => count + (item.hasUnread ? 1 : 0), 0),
    [conversations]
  );

  if (!isEnabled) return null;

  const headerTitle =
    view === "thread"
      ? conversation?.title ?? "Chat"
      : view === "search"
      ? "Cari Pemain"
      : "Chat";
  const headerSubtitle =
    view === "thread"
      ? conversation?.subtitle ?? null
      : view === "search"
      ? "Pemain atau host mana pun"
      : "Percakapan pertandingan & pribadi";

  return (
    <>
      {isOpen && (
        <section
          role="dialog"
          aria-label="Chat"
          className="fixed inset-x-3 bottom-[9.5rem] z-40 flex h-[min(32rem,calc(100vh-14rem))] flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl shadow-slate-900/10 sm:inset-x-auto sm:bottom-[10.5rem] sm:right-6 sm:h-[min(34rem,calc(100vh-16rem))] sm:w-[24rem]"
        >
          <header className="flex items-center gap-2 border-b border-slate-100 px-3 py-2.5">
            {view !== "list" && (
              <button
                type="button"
                onClick={() => {
                  setView("list");
                  if (view === "thread") setActiveId(null);
                  void loadConversations(true);
                }}
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                aria-label="Kembali ke daftar percakapan"
              >
                <ArrowLeft className="h-4 w-4" />
              </button>
            )}
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-bold text-slate-900">{headerTitle}</p>
              {headerSubtitle && (
                <p className="truncate text-[11px] text-slate-500">{headerSubtitle}</p>
              )}
            </div>
            {view === "list" && (
              <button
                type="button"
                onClick={() => setView("search")}
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                aria-label="Cari pemain"
                title="Cari pemain atau host"
              >
                <Search className="h-4 w-4" />
              </button>
            )}
            {view === "thread" && activeId && (
              <Link
                href={`/chat/${activeId}`}
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                aria-label="Buka halaman chat penuh"
                title="Buka halaman chat penuh"
              >
                <Maximize2 className="h-4 w-4" />
              </Link>
            )}
            <button
              type="button"
              onClick={() => setIsOpen(false)}
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900"
              aria-label="Tutup chat"
            >
              <X className="h-4 w-4" />
            </button>
          </header>

          {view === "list" && (
            <div className="flex min-h-0 flex-1 flex-col">
              {listError && (
                <p className="border-b border-red-100 bg-red-50 px-3 py-2 text-xs text-red-700">
                  {listError}
                </p>
              )}
              {isLoadingList && sortedConversations.length === 0 ? (
                <div className="flex flex-1 items-center justify-center gap-2 text-sm text-slate-500">
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Memuat percakapan...
                </div>
              ) : sortedConversations.length === 0 ? (
                <div className="flex flex-1 flex-col items-center justify-center gap-2 px-6 text-center">
                  <MessageSquare className="h-8 w-8 text-slate-300" />
                  <p className="text-sm font-semibold text-slate-700">Belum ada percakapan</p>
                  <p className="text-xs text-slate-500">
                    Cari pemain atau host untuk memulai chat, atau buka chat dari detail
                    pertandingan.
                  </p>
                  <button
                    type="button"
                    onClick={() => setView("search")}
                    className="mt-1 rounded-lg bg-matchpoin-navy px-3 py-2 text-xs font-bold text-white hover:bg-matchpoin-navy/90"
                  >
                    Cari Pemain atau Host
                  </button>
                </div>
              ) : (
                <ul className="min-h-0 flex-1 divide-y divide-slate-100 overflow-y-auto">
                  {sortedConversations.map((item) => (
                    <li key={item.conversationId}>
                      <button
                        type="button"
                        onClick={() => openThread(item.conversationId)}
                        className="flex w-full items-start gap-3 px-3 py-3 text-left transition-colors hover:bg-slate-50"
                      >
                        <Avatar label={item.title} kind={item.kind} />
                        <span className="min-w-0 flex-1">
                          <span className="flex items-center gap-1.5">
                            <span className="truncate text-sm font-semibold text-slate-900">
                              {item.title}
                            </span>
                            {item.kind === "match" && (
                              <span className="shrink-0 rounded-full bg-slate-100 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide text-slate-500">
                                Grup
                              </span>
                            )}
                            {item.hasUnread && (
                              <span className="ml-auto h-2 w-2 shrink-0 rounded-full bg-matchpoin-tennis" />
                            )}
                          </span>
                          <span className="mt-0.5 block truncate text-xs text-slate-500">
                            {item.lastMessagePreview || "Belum ada pesan. Mulai percakapan."}
                          </span>
                        </span>
                        <span className="shrink-0 pt-0.5 text-[10px] text-slate-400">
                          {formatRelative(item.lastMessageAt)}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}

          {view === "search" && (
            <div className="flex min-h-0 flex-1 flex-col">
              <div className="space-y-2 border-b border-slate-100 px-3 py-2.5">
                <div className="flex items-center gap-2 rounded-lg border border-slate-200 px-2.5 focus-within:border-matchpoin-navy">
                  {isSearching ? (
                    <Loader2 className="h-4 w-4 shrink-0 animate-spin text-slate-400" />
                  ) : (
                    <Search className="h-4 w-4 shrink-0 text-slate-400" />
                  )}
                  <input
                    ref={searchInputRef}
                    value={query}
                    onChange={(event) => setQuery(event.target.value)}
                    type="search"
                    placeholder="Ketik nama pemain atau host..."
                    aria-label="Cari pemain atau host"
                    maxLength={80}
                    className="h-9 w-full bg-transparent text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none"
                  />
                  {query && (
                    <button
                      type="button"
                      onClick={() => setQuery("")}
                      className="shrink-0 text-slate-400 hover:text-slate-600"
                      aria-label="Bersihkan pencarian"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
                <div className="flex gap-1 rounded-lg bg-slate-100 p-1" role="tablist" aria-label="Filter pencarian">
                  {(
                    [
                      ["all", "Semua Pemain"],
                      ["host", "Host saja"],
                    ] as Array<[SearchRole, string]>
                  ).map(([value, label]) => (
                    <button
                      key={value}
                      type="button"
                      role="tab"
                      aria-selected={role === value}
                      onClick={() => setRole(value)}
                      className={`flex-1 rounded-md px-2 py-1 text-[11px] font-bold transition-colors ${
                        role === value
                          ? "bg-white text-matchpoin-navy shadow-sm"
                          : "text-slate-500 hover:text-slate-700"
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              {searchError && (
                <p className="border-b border-red-100 bg-red-50 px-3 py-2 text-xs text-red-700">
                  {searchError}
                </p>
              )}

              <div className="min-h-0 flex-1 overflow-y-auto">
                {query.trim().length < 2 ? (
                  <div className="flex h-full flex-col items-center justify-center gap-2 px-6 text-center">
                    <Users className="h-8 w-8 text-slate-300" />
                    <p className="text-sm font-semibold text-slate-700">Cari pemain atau host</p>
                    <p className="text-xs text-slate-500">
                      Ketik minimal 2 huruf. Pilih salah satu hasil untuk langsung memulai chat
                      pribadi.
                    </p>
                  </div>
                ) : isSearching && results.length === 0 ? (
                  <div className="flex h-full items-center justify-center gap-2 text-sm text-slate-500">
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Mencari...
                  </div>
                ) : results.length === 0 ? (
                  <div className="flex h-full flex-col items-center justify-center gap-2 px-6 text-center">
                    <Search className="h-8 w-8 text-slate-300" />
                    <p className="text-sm font-semibold text-slate-700">Tidak ada yang cocok</p>
                    <p className="text-xs text-slate-500">
                      Coba kata kunci lain, atau gunakan filter &ldquo;Semua Pemain&rdquo;.
                    </p>
                  </div>
                ) : (
                  <ul className="divide-y divide-slate-100">
                    {results.map((target) => {
                      const isStarting = startingUserId === target.userId;
                      return (
                        <li key={target.userId}>
                          <button
                            type="button"
                            onClick={() => void startChat(target)}
                            disabled={Boolean(startingUserId)}
                            className="flex w-full items-center gap-3 px-3 py-2.5 text-left transition-colors hover:bg-slate-50 disabled:opacity-60"
                          >
                            <Avatar label={target.name} imageUrl={target.avatarUrl} />
                            <span className="min-w-0 flex-1">
                              <span className="flex items-center gap-1.5">
                                <span className="truncate text-sm font-semibold text-slate-900">
                                  {target.name}
                                </span>
                                {target.isHost && (
                                  <span className="shrink-0 rounded-full bg-matchpoin-tennis/30 px-1.5 py-0.5 text-[9px] font-black uppercase tracking-wide text-matchpoin-navy">
                                    Host
                                  </span>
                                )}
                              </span>
                              <span className="mt-0.5 flex items-center gap-2 text-[11px] text-slate-500">
                                <span className="shrink-0 font-bold text-slate-600">
                                  MPR {target.rating !== null ? target.rating.toLocaleString("id-ID") : "—"}
                                </span>
                                {target.cityName && (
                                  <span className="flex min-w-0 items-center gap-0.5">
                                    <MapPin className="h-3 w-3 shrink-0 text-slate-400" />
                                    <span className="truncate">{target.cityName}</span>
                                  </span>
                                )}
                              </span>
                            </span>
                            <span className="flex shrink-0 items-center gap-1 rounded-lg bg-matchpoin-navy-50 px-2 py-1 text-[11px] font-bold text-matchpoin-navy">
                              {isStarting ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              ) : (
                                <MessageSquare className="h-3.5 w-3.5" />
                              )}
                              Chat
                            </span>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            </div>
          )}

          {view === "thread" && (
            <div className="flex min-h-0 flex-1 flex-col">
              {threadError && (
                <p className="border-b border-red-100 bg-red-50 px-3 py-2 text-xs text-red-700">
                  {threadError}
                </p>
              )}
              {isLoadingThread && !conversation ? (
                <div className="flex flex-1 items-center justify-center gap-2 text-sm text-slate-500">
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Memuat pesan...
                </div>
              ) : !conversation ? (
                <div className="flex flex-1 flex-col items-center justify-center gap-2 px-6 text-center">
                  <MessageSquare className="h-8 w-8 text-slate-300" />
                  <p className="text-sm font-semibold text-slate-700">Percakapan tidak tersedia</p>
                  <p className="text-xs text-slate-500">
                    Anda hanya dapat membuka percakapan yang Anda ikuti.
                  </p>
                </div>
              ) : (
                <>
                  <div
                    ref={messageListRef}
                    className="min-h-0 flex-1 space-y-3 overflow-y-auto bg-slate-50/70 px-3 py-3"
                  >
                    {conversation.messages.length === 0 ? (
                      <div className="flex h-full flex-col items-center justify-center gap-1 text-center">
                        <MessageSquare className="h-7 w-7 text-slate-300" />
                        <p className="text-xs text-slate-500">
                          Belum ada pesan. Kirim pesan pertama untuk memulai percakapan.
                        </p>
                      </div>
                    ) : (
                      conversation.messages.map((message, index) => {
                        const isMine = message.senderId === viewerId;
                        const previous = conversation.messages[index - 1];
                        const showDay =
                          !previous || formatDay(previous.createdAt) !== formatDay(message.createdAt);
                        return (
                          <div key={message.id} className="space-y-2">
                            {showDay && (
                              <p className="text-center text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                                {formatDay(message.createdAt)}
                              </p>
                            )}
                            <div className={`flex items-end gap-2 ${isMine ? "flex-row-reverse" : ""}`}>
                              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-white text-[9px] font-bold text-slate-500 ring-1 ring-slate-200">
                                {initialsOf(message.senderName)}
                              </span>
                              <span className={`max-w-[78%] ${isMine ? "text-right" : ""}`}>
                                {!isMine && conversation.kind === "match" && (
                                  <span className="mb-0.5 block truncate text-[10px] font-semibold text-slate-500">
                                    {message.senderName}
                                  </span>
                                )}
                                <span
                                  className={`block rounded-2xl px-3 py-2 text-[13px] leading-relaxed ${
                                    isMine
                                      ? "bg-matchpoin-navy text-white"
                                      : "bg-white text-slate-800 ring-1 ring-slate-200"
                                  }`}
                                >
                                  {message.content}
                                </span>
                                <span className="mt-0.5 block text-[10px] text-slate-400">
                                  {formatTime(message.createdAt)}
                                </span>
                              </span>
                            </div>
                          </div>
                        );
                      })
                    )}
                  </div>

                  <form onSubmit={handleSend} className="flex items-center gap-2 border-t border-slate-100 bg-white px-3 py-2.5">
                    <input
                      value={draft}
                      onChange={(event) => setDraft(event.target.value)}
                      placeholder="Tulis pesan..."
                      aria-label="Pesan"
                      maxLength={2000}
                      disabled={isSending}
                      className="h-9 min-w-0 flex-1 rounded-lg border border-slate-200 px-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-matchpoin-navy focus:outline-none focus:ring-1 focus:ring-matchpoin-navy"
                    />
                    <button
                      type="submit"
                      disabled={isSending || draft.trim().length === 0}
                      className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-matchpoin-tennis text-matchpoin-navy transition-colors hover:bg-matchpoin-tennis-hover disabled:opacity-50"
                      aria-label="Kirim pesan"
                    >
                      {isSending ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <Send className="h-4 w-4" />
                      )}
                    </button>
                  </form>
                </>
              )}
            </div>
          )}
        </section>
      )}

      <button
        type="button"
        onClick={() => setIsOpen((open) => !open)}
        aria-label={isOpen ? "Tutup chat" : "Buka chat"}
        aria-expanded={isOpen}
        className="fixed bottom-[5.5rem] right-4 z-40 flex h-14 w-14 items-center justify-center rounded-full bg-matchpoin-navy text-white shadow-lg shadow-matchpoin-navy/30 transition-all hover:bg-matchpoin-navy-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-matchpoin-tennis focus-visible:ring-offset-2 sm:bottom-[6.5rem] sm:right-6"
      >
        {isOpen ? <X className="h-6 w-6" /> : <MessageSquare className="h-6 w-6" />}
        {!isOpen && totalUnread > 0 && (
          <span className="absolute -right-0.5 -top-0.5 flex h-5 min-w-[1.25rem] items-center justify-center rounded-full bg-matchpoin-tennis px-1 text-[10px] font-black text-matchpoin-navy ring-2 ring-white">
            {totalUnread > 9 ? "9+" : totalUnread}
          </span>
        )}
      </button>
    </>
  );
}