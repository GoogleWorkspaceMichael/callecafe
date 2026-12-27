import React from 'react';
import { CalleCafeLogo } from './CalleCafeLogo';

export const BrewingLoader: React.FC<{ text?: string; visible: boolean }> = ({
  text = 'Brewing...',
  visible
}) => {
  if (!visible) return null;
  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed inset-0 z-[100] flex flex-col items-center justify-center bg-espresso/92 backdrop-blur-md text-latte"
    >
      <CalleCafeLogo variant="loader" tone="light" />
      <p className="mt-4 font-heading text-lg font-semibold tracking-wide text-latte">{text}</p>
      <p className="mt-1 text-xs uppercase tracking-[0.24em] text-caramel/85">Calle Cafe by Don Gabriel</p>
    </div>
  );
};
