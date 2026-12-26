import React from 'react';
import { Coffee } from 'lucide-react';

export const BrewingLoader: React.FC<{ text?: string; visible: boolean }> = ({
  text = 'Brewing...',
  visible
}) => {
  if (!visible) return null;
  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed inset-0 z-[100] flex flex-col items-center justify-center bg-espresso/90 backdrop-blur-md text-latte"
    >
      <div className="relative flex h-24 w-24 items-center justify-center">
        <div className="absolute inset-0 rounded-full border-4 border-caramel/25 border-t-caramel animate-brew-spin" />
        <div className="absolute inset-2.5 rounded-full border-4 border-roast border-b-latte/70 animate-brew-spin-reverse" />
        <Coffee className="h-8 w-8 text-caramel animate-pulse" />
      </div>
      <p className="mt-6 font-heading text-lg font-semibold tracking-wide text-latte">{text}</p>
      <p className="mt-1 text-xs uppercase tracking-[0.28em] text-caramel/80">Calle Cafe by Don Gabriel</p>
    </div>
  );
};
