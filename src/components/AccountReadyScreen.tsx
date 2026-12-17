import React from 'react';
import { motion } from 'motion/react';
import { ArrowRight, BookOpen, Check, Search, ShieldCheck } from 'lucide-react';
import { BrandLogo } from './BrandLogo';

interface AccountReadyScreenProps {
  userName: string;
  onStartVerifying: () => void;
  onExplorePlatform: () => void;
}

export const AccountReadyScreen: React.FC<AccountReadyScreenProps> = ({
  userName,
  onStartVerifying,
  onExplorePlatform,
}) => {
  return (
    <div className="relative z-10 min-h-screen flex flex-col justify-between">
      {/* Top Header matching Figma Screen 2 */}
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

      {/* Centered Confirmation Card */}
      <main className="flex-1 flex flex-col items-center justify-center px-6 py-12">
        <motion.div
          initial={{ opacity: 0, y: 18, scale: 0.97 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          transition={{ duration: 0.4, ease: [0.16, 1, 0.3, 1] }}
          className="tl-card rounded-2xl w-full max-w-[650px] px-7 sm:px-12 py-12 text-center flex flex-col items-center"
        >
          {/* Concentric glowing cyan checkmark emblem with radar pulse */}
          <div className="relative w-28 h-28 flex items-center justify-center mb-6">
            <div className="animate-tl-radar absolute inset-0 rounded-full border border-cyan-400/40" />
            <div className="animate-tl-spin-slow absolute inset-2 rounded-full border border-dashed border-cyan-400/35" />
            <motion.div
              initial={{ scale: 0.4, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              transition={{ type: 'spring', stiffness: 320, damping: 20, delay: 0.1 }}
              className="w-20 h-20 rounded-full bg-[#031B38] border-2 border-[#00E5FF] flex items-center justify-center shadow-[0_0_32px_rgba(0,229,255,0.45)]"
            >
              <Check className="w-10 h-10 text-[#00E5FF] stroke-[2.8]" />
            </motion.div>
          </div>

          <h1 className="text-[34px] sm:text-[40px] font-bold text-white tracking-tight leading-tight">
            Your account is ready.
          </h1>
          <p className="mt-3 text-[15px] text-[#A2B8D3] max-w-[470px] leading-relaxed">
            Welcome to Yaali Detector, <span className="text-white font-medium">{userName}</span>! Your workspace has been created and is ready for you to start verifying media, detecting deepfakes, and uncovering the truth.
          </p>

          <div className="mt-8 w-full max-w-[460px] space-y-3.5">
            <motion.button
              whileHover={{ scale: 1.01 }}
              whileTap={{ scale: 0.985 }}
              type="button"
              onClick={onStartVerifying}
              className="tl-btn-cyan w-full h-12 rounded-xl font-semibold text-[15px] flex items-center justify-center gap-2.5 transition-all cursor-pointer"
            >
              <Search className="w-4 h-4" />
              <span>Start verifying</span>
              <ArrowRight className="w-4 h-4" />
            </motion.button>

            <motion.button
              whileHover={{ scale: 1.01 }}
              whileTap={{ scale: 0.985 }}
              type="button"
              onClick={onExplorePlatform}
              className="w-full h-12 rounded-xl bg-[#04152D]/80 border border-cyan-400/45 hover:border-cyan-300 hover:bg-[#072042] text-white font-semibold text-[15px] flex items-center justify-center gap-2.5 transition-colors cursor-pointer"
            >
              <BookOpen className="w-4 h-4 text-[#00E5FF]" />
              <span>Explore the platform</span>
              <ArrowRight className="w-4 h-4 text-[#00E5FF]" />
            </motion.button>
          </div>
        </motion.div>

        <div className="mt-7 flex items-center gap-2.5 text-[13.5px] text-[#8FA8C8]">
          <div className="w-8 h-8 rounded-lg bg-[#051B38] border border-cyan-400/35 flex items-center justify-center">
            <ShieldCheck className="w-4 h-4 text-[#00E5FF]" />
          </div>
          <span>Your workspace is protected with secure account controls.</span>
        </div>
      </main>

      <footer className="max-w-[1360px] w-full mx-auto px-6 lg:px-10 py-5 flex items-center gap-2 text-xs text-[#6B87A8]">
        <span className="font-semibold text-white">Yaali Detector</span>
        <span>© 2025. All rights reserved.</span>
      </footer>
    </div>
  );
};
