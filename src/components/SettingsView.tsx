import React, { useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlertTriangle,
  Bell,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  CreditCard,
  Eye,
  EyeOff,
  FileText,
  KeyRound,
  Lightbulb,
  Lock,
  Mail,
  Monitor,
  Moon,
  Search,
  Send,
  Settings as SettingsIcon,
  Shield,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Trash2,
  TrendingUp,
  User as UserIcon,
  X,
} from 'lucide-react';
import type {
  NotificationSettings,
  SettingsTab,
  UserProfile,
} from '../types';
import {
  INDIAN_LANGUAGES,
  WORLD_COUNTRY_LANGUAGES,
  normalizeLanguageValue,
} from '../data/languages';
import { getUserInitials } from '../utils/truthlens';

interface SettingsViewProps {
  user: UserProfile;
  onSaveProfile: (updated: UserProfile) => void;
  onSignOut: () => void;
}

const ToggleSwitch: React.FC<{
  checked: boolean;
  onChange: () => void;
  label: string;
}> = ({ checked, onChange, label }) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    aria-label={label}
    onClick={onChange}
    className={`w-11 h-6 rounded-full p-0.5 transition-colors cursor-pointer shrink-0 flex items-center ${
      checked ? 'bg-[#00E5FF]' : 'bg-[#0C2547] border border-cyan-500/30'
    }`}
  >
    <motion.span
      layout
      transition={{ type: 'spring', stiffness: 520, damping: 32 }}
      className={`block w-5 h-5 rounded-full shadow-sm ${
        checked ? 'bg-white ml-auto' : 'bg-[#7C96B6]'
      }`}
    />
  </button>
);

export const SettingsView: React.FC<SettingsViewProps> = ({
  user,
  onSaveProfile,
  onSignOut,
}) => {
  const [activeSubTab, setActiveSubTab] = useState<SettingsTab>('account');

  // Account tab state
  const [fullName, setFullName] = useState(user.fullName);
  const [email, setEmail] = useState(user.email);
  const [timezone, setTimezone] = useState(user.timezone);
  const [language, setLanguage] = useState(normalizeLanguageValue(user.language));
  const [photoUrl, setPhotoUrl] = useState<string | undefined>(user.photoUrl);
  const [savedBanner, setSavedBanner] = useState<string | null>(null);
  const photoInputRef = useRef<HTMLInputElement>(null);

  // Notifications tab state
  const [notif, setNotif] = useState<NotificationSettings>(user.notificationSettings);

  // Security tab state
  const [twoFactorEnabled, setTwoFactorEnabled] = useState(
    user.securitySettings.twoFactorEnabled
  );
  const [twoFactorMethod, setTwoFactorMethod] = useState<'authenticator' | 'sms'>(
    user.securitySettings.twoFactorMethod
  );
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showCurrPw, setShowCurrPw] = useState(false);
  const [showNewPw, setShowNewPw] = useState(false);
  const [showConfPw, setShowConfPw] = useState(false);
  const [passwordMessage, setPasswordMessage] = useState<{
    type: 'error' | 'success';
    text: string;
  } | null>(null);

  // Security modals
  const [securityModal, setSecurityModal] = useState<
    'backup' | 'sessions' | 'devices' | 'delete' | null
  >(null);

  const showSavedToast = (msg: string) => {
    setSavedBanner(msg);
    setTimeout(() => setSavedBanner(null), 2600);
  };

  const commitUserUpdate = (partial: Partial<UserProfile>, toastMsg?: string) => {
    const cleanedName = fullName.trim() || user.fullName;
    const cleanedEmail = email.trim() || user.email;
    const next: UserProfile = {
      ...user,
      fullName: cleanedName,
      email: cleanedEmail,
      initials: getUserInitials(cleanedName),
      photoUrl,
      timezone,
      language,
      notificationSettings: notif,
      notificationsEnabled: notif.emailAlerts || notif.investigationCompletion,
      securitySettings: {
        ...user.securitySettings,
        twoFactorEnabled,
        twoFactorMethod,
      },
      ...partial,
    };
    onSaveProfile(next);
    if (toastMsg) showSavedToast(toastMsg);
  };

  const handleAccountSave = (e: React.FormEvent) => {
    e.preventDefault();
    commitUserUpdate({}, 'Account changes saved');
  };

  const handlePhotoChange = (file: File | null) => {
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) {
      showSavedToast('Photo exceeds 5 MB limit');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setPhotoUrl(reader.result);
        commitUserUpdate({ photoUrl: reader.result }, 'Profile photo updated');
      }
    };
    reader.readAsDataURL(file);
  };

  const updateNotifKey = (key: keyof NotificationSettings, value: boolean | string | string[]) => {
    const updatedNotif = { ...notif, [key]: value };
    setNotif(updatedNotif);
    commitUserUpdate(
      {
        notificationSettings: updatedNotif,
        notificationsEnabled:
          updatedNotif.emailAlerts || updatedNotif.investigationCompletion,
      },
      'Notification preference updated'
    );
  };

  const toggleQuietDay = (day: string) => {
    const exists = notif.quietDays.includes(day);
    const nextDays = exists
      ? notif.quietDays.filter((d) => d !== day)
      : [...notif.quietDays, day];
    updateNotifKey('quietDays', nextDays);
  };

  // Password validation rules matching Figma Security screen
  const pwRules = [
    { label: 'At least 8 characters', met: newPassword.length >= 8 },
    { label: 'Includes uppercase letter', met: /[A-Z]/.test(newPassword) },
    { label: 'Includes lowercase letter', met: /[a-z]/.test(newPassword) },
    { label: 'Includes a number', met: /[0-9]/.test(newPassword) },
    { label: 'Includes a special character', met: /[^A-Za-z0-9]/.test(newPassword) },
  ];
  const metCount = pwRules.filter((r) => r.met).length;
  const strengthLabel =
    newPassword.length === 0
      ? 'Strong'
      : metCount <= 2
      ? 'Weak'
      : metCount <= 4
      ? 'Moderate'
      : 'Strong';

  const handleUpdatePassword = (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentPassword) {
      setPasswordMessage({ type: 'error', text: 'Enter your current password.' });
      return;
    }
    if (metCount < 5) {
      setPasswordMessage({
        type: 'error',
        text: 'Please meet all password strength requirements.',
      });
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordMessage({ type: 'error', text: 'New passwords do not match.' });
      return;
    }
    setCurrentPassword('');
    setNewPassword('');
    setConfirmPassword('');
    setPasswordMessage({ type: 'success', text: 'Password updated successfully.' });
    commitUserUpdate({
      securitySettings: {
        twoFactorEnabled,
        twoFactorMethod,
        lastPasswordUpdateLabel: 'Just now (0 days ago)',
      },
    });
  };

  const tabHeaderCopy: Record<SettingsTab, { title: string; subtitle: string }> = {
    account: {
      title: 'Settings',
      subtitle: 'Manage your account, notifications, security, and subscription.',
    },
    notifications: {
      title: 'Notifications',
      subtitle:
        'Stay informed with real-time updates, alerts, and important account activity.',
    },
    security: {
      title: 'Security',
      subtitle:
        'Keep your account secure with advanced protection tools and settings.',
    },
    subscription: {
      title: 'Subscription',
      subtitle:
        'Manage your active verification plan, monthly analysis quota, and billing.',
    },
  };

  const tabs: Array<{
    id: SettingsTab;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    { id: 'account', label: 'Account', icon: UserIcon },
    { id: 'notifications', label: 'Notifications', icon: Bell },
    { id: 'security', label: 'Security', icon: ShieldCheck },
    { id: 'subscription', label: 'Subscription', icon: CreditCard },
  ];

  return (
    <div className="tl-card rounded-2xl p-5 sm:p-7 space-y-5">
      {/* Header + Saved Feedback */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-[28px] sm:text-[34px] font-bold text-white tracking-tight leading-tight">
            {tabHeaderCopy[activeSubTab].title}
          </h1>
          <p className="text-[13.5px] text-[#9EB4CF] mt-1">
            {tabHeaderCopy[activeSubTab].subtitle}
          </p>
        </div>

        <AnimatePresence>
          {savedBanner && (
            <motion.div
              initial={{ opacity: 0, y: -6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              className="px-3.5 py-2 rounded-xl bg-emerald-500/15 border border-emerald-400/50 text-emerald-300 text-xs font-semibold flex items-center gap-2 self-start"
            >
              <CheckCircle2 className="w-4 h-4" />
              <span>{savedBanner}</span>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* 4-Column Horizontal Tab Bar matching Figma */}
      <div
        role="tablist"
        aria-label="Settings sections"
        className="grid grid-cols-2 sm:grid-cols-4 rounded-xl border border-cyan-500/35 bg-[#04142B]/80 overflow-hidden divide-y sm:divide-y-0 sm:divide-x divide-cyan-500/20"
      >
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const active = activeSubTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setActiveSubTab(tab.id)}
              className={`relative h-12 px-4 flex items-center justify-center gap-2 text-[14px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
                active
                  ? 'text-[#00E5FF] bg-cyan-500/10'
                  : 'text-[#B8CCE4] hover:text-white hover:bg-cyan-500/5'
              }`}
            >
              <Icon className="w-4 h-4 shrink-0" />
              <span>{tab.label}</span>
              {active && (
                <motion.div
                  layoutId="settings-tab-indicator"
                  className="absolute bottom-0 left-0 right-0 h-[3px] bg-[#00E5FF] shadow-[0_0_10px_#00E5FF]"
                  transition={{ type: 'spring', stiffness: 450, damping: 34 }}
                />
              )}
            </button>
          );
        })}
      </div>

      {/* Sub-tab Body with smooth AnimatePresence */}
      <AnimatePresence mode="wait">
        {activeSubTab === 'account' && (
          <motion.div
            key="account"
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.18 }}
            className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start"
          >
            {/* Left Card: Account preferences */}
            <form
              onSubmit={handleAccountSave}
              className="xl:col-span-7 tl-card-subtle rounded-2xl p-5 sm:p-6 space-y-5"
            >
              <div className="flex items-start gap-3">
                <UserIcon className="w-5 h-5 text-[#00E5FF] mt-0.5 shrink-0" />
                <div>
                  <h2 className="text-[18px] font-bold text-white">Account preferences</h2>
                  <p className="text-[12.5px] text-[#8FA8C8]">
                    Update your profile information and preferences.
                  </p>
                </div>
              </div>

              {/* Avatar & Change Photo */}
              <div className="flex items-center gap-4 pt-1">
                <div className="w-16 h-16 rounded-full bg-[#072246] border border-cyan-400/60 flex items-center justify-center text-xl font-bold text-white overflow-hidden shrink-0 shadow-[0_0_18px_rgba(0,229,255,0.2)]">
                  {photoUrl ? (
                    <img
                      src={photoUrl}
                      alt={user.fullName}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <span>{getUserInitials(fullName)}</span>
                  )}
                </div>
                <div className="space-y-1.5">
                  <div>
                    <div className="text-[15px] font-semibold text-white">
                      {fullName || user.fullName}
                    </div>
                    <div className="text-[12px] text-[#00E5FF]">{user.plan}</div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2.5">
                    <input
                      ref={photoInputRef}
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      className="sr-only"
                      aria-label="Upload profile photo"
                      onChange={(e) => handlePhotoChange(e.target.files?.[0] || null)}
                    />
                    <button
                      type="button"
                      onClick={() => photoInputRef.current?.click()}
                      className="px-3.5 py-1.5 rounded-lg bg-[#051B38] border border-cyan-400/45 text-xs font-medium text-white hover:border-cyan-300 cursor-pointer"
                    >
                      Change photo
                    </button>
                    <span className="text-[11.5px] text-[#7E9AB8]">
                      JPG, PNG or WebP. Max 5 MB.
                    </span>
                  </div>
                </div>
              </div>

              {/* Form Fields matching Figma horizontal label layout */}
              <div className="space-y-3.5 pt-1">
                <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 sm:items-center">
                  <label
                    htmlFor="acc-fullname"
                    className="sm:col-span-3 text-[13px] text-[#B8CCE4]"
                  >
                    Full name
                  </label>
                  <input
                    id="acc-fullname"
                    type="text"
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    className="sm:col-span-9 tl-input h-10 rounded-xl px-3.5 text-sm text-white"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 sm:items-center">
                  <label
                    htmlFor="acc-email"
                    className="sm:col-span-3 text-[13px] text-[#B8CCE4]"
                  >
                    Email address
                  </label>
                  <input
                    id="acc-email"
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="sm:col-span-9 tl-input h-10 rounded-xl px-3.5 text-sm text-white"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 sm:items-center">
                  <label
                    htmlFor="acc-timezone"
                    className="sm:col-span-3 text-[13px] text-[#B8CCE4]"
                  >
                    Time zone
                  </label>
                  <div className="sm:col-span-9 relative">
                    <select
                      id="acc-timezone"
                      value={timezone}
                      onChange={(e) => setTimezone(e.target.value)}
                      className="tl-input w-full h-10 rounded-xl pl-3 pr-9 text-sm text-white bg-[#051329] appearance-none cursor-pointer"
                    >
                      <option value="(GMT-5:00) Eastern Time (US & Canada)">
                        (GMT-5:00) Eastern Time (US &amp; Canada)
                      </option>
                      <option value="(GMT-8:00) Pacific Time (US & Canada)">
                        (GMT-8:00) Pacific Time (US &amp; Canada)
                      </option>
                      <option value="(GMT+0:00) UTC / Greenwich Mean Time">
                        (GMT+0:00) UTC / Greenwich Mean Time
                      </option>
                      <option value="(GMT+1:00) Central European Time">
                        (GMT+1:00) Central European Time
                      </option>
                      <option value="(GMT+5:30) India Standard Time (IST)">
                        (GMT+5:30) India Standard Time (IST)
                      </option>
                      <option value="(GMT+9:00) Japan / Korea Standard Time">
                        (GMT+9:00) Japan / Korea Standard Time
                      </option>
                    </select>
                    <ChevronDown className="w-4 h-4 text-[#8FA8C8] pointer-events-none absolute right-3 top-1/2 -translate-y-1/2" />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 sm:items-center">
                  <label
                    htmlFor="acc-language"
                    className="sm:col-span-3 text-[13px] text-[#B8CCE4]"
                  >
                    Language
                  </label>
                  <div className="sm:col-span-9 relative">
                    <select
                      id="acc-language"
                      value={language}
                      onChange={(e) => setLanguage(e.target.value)}
                      className="tl-input w-full h-10 rounded-xl pl-3 pr-9 text-sm text-white bg-[#051329] appearance-none cursor-pointer"
                    >
                      <optgroup label="Indian Languages (India)">
                        {INDIAN_LANGUAGES.map((lang) => (
                          <option key={lang.value} value={lang.value}>
                            {lang.label}
                          </option>
                        ))}
                      </optgroup>
                      <optgroup label="World & Country Languages">
                        {WORLD_COUNTRY_LANGUAGES.map((lang) => (
                          <option key={lang.value} value={lang.value}>
                            {lang.label}
                          </option>
                        ))}
                      </optgroup>
                    </select>
                    <ChevronDown className="w-4 h-4 text-[#8FA8C8] pointer-events-none absolute right-3 top-1/2 -translate-y-1/2" />
                  </div>
                </div>
              </div>

              <div className="pt-2 border-t border-cyan-500/20 flex items-center justify-between gap-3">
                <button
                  type="button"
                  onClick={onSignOut}
                  className="px-4 py-2 rounded-xl text-xs font-medium bg-[#04142B] border border-cyan-500/30 text-[#9EB4CF] hover:text-white cursor-pointer"
                >
                  Sign out
                </button>
                <button
                  type="submit"
                  className="tl-btn-cyan h-10 px-6 rounded-xl text-sm font-semibold cursor-pointer"
                >
                  Save changes
                </button>
              </div>
            </form>

            {/* Right Column: Notifications Summary + Security Summary */}
            <div className="xl:col-span-5 space-y-5">
              {/* Notifications Card */}
              <section className="tl-card-subtle rounded-2xl p-5 space-y-4">
                <div className="flex items-start gap-3">
                  <Bell className="w-5 h-5 text-[#00E5FF] mt-0.5 shrink-0" />
                  <div>
                    <h2 className="text-[17px] font-bold text-white">Notifications</h2>
                    <p className="text-[12px] text-[#8FA8C8]">
                      Choose what you want to be notified about.
                    </p>
                  </div>
                </div>

                <div className="divide-y divide-cyan-500/15">
                  <div className="py-3 flex items-center justify-between gap-3">
                    <div className="flex items-start gap-2.5">
                      <Mail className="w-4 h-4 text-[#9EB4CF] mt-0.5 shrink-0" />
                      <div>
                        <div className="text-[13.5px] font-semibold text-white">
                          Email alerts
                        </div>
                        <div className="text-[11.5px] text-[#7E9AB8]">
                          Important updates, security alerts, and product news.
                        </div>
                      </div>
                    </div>
                    <ToggleSwitch
                      checked={notif.emailAlerts}
                      onChange={() => updateNotifKey('emailAlerts', !notif.emailAlerts)}
                      label="Toggle Email alerts"
                    />
                  </div>

                  <div className="pt-3 flex items-center justify-between gap-3">
                    <div className="flex items-start gap-2.5">
                      <FileText className="w-4 h-4 text-[#9EB4CF] mt-0.5 shrink-0" />
                      <div>
                        <div className="text-[13.5px] font-semibold text-white">
                          Investigation completion
                        </div>
                        <div className="text-[11.5px] text-[#7E9AB8]">
                          Get notified when your investigations are ready.
                        </div>
                      </div>
                    </div>
                    <ToggleSwitch
                      checked={notif.investigationCompletion}
                      onChange={() =>
                        updateNotifKey(
                          'investigationCompletion',
                          !notif.investigationCompletion
                        )
                      }
                      label="Toggle Investigation completion"
                    />
                  </div>
                </div>
              </section>

              {/* Security Card */}
              <section className="tl-card-subtle rounded-2xl p-5 space-y-4">
                <div className="flex items-start gap-3">
                  <ShieldCheck className="w-5 h-5 text-[#00E5FF] mt-0.5 shrink-0" />
                  <div>
                    <h2 className="text-[17px] font-bold text-white">Security</h2>
                    <p className="text-[12px] text-[#8FA8C8]">Keep your account secure.</p>
                  </div>
                </div>

                <div className="divide-y divide-cyan-500/15">
                  <div className="py-3 flex items-center justify-between gap-3">
                    <div className="flex items-start gap-2.5">
                      <Lock className="w-4 h-4 text-[#9EB4CF] mt-0.5 shrink-0" />
                      <div>
                        <div className="text-[13.5px] font-semibold text-white">
                          Two-factor authentication
                        </div>
                        <div className="text-[11.5px] text-[#7E9AB8]">
                          Add an extra layer of security to your account.
                        </div>
                      </div>
                    </div>
                    <span
                      className={`px-3 py-1 rounded-lg text-xs font-semibold border flex items-center gap-1.5 shrink-0 ${
                        twoFactorEnabled
                          ? 'bg-emerald-500/15 border-emerald-400/50 text-emerald-300'
                          : 'bg-slate-800/70 border-slate-600 text-slate-300'
                      }`}
                    >
                      {twoFactorEnabled && <CheckCircle2 className="w-3.5 h-3.5" />}
                      <span>{twoFactorEnabled ? 'Enabled' : 'Disabled'}</span>
                    </span>
                  </div>

                  <div className="pt-3 flex items-center justify-between gap-3">
                    <div className="flex items-start gap-2.5">
                      <KeyRound className="w-4 h-4 text-[#9EB4CF] mt-0.5 shrink-0" />
                      <div>
                        <div className="text-[13.5px] font-semibold text-white">
                          Last password update
                        </div>
                        <div className="text-[11.5px] text-[#7E9AB8]">
                          {user.securitySettings.lastPasswordUpdateLabel}
                        </div>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setActiveSubTab('security')}
                      className="px-3.5 py-2 rounded-xl bg-[#051B38] border border-cyan-400/40 hover:border-cyan-300 text-xs font-medium text-white flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                    >
                      <SettingsIcon className="w-3.5 h-3.5 text-[#00E5FF]" />
                      <span>Manage security</span>
                    </button>
                  </div>
                </div>
              </section>
            </div>
          </motion.div>
        )}

        {activeSubTab === 'notifications' && (
          <motion.div
            key="notifications"
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.18 }}
            className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start"
          >
            {/* Left Card: Notification preferences (7 Alert types) */}
            <section className="xl:col-span-7 tl-card-subtle rounded-2xl p-4 sm:p-5 space-y-3">
              <div className="flex items-start gap-3">
                <Bell className="w-5 h-5 text-[#00E5FF] mt-0.5 shrink-0" />
                <div>
                  <h2 className="text-[17px] font-bold text-white">
                    Notification preferences
                  </h2>
                  <p className="text-[12px] text-[#8FA8C8]">
                    Choose what you want to be notified about and how.
                  </p>
                </div>
              </div>

              <div className="text-xs font-semibold text-[#CBE0F5]">Alert types</div>
              <div className="space-y-2">
                {[
                  {
                    key: 'investigationUpdates' as const,
                    title: 'Investigation updates',
                    desc: 'Get notified when a media analysis is complete.',
                    icon: Search,
                  },
                  {
                    key: 'misinformationAlerts' as const,
                    title: 'Potential misinformation alerts',
                    desc: 'Receive alerts when content you investigate is flagged as potentially misleading.',
                    icon: AlertTriangle,
                  },
                  {
                    key: 'weeklyInsights' as const,
                    title: 'Weekly insights',
                    desc: 'Get a weekly summary of your investigation activity and notable trends.',
                    icon: TrendingUp,
                  },
                  {
                    key: 'productUpdates' as const,
                    title: 'Product updates',
                    desc: 'Be the first to know about new features and improvements.',
                    icon: SettingsIcon,
                  },
                  {
                    key: 'accountSecurityAlerts' as const,
                    title: 'Account and security alerts',
                    desc: 'Receive important account activity, login alerts, and security notifications.',
                    icon: Mail,
                  },
                  {
                    key: 'tipsEducational' as const,
                    title: 'Tips and educational content',
                    desc: 'Get helpful tips on media literacy and verification techniques.',
                    icon: Lightbulb,
                  },
                  {
                    key: 'specialOffers' as const,
                    title: 'Special offers',
                    desc: 'Receive information about premium plans and offers.',
                    icon: Sparkles,
                  },
                ].map((item) => {
                  const Icon = item.icon;
                  const checked = Boolean(notif[item.key]);
                  return (
                    <div
                      key={item.key}
                      className="rounded-xl border border-cyan-500/25 bg-[#04142B]/65 px-3.5 py-2.5 flex items-center justify-between gap-3"
                    >
                      <div className="flex items-start gap-3 min-w-0">
                        <Icon className="w-4 h-4 text-[#B8CCE4] mt-0.5 shrink-0" />
                        <div className="min-w-0">
                          <div className="text-[13px] font-semibold text-white">
                            {item.title}
                          </div>
                          <div className="text-[11px] text-[#8FA8C8] leading-snug">
                            {item.desc}
                          </div>
                        </div>
                      </div>
                      <ToggleSwitch
                        checked={checked}
                        onChange={() => updateNotifKey(item.key, !checked)}
                        label={`Toggle ${item.title}`}
                      />
                    </div>
                  );
                })}
              </div>
            </section>

            {/* Right Column: Delivery options, Frequency, Quiet hours */}
            <div className="xl:col-span-5 space-y-3.5">
              {/* Delivery options */}
              <section className="tl-card-subtle rounded-2xl p-4 space-y-2.5">
                <div className="flex items-start gap-3">
                  <Send className="w-5 h-5 text-[#00E5FF] mt-0.5 shrink-0" />
                  <div>
                    <h2 className="text-[16.5px] font-bold text-white">Delivery options</h2>
                    <p className="text-[12px] text-[#8FA8C8]">
                      Choose how you want to receive notifications.
                    </p>
                  </div>
                </div>

                <div className="space-y-2.5">
                  {[
                    {
                      key: 'deliveryEmail' as const,
                      title: 'Email',
                      desc: 'Receive notifications via email.',
                      icon: Mail,
                    },
                    {
                      key: 'deliveryPush' as const,
                      title: 'Push notifications',
                      desc: 'Get real-time alerts in your browser.',
                      icon: Smartphone,
                    },
                    {
                      key: 'deliverySms' as const,
                      title: 'SMS (Optional)',
                      desc: 'Receive critical security alerts via text message.',
                      icon: Bell,
                    },
                  ].map((opt) => {
                    const Icon = opt.icon;
                    const checked = Boolean(notif[opt.key]);
                    return (
                      <div
                        key={opt.key}
                        className="rounded-xl border border-cyan-500/25 bg-[#04142B]/65 px-3.5 py-2.5 flex items-center justify-between gap-3"
                      >
                        <div className="flex items-center gap-3">
                          <Icon className="w-4 h-4 text-[#B8CCE4] shrink-0" />
                          <div>
                            <div className="text-[13px] font-semibold text-white">
                              {opt.title}
                            </div>
                            <div className="text-[11px] text-[#7E9AB8]">{opt.desc}</div>
                          </div>
                        </div>
                        <ToggleSwitch
                          checked={checked}
                          onChange={() => updateNotifKey(opt.key, !checked)}
                          label={`Toggle ${opt.title}`}
                        />
                      </div>
                    );
                  })}
                </div>
              </section>

              {/* Notification frequency */}
              <section className="tl-card-subtle rounded-2xl p-4 space-y-2.5">
                <div className="flex items-start gap-3">
                  <Clock className="w-5 h-5 text-[#00E5FF] mt-0.5 shrink-0" />
                  <div>
                    <h2 className="text-[16.5px] font-bold text-white">
                      Notification frequency
                    </h2>
                    <p className="text-[12px] text-[#8FA8C8]">
                      Control how often you receive non-critical notifications.
                    </p>
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="notif-frequency"
                    className="block text-[11px] text-[#8FA8C8] mb-1"
                  >
                    Frequency
                  </label>
                  <div className="relative">
                    <select
                      id="notif-frequency"
                      value={notif.frequency}
                      onChange={(e) => updateNotifKey('frequency', e.target.value)}
                      className="tl-input w-full h-9 rounded-xl pl-3 pr-9 text-xs text-white bg-[#051329] appearance-none cursor-pointer"
                    >
                      <option value="Real-time (recommended)">
                        Real-time (recommended)
                      </option>
                      <option value="Hourly digest">Hourly digest</option>
                      <option value="Daily summary">Daily summary</option>
                    </select>
                    <ChevronDown className="w-4 h-4 text-[#8FA8C8] pointer-events-none absolute right-3 top-1/2 -translate-y-1/2" />
                  </div>
                </div>
              </section>

              {/* Quiet hours */}
              <section className="tl-card-subtle rounded-2xl p-4 space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-start gap-3">
                    <Moon className="w-5 h-5 text-[#00E5FF] mt-0.5 shrink-0" />
                    <div>
                      <h2 className="text-[16.5px] font-bold text-white">Quiet hours</h2>
                      <p className="text-[12px] text-[#8FA8C8]">
                        Pause non-critical notifications during specific hours.
                      </p>
                    </div>
                  </div>
                  <ToggleSwitch
                    checked={notif.quietHoursEnabled}
                    onChange={() =>
                      updateNotifKey('quietHoursEnabled', !notif.quietHoursEnabled)
                    }
                    label="Toggle Quiet hours"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label
                      htmlFor="quiet-start"
                      className="block text-[11px] text-[#8FA8C8] mb-1"
                    >
                      Start time
                    </label>
                    <div className="relative">
                      <select
                        id="quiet-start"
                        value={notif.quietStart}
                        onChange={(e) => updateNotifKey('quietStart', e.target.value)}
                        disabled={!notif.quietHoursEnabled}
                        className="tl-input w-full h-9 rounded-lg pl-2.5 pr-8 text-xs text-white bg-[#051329] appearance-none cursor-pointer disabled:opacity-50"
                      >
                        <option value="9:00 PM">9:00 PM</option>
                        <option value="10:00 PM">10:00 PM</option>
                        <option value="11:00 PM">11:00 PM</option>
                      </select>
                      <ChevronDown className="w-3.5 h-3.5 text-[#8FA8C8] pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2" />
                    </div>
                  </div>
                  <div>
                    <label
                      htmlFor="quiet-end"
                      className="block text-[11px] text-[#8FA8C8] mb-1"
                    >
                      End time
                    </label>
                    <div className="relative">
                      <select
                        id="quiet-end"
                        value={notif.quietEnd}
                        onChange={(e) => updateNotifKey('quietEnd', e.target.value)}
                        disabled={!notif.quietHoursEnabled}
                        className="tl-input w-full h-9 rounded-lg pl-2.5 pr-8 text-xs text-white bg-[#051329] appearance-none cursor-pointer disabled:opacity-50"
                      >
                        <option value="6:00 AM">6:00 AM</option>
                        <option value="7:00 AM">7:00 AM</option>
                        <option value="8:00 AM">8:00 AM</option>
                      </select>
                      <ChevronDown className="w-3.5 h-3.5 text-[#8FA8C8] pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2" />
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-7 gap-1.5">
                  {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((day) => {
                    const active = notif.quietDays.includes(day);
                    return (
                      <button
                        key={day}
                        type="button"
                        onClick={() => toggleQuietDay(day)}
                        disabled={!notif.quietHoursEnabled}
                        className={`h-8 rounded-lg text-[11px] font-semibold transition-all cursor-pointer disabled:opacity-45 ${
                          active
                            ? 'tl-btn-cyan'
                            : 'bg-[#04142B] border border-cyan-500/25 text-[#9EB4CF] hover:text-white'
                        }`}
                      >
                        {day}
                      </button>
                    );
                  })}
                </div>
              </section>
            </div>
          </motion.div>
        )}

        {activeSubTab === 'security' && (
          <motion.div
            key="security"
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.18 }}
            className="space-y-5"
          >
            <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-stretch">
              {/* Top Left: Two-factor authentication */}
              <section className="xl:col-span-6 tl-card-subtle rounded-2xl p-5 sm:p-6 flex flex-col justify-between gap-4">
                <div className="space-y-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-start gap-3">
                      <Lock className="w-5 h-5 text-[#00E5FF] mt-0.5 shrink-0" />
                      <div>
                        <h2 className="text-[17px] font-bold text-white">
                          Two-factor authentication
                        </h2>
                        <p className="text-[12px] text-[#8FA8C8]">
                          Add an extra layer of security to your account.
                        </p>
                      </div>
                    </div>
                    <span
                      className={`px-3 py-1 rounded-lg text-xs font-semibold border flex items-center gap-1.5 shrink-0 ${
                        twoFactorEnabled
                          ? 'bg-emerald-500/15 border-emerald-400/50 text-emerald-300'
                          : 'bg-slate-800/70 border-slate-600 text-slate-300'
                      }`}
                    >
                      {twoFactorEnabled && <CheckCircle2 className="w-3.5 h-3.5" />}
                      <span>{twoFactorEnabled ? 'Enabled' : 'Disabled'}</span>
                    </span>
                  </div>

                  <div className="text-xs font-semibold text-[#CBE0F5]">
                    Authentication method
                  </div>

                  <div className="space-y-2.5">
                    <button
                      type="button"
                      onClick={() => {
                        setTwoFactorMethod('authenticator');
                        commitUserUpdate(
                          {
                            securitySettings: {
                              ...user.securitySettings,
                              twoFactorEnabled,
                              twoFactorMethod: 'authenticator',
                            },
                          },
                          '2FA method set to Authenticator app'
                        );
                      }}
                      className={`w-full rounded-xl p-3.5 border text-left flex items-center justify-between gap-3 transition-colors cursor-pointer ${
                        twoFactorMethod === 'authenticator'
                          ? 'border-cyan-400 bg-cyan-500/10'
                          : 'border-cyan-500/25 bg-[#04142B]/70 hover:border-cyan-400/50'
                      }`}
                    >
                      <div className="flex items-start gap-3">
                        <Smartphone className="w-4 h-4 text-[#00E5FF] mt-0.5 shrink-0" />
                        <div>
                          <div className="text-[13.5px] font-semibold text-white">
                            Authenticator app (Recommended)
                          </div>
                          <div className="text-[11.5px] text-[#8FA8C8] mt-0.5">
                            Use an authenticator app like Google Authenticator, Authy, or Microsoft Authenticator.
                          </div>
                        </div>
                      </div>
                      <span
                        className={`w-4 h-4 rounded-full border-2 flex items-center justify-center shrink-0 ${
                          twoFactorMethod === 'authenticator'
                            ? 'border-[#00E5FF]'
                            : 'border-[#5F7A99]'
                        }`}
                      >
                        {twoFactorMethod === 'authenticator' && (
                          <span className="w-2 h-2 rounded-full bg-[#00E5FF]" />
                        )}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setTwoFactorMethod('sms');
                        commitUserUpdate(
                          {
                            securitySettings: {
                              ...user.securitySettings,
                              twoFactorEnabled,
                              twoFactorMethod: 'sms',
                            },
                          },
                          '2FA method set to Text message (SMS)'
                        );
                      }}
                      className={`w-full rounded-xl p-3.5 border text-left flex items-center justify-between gap-3 transition-colors cursor-pointer ${
                        twoFactorMethod === 'sms'
                          ? 'border-cyan-400 bg-cyan-500/10'
                          : 'border-cyan-500/25 bg-[#04142B]/70 hover:border-cyan-400/50'
                      }`}
                    >
                      <div className="flex items-start gap-3">
                        <Mail className="w-4 h-4 text-[#9EB4CF] mt-0.5 shrink-0" />
                        <div>
                          <div className="text-[13.5px] font-semibold text-white">
                            Text message (SMS)
                          </div>
                          <div className="text-[11.5px] text-[#8FA8C8] mt-0.5">
                            Receive verification codes via text message.
                          </div>
                        </div>
                      </div>
                      <span
                        className={`w-4 h-4 rounded-full border-2 flex items-center justify-center shrink-0 ${
                          twoFactorMethod === 'sms'
                            ? 'border-[#00E5FF]'
                            : 'border-[#5F7A99]'
                        }`}
                      >
                        {twoFactorMethod === 'sms' && (
                          <span className="w-2 h-2 rounded-full bg-[#00E5FF]" />
                        )}
                      </span>
                    </button>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
                  <button
                    type="button"
                    onClick={() => setSecurityModal('backup')}
                    className="px-4 py-2 rounded-xl bg-[#051B38] border border-cyan-400/40 hover:border-cyan-300 text-xs font-medium text-white flex items-center gap-2 cursor-pointer"
                  >
                    <FileText className="w-3.5 h-3.5 text-[#00E5FF]" />
                    <span>View backup codes</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      const next = !twoFactorEnabled;
                      setTwoFactorEnabled(next);
                      commitUserUpdate(
                        {
                          securitySettings: {
                            ...user.securitySettings,
                            twoFactorEnabled: next,
                            twoFactorMethod,
                          },
                        },
                        next
                          ? 'Two-factor authentication enabled'
                          : 'Two-factor authentication disabled'
                      );
                    }}
                    className="px-4 py-2 rounded-xl bg-[#04142B] border border-cyan-500/35 hover:border-cyan-300 text-xs font-semibold text-[#00E5FF] cursor-pointer"
                  >
                    {twoFactorEnabled ? 'Disable 2FA' : 'Enable 2FA'}
                  </button>
                </div>
              </section>

              {/* Top Right: Update password */}
              <form
                onSubmit={handleUpdatePassword}
                className="xl:col-span-6 tl-card-subtle rounded-2xl p-5 sm:p-6 space-y-4"
              >
                <div className="flex items-start gap-3">
                  <KeyRound className="w-5 h-5 text-[#00E5FF] mt-0.5 shrink-0" />
                  <div>
                    <h2 className="text-[17px] font-bold text-white">Update password</h2>
                    <p className="text-[12px] text-[#8FA8C8]">
                      Choose a strong, unique password to keep your account safe.
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-start">
                  <div className="md:col-span-7 space-y-3">
                    <div>
                      <label
                        htmlFor="sec-curr-pw"
                        className="block text-xs text-[#CBE0F5] mb-1"
                      >
                        Current password
                      </label>
                      <div className="tl-input h-9 rounded-xl px-3 flex items-center gap-2">
                        <input
                          id="sec-curr-pw"
                          type={showCurrPw ? 'text' : 'password'}
                          value={currentPassword}
                          onChange={(e) => setCurrentPassword(e.target.value)}
                          placeholder="Enter current password"
                          className="w-full bg-transparent text-xs text-white placeholder:text-[#5F7A99] focus:outline-none"
                        />
                        <button
                          type="button"
                          onClick={() => setShowCurrPw((p) => !p)}
                          aria-label="Toggle current password visibility"
                          className="text-[#7C96B6] hover:text-white"
                        >
                          {showCurrPw ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                        </button>
                      </div>
                    </div>

                    <div>
                      <label
                        htmlFor="sec-new-pw"
                        className="block text-xs text-[#CBE0F5] mb-1"
                      >
                        New password
                      </label>
                      <div className="tl-input h-9 rounded-xl px-3 flex items-center gap-2">
                        <input
                          id="sec-new-pw"
                          type={showNewPw ? 'text' : 'password'}
                          value={newPassword}
                          onChange={(e) => setNewPassword(e.target.value)}
                          placeholder="Enter new password"
                          className="w-full bg-transparent text-xs text-white placeholder:text-[#5F7A99] focus:outline-none"
                        />
                        <button
                          type="button"
                          onClick={() => setShowNewPw((p) => !p)}
                          aria-label="Toggle new password visibility"
                          className="text-[#7C96B6] hover:text-white"
                        >
                          {showNewPw ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                        </button>
                      </div>
                      <div className="mt-1.5 space-y-1">
                        <div className="text-[11px] text-[#9EB4CF]">
                          Password strength:{' '}
                          <span
                            className={
                              strengthLabel === 'Strong'
                                ? 'text-emerald-400 font-semibold'
                                : strengthLabel === 'Moderate'
                                ? 'text-amber-300 font-semibold'
                                : 'text-rose-400 font-semibold'
                            }
                          >
                            {strengthLabel}
                          </span>
                        </div>
                        <div className="grid grid-cols-4 gap-1.5">
                          {[1, 2, 3, 4].map((seg) => {
                            const active =
                              newPassword.length === 0 ||
                              metCount >= seg + 1 ||
                              (seg === 1 && newPassword.length > 0);
                            return (
                              <span
                                key={seg}
                                className={`h-1.5 rounded-full transition-colors ${
                                  active ? 'bg-emerald-400' : 'bg-[#0C2547]'
                                }`}
                              />
                            );
                          })}
                        </div>
                      </div>
                    </div>

                    <div>
                      <label
                        htmlFor="sec-conf-pw"
                        className="block text-xs text-[#CBE0F5] mb-1"
                      >
                        Confirm new password
                      </label>
                      <div className="tl-input h-9 rounded-xl px-3 flex items-center gap-2">
                        <input
                          id="sec-conf-pw"
                          type={showConfPw ? 'text' : 'password'}
                          value={confirmPassword}
                          onChange={(e) => setConfirmPassword(e.target.value)}
                          placeholder="Re-enter new password"
                          className="w-full bg-transparent text-xs text-white placeholder:text-[#5F7A99] focus:outline-none"
                        />
                        <button
                          type="button"
                          onClick={() => setShowConfPw((p) => !p)}
                          aria-label="Toggle confirm password visibility"
                          className="text-[#7C96B6] hover:text-white"
                        >
                          {showConfPw ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* 5 Password Checklist Rules matching Figma */}
                  <div className="md:col-span-5 space-y-2.5 pt-2">
                    {pwRules.map((rule) => {
                      const satisfied = newPassword.length === 0 ? true : rule.met;
                      return (
                        <div
                          key={rule.label}
                          className="flex items-center gap-2 text-[11.5px]"
                        >
                          <span
                            className={`w-4 h-4 rounded-full flex items-center justify-center shrink-0 ${
                              satisfied
                                ? 'bg-emerald-400 text-[#02101D]'
                                : 'bg-[#0C2547] text-[#6B87A8]'
                            }`}
                          >
                            <Check className="w-2.5 h-2.5 stroke-[3]" />
                          </span>
                          <span className={satisfied ? 'text-[#CBE0F5]' : 'text-[#7E9AB8]'}>
                            {rule.label}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {passwordMessage && (
                  <p
                    className={`text-xs ${
                      passwordMessage.type === 'error'
                        ? 'text-rose-400'
                        : 'text-emerald-400'
                    }`}
                  >
                    {passwordMessage.text}
                  </p>
                )}

                <div className="flex justify-end pt-1">
                  <button
                    type="submit"
                    className="tl-btn-cyan h-10 px-5 rounded-xl text-sm font-semibold cursor-pointer"
                  >
                    Update password
                  </button>
                </div>
              </form>
            </div>

            {/* Bottom Full-Width Card: Account security management */}
            <section className="tl-card-subtle rounded-2xl p-5 space-y-3.5">
              <div className="flex items-start gap-3">
                <Shield className="w-5 h-5 text-[#00E5FF] mt-0.5 shrink-0" />
                <div>
                  <h2 className="text-[17px] font-bold text-white">
                    Account security management
                  </h2>
                  <p className="text-[12px] text-[#8FA8C8]">
                    Manage devices, sessions, and other security settings.
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <button
                  type="button"
                  onClick={() => setSecurityModal('sessions')}
                  className="rounded-xl border border-cyan-500/25 bg-[#04142B]/70 hover:border-cyan-300/60 p-4 flex items-center justify-between gap-3 text-left transition-colors cursor-pointer"
                >
                  <div className="flex items-start gap-3">
                    <Monitor className="w-5 h-5 text-[#B8CCE4] mt-0.5 shrink-0" />
                    <div>
                      <div className="text-sm font-semibold text-white">Active sessions</div>
                      <div className="text-xs text-[#8FA8C8]">
                        Manage devices where you&apos;re signed in.
                      </div>
                    </div>
                  </div>
                  <ChevronRight className="w-4 h-4 text-[#00E5FF] shrink-0" />
                </button>

                <button
                  type="button"
                  onClick={() => setSecurityModal('devices')}
                  className="rounded-xl border border-cyan-500/25 bg-[#04142B]/70 hover:border-cyan-300/60 p-4 flex items-center justify-between gap-3 text-left transition-colors cursor-pointer"
                >
                  <div className="flex items-start gap-3">
                    <Smartphone className="w-5 h-5 text-[#B8CCE4] mt-0.5 shrink-0" />
                    <div>
                      <div className="text-sm font-semibold text-white">Trusted devices</div>
                      <div className="text-xs text-[#8FA8C8]">
                        View and manage your trusted devices.
                      </div>
                    </div>
                  </div>
                  <ChevronRight className="w-4 h-4 text-[#00E5FF] shrink-0" />
                </button>

                <button
                  type="button"
                  onClick={() => setSecurityModal('delete')}
                  className="rounded-xl border border-cyan-500/25 bg-[#04142B]/70 hover:border-rose-400/60 p-4 flex items-center justify-between gap-3 text-left transition-colors cursor-pointer"
                >
                  <div className="flex items-start gap-3">
                    <Trash2 className="w-5 h-5 text-[#B8CCE4] mt-0.5 shrink-0" />
                    <div>
                      <div className="text-sm font-semibold text-white">Delete account</div>
                      <div className="text-xs text-[#8FA8C8]">
                        Permanently delete your account and data.
                      </div>
                    </div>
                  </div>
                  <ChevronRight className="w-4 h-4 text-[#00E5FF] shrink-0" />
                </button>
              </div>
            </section>
          </motion.div>
        )}

        {activeSubTab === 'subscription' && (
          <motion.div
            key="subscription"
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.18 }}
            className="space-y-5"
          >
            {/* Usage Summary */}
            <section className="tl-card-subtle rounded-2xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="space-y-1.5 flex-1">
                <div className="text-xs font-semibold uppercase tracking-wider text-[#00E5FF]">
                  Active Plan · {user.plan}
                </div>
                <div className="text-lg font-bold text-white">
                  Monthly Verification Quota
                </div>
                <div className="w-full max-w-md h-2.5 rounded-full bg-[#04142B] border border-cyan-500/25 overflow-hidden">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-[#0EA5E9] to-[#00E5FF]"
                    style={{
                      width:
                        user.plan === 'Free Plan'
                          ? '51%'
                          : user.plan === 'Pro Analyst'
                          ? '18%'
                          : '6%',
                    }}
                  />
                </div>
                <div className="text-xs text-[#8FA8C8] tabular-nums">
                  {user.plan === 'Free Plan'
                    ? '128 of 250 monthly analyses used'
                    : user.plan === 'Pro Analyst'
                    ? '128 of 2,500 monthly analyses used'
                    : '128 of 25,000 monthly analyses used'}
                </div>
              </div>
              <div className="text-xs text-[#8FA8C8]">
                Renewal date: <span className="text-white font-medium">May 1, 2025</span>
              </div>
            </section>

            {/* Plan Tiers */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {(
                [
                  {
                    name: 'Free Plan' as const,
                    price: '$0',
                    period: '/month',
                    desc: 'Essential media verification for individual researchers.',
                    features: [
                      '250 analyses / month',
                      'URL & claim fact-checking',
                      'Standard forensic reports',
                    ],
                  },
                  {
                    name: 'Pro Analyst' as const,
                    price: '$29',
                    period: '/month',
                    desc: 'Deepfake detection & priority multi-source audits.',
                    features: [
                      '2,500 analyses / month',
                      'High-res video & audio forensics',
                      'PDF / DOCX / JSON report export',
                    ],
                  },
                  {
                    name: 'Enterprise Team' as const,
                    price: '$99',
                    period: '/month',
                    desc: 'Newsroom & compliance-scale verification workspace.',
                    features: [
                      '25,000 analyses / month',
                      'Dedicated batch API & webhooks',
                      'Team audit logs & SLA support',
                    ],
                  },
                ] as const
              ).map((tier) => {
                const isCurrent = user.plan === tier.name;
                return (
                  <div
                    key={tier.name}
                    className={`rounded-2xl p-5 flex flex-col justify-between gap-5 border transition-colors ${
                      isCurrent
                        ? 'border-[#00E5FF] bg-cyan-500/10 shadow-[0_0_24px_rgba(0,229,255,0.14)]'
                        : 'border-cyan-500/25 bg-[#04142B]/70'
                    }`}
                  >
                    <div className="space-y-3">
                      <div className="flex items-center justify-between">
                        <h3 className="text-base font-bold text-white">{tier.name}</h3>
                        {isCurrent && (
                          <span className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-[#00E5FF]/20 text-[#00E5FF] border border-cyan-400/50">
                            Current
                          </span>
                        )}
                      </div>
                      <div className="flex items-baseline gap-1">
                        <span className="text-3xl font-bold text-white tabular-nums">
                          {tier.price}
                        </span>
                        <span className="text-xs text-[#8FA8C8]">{tier.period}</span>
                      </div>
                      <p className="text-xs text-[#8FA8C8] leading-relaxed">
                        {tier.desc}
                      </p>
                      <ul className="space-y-2 pt-1">
                        {tier.features.map((f) => (
                          <li
                            key={f}
                            className="flex items-center gap-2 text-xs text-[#CBE0F5]"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5 text-[#00E5FF] shrink-0" />
                            <span>{f}</span>
                          </li>
                        ))}
                      </ul>
                    </div>

                    <button
                      type="button"
                      disabled={isCurrent}
                      onClick={() =>
                        commitUserUpdate({ plan: tier.name }, `Switched to ${tier.name}`)
                      }
                      className={`w-full h-10 rounded-xl text-sm font-semibold transition-all cursor-pointer disabled:cursor-default ${
                        isCurrent
                          ? 'bg-[#051B38] border border-cyan-400/35 text-[#8FA8C8]'
                          : 'tl-btn-cyan'
                      }`}
                    >
                      {isCurrent ? 'Active Plan' : `Switch to ${tier.name}`}
                    </button>
                  </div>
                );
              })}
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Security Detail Modal */}
      {securityModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Security details"
        >
          <div className="tl-card rounded-2xl max-w-md w-full p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-bold text-white">
                {securityModal === 'backup' && 'Two-Factor Backup Codes'}
                {securityModal === 'sessions' && 'Active Sessions'}
                {securityModal === 'devices' && 'Trusted Devices'}
                {securityModal === 'delete' && 'Delete Account'}
              </h3>
              <button
                type="button"
                onClick={() => setSecurityModal(null)}
                aria-label="Close security modal"
                className="p-1.5 rounded-lg text-[#8FA8C8] hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {securityModal === 'backup' && (
              <div className="space-y-3">
                <p className="text-xs text-[#9EB4CF]">
                  Store these one-time recovery codes in a safe place. Each code can only be used once.
                </p>
                <div className="grid grid-cols-2 gap-2 font-mono text-xs text-[#00E5FF]">
                  {['TL94-K82M', 'TL31-P77X', 'TL65-V19Q', 'TL82-N40Z'].map((code) => (
                    <div
                      key={code}
                      className="rounded-lg bg-[#04142B] border border-cyan-500/30 px-3 py-2 text-center"
                    >
                      {code}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {securityModal === 'sessions' && (
              <div className="space-y-2.5 text-xs">
                <div className="rounded-xl bg-[#04142B] border border-cyan-500/25 p-3 flex items-center justify-between">
                  <div>
                    <div className="text-white font-semibold">Chrome on Linux</div>
                    <div className="text-[#8FA8C8]">Current session · Active now</div>
                  </div>
                  <span className="text-emerald-400 font-semibold">Active</span>
                </div>
              </div>
            )}

            {securityModal === 'devices' && (
              <div className="space-y-2.5 text-xs">
                <div className="rounded-xl bg-[#04142B] border border-cyan-500/25 p-3">
                  <div className="text-white font-semibold">Workstation Browser</div>
                  <div className="text-[#8FA8C8]">Verified via Authenticator App</div>
                </div>
              </div>
            )}

            {securityModal === 'delete' && (
              <div className="space-y-3">
                <p className="text-xs text-rose-200 leading-relaxed">
                  Deleting your workspace clears local investigations and signs you out immediately.
                </p>
                <div className="flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setSecurityModal(null)}
                    className="px-4 py-2 rounded-xl text-xs bg-[#04142B] border border-cyan-500/30 text-white"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      localStorage.clear();
                      setSecurityModal(null);
                      onSignOut();
                    }}
                    className="px-4 py-2 rounded-xl text-xs font-semibold bg-rose-600 hover:bg-rose-500 text-white cursor-pointer"
                  >
                    Confirm Delete
                  </button>
                </div>
              </div>
            )}

            {securityModal !== 'delete' && (
              <button
                type="button"
                onClick={() => setSecurityModal(null)}
                className="tl-btn-cyan w-full h-10 rounded-xl text-sm font-semibold cursor-pointer"
              >
                Done
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
