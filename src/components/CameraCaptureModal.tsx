import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Camera, RefreshCw, Smartphone, Upload, X } from 'lucide-react';

interface CameraCaptureModalProps {
  open: boolean;
  title?: string;
  onCapture: (dataUrl: string) => void;
  onClose: () => void;
}

function describeCameraError(err: unknown): string {
  const name = err instanceof DOMException || err instanceof Error ? err.name : '';
  if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
    return 'Camera access is blocked by your browser, device, or preview frame. Allow camera permission in browser settings (or open the shared app link in its own tab), or use Open Device Camera / Upload Photo below.';
  }
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
    return 'No camera was detected on this device. Use Upload Photo below to continue.';
  }
  if (name === 'NotReadableError' || name === 'TrackStartError') {
    return 'Your camera appears to be in use by another app or tab. Close the other app and tap Retry, or use Upload Photo below.';
  }
  if (name === 'SecurityError') {
    return 'Camera requires a secure (HTTPS) standalone browser context. Open the app in its own tab or use Open Device Camera / Upload Photo below.';
  }
  return 'Camera is unavailable right now. Tap Retry, or use Open Device Camera / Upload Photo below.';
}

/**
 * Single reusable in-app camera component for phones, tablets, PWAs, and desktop.
 * Always sets `playsInline` and `muted`, stops MediaStreamTracks on unmount/close,
 * and falls back gracefully to native device camera input or file upload when
 * live getUserMedia is blocked (e.g., inside an iframe or restricted browser).
 */
export const CameraCaptureModal: React.FC<CameraCaptureModalProps> = ({
  open,
  title = 'Capture Verification Photo',
  onCapture,
  onClose
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const stopTracks = useCallback(() => {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  }, []);

  const startCamera = useCallback(async (isCancelled: () => boolean) => {
    stopTracks();
    setError(null);

    if (!window.isSecureContext) {
      setError('Camera requires a secure HTTPS connection. Open the app via HTTPS or use Upload Photo below.');
      return;
    }

    if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== 'function') {
      setError('Live webcam capture is not supported in this browser or preview frame. Use Open Device Camera or Upload Photo below.');
      return;
    }

    setLoading(true);
    try {
      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: 'user' },
          audio: false
        });
      } catch (firstErr) {
        const name = firstErr instanceof DOMException || firstErr instanceof Error ? firstErr.name : '';
        if (name === 'OverconstrainedError' || name === 'NotFoundError' || name === 'DevicesNotFoundError') {
          stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
        } else {
          throw firstErr;
        }
      }

      if (isCancelled()) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }

      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        videoRef.current.play().catch(() => {});
      }
    } catch (err) {
      if (!isCancelled()) {
        setError(describeCameraError(err));
      }
    } finally {
      if (!isCancelled()) {
        setLoading(false);
      }
    }
  }, [stopTracks]);

  useEffect(() => {
    if (!open) {
      stopTracks();
      setLoading(false);
      return;
    }

    let cancelled = false;
    void startCamera(() => cancelled);

    return () => {
      cancelled = true;
      stopTracks();
    };
  }, [open, startCamera, stopTracks]);

  if (!open) return null;

  const snap = () => {
    const video = videoRef.current;
    if (!video || !streamRef.current) return;
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth || 640;
    canvas.height = video.videoHeight || 480;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.8);
    stopTracks();
    onCapture(dataUrl);
  };

  const handleFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setError('Please select a valid image file (JPG, PNG, or WebP).');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setError('Image must be smaller than 5 MB.');
      return;
    }
    setError(null);
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        stopTracks();
        onCapture(reader.result);
      }
    };
    reader.readAsDataURL(file);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-espresso/80 backdrop-blur-md p-4 safe-pt safe-pb"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          stopTracks();
          onClose();
        }
      }}
    >
      <div className="w-full max-w-md rounded-3xl bg-beanCore border border-roast text-latte p-5 shadow-roast max-h-[92dvh] overflow-y-auto">
        <div className="flex items-center justify-between gap-2 mb-4">
          <h3 className="font-heading text-lg font-bold">{title}</h3>
          <button
            type="button"
            onClick={() => { stopTracks(); onClose(); }}
            aria-label="Close camera"
            className="h-11 w-11 shrink-0 rounded-2xl bg-roast/70 flex items-center justify-center hover:bg-caramel transition-colors"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="relative aspect-[4/3] w-full overflow-hidden rounded-2xl bg-espresso border border-roast flex items-center justify-center">
          {error ? (
            <div className="px-5 py-4 text-center space-y-3">
              <p className="text-xs sm:text-sm leading-relaxed text-latte/85">{error}</p>
              <button
                type="button"
                onClick={() => { void startCamera(() => false); }}
                className="inline-flex items-center gap-1.5 rounded-xl bg-roast px-3.5 py-2 text-xs font-semibold text-latte hover:bg-caramel transition-colors"
              >
                <RefreshCw className="h-3.5 w-3.5" /> Retry Camera
              </button>
            </div>
          ) : (
            <>
              <video ref={videoRef} autoPlay playsInline muted className="h-full w-full object-cover scale-x-[-1]" />
              {loading && (
                <div className="absolute inset-0 flex items-center justify-center bg-espresso/75 text-xs font-semibold text-latte/85">
                  Requesting camera access...
                </div>
              )}
            </>
          )}
        </div>

        <div className="mt-4 flex flex-col gap-2.5">
          {!error && !loading && (
            <button type="button" onClick={snap} className="btn-caramel w-full">
              <Camera className="h-4 w-4" /> Take Photo
            </button>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <label className="btn-ghost w-full cursor-pointer bg-roast text-latte border-roast hover:bg-roast/80 text-center">
              <Smartphone className="h-4 w-4 shrink-0" /> Device Camera
              <input type="file" accept="image/*" capture="user" onChange={handleFile} className="sr-only" />
            </label>
            <label className="btn-ghost w-full cursor-pointer bg-roast text-latte border-roast hover:bg-roast/80 text-center">
              <Upload className="h-4 w-4 shrink-0" /> Upload Photo
              <input type="file" accept="image/*" onChange={handleFile} className="sr-only" />
            </label>
          </div>
        </div>
      </div>
    </div>
  );
};
