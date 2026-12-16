import React from "react";

interface IconProps {
  size?: number;
  className?: string;
}

const baseProps = (size: number, className?: string) => ({
  width: size,
  height: size,
  viewBox: "0 0 24 24",
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 1.7,
  strokeLinecap: "round" as const,
  strokeLinejoin: "round" as const,
  className,
  "aria-hidden": true,
});

export const MicIcon = ({ size = 15, className }: IconProps) => (
  <svg {...baseProps(size, className)}>
    <rect x="9" y="2.5" width="6" height="11" rx="3" />
    <path d="M5 10.5a7 7 0 0 0 14 0" />
    <path d="M12 17.5v4" />
    <path d="M8.5 21.5h7" />
  </svg>
);

export const CommandIcon = ({ size = 15, className }: IconProps) => (
  <svg {...baseProps(size, className)}>
    <path d="M18 3a3 3 0 0 0-3 3v12a3 3 0 0 0 3 3 3 3 0 0 0 3-3 3 3 0 0 0-3-3H6a3 3 0 0 0-3 3 3 3 0 0 0 3 3 3 3 0 0 0 3-3V6a3 3 0 0 0-3-3 3 3 0 0 0-3 3 3 3 0 0 0 3 3h12a3 3 0 0 0 3-3 3 3 0 0 0-3-3z" />
  </svg>
);

export const PipIcon = ({ size = 15, className }: IconProps) => (
  <svg {...baseProps(size, className)}>
    <rect x="3" y="4" width="18" height="16" rx="2.5" />
    <rect x="12" y="12" width="6.5" height="5" rx="1.2" fill="currentColor" fillOpacity="0.18" />
  </svg>
);

export const SettingsIcon = ({ size = 15, className }: IconProps) => (
  <svg {...baseProps(size, className)}>
    <circle cx="12" cy="12" r="3" />
    <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h.08a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51h.08a1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v.08a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
  </svg>
);

export const StopSquareIcon = ({ size = 15, className }: IconProps) => (
  <svg {...baseProps(size, className)}>
    <rect x="6" y="6" width="12" height="12" rx="2.5" />
  </svg>
);

export const HomeOverviewIcon = ({ size = 15, className }: IconProps) => (
  <svg {...baseProps(size, className)}>
    <path d="M3 10.5 12 3l9 7.5" />
    <path d="M5.5 9.5V20h13V9.5" />
    <path d="M9.5 20v-6h5v6" />
  </svg>
);

export const RouterGridIcon = ({ size = 15, className }: IconProps) => (
  <svg {...baseProps(size, className)}>
    <rect x="3.5" y="3.5" width="7" height="7" rx="1.6" />
    <rect x="13.5" y="3.5" width="7" height="7" rx="1.6" />
    <rect x="3.5" y="13.5" width="7" height="7" rx="1.6" />
    <rect x="13.5" y="13.5" width="7" height="7" rx="1.6" />
  </svg>
);

export const VoiceWaveIcon = ({ size = 15, className }: IconProps) => (
  <svg {...baseProps(size, className)}>
    <path d="M4 10v4" />
    <path d="M8 6v12" />
    <path d="M12 3v18" />
    <path d="M16 7v10" />
    <path d="M20 10v4" />
  </svg>
);

export const PuzzleSkillsIcon = ({ size = 15, className }: IconProps) => (
  <svg {...baseProps(size, className)}>
    <path d="M14.5 4.5a2 2 0 1 1 3 1.73V9h2a2 2 0 0 1 0 4h-2v5a1.5 1.5 0 0 1-1.5 1.5H13v-2a2 2 0 1 0-4 0v2H6A1.5 1.5 0 0 1 4.5 18v-3.5h2a2 2 0 1 0 0-4h-2V7A1.5 1.5 0 0 1 6 5.5h5V4.5a2 2 0 1 1 3.5 0Z" />
  </svg>
);

export const ShieldAuditIcon = ({ size = 15, className }: IconProps) => (
  <svg {...baseProps(size, className)}>
    <path d="M12 3 4.5 6.2v5.4c0 4.6 3.1 8.5 7.5 9.9 4.4-1.4 7.5-5.3 7.5-9.9V6.2L12 3Z" />
    <path d="m9 12 2 2 4-4" />
  </svg>
);

export const SearchIcon = ({ size = 15, className }: IconProps) => (
  <svg {...baseProps(size, className)}>
    <circle cx="11" cy="11" r="7" />
    <path d="m20 20-3.8-3.8" />
  </svg>
);

export const LockIcon = ({ size = 13, className }: IconProps) => (
  <svg {...baseProps(size, className)}>
    <rect x="5" y="11" width="14" height="9.5" rx="2" />
    <path d="M8 11V7.5a4 4 0 0 1 8 0V11" />
  </svg>
);

export const CopyIcon = ({ size = 13, className }: IconProps) => (
  <svg {...baseProps(size, className)}>
    <rect x="9" y="9" width="11" height="11" rx="2" />
    <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
  </svg>
);

export const PinIcon = ({ size = 13, className }: IconProps) => (
  <svg {...baseProps(size, className)}>
    <path d="M15 4.5 19.5 9l-2 2-3-1-4 4 1 3-2 2-3.5-3.5L3 18.5 6 15.5 2.5 12l2-2 3 1 4-4-1-3 2-2Z" />
  </svg>
);

export const CloseIcon = ({ size = 13, className }: IconProps) => (
  <svg {...baseProps(size, className)}>
    <path d="M18 6 6 18" />
    <path d="m6 6 12 12" />
  </svg>
);

export const VolumeOffIcon = ({ size = 14, className }: IconProps) => (
  <svg {...baseProps(size, className)}>
    <path d="M11 5 6 9H3v6h3l5 4V5Z" />
    <path d="m22 9-6 6" />
    <path d="m16 9 6 6" />
  </svg>
);

export const MoonSleepIcon = ({ size = 14, className }: IconProps) => (
  <svg {...baseProps(size, className)}>
    <path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5Z" />
  </svg>
);

export const CheckIcon = ({ size = 13, className }: IconProps) => (
  <svg {...baseProps(size, className)}>
    <path d="m5 12.5 4.5 4.5L19 7.5" />
  </svg>
);

export const BrandWispMark = ({ size = 22 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 32 32" fill="none" aria-hidden>
    <defs>
      <radialGradient id="mw-body" cx="38%" cy="30%" r="72%">
        <stop offset="0%" stopColor="#A6C4D8" />
        <stop offset="48%" stopColor="#3B485A" />
        <stop offset="100%" stopColor="#161B24" />
      </radialGradient>
    </defs>
    <path
      d="M16 4C10.5 4 7.8 8.2 7.8 14.2c0 2.6-.7 5.2-1.8 6.8 1.5.7 3.1.4 4.1 1.6 1.1 1.3 1.4 3.4 2.5 3.4 1.3 0 1.8-1.9 3.4-1.9s2.1 2.2 3.4 2.2c1.1 0 1.6-2.2 2.7-3.5 1-1.2 2.4-1 3.9-1.8-1.1-1.6-1.8-4.2-1.8-6.8C24.2 8.2 21.5 4 16 4Z"
      fill="url(#mw-body)"
      stroke="#B9E2F8"
      strokeOpacity="0.65"
      strokeWidth="1.2"
    />
    <rect x="11.7" y="11.5" width="2.6" height="4.8" rx="1.3" fill="#F4FAFF" />
    <rect x="17.7" y="11.5" width="2.6" height="4.8" rx="1.3" fill="#F4FAFF" />
  </svg>
);
