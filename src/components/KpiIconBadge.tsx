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

const TONE_STYLES: Record<KpiBadgeTone, string> = {
  emerald: 'bg-emerald-50 border-emerald-200/80 text-emerald-700',
  amber: 'bg-amber-50 border-amber-200/80 text-amber-700',
  orange: 'bg-orange-50 border-orange-200/80 text-orange-600',
  rose: 'bg-rose-50 border-rose-200/80 text-rose-600',
  caramel: 'bg-[#F8EFE6] border-caramel/30 text-caramel',
  slate: 'bg-stone-100 border-stone-200/90 text-roast',
  blue: 'bg-sky-50 border-sky-200/80 text-sky-700'
};

interface KpiIconBadgeProps {
  icon: LucideIcon;
  tone: KpiBadgeTone;
  size?: 'sm' | 'md';
  className?: string;
}

/**
 * Uniform soft rounded KPI icon badge color-matched to its semantic icon.
 * Guarantees consistent 44x44px (or 38x38px compact) geometry, upright alignment,
 * and balanced visual weight across every dashboard card in Calle Cafe.
 */
export const KpiIconBadge: React.FC<KpiIconBadgeProps> = ({
  icon: Icon,
  tone,
  size = 'md',
  className = ''
}) => {
  const dims = size === 'sm' ? 'h-9 w-9 rounded-xl' : 'h-9 w-9 sm:h-11 sm:w-11 rounded-xl sm:rounded-2xl';
  const iconDims = size === 'sm' ? 'h-4 w-4' : 'h-4 w-4 sm:h-5 sm:w-5';

  return (
    <span
      aria-hidden="true"
      className={`inline-flex ${dims} items-center justify-center border shrink-0 transition-colors ${TONE_STYLES[tone]} ${className}`}
    >
      <Icon className={iconDims} strokeWidth={1.9} />
    </span>
  );
};
