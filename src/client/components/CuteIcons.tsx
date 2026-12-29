import React from 'react';
import {
  ArrowLeftRight,
  CalendarHeart,
  CloudDownload,
  Compass,
  Heart,
  LayoutGrid,
  Sparkles,
  Users,
} from 'lucide-react';
import { StreamProbeResult } from '../../shared/types';

export type CuteNavKey =
  | 'discover'
  | 'catalog'
  | 'calendar'
  | 'library'
  | 'downloads'
  | 'sync'
  | 'friends'
  | 'sources';

const NAV_BADGE_STYLES: Record<
  CuteNavKey,
  { bg: string; iconColor: string; Icon: React.ComponentType<{ className?: string }> }
> = {
  discover: {
    bg: 'bg-[#e6f9ef] dark:bg-emerald-950/60 border-[#c9eedb] dark:border-emerald-800/60',
    iconColor: 'text-[#1e8a58] dark:text-emerald-300',
    Icon: Compass,
  },
  catalog: {
    bg: 'bg-[#eaf7ff] dark:bg-sky-950/60 border-[#cde9fc] dark:border-sky-800/60',
    iconColor: 'text-[#2580b3] dark:text-sky-300',
    Icon: LayoutGrid,
  },
  calendar: {
    bg: 'bg-[#fff2f6] dark:bg-rose-950/50 border-[#fbd8e4] dark:border-rose-800/60',
    iconColor: 'text-[#d15c82] dark:text-rose-300',
    Icon: CalendarHeart,
  },
  library: {
    bg: 'bg-[#fff5eb] dark:bg-amber-950/50 border-[#fae0c3] dark:border-amber-800/60',
    iconColor: 'text-[#cf7a2c] dark:text-amber-300',
    Icon: Heart,
  },
  downloads: {
    bg: 'bg-[#e8faf6] dark:bg-teal-950/60 border-[#c6efe6] dark:border-teal-800/60',
    iconColor: 'text-[#1b8c78] dark:text-teal-300',
    Icon: CloudDownload,
  },
  sync: {
    bg: 'bg-[#f1f2ff] dark:bg-indigo-950/50 border-[#dadcfc] dark:border-indigo-800/60',
    iconColor: 'text-[#5c65c9] dark:text-indigo-300',
    Icon: ArrowLeftRight,
  },
  friends: {
    bg: 'bg-[#fdf1fa] dark:bg-fuchsia-950/50 border-[#f4d4ec] dark:border-fuchsia-800/60',
    iconColor: 'text-[#b6529a] dark:text-fuchsia-300',
    Icon: Users,
  },
  sources: {
    bg: 'bg-[#eefae9] dark:bg-lime-950/50 border-[#d4efc9] dark:border-lime-800/60',
    iconColor: 'text-[#448a2d] dark:text-lime-300',
    Icon: Sparkles,
  },
};

/**
 * Clean, refined pastel icon badge harmonizing with MintBox's soft mint aesthetic
 * and authentic anime mascot portraits.
 */
export const CuteNavIcon: React.FC<{
  name: CuteNavKey;
  className?: string;
}> = ({ name, className = 'w-5 h-5' }) => {
  const cfg = NAV_BADGE_STYLES[name] || NAV_BADGE_STYLES.discover;
  const IconComp = cfg.Icon;
  return (
    <span
      className={`inline-flex items-center justify-center rounded-lg border shrink-0 p-1 ${cfg.bg} ${className}`}
    >
      <IconComp className={`w-full h-full ${cfg.iconColor}`} />
    </span>
  );
};

/**
 * Authentic cropped anime portraits supplied by the user:
 * - welcome / avatar: Image 1 (看板娘 — smiling warmly)
 * - search: Image 2 (white ribbon sunhat on mint/sky bubbles — searching & speed probing)
 */
export const ChibiMascot: React.FC<{
  variant: 'welcome' | 'search' | 'avatar';
  alt?: string;
  className?: string;
  floating?: boolean;
}> = ({
  variant,
  alt = 'MintBox 看板娘',
  className = 'w-16 h-16',
  floating = false,
}) => {
  const src =
    variant === 'search'
      ? './mascot/mascot-curious.webp'
      : variant === 'avatar'
      ? './mascot/mascot-avatar.webp'
      : './mascot/mascot-banner.webp';
  return (
    <img
      src={src}
      alt={alt}
      draggable={false}
      className={`${className} object-cover select-none rounded-2xl ring-2 ring-[#d4f0e1] dark:ring-brand-800/70 shadow-sm bg-white dark:bg-[#13221a] ${
        floating ? 'animate-kawaii-float' : ''
      }`}
    />
  );
};

/**
 * Human-friendly bandwidth formatting for Speed Probe badges
 */
export function formatSpeedBps(bps = 0): string {
  if (!bps || bps <= 0) return '0 KB/s';
  if (bps >= 1024 * 1024) {
    return `${(bps / (1024 * 1024)).toFixed(1)} MB/s`;
  }
  return `${Math.max(1, Math.round(bps / 1024))} KB/s`;
}

export const SpeedBadge: React.FC<{
  result?: StreamProbeResult;
  compact?: boolean;
}> = ({ result, compact = false }) => {
  if (!result) return null;
  if (!result.ok) {
    return (
      <span className="inline-flex items-center px-1.5 py-0.5 rounded-md text-[10px] font-medium bg-rose-50 dark:bg-rose-950/40 text-rose-500 border border-rose-200/70 dark:border-rose-900">
        {compact ? '✕ 慢/失效' : `✕ ${result.error || '不可用'}`}
      </span>
    );
  }
  const speedText = formatSpeedBps(result.speedBps);
  if (result.grade === 'ultra') {
    return (
      <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md text-[10px] font-bold bg-brand-100 dark:bg-brand-900/50 text-brand-700 dark:text-brand-200 border border-brand-200 dark:border-brand-700">
        ⚡ {compact ? speedText : `极速 ${speedText} · ${result.latencyMs}ms`}
      </span>
    );
  }
  if (result.grade === 'fast') {
    return (
      <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md text-[10px] font-semibold bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200/80 dark:border-emerald-800">
        🌿 {compact ? speedText : `流畅 ${speedText} · ${result.latencyMs}ms`}
      </span>
    );
  }
  if (result.grade === 'normal') {
    return (
      <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md text-[10px] font-medium bg-sky-50 dark:bg-sky-950/40 text-sky-700 dark:text-sky-300 border border-sky-200/80">
        {compact ? speedText : `${speedText} · ${result.latencyMs}ms`}
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md text-[10px] font-medium bg-amber-50 dark:bg-amber-950/40 text-amber-600 dark:text-amber-300 border border-amber-200/80">
      🐢 {compact ? speedText : `偏慢 ${speedText}`}
    </span>
  );
};
