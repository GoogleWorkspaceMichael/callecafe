import React, { useEffect, useRef, useState } from 'react';
import jsQR from 'jsqr';
import { Camera, QrCode, RefreshCw, Upload, X } from 'lucide-react';

export interface QrScannerModalProps {
  open: boolean;
  title: string;
  subtitle?: string;
  preferredFacingMode?: 'environment' | 'user';
  onScan: (decodedText: string) => void;
  onClose: () => void;
}

export const QrScannerModal: React.FC<QrScannerModalProps> = ({
  open,
  title,
  subtitle,
  preferredFacingMode = 'environment',
  onScan,
  onClose
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const scanTimerRef = useRef<number | null>(null);
  const handledRef = useRef(false);

  const [facingMode, setFacingMode] = useState<'environment' | 'user'>(preferredFacingMode);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [manualInput, setManualInput] = useState('');
  const [scanFeedback, setScanFeedback] = useState<string | null>(null);

  useEffect(() => {
    setFacingMode(preferredFacingMode);
  }, [preferredFacingMode, open]);

  const stopCamera = () => {
    if (scanTimerRef.current !== null) {
      window.clearInterval(scanTimerRef.current);
      scanTimerRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
  };

  useEffect(() => {
    if (!open) {
      stopCamera();
      return;
    }

    handledRef.current = false;
    setCameraError(null);
    setScanFeedback(null);
    setManualInput('');

    let cancelled = false;

    const startCamera = async () => {
      if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
        setCameraError('Live camera unavailable on this browser. Upload a QR image or paste a code below.');
        return;
      }

      try {
        let stream: MediaStream;
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            video: { facingMode: { ideal: facingMode }, width: { ideal: 720 }, height: { ideal: 720 } },
            audio: false
          });
        } catch {
          stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
        }

        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }

        streamRef.current = stream;
        const video = videoRef.current;
        if (video) {
          video.srcObject = stream;
          await video.play().catch(() => undefined);
        }

        // Scan video frames every 180ms with jsQR (works across iOS Safari, Android Chrome, and Desktop)
        scanTimerRef.current = window.setInterval(() => {
          if (handledRef.current) return;
          const v = videoRef.current;
          const c = canvasRef.current;
          if (!v || !c || v.readyState < 2 || v.videoWidth === 0 || v.videoHeight === 0) return;

          const targetW = Math.min(640, v.videoWidth);
          const scale = targetW / v.videoWidth;
          const targetH = Math.max(1, Math.round(v.videoHeight * scale));
          if (c.width !== targetW) c.width = targetW;
          if (c.height !== targetH) c.height = targetH;

          const ctx = c.getContext('2d', { willReadFrequently: true });
          if (!ctx) return;
          ctx.drawImage(v, 0, 0, targetW, targetH);
          const imgData = ctx.getImageData(0, 0, targetW, targetH);
          const code = jsQR(imgData.data, imgData.width, imgData.height, {
            inversionAttempts: 'dontInvert'
          });
          if (code?.data) {
            handledRef.current = true;
            stopCamera();
            onScan(code.data.trim());
          }
        }, 180);
      } catch {
        if (!cancelled) {
          setCameraError('Camera access denied or unavailable. You can upload a QR image or paste the QR code below.');
        }
      }
    };

    void startCamera();

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        stopCamera();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);

    return () => {
      cancelled = true;
      window.removeEventListener('keydown', onKeyDown);
      stopCamera();
    };
  }, [open, facingMode]);

  const handleUploadQrImage = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setScanFeedback(null);

    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result ?? ''));
        reader.onerror = () => reject(new Error('Could not read file'));
        reader.readAsDataURL(file);
      });

      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const image = new Image();
        image.onload = () => resolve(image);
        image.onerror = () => reject(new Error('Could not decode image'));
        image.src = dataUrl;
      });

      const maxDim = 900;
      const scale = Math.min(1, maxDim / Math.max(img.width, img.height, 1));
      const w = Math.max(1, Math.round(img.width * scale));
      const h = Math.max(1, Math.round(img.height * scale));
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) {
        setScanFeedback('Canvas context unavailable on this browser.');
        return;
      }
      ctx.drawImage(img, 0, 0, w, h);
      const imgData = ctx.getImageData(0, 0, w, h);
      const code = jsQR(imgData.data, w, h, { inversionAttempts: 'attemptBoth' });
      if (!code?.data) {
        setScanFeedback('No readable QR code detected in that image. Try a clearer screenshot or crop closer.');
        return;
      }
      handledRef.current = true;
      stopCamera();
      onScan(code.data.trim());
    } catch {
      setScanFeedback('Unable to read that image file. Please select a PNG or JPG containing the QR code.');
    }
  };

  const handleManualSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = manualInput.trim();
    if (!clean) return;
    handledRef.current = true;
    stopCamera();
    onScan(clean);
  };

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-espresso/80 p-4 backdrop-blur-md"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          stopCamera();
          onClose();
        }
      }}
    >
      <div className="w-full max-w-md rounded-3xl bg-beanCore text-latte border border-roast p-5 shadow-2xl space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h3 className="font-heading text-base font-bold flex items-center gap-2 text-latte">
              <QrCode className="h-5 w-5 text-caramel shrink-0" />
              <span className="truncate">{title}</span>
            </h3>
            {subtitle && <p className="text-xs text-latte/65 mt-0.5">{subtitle}</p>}
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setFacingMode((m) => (m === 'environment' ? 'user' : 'environment'))}
              title="Switch camera"
              className="h-9 w-9 rounded-xl bg-roast flex items-center justify-center text-latte hover:bg-caramel transition-colors"
            >
              <RefreshCw className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => {
                stopCamera();
                onClose();
              }}
              aria-label="Close QR scanner"
              className="h-9 w-9 rounded-xl bg-roast flex items-center justify-center text-latte hover:bg-caramel transition-colors"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Live Camera Viewfinder */}
        <div className="relative overflow-hidden rounded-2xl bg-espresso border border-roast aspect-square flex items-center justify-center">
          {cameraError ? (
            <div className="p-6 text-center space-y-2">
              <Camera className="h-8 w-8 text-caramel mx-auto" />
              <p className="text-xs text-latte/75 leading-relaxed">{cameraError}</p>
            </div>
          ) : (
            <>
              <video
                ref={videoRef}
                playsInline
                muted
                className="h-full w-full object-cover"
              />
              {/* Clean corner scan reticle */}
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                <div className="relative h-52 w-52">
                  <span className="absolute top-0 left-0 h-7 w-7 border-t-4 border-l-4 border-caramel rounded-tl-xl" />
                  <span className="absolute top-0 right-0 h-7 w-7 border-t-4 border-r-4 border-caramel rounded-tr-xl" />
                  <span className="absolute bottom-0 left-0 h-7 w-7 border-b-4 border-l-4 border-caramel rounded-bl-xl" />
                  <span className="absolute bottom-0 right-0 h-7 w-7 border-b-4 border-r-4 border-caramel rounded-br-xl" />
                </div>
              </div>
              <div className="pointer-events-none absolute bottom-3 inset-x-3 text-center">
                <span className="inline-block rounded-lg bg-beanCore/85 px-3 py-1 text-[11px] font-medium text-latte/90">
                  Align QR code inside the frame
                </span>
              </div>
            </>
          )}
          <canvas ref={canvasRef} className="hidden" />
        </div>

        {scanFeedback && (
          <p className="rounded-xl border border-amber-500/40 bg-amber-950/50 px-3 py-2 text-xs text-amber-200">
            {scanFeedback}
          </p>
        )}

        {/* Single-Device Test & Fallback Controls: Upload QR Image or Paste Payload */}
        <div className="space-y-2.5 pt-1 border-t border-roast/80">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-latte/55">
              Or scan from image / code
            </span>
            <label className="inline-flex items-center gap-1.5 rounded-xl bg-roast hover:bg-caramel px-3 py-1.5 text-xs font-semibold text-latte cursor-pointer transition-colors whitespace-nowrap shrink-0">
              <Upload className="h-3.5 w-3.5" /> Upload QR Image
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp"
                onChange={handleUploadQrImage}
                className="sr-only"
              />
            </label>
          </div>
          <form onSubmit={handleManualSubmit} className="flex items-center gap-2">
            <input
              type="text"
              value={manualInput}
              onChange={(e) => setManualInput(e.target.value)}
              placeholder="Paste QR payload to test..."
              className="flex-1 min-h-[40px] rounded-xl bg-espresso border border-roast px-3 text-xs text-latte placeholder:text-latte/40 focus:border-caramel focus:outline-none font-mono"
            />
            <button
              type="submit"
              disabled={!manualInput.trim()}
              className="btn-caramel min-h-[40px] px-3.5 py-1.5 text-xs whitespace-nowrap shrink-0 disabled:opacity-45"
            >
              Verify
            </button>
          </form>
        </div>
      </div>
    </div>
  );
};
