import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Bell,
  Bookmark,
  ChevronDown,
  Clock,
  Home,
  Loader2,
  LogOut,
  Menu,
  Search,
  Settings,
  ShieldCheck,
  Upload,
  User as UserIcon,
  X,
} from 'lucide-react';
import { BrandLogo, TruthLensShieldMark } from './BrandLogo';
import type {
  ActivityItem,
  Investigation,
  UserProfile,
  WorkspaceTab,
} from '../types';

interface AppShellProps {
  activeTab: WorkspaceTab;
  onSelectTab: (tab: WorkspaceTab) => void;
  user: UserProfile;
  searchQuery: string;
  onSearchChange: (q: string) => void;
  onSearchSubmit: () => Promise<boolean>;
  onClearSearchError: () => void;
  searchLoading?: boolean;
  searchError?: string | null;
  searchRequiresUpload?: boolean;
  onUploadVideoFromSearch?: () => void;
  activities: ActivityItem[];
  unreadCount: number;
  onClearNotifications: () => void;
  onSignOut: () => void;
  activeReport?: Investigation | null;
  onDismissActiveReport?: () => void;
  children: React.ReactNode;
}

export const AppShell: React.FC<AppShellProps> = ({
  activeTab,
  onSelectTab,
  user,
  searchQuery,
  onSearchChange,
  onSearchSubmit,
  onClearSearchError,
  searchLoading = false,
  searchError = null,
  searchRequiresUpload = false,
  onUploadVideoFromSearch,
  activities,
  unreadCount,
  onClearNotifications,
  onSignOut,
  activeReport,
  onDismissActiveReport,
  children,
}) => {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const mobileSearchInputRef = useRef<HTMLInputElement>(null);
  const notifRef = useRef<HTMLDivElement>(null);
  const profileRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        searchInputRef.current?.focus();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (notifRef.current && !notifRef.current.contains(e.target as Node)) {
        setNotificationsOpen(false);
      }
      if (profileRef.current && !profileRef.current.contains(e.target as Node)) {
        setProfileMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const navItems: Array<{
    id: WorkspaceTab;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    { id: 'home', label: activeTab === 'investigations' ? 'Dashboard' : 'Home', icon: Home },
    {
      id: 'investigations',
      label: activeTab === 'investigations' ? 'New Investigation' : 'Investigations',
      icon: Search,
    },
    { id: 'history', label: 'History', icon: Clock },
    {
      id: 'reports',
      label: activeTab === 'investigations' ? 'Reports' : 'Saved Reports',
      icon: Bookmark,
    },
    { id: 'settings', label: 'Settings', icon: Settings },
  ];

  const handleNavClick = (tab: WorkspaceTab) => {
    onSelectTab(tab);
    setMobileMenuOpen(false);
  };

  const handleDesktopSearchSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!searchQuery.trim()) {
      searchInputRef.current?.focus();
    }
    await onSearchSubmit();
  };

  const handleMobileSearchSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!searchQuery.trim()) {
      mobileSearchInputRef.current?.focus();
    }
    const ok = await onSearchSubmit();
    if (ok) {
      setMobileMenuOpen(false);
    }
  };

  return (
    <div className="relative z-10 min-h-screen flex flex-col">
      {/* Top Header Bar matching Figma Screens 3 & 4 */}
      <header className="sticky top-0 z-30 h-[72px] border-b border-cyan-500/20 bg-[#020813]/88 backdrop-blur-md">
        <div className="max-w-[1440px] mx-auto h-full px-4 sm:px-6 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen((prev) => !prev)}
              aria-label={mobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
              className="lg:hidden p-2 rounded-lg text-[#9EB4CF] hover:text-white hover:bg-cyan-500/10"
            >
              {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
            <BrandLogo onClick={() => handleNavClick('home')} />
          </div>

          {/* Global Search Input with Ctrl K badge */}
          <form
            onSubmit={handleDesktopSearchSubmit}
            noValidate
            className="hidden md:flex flex-1 max-w-[540px] mx-4 relative"
          >
            <div className="tl-input w-full h-10 rounded-xl px-3.5 flex items-center gap-2.5">
              <button
                type="submit"
                disabled={searchLoading}
                aria-label="Submit search"
                className="p-0 border-0 bg-transparent text-[#7C96B6] hover:text-[#00E5FF] transition-colors shrink-0 flex items-center justify-center cursor-pointer disabled:cursor-wait"
              >
                {searchLoading ? (
                  <Loader2 className="w-4 h-4 text-[#00E5FF] animate-spin" />
                ) : (
                  <Search className="w-4 h-4" />
                )}
              </button>
              <input
                ref={searchInputRef}
                type="search"
                value={searchQuery}
                onChange={(e) => onSearchChange(e.target.value)}
                placeholder="Search for a topic, image, video, or URL..."
                aria-label="Search investigations"
                className="w-full bg-transparent text-[13.5px] text-white placeholder:text-[#6B87A8] focus:outline-none"
              />
              <kbd className="px-2 py-0.5 text-[11px] font-mono text-[#8FA8C8] bg-[#061835] border border-cyan-500/25 rounded-md whitespace-nowrap shrink-0">
                Ctrl K
              </kbd>
            </div>

            {searchError && (
              <div
                role="alert"
                className="absolute left-0 right-0 top-full mt-1.5 z-50 rounded-xl border border-rose-500/45 bg-[#190A14]/95 backdrop-blur-md px-3 py-2 flex items-center justify-between gap-2 text-xs text-rose-200 shadow-xl"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <AlertCircle className="w-3.5 h-3.5 text-rose-400 shrink-0" />
                  <span className="break-words">{searchError}</span>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  {searchRequiresUpload && onUploadVideoFromSearch && (
                    <button
                      type="button"
                      onClick={onUploadVideoFromSearch}
                      className="tl-btn-cyan h-7 px-2.5 rounded-lg text-[11px] font-semibold flex items-center gap-1 cursor-pointer whitespace-nowrap"
                    >
                      <Upload className="w-3 h-3" />
                      <span>Upload Video</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={onClearSearchError}
                    aria-label="Dismiss search error"
                    className="p-0.5 text-rose-300 hover:text-white shrink-0 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            )}
          </form>

          {/* Right User Controls: Active Investigation Chip + Notification Bell + Profile Dropdown */}
          <div className="flex items-center gap-3 sm:gap-4 shrink-0">
            {activeReport && (
              <div className="hidden xl:flex items-center gap-2.5 pl-2 pr-2.5 py-1.5 rounded-xl bg-[#04152D]/90 border border-cyan-400/35 max-w-[235px]">
                <div className="w-9 h-6 rounded-md overflow-hidden bg-[#02101D] border border-cyan-500/30 flex items-center justify-center shrink-0">
                  {activeReport.thumbnailUrl ? (
                    <img
                      src={activeReport.thumbnailUrl}
                      alt={activeReport.title}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <ShieldCheck className="w-3.5 h-3.5 text-[#00E5FF]" />
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="text-[11px] font-semibold text-white truncate">
                    {activeReport.fileName || activeReport.title}
                  </div>
                  <div className="text-[10px] text-[#7CE7FF] font-mono truncate tabular-nums">
                    {activeReport.mediaType} · {activeReport.confidence}%
                  </div>
                </div>
                {onDismissActiveReport && (
                  <button
                    type="button"
                    onClick={onDismissActiveReport}
                    aria-label="Close active report"
                    className="p-1 rounded-md text-[#8FA8C8] hover:text-white hover:bg-cyan-500/15 cursor-pointer shrink-0"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            )}
            <div className="relative" ref={notifRef}>
              <button
                type="button"
                onClick={() => {
                  setNotificationsOpen((prev) => !prev);
                  if (!notificationsOpen && unreadCount > 0) {
                    onClearNotifications();
                  }
                }}
                aria-label="Notifications"
                className="relative w-10 h-10 rounded-xl flex items-center justify-center text-[#B8CCE4] hover:text-white hover:bg-cyan-500/10 transition-colors cursor-pointer"
              >
                <Bell className="w-5 h-5" />
                {unreadCount > 0 && (
                  <span className="absolute top-2 right-2.5 w-2 h-2 rounded-full bg-rose-500 ring-2 ring-[#020813]" />
                )}
              </button>

              {notificationsOpen && (
                <div className="absolute right-0 mt-2 w-80 tl-card rounded-2xl p-4 shadow-2xl z-40">
                  <div className="flex items-center justify-between pb-2.5 border-b border-cyan-500/20">
                    <span className="text-sm font-semibold text-white">Notifications</span>
                    <button
                      type="button"
                      onClick={() => {
                        onClearNotifications();
                        setNotificationsOpen(false);
                      }}
                      className="text-xs text-[#00E5FF] hover:underline"
                    >
                      Mark read
                    </button>
                  </div>
                  <div className="mt-2.5 space-y-2.5 max-h-64 overflow-y-auto">
                    {activities.slice(0, 4).map((act) => (
                      <div key={act.id} className="text-xs flex items-start justify-between gap-2 py-1">
                        <div>
                          <div className="text-white font-medium">{act.title}</div>
                          <div className="text-[#7E9AB8]">{act.subtitle}</div>
                        </div>
                        <span className="text-[#6B87A8] whitespace-nowrap">{act.timeAgo}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            <div className="relative" ref={profileRef}>
              <button
                type="button"
                onClick={() => setProfileMenuOpen((prev) => !prev)}
                aria-label="Account menu"
                className="flex items-center gap-2.5 py-1.5 px-2 rounded-xl hover:bg-cyan-500/10 transition-colors cursor-pointer"
              >
                <div className="w-9 h-9 rounded-full bg-[#082246] border border-cyan-400/50 flex items-center justify-center text-xs font-bold text-white shadow-[0_0_12px_rgba(0,229,255,0.2)] overflow-hidden">
                  {user.photoUrl ? (
                    <img
                      src={user.photoUrl}
                      alt={user.fullName}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    user.initials
                  )}
                </div>
                <div className="hidden sm:block text-left">
                  <div className="text-[13.5px] font-semibold text-white leading-tight whitespace-nowrap">
                    {user.fullName}
                  </div>
                  <div className="text-[11px] text-[#7E9AB8] leading-tight whitespace-nowrap">
                    {user.plan}
                  </div>
                </div>
                <ChevronDown className="w-4 h-4 text-[#8FA8C8] hidden sm:block" />
              </button>

              {profileMenuOpen && (
                <div className="absolute right-0 mt-2 w-56 tl-card rounded-2xl p-2 shadow-2xl z-40">
                  <div className="px-3 py-2 border-b border-cyan-500/20 mb-1">
                    <div className="text-sm font-semibold text-white truncate">{user.fullName}</div>
                    <div className="text-xs text-[#7E9AB8] truncate">{user.email}</div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setProfileMenuOpen(false);
                      handleNavClick('settings');
                    }}
                    className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-sm text-[#CBE0F5] hover:bg-cyan-500/15 hover:text-white transition-colors cursor-pointer"
                  >
                    <UserIcon className="w-4 h-4 text-[#00E5FF]" />
                    <span>Account Settings</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setProfileMenuOpen(false);
                      onSignOut();
                    }}
                    className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-sm text-rose-300 hover:bg-rose-500/15 transition-colors cursor-pointer"
                  >
                    <LogOut className="w-4 h-4" />
                    <span>Sign Out</span>
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      </header>

      {/* Workspace Body: Fixed Left Sidebar + Scrollable Content Area */}
      <div className="flex-1 max-w-[1440px] w-full mx-auto flex">
        {/* Desktop Sidebar */}
        <aside className="hidden lg:flex flex-col justify-between w-[244px] shrink-0 border-r border-cyan-500/15 px-4 py-4 bg-[#020813]/45 sticky top-[72px] h-[calc(100vh-72px)]">
          <nav aria-label="Primary Workspace Navigation" className="space-y-1.5">
            {navItems.map((item) => {
              const Icon = item.icon;
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleNavClick(item.id)}
                  className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-[14px] font-medium transition-all cursor-pointer whitespace-nowrap ${
                    isActive
                      ? 'tl-sidebar-active text-white'
                      : 'text-[#8FA8C8] hover:text-white hover:bg-cyan-500/10 border border-transparent'
                  }`}
                >
                  <Icon className={`w-4 h-4 shrink-0 ${isActive ? 'text-[#00E5FF]' : 'text-[#7C96B6]'}`} />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>

          {/* Bottom Sidebar TruthLens AI Card & Copyright matching Figma */}
          <div className="space-y-3 pt-4">
            <div className="tl-card-subtle rounded-2xl p-3.5 overflow-hidden">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-9 flex items-center justify-center shrink-0">
                  <TruthLensShieldMark className="w-8 h-9 drop-shadow-[0_0_8px_rgba(0,229,255,0.45)]" />
                </div>
                <div className="min-w-0">
                  <div className="text-[13px] font-bold text-white leading-tight">
                    Yaali <span className="text-[#00E5FF]">Detector</span>
                  </div>
                  <div className="text-[9.5px] text-[#7E9AB8] mt-0.5 leading-tight">
                    Verify · Analyze · Know the Truth
                  </div>
                </div>
              </div>
              <p className="mt-2.5 text-[11.5px] text-[#B8CCE4] leading-snug">
                A more informed world starts with you.
              </p>
            </div>

            <div className="px-1 text-[11px] text-[#6B87A8] leading-relaxed">
              <div className="font-semibold text-[#00E5FF]">Yaali Detector</div>
              <div>© 2025. All rights reserved.</div>
            </div>
          </div>
        </aside>

        {/* Mobile Drawer Navigation */}
        {mobileMenuOpen && (
          <div className="fixed inset-0 z-40 lg:hidden flex">
            <div
              className="fixed inset-0 bg-black/70 backdrop-blur-sm"
              onClick={() => setMobileMenuOpen(false)}
            />
            <aside className="relative z-50 w-[260px] bg-[#030D1D] border-r border-cyan-500/25 p-4 flex flex-col justify-between">
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <BrandLogo compact />
                  <button
                    type="button"
                    onClick={() => setMobileMenuOpen(false)}
                    aria-label="Close navigation"
                    className="p-1.5 text-[#8FA8C8] hover:text-white"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>

                {/* Mobile Search */}
                <form onSubmit={handleMobileSearchSubmit} noValidate className="space-y-1.5">
                  <div className="tl-input h-10 rounded-xl px-3 flex items-center gap-2">
                    <button
                      type="submit"
                      disabled={searchLoading}
                      aria-label="Submit mobile search"
                      className="p-0 border-0 bg-transparent text-[#7C96B6] hover:text-[#00E5FF] transition-colors shrink-0 flex items-center justify-center cursor-pointer disabled:cursor-wait"
                    >
                      {searchLoading ? (
                        <Loader2 className="w-4 h-4 text-[#00E5FF] animate-spin" />
                      ) : (
                        <Search className="w-4 h-4" />
                      )}
                    </button>
                    <input
                      ref={mobileSearchInputRef}
                      type="search"
                      value={searchQuery}
                      onChange={(e) => onSearchChange(e.target.value)}
                      placeholder="Search..."
                      aria-label="Search investigations mobile"
                      className="w-full bg-transparent text-sm text-white placeholder:text-[#6B87A8] focus:outline-none"
                    />
                  </div>

                  {searchError && (
                    <div
                      role="alert"
                      className="rounded-xl border border-rose-500/45 bg-[#190A14]/95 px-2.5 py-2 space-y-2 text-xs text-rose-200"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <AlertCircle className="w-3.5 h-3.5 text-rose-400 shrink-0" />
                          <span className="break-words">{searchError}</span>
                        </div>
                        <button
                          type="button"
                          onClick={onClearSearchError}
                          aria-label="Dismiss mobile search error"
                          className="p-0.5 text-rose-300 hover:text-white shrink-0 cursor-pointer"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                      {searchRequiresUpload && onUploadVideoFromSearch && (
                        <button
                          type="button"
                          onClick={() => {
                            onUploadVideoFromSearch();
                            setMobileMenuOpen(false);
                          }}
                          className="tl-btn-cyan w-full h-8 px-3 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
                        >
                          <Upload className="w-3.5 h-3.5" />
                          <span>Upload Video File</span>
                        </button>
                      )}
                    </div>
                  )}
                </form>

                <nav className="space-y-1.5">
                  {navItems.map((item) => {
                    const Icon = item.icon;
                    const isActive = activeTab === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => handleNavClick(item.id)}
                        className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-medium transition-all ${
                          isActive
                            ? 'tl-sidebar-active text-white'
                            : 'text-[#8FA8C8] hover:text-white hover:bg-cyan-500/10'
                        }`}
                      >
                        <Icon className={`w-4 h-4 ${isActive ? 'text-[#00E5FF]' : 'text-[#7C96B6]'}`} />
                        <span>{item.label}</span>
                      </button>
                    );
                  })}
                </nav>
              </div>

              <div className="text-xs text-[#6B87A8]">
                <div className="font-semibold text-[#00E5FF]">Yaali Detector</div>
                <div>© 2025. All rights reserved.</div>
              </div>
            </aside>
          </div>
        )}

        {/* Main Viewport */}
        <main className="flex-1 min-w-0 p-4 sm:p-6 overflow-x-hidden">
          {children}
        </main>
      </div>
    </div>
  );
};
