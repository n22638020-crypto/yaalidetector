import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowRight,
  Check,
  CheckCircle2,
  Eye,
  EyeOff,
  FileText,
  Lock,
  Mail,
  Play,
  Search,
  ShieldCheck,
  User,
  Users,
  X,
  Zap,
} from 'lucide-react';
import { BrandLogo } from './BrandLogo';
import {
  loginUser,
  loginWithFirebaseIdToken,
  registerUser,
} from '../services/apiClient';
import {
  formatFirebaseAuthError,
  signInWithGooglePopup,
  upsertUserProfileDoc,
} from '../lib/firebase';
import type { UserProfile } from '../types';
import { validateAuthForm } from '../utils/truthlens';

interface AuthScreenProps {
  onCompleteAuth: (payload: {
    user: UserProfile;
    mode: 'signup' | 'signin';
    firebaseUid?: string;
  }) => void | Promise<void>;
}

export const AuthScreen: React.FC<AuthScreenProps> = ({ onCompleteAuth }) => {
  const [mode, setMode] = useState<'signup' | 'signin'>('signin');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [agreedToTerms, setAgreedToTerms] = useState(true);
  const [errors, setErrors] = useState<
    Partial<Record<'fullName' | 'email' | 'password' | 'agreedToTerms' | 'form', string>>
  >({});
  const [submitting, setSubmitting] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [legalModal, setLegalModal] = useState<'terms' | 'privacy' | null>(null);
  const [scanPulseActive, setScanPulseActive] = useState(false);

  useEffect(() => {
    if (!legalModal) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setLegalModal(null);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [legalModal]);

  const clearFieldError = (
    field: 'fullName' | 'email' | 'password' | 'agreedToTerms'
  ) => {
    setErrors((prev) => {
      if (!prev[field] && !prev.form) return prev;
      const next = { ...prev };
      delete next[field];
      delete next.form;
      return next;
    });
  };

  const switchMode = (nextMode: 'signup' | 'signin') => {
    setErrors({});
    setShowPassword(false);
    setMode(nextMode);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const validation = validateAuthForm({
      fullName,
      email,
      password,
      agreedToTerms,
      mode,
    });
    if (!validation.valid) {
      setErrors(validation.errors);
      return;
    }

    setErrors({});
    setSubmitting(true);
    try {
      const authResult =
        mode === 'signup'
          ? await registerUser({
              fullName: fullName.trim(),
              email: email.trim(),
              password,
              acceptedTerms: agreedToTerms,
            })
          : await loginUser({
              email: email.trim(),
              password,
            });
      await onCompleteAuth({
        user: authResult.user,
        mode,
      });
    } catch (err: unknown) {
      const message =
        err instanceof Error ? err.message : 'Authentication failed. Please try again.';
      setErrors({ form: message });
    } finally {
      setSubmitting(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setErrors({});
    setGoogleLoading(true);
    try {
      const { user: fbUser, idToken } = await signInWithGooglePopup();
      const authResult = await loginWithFirebaseIdToken(idToken);
      const mergedProfile: UserProfile = {
        ...authResult.user,
        photoUrl: authResult.user.photoUrl || fbUser.photoURL || undefined,
      };
      try {
        await upsertUserProfileDoc(fbUser.uid, mergedProfile);
      } catch (profileErr) {
        console.warn('Firestore profile sync skipped:', profileErr);
      }
      await onCompleteAuth({
        user: mergedProfile,
        mode: authResult.isNewUser ? 'signup' : 'signin',
        firebaseUid: fbUser.uid,
      });
    } catch (err: unknown) {
      setErrors({ form: formatFirebaseAuthError(err) });
    } finally {
      setGoogleLoading(false);
    }
  };

  const handleOAuth = (provider: 'Google' | 'GitHub') => {
    if (provider === 'Google') {
      void handleGoogleSignIn();
      return;
    }
    setErrors({
      form: 'GitHub sign-in is not enabled yet. Please use Continue with Google or email and password.',
    });
  };

  return (
    <div className="relative z-10 min-h-screen flex flex-col justify-between">
      {/* Top Header matching Figma Screen 1 */}
      <header className="w-full border-b border-cyan-500/20 bg-[#020813]/75 backdrop-blur-md">
        <div className="max-w-[1360px] mx-auto px-6 lg:px-10 h-[76px] flex items-center justify-between gap-6">
          <BrandLogo />
          <div className="hidden sm:flex flex-col items-end">
            <div className="flex items-center gap-3 text-sm font-medium text-[#B8CCE4]">
              <span>Verify</span>
              <span className="text-cyan-400" aria-hidden="true">•</span>
              <span>Analyze</span>
              <span className="text-cyan-400" aria-hidden="true">•</span>
              <span className="text-white font-semibold">Know the Truth</span>
            </div>
            <div className="mt-1.5 w-48 h-px bg-gradient-to-r from-transparent via-[#00E5FF]/80 to-transparent shadow-[0_0_8px_rgba(0,229,255,0.65)]" />
          </div>
        </div>
      </header>

      {/* Main Hero & Auth Card */}
      <main className="flex-1 flex items-center py-8 lg:py-10">
        <div className="max-w-[1360px] w-full mx-auto px-6 lg:px-10 grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-center">
          {/* Left Column: Hero Copy + Face Scan Graphic + Bottom Stats Bar */}
          <motion.div
            initial={{ opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
            className="lg:col-span-7 flex flex-col gap-7"
          >
            <div className="grid grid-cols-1 md:grid-cols-12 gap-6 items-center">
              {/* Left Text & Feature List */}
              <div className="md:col-span-7 space-y-5">
                <h1 className="text-[32px] sm:text-[36px] xl:text-[39px] font-bold tracking-tight leading-[1.14]">
                  <span className="text-white block md:whitespace-nowrap">Smarter Verification.</span>
                  <span className="text-[#00E5FF] block md:whitespace-nowrap">A Safer Internet.</span>
                </h1>
                <p className="text-[15px] leading-relaxed text-[#9EB4CF] max-w-[440px]">
                  Yaali Detector uses advanced AI to detect deepfakes, verify facts, and analyze media — so you can trust what you see, share and believe.
                </p>

                <ul className="space-y-4 pt-1">
                  {[
                    {
                      icon: ShieldCheck,
                      title: 'Detect Deepfakes',
                      desc: 'AI-powered video, audio & image analysis',
                    },
                    {
                      icon: Search,
                      title: 'Fact-Check Claims',
                      desc: 'Cross-check with trusted sources',
                    },
                    {
                      icon: FileText,
                      title: 'Get Evidence',
                      desc: 'Transparent reports with source links',
                    },
                  ].map((item, idx) => {
                    const Icon = item.icon;
                    return (
                      <motion.li
                        key={item.title}
                        initial={{ opacity: 0, x: -10 }}
                        animate={{ opacity: 1, x: 0 }}
                        transition={{ delay: 0.12 + idx * 0.08, duration: 0.35 }}
                        className="flex items-start gap-3.5"
                      >
                        <div className="w-10 h-10 rounded-xl bg-[#051B38] border border-cyan-400/35 flex items-center justify-center shrink-0 shadow-[0_0_14px_rgba(6,229,255,0.16)]">
                          <Icon className="w-5 h-5 text-[#00E5FF]" />
                        </div>
                        <div>
                          <div className="text-[15px] font-semibold text-white">{item.title}</div>
                          <div className="text-[13px] text-[#839BB8]">{item.desc}</div>
                        </div>
                      </motion.li>
                    );
                  })}
                </ul>
              </div>

              {/* Center-Right Holographic AI Face Scan Visual */}
              <div className="md:col-span-5 flex items-center justify-center">
                <div className="relative w-[240px] h-[250px] sm:w-[265px] sm:h-[270px] flex items-center justify-center">
                  {/* Corner targeting brackets */}
                  <span className="absolute top-3 left-2 w-5 h-5 border-t-2 border-l-2 border-cyan-400/75 rounded-tl-sm" />
                  <span className="absolute top-3 right-6 w-5 h-5 border-t-2 border-r-2 border-cyan-400/75 rounded-tr-sm" />
                  <span className="absolute bottom-3 left-2 w-5 h-5 border-b-2 border-l-2 border-cyan-400/75 rounded-bl-sm" />
                  <span className="absolute bottom-3 right-6 w-5 h-5 border-b-2 border-r-2 border-cyan-400/75 rounded-br-sm" />

                  <div className="relative w-[200px] h-[215px] rounded-2xl overflow-hidden border border-cyan-500/20 bg-[#020B1A]">
                    <img
                      src="/src/assets/images/hero_ai_face_scan_1796970618702.jpg"
                      alt="Holographic AI deepfake face analysis"
                      referrerPolicy="no-referrer"
                      className={`w-full h-full object-cover transition-transform duration-500 ${
                        scanPulseActive ? 'scale-105 brightness-110' : ''
                      }`}
                    />
                    {/* Animated biometric laser scanline */}
                    <div
                      aria-hidden="true"
                      className="animate-tl-scan absolute left-0 right-0 top-0 h-0.5 bg-gradient-to-r from-transparent via-[#00E5FF] to-transparent shadow-[0_0_14px_#00E5FF]"
                    />
                    <div className="absolute inset-0 bg-gradient-to-t from-[#020813]/70 via-transparent to-[#020813]/25" />
                  </div>

                  {/* Interactive Play / Scan Trigger Button */}
                  <button
                    type="button"
                    onClick={() => setScanPulseActive((prev) => !prev)}
                    aria-label={scanPulseActive ? 'Pause biometric scan preview' : 'Preview biometric scan'}
                    className="absolute left-0 top-1/2 -translate-y-1/2 w-12 h-12 rounded-full bg-[#041A36]/90 border-2 border-cyan-400/80 flex items-center justify-center text-white shadow-[0_0_24px_rgba(0,229,255,0.45)] hover:scale-105 transition-transform focus-visible:ring-2 focus-visible:ring-cyan-300 cursor-pointer"
                  >
                    <span className="animate-tl-radar absolute inset-0 rounded-full border border-cyan-400/70" />
                    <Play className="w-5 h-5 fill-white ml-0.5 relative z-10" />
                  </button>

                  {/* Floating "REAL OR FAKE?" Waveform Callout */}
                  <div className="animate-tl-float absolute -right-2 top-1/2 -translate-y-1/2 tl-card rounded-xl px-3 py-2.5 text-center w-[76px]">
                    <div className="text-[11px] font-bold tracking-wider leading-tight text-white">
                      REAL
                      <br />
                      <span className="text-[#8FA8C8] text-[10px]">OR</span>
                      <br />
                      <span className="text-[#00E5FF]">FAKE?</span>
                    </div>
                    <div className="flex items-center justify-center gap-0.5 h-4 mt-1.5" aria-hidden="true">
                      {[0.45, 0.85, 0.6, 1, 0.5, 0.9, 0.55].map((h, i) => (
                        <span
                          key={i}
                          className="animate-tl-wave w-0.5 rounded-full bg-[#00E5FF]"
                          style={{
                            height: `${Math.round(h * 14)}px`,
                            animationDelay: `${i * 0.12}s`,
                          }}
                        />
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* Bottom 4-Column Stats Bar */}
            <div className="tl-card rounded-2xl px-4 py-5 grid grid-cols-2 sm:grid-cols-4">
              <div className="flex flex-col items-center justify-center px-3 py-2.5 sm:py-2 text-center border-r border-b sm:border-b-0 border-cyan-500/20">
                <ShieldCheck className="w-6 h-6 text-[#00E5FF] mb-1.5" />
                <div className="text-[22px] font-bold text-white tabular-nums leading-tight">1M+</div>
                <div className="text-[11.5px] text-[#8FA8C8] mt-0.5">Media Files Analyzed</div>
              </div>
              <div className="flex flex-col items-center justify-center px-3 py-2.5 sm:py-2 text-center border-b sm:border-b-0 sm:border-r border-cyan-500/20">
                <Users className="w-6 h-6 text-[#00E5FF] mb-1.5" />
                <div className="text-[22px] font-bold text-white tabular-nums leading-tight">500K+</div>
                <div className="text-[11.5px] text-[#8FA8C8] mt-0.5">Trusted Users</div>
              </div>
              <div className="flex flex-col items-center justify-center px-3 py-2.5 sm:py-2 text-center border-r border-cyan-500/20">
                <CheckCircle2 className="w-6 h-6 text-[#00E5FF] mb-1.5" />
                <div className="text-[22px] font-bold text-white tabular-nums leading-tight">99%</div>
                <div className="text-[11.5px] text-[#8FA8C8] mt-0.5">Accuracy Rate</div>
              </div>
              <div className="flex flex-col items-center justify-center px-3 py-2.5 sm:py-2 text-center">
                <Zap className="w-6 h-6 text-[#00E5FF] mb-1.5" />
                <div className="text-[22px] font-bold text-white tabular-nums leading-tight">24/7</div>
                <div className="text-[11.5px] text-[#8FA8C8] mt-0.5">Verification Support</div>
              </div>
            </div>
          </motion.div>

          {/* Right Column: Create Your Account / Sign In Card */}
          <motion.div
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.45, delay: 0.08, ease: [0.16, 1, 0.3, 1] }}
            className="lg:col-span-5 flex justify-center lg:justify-end"
          >
            <div className="tl-card rounded-2xl w-full max-w-[460px] p-7 sm:p-8">
              <div
                className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-[#04142B]/90 border border-cyan-500/20 mb-5"
                role="tablist"
                aria-label="Authentication mode"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={mode === 'signin'}
                  onClick={() => switchMode('signin')}
                  className={`h-9 rounded-lg text-[13px] font-semibold transition-all cursor-pointer ${
                    mode === 'signin'
                      ? 'bg-[#00E5FF]/15 text-[#00E5FF] border border-cyan-400/40 shadow-[0_0_12px_rgba(0,229,255,0.16)]'
                      : 'text-[#8FA8C8] hover:text-white border border-transparent'
                  }`}
                >
                  Sign In
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={mode === 'signup'}
                  onClick={() => switchMode('signup')}
                  className={`h-9 rounded-lg text-[13px] font-semibold transition-all cursor-pointer ${
                    mode === 'signup'
                      ? 'bg-[#00E5FF]/15 text-[#00E5FF] border border-cyan-400/40 shadow-[0_0_12px_rgba(0,229,255,0.16)]'
                      : 'text-[#8FA8C8] hover:text-white border border-transparent'
                  }`}
                >
                  Create Account
                </button>
              </div>

              <h2 className="text-[25px] font-bold text-white tracking-tight">
                {mode === 'signup' ? 'Create Your Account' : 'Sign In to Yaali Detector'}
              </h2>
              <p className="text-[13.5px] text-[#8FA8C8] mt-1.5 leading-relaxed">
                {mode === 'signup'
                  ? 'Join Yaali Detector and start verifying media, detecting deepfakes and uncovering the truth.'
                  : 'Welcome back. Use Google for persistent cloud sign-in, or enter your account password below.'}
              </p>

              <form onSubmit={handleSubmit} className="mt-5 space-y-4" noValidate>
                {mode === 'signup' && (
                  <div>
                    <label
                      htmlFor="auth-fullname"
                      className="block text-[12.5px] font-medium text-[#D0E0F2] mb-1.5"
                    >
                      Full Name
                    </label>
                    <div className="tl-input rounded-xl px-3.5 h-11 flex items-center gap-2.5">
                      <User className="w-4 h-4 text-[#7C96B6] shrink-0" />
                      <input
                        id="auth-fullname"
                        type="text"
                        value={fullName}
                        onChange={(e) => {
                          setFullName(e.target.value);
                          clearFieldError('fullName');
                        }}
                        placeholder="Enter your full name"
                        autoComplete="name"
                        aria-invalid={Boolean(errors.fullName)}
                        aria-describedby={errors.fullName ? 'auth-fullname-error' : undefined}
                        className="w-full bg-transparent text-sm text-white placeholder:text-[#5F7A99] focus:outline-none"
                      />
                    </div>
                    {errors.fullName && (
                      <p id="auth-fullname-error" className="mt-1 text-xs text-rose-400">
                        {errors.fullName}
                      </p>
                    )}
                  </div>
                )}

                <div>
                  <label
                    htmlFor="auth-email"
                    className="block text-[12.5px] font-medium text-[#D0E0F2] mb-1.5"
                  >
                    Email Address
                  </label>
                  <div className="tl-input rounded-xl px-3.5 h-11 flex items-center gap-2.5">
                    <Mail className="w-4 h-4 text-[#7C96B6] shrink-0" />
                    <input
                      id="auth-email"
                      type="email"
                      value={email}
                      onChange={(e) => {
                        setEmail(e.target.value);
                        clearFieldError('email');
                      }}
                      placeholder="you@example.com"
                      autoComplete="email"
                      aria-invalid={Boolean(errors.email)}
                      aria-describedby={errors.email ? 'auth-email-error' : undefined}
                      className="w-full bg-transparent text-sm text-white placeholder:text-[#5F7A99] focus:outline-none"
                    />
                  </div>
                  {errors.email && (
                    <p id="auth-email-error" className="mt-1 text-xs text-rose-400">
                      {errors.email}
                    </p>
                  )}
                </div>

                <div>
                  <label
                    htmlFor="auth-password"
                    className="block text-[12.5px] font-medium text-[#D0E0F2] mb-1.5"
                  >
                    Password
                  </label>
                  <div className="tl-input rounded-xl px-3.5 h-11 flex items-center gap-2.5">
                    <Lock className="w-4 h-4 text-[#7C96B6] shrink-0" />
                    <input
                      id="auth-password"
                      type={showPassword ? 'text' : 'password'}
                      value={password}
                      onChange={(e) => {
                        setPassword(e.target.value);
                        clearFieldError('password');
                      }}
                      placeholder={
                        mode === 'signup' ? 'Create a strong password' : 'Enter your password'
                      }
                      autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
                      aria-invalid={Boolean(errors.password)}
                      aria-describedby={errors.password ? 'auth-password-error' : undefined}
                      className="w-full bg-transparent text-sm text-white placeholder:text-[#5F7A99] focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      className="text-[#7C96B6] hover:text-cyan-300 transition-colors p-1 focus-visible:outline-none focus-visible:text-cyan-300"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                  {errors.password && (
                    <p id="auth-password-error" className="mt-1 text-xs text-rose-400">
                      {errors.password}
                    </p>
                  )}
                </div>

                {mode === 'signup' && (
                  <div>
                    <div className="flex items-start gap-2.5 pt-0.5">
                      <button
                        type="button"
                        role="checkbox"
                        aria-checked={agreedToTerms}
                        aria-label="Agree to Terms of Service and Privacy Policy"
                        onClick={() => {
                          setAgreedToTerms((prev) => !prev);
                          clearFieldError('agreedToTerms');
                        }}
                        className={`mt-0.5 w-4 h-4 rounded flex items-center justify-center border transition-colors shrink-0 ${
                          agreedToTerms
                            ? 'bg-[#00E5FF] border-[#00E5FF] text-[#02101D]'
                            : 'bg-[#04142B] border-cyan-400/50 text-transparent'
                        }`}
                      >
                        <Check className="w-3 h-3 stroke-[3]" />
                      </button>
                      <span className="text-[12px] text-[#9EB4CF] leading-snug">
                        I agree to the{' '}
                        <button
                          type="button"
                          onClick={() => setLegalModal('terms')}
                          className="text-[#00E5FF] hover:underline font-medium"
                        >
                          Terms of Service
                        </button>{' '}
                        and{' '}
                        <button
                          type="button"
                          onClick={() => setLegalModal('privacy')}
                          className="text-[#00E5FF] hover:underline font-medium"
                        >
                          Privacy Policy
                        </button>
                      </span>
                    </div>
                    {errors.agreedToTerms && (
                      <p className="mt-1 text-xs text-rose-400">{errors.agreedToTerms}</p>
                    )}
                  </div>
                )}

                {errors.form && (
                  <div
                    role="alert"
                    className="rounded-xl border border-rose-500/45 bg-rose-950/45 px-3.5 py-2.5 text-xs text-rose-200"
                  >
                    {errors.form}
                  </div>
                )}

                <motion.button
                  whileHover={{ scale: 1.01 }}
                  whileTap={{ scale: 0.99 }}
                  type="submit"
                  disabled={submitting || googleLoading}
                  className="tl-btn-cyan w-full h-11 rounded-xl font-semibold text-[15px] flex items-center justify-center gap-2 transition-all cursor-pointer disabled:opacity-60"
                >
                  {submitting ? (
                    <span>{mode === 'signup' ? 'Creating account...' : 'Signing in...'}</span>
                  ) : (
                    <>
                      <span>{mode === 'signup' ? 'Create Account' : 'Sign In'}</span>
                      <ArrowRight className="w-4 h-4" />
                    </>
                  )}
                </motion.button>
              </form>

              <div className="my-4 flex items-center gap-3">
                <div className="h-px flex-1 bg-cyan-500/20" />
                <span className="text-[11px] font-semibold tracking-wider text-[#7C96B6]">OR</span>
                <div className="h-px flex-1 bg-cyan-500/20" />
              </div>

              <div className="space-y-2.5">
                <button
                  type="button"
                  onClick={() => handleOAuth('Google')}
                  disabled={submitting || googleLoading}
                  className="w-full h-11 rounded-xl bg-[#04142B]/80 border border-cyan-400/30 hover:border-cyan-300/60 hover:bg-[#071D3B] text-white text-[14px] font-medium flex items-center justify-center gap-2.5 transition-colors cursor-pointer disabled:opacity-60"
                >
                  <svg className="w-4 h-4" viewBox="0 0 24 24" aria-hidden="true">
                    <path
                      fill="#EA4335"
                      d="M12 5c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 1.09 14.97 0 12 0 7.31 0 3.25 2.69 1.28 6.61l3.67 2.84C5.83 6.86 8.66 5 12 5z"
                    />
                    <path
                      fill="#4285F4"
                      d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58l3.71 2.88c2.17-2 3.71-4.95 3.71-8.7z"
                    />
                    <path
                      fill="#FBBC05"
                      d="M4.95 14.55A7.01 7.01 0 0 1 4.58 12c0-.89.16-1.74.37-2.55L1.28 6.61A11.97 11.97 0 0 0 0 12c0 1.94.46 3.77 1.28 5.39l3.67-2.84z"
                    />
                    <path
                      fill="#34A853"
                      d="M12 24c3.24 0 5.95-1.07 7.93-2.91l-3.71-2.88c-1.07.72-2.44 1.15-4.22 1.15-3.34 0-6.17-1.86-7.05-4.45l-3.67 2.84C3.25 21.31 7.31 24 12 24z"
                    />
                  </svg>
                  <span>{googleLoading ? 'Connecting to Google...' : 'Continue with Google'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => handleOAuth('GitHub')}
                  disabled={submitting || googleLoading}
                  className="w-full h-11 rounded-xl bg-[#04142B]/80 border border-cyan-400/30 hover:border-cyan-300/60 hover:bg-[#071D3B] text-white text-[14px] font-medium flex items-center justify-center gap-2.5 transition-colors cursor-pointer disabled:opacity-60"
                >
                  <svg className="w-4 h-4 fill-white" viewBox="0 0 24 24" aria-hidden="true">
                    <path d="M12 0C5.37 0 0 5.37 0 12c0 5.31 3.435 9.795 8.205 11.385.6.105.825-.255.825-.57 0-.285-.015-1.23-.015-2.235-3.015.555-3.795-.735-4.035-1.41-.135-.345-.72-1.41-1.23-1.695-.42-.225-1.02-.78-.015-.795.945-.015 1.62.87 1.845 1.23 1.08 1.815 2.805 1.305 3.495.99.105-.78.42-1.305.765-1.605-2.67-.3-5.46-1.335-5.46-5.925 0-1.305.465-2.385 1.23-3.225-.12-.3-.54-1.53.12-3.18 0 0 1.005-.315 3.3 1.23.96-.27 1.98-.405 3-.405s2.04.135 3 .405c2.295-1.56 3.3-1.23 3.3-1.23.66 1.65.24 2.88.12 3.18.765.84 1.23 1.905 1.23 3.225 0 4.605-2.805 5.625-5.475 5.925.435.375.81 1.095.81 2.22 0 1.605-.015 2.895-.015 3.3 0 .315.225.69.825.57A12.02 12.02 0 0 0 24 12c0-6.63-5.37-12-12-12z" />
                  </svg>
                  <span>Continue with GitHub</span>
                </button>
              </div>

              <div className="mt-5 text-center text-[13px] text-[#8FA8C8]">
                {mode === 'signup' ? (
                  <>
                    Already have an account?{' '}
                    <button
                      type="button"
                      onClick={() => switchMode('signin')}
                      className="text-[#00E5FF] font-semibold hover:underline cursor-pointer"
                    >
                      Sign In
                    </button>
                  </>
                ) : (
                  <>
                    Need a Yaali Detector account?{' '}
                    <button
                      type="button"
                      onClick={() => switchMode('signup')}
                      className="text-[#00E5FF] font-semibold hover:underline cursor-pointer"
                    >
                      Create Account
                    </button>
                  </>
                )}
              </div>
            </div>
          </motion.div>
        </div>
      </main>

      {/* Footer matching Figma */}
      <footer className="max-w-[1360px] w-full mx-auto px-6 lg:px-10 py-5 flex items-center gap-2 text-xs text-[#6B87A8]">
        <span className="font-semibold text-white">Yaali Detector</span>
        <span>© 2025. All rights reserved.</span>
      </footer>

      {/* Terms / Privacy Info Modal */}
      <AnimatePresence>
        {legalModal && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4"
            role="dialog"
            aria-modal="true"
            aria-label={legalModal === 'terms' ? 'Terms of Service' : 'Privacy Policy'}
            onClick={(e) => {
              if (e.target === e.currentTarget) {
                setLegalModal(null);
              }
            }}
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.96, y: 10 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: 10 }}
              transition={{ duration: 0.18 }}
              className="tl-card rounded-2xl max-w-md w-full p-6 space-y-4"
            >
              <div className="flex items-center justify-between">
                <h3 className="text-lg font-bold text-white">
                  {legalModal === 'terms' ? 'Terms of Service' : 'Privacy Policy'}
                </h3>
                <button
                  type="button"
                  onClick={() => setLegalModal(null)}
                  aria-label="Close modal"
                  className="p-1.5 rounded-lg text-[#8FA8C8] hover:text-white hover:bg-cyan-500/10"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <p className="text-sm text-[#A5BAD4] leading-relaxed">
                {legalModal === 'terms'
                  ? 'Yaali Detector provides automated media authenticity signals, deepfake forensics, and source cross-referencing to assist human verification workflows. Always review linked primary evidence before publishing conclusions.'
                  : 'Media URLs and uploaded clips submitted for verification are processed strictly to generate your investigation report. Local workspace history and preferences stay under your account controls.'}
              </p>
              <button
                type="button"
                onClick={() => setLegalModal(null)}
                className="tl-btn-cyan w-full h-10 rounded-xl font-semibold text-sm cursor-pointer"
              >
                Close
              </button>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};
