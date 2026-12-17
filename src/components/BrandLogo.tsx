import React, { useId } from 'react';

interface TruthLensShieldMarkProps {
  className?: string;
}

export const TruthLensShieldMark: React.FC<TruthLensShieldMarkProps> = ({
  className = 'w-10 h-11',
}) => {
  const rawId = useId();
  const uid = rawId.replace(/:/g, '');
  const shieldBorderId = `tl-sb-${uid}`;
  const shieldFillId = `tl-sf-${uid}`;
  const innerClipId = `tl-clip-${uid}`;
  const dragonHeadId = `tl-dh-${uid}`;
  const dragonManeId = `tl-dm-${uid}`;
  const dragonNeckId = `tl-dn-${uid}`;

  return (
    <svg
      viewBox="0 0 100 108"
      fill="none"
      className={className}
      aria-hidden="true"
    >
      <defs>
        <linearGradient
          id={shieldBorderId}
          x1="14"
          y1="8"
          x2="86"
          y2="100"
          gradientUnits="userSpaceOnUse"
        >
          <stop offset="0%" stopColor="#3BFAFF" />
          <stop offset="50%" stopColor="#00C8FF" />
          <stop offset="100%" stopColor="#1D4ED8" />
        </linearGradient>

        <linearGradient
          id={shieldFillId}
          x1="50"
          y1="6"
          x2="50"
          y2="102"
          gradientUnits="userSpaceOnUse"
        >
          <stop offset="0%" stopColor="#072247" />
          <stop offset="65%" stopColor="#031229" />
          <stop offset="100%" stopColor="#020A1A" />
        </linearGradient>

        <linearGradient
          id={dragonHeadId}
          x1="28"
          y1="18"
          x2="78"
          y2="68"
          gradientUnits="userSpaceOnUse"
        >
          <stop offset="0%" stopColor="#45FCFF" />
          <stop offset="55%" stopColor="#00E5FF" />
          <stop offset="100%" stopColor="#00A8FF" />
        </linearGradient>

        <linearGradient
          id={dragonManeId}
          x1="24"
          y1="32"
          x2="56"
          y2="86"
          gradientUnits="userSpaceOnUse"
        >
          <stop offset="0%" stopColor="#00D9FF" />
          <stop offset="65%" stopColor="#0284C7" />
          <stop offset="100%" stopColor="#1D4ED8" />
        </linearGradient>

        <linearGradient
          id={dragonNeckId}
          x1="34"
          y1="54"
          x2="58"
          y2="98"
          gradientUnits="userSpaceOnUse"
        >
          <stop offset="0%" stopColor="#0EA5E9" />
          <stop offset="55%" stopColor="#1D4ED8" />
          <stop offset="100%" stopColor="#1E3A8A" />
        </linearGradient>

        <clipPath id={innerClipId}>
          <path d="M50 11 Q67 16.5 83.5 20.5 L83.5 47 C83.5 68.5 68.5 85.5 50 95.5 C31.5 85.5 16.5 68.5 16.5 47 L16.5 20.5 Q33 16.5 50 11 Z" />
        </clipPath>
      </defs>

      {/* Outer Shield Body & Cyan-to-Blue Border */}
      <path
        d="M50 5 Q70 12 89 16.5 L89 47 C89 72 72 91 50 102 C28 91 11 72 11 47 L11 16.5 Q30 12 50 5 Z"
        fill={`url(#${shieldFillId})`}
        stroke={`url(#${shieldBorderId})`}
        strokeWidth="3.2"
        strokeLinejoin="round"
      />

      {/* Crisp Inner Shield Rim */}
      <path
        d="M50 10.5 Q67 16.5 83.5 20.5 L83.5 47 C83.5 68.5 68.5 85.5 50 95.5 C31.5 85.5 16.5 68.5 16.5 47 L16.5 20.5 Q33 16.5 50 10.5 Z"
        stroke="#22F3FF"
        strokeOpacity="0.82"
        strokeWidth="1.5"
        strokeLinejoin="round"
      />

      {/* Figma Cyber-Dragon Crest Inside Shield */}
      <g clipPath={`url(#${innerClipId})`}>
        {/* Deep Electric-Blue Lower Neck & Back Mane */}
        <path
          d="M27 39 C22 44 20 51 23 56 C19 60 20 67 25 71 C23 76 26 83 32 86 C37 92 44 96 51 98 C59 95 66 89 68 81 C63 79 62 72 58 66 L36 42 Z"
          fill={`url(#${dragonNeckId})`}
        />

        {/* Flowing Mid-Cyan Left Mane Tufting */}
        <path
          d="M29 33 L21 38 L27 45 L19 52 L28 57 L22 65 L32 69 L28 78 L38 79 L41 88 L55 86 L58 67 L42 42 Z"
          fill={`url(#${dragonManeId})`}
        />

        {/* Primary Bright Cyan Dragon Head, 3-Peak Crown, Upturned Snout & Lower Jaw */}
        <path
          d="M26 28 L33 34 L36 21 L42 29 L47 17 L53 26 L59 22 L62 30 C67 30 71 33 74 35 C77 33 79 29 79 25 C82 29 82 36 78 41 C75 44 71 45 66 44 C62 44 59 46 58 49 C60 51 64 53 69 52 C73 51 76 48 77 45 C78 51 75 58 67 60 C62 61 57 59 53 56 L57 67 L49 63 L48 73 L41 64 L36 69 L37 56 L30 51 L33 43 L24 38 L30 33 Z"
          fill={`url(#${dragonHeadId})`}
        />

        {/* Pale-Cyan Lower Jaw / Curved Fang Highlight */}
        <path
          d="M55 57 C61 61 68 61 73 57 C76 55 77 51 77 47 C75 51 72 54 68 55 C63 56 58 55 55 53 Z"
          fill="#C4FCFF"
        />

        {/* Fierce Dark-Navy Eye Cutout & Brow Accent */}
        <path
          d="M47 39 L59 35 L58 43 L49 44 Z"
          fill="#031024"
        />
        <path
          d="M44 36 L60 32 L58 34 L45 38 Z"
          fill="#031024"
          opacity="0.7"
        />

        {/* Snout Nostril Cutout */}
        <ellipse cx="75.5" cy="36.5" rx="1.2" ry="1.8" transform="rotate(-18 75.5 36.5)" fill="#031024" />
      </g>
    </svg>
  );
};

interface BrandLogoProps {
  onClick?: () => void;
  compact?: boolean;
}

export const BrandLogo: React.FC<BrandLogoProps> = ({ onClick, compact = false }) => {
  const content = (
    <div className="flex items-center gap-3 select-none">
      {/* Glowing Figma TruthLens Cyber-Dragon Shield Logo */}
      <div className="relative flex items-center justify-center w-10 h-11 shrink-0">
        <div
          className="absolute inset-0 rounded-full blur-md opacity-45"
          style={{ background: 'radial-gradient(circle, #00e5ff 0%, transparent 72%)' }}
        />
        <TruthLensShieldMark className="relative w-10 h-11 drop-shadow-[0_0_12px_rgba(0,229,255,0.5)]" />
      </div>
      <div className="flex flex-col text-left">
        <div className="flex items-baseline gap-1.5 whitespace-nowrap leading-none">
          <span className="text-[20px] font-bold tracking-tight text-white">
            Yaali
          </span>
          <span className="text-[20px] font-bold tracking-tight text-[#00E5FF]">
            Detector
          </span>
        </div>
        {!compact && (
          <span className="mt-1 text-[11px] font-medium tracking-wide text-[#7E9AB8] whitespace-nowrap">
            AI Media Verification
          </span>
        )}
      </div>
    </div>
  );

  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        className="text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400 rounded-lg cursor-pointer"
        aria-label="Yaali Detector Home"
      >
        {content}
      </button>
    );
  }

  return content;
};
