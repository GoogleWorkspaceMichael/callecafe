import React, { useEffect, useState } from 'react';
import { Download, Share, X } from 'lucide-react';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

export const InstallPwaBanner: React.FC<{ compact?: boolean }> = ({ compact = false }) => {
  const [deferred, setDeferred] = useState<BeforeInstallPromptEvent | null>(null);
  const [showIosTip, setShowIosTip] = useState(false);
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    const onPrompt = (e: Event) => {
      e.preventDefault();
      setDeferred(e as BeforeInstallPromptEvent);
    };
    window.addEventListener('beforeinstallprompt', onPrompt);

    const ua = window.navigator.userAgent;
    const isIos = /iPad|iPhone|iPod/.test(ua);
    const isStandalone = Boolean((window.navigator as Navigator & { standalone?: boolean }).standalone);
    if (isIos && !isStandalone) setShowIosTip(true);

    return () => window.removeEventListener('beforeinstallprompt', onPrompt);
  }, []);

  if (dismissed || (!deferred && !showIosTip)) return null;

  const install = async () => {
    if (!deferred) return;
    await deferred.prompt();
    await deferred.userChoice;
    setDeferred(null);
  };

  if (deferred) {
    return (
      <button type="button" onClick={install} className={`btn-caramel ${compact ? 'w-full text-xs' : ''}`}>
        <Download className="h-4 w-4" /> Install Calle Cafe App
      </button>
    );
  }

  return (
    <div className="flex items-start gap-3 rounded-2xl bg-latte border border-caramel/30 px-4 py-3 text-xs text-espresso">
      <Share className="h-4 w-4 mt-0.5 shrink-0 text-caramel" />
      <p className="flex-1 leading-relaxed">
        <strong>Install on iPhone/iPad:</strong> Tap the Share button, then choose <strong>Add to Home Screen</strong>.
      </p>
      <button type="button" aria-label="Dismiss install tip" onClick={() => setDismissed(true)} className="text-roast hover:text-espresso">
        <X className="h-4 w-4" />
      </button>
    </div>
  );
};
