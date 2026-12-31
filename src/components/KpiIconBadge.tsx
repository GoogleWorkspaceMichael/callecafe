import React from 'react';
import type { LucideIcon } from 'lucide-react';

export type KpiBadgeTone =
  | 'emerald'
  | 'amber'
  | 'orange'
  | 'rose'
  | 'caramel'
  | 'slate'
  | 'blue';

export type KpiBadgeMotion = 'pop' | 'lift' | 'tilt' | 'wiggle' | 'drive' | 'blip';

const TONE_STYLES: Record<KpiBadgeTone, string> = {
  emerald: 'bg-emerald-50 border-emerald-200/80 text-emerald-700',
  amber: 'bg-amber-50 border-amber-200/80 text-amber-700',
  orange: 'bg-orange-50 border-orange-200/80 text-orange-600',
  rose: 'bg-rose-50 border-rose-200/80 text-rose-600',
  caramel: 'bg-[#F8EFE6] border-caramel/30 text-caramel',
  slate: 'bg-stone-100 border-stone-200/90 text-roast',
  blue: 'bg-sky-50 border-sky-200/80 text-sky-700'
};

const LIVE_DOT_COLORS: Record<KpiBadgeTone, string> = {
  emerald: 'bg-emerald-500',
  amber: 'bg-amber-500',
  orange: 'bg-orange-500',
  rose: 'bg-rose-500',
  caramel: 'bg-caramel',
  slate: 'bg-roast',
  blue: 'bg-sky-500'
};

const ATTENTION_RING_VARS: Record<KpiBadgeTone, string> = {
  emerald: 'rgba(16, 185, 129, 0.22)',
  amber: 'rgba(245, 158, 11, 0.24)',
  orange: 'rgba(249, 115, 22, 0.24)',
  rose: 'rgba(225, 29, 72, 0.24)',
  caramel: 'rgba(198, 124, 78, 0.26)',
  slate: 'rgba(61, 37, 22, 0.18)',
  blue: 'rgba(14, 165, 233, 0.22)'
};

interface KpiIconBadgeProps {
  icon: LucideIcon;
  tone: KpiBadgeTone;
  size?: 'sm' | 'md';
  /** Subtle live radar dot — use ONLY for real-time active/in-transit metrics. */
  live?: boolean;
  /** Gentle breathing ring — use ONLY when a pending action or warning count > 0. */
  attention?: boolean;
  /** Micro-motion played on parent card or badge hover. */
  motion?: KpiBadgeMotion;
  className?: string;
}

/**
 * Uniform soft rounded KPI icon badge color-matched to its semantic icon.
 * Guarantees consistent 44x44px (or 36x36px compact) geometry, upright alignment,
 * and balanced visual weight across every dashboard card in Calle Cafe.
 * Supports restrained hover micro-motion plus optional live/attention indicators.
 */
export const KpiIconBadge: React.FC<KpiIconBadgeProps> = ({
  icon: Icon,
  tone,
  size = 'md',
  live = false,
  attention = false,
  motion = 'pop',
  className = ''
}) => {
  const dims = size === 'sm' ? 'h-9 w-9 rounded-xl' : 'h-9 w-9 sm:h-11 sm:w-11 rounded-xl sm:rounded-2xl';
  const iconDims = size === 'sm' ? 'h-4 w-4' : 'h-4 w-4 sm:h-5 sm:w-5';
  const dotColor = LIVE_DOT_COLORS[tone];
  const ringStyle = attention
    ? ({ '--calle-attn-ring': ATTENTION_RING_VARS[tone] } as React.CSSProperties)
    : undefined;

  return (
    <span
      aria-hidden="true"
      style={ringStyle}
      className={`kpi-badge-shell relative inline-flex ${dims} items-center justify-center border shrink-0 transition-colors ${TONE_STYLES[tone]} ${
        attention ? 'calle-attention-breathe' : ''
      } ${className}`}
    >
      <Icon
        className={`${iconDims} kpi-badge-icon kpi-badge-motion-${motion}`}
        strokeWidth={1.9}
      />
      {live && (
        <span className="pointer-events-none absolute -top-1 -right-1 flex h-2.5 w-2.5">
          <span className={`calle-live-ping absolute inline-flex h-full w-full rounded-full ${dotColor}`} />
          <span className={`relative inline-flex h-2.5 w-2.5 rounded-full ring-2 ring-white ${dotColor}`} />
        </span>
      )}
    </span>
  );
};
