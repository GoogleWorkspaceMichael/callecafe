import React, { useEffect, useRef, useState } from 'react';
import { Camera, Upload, X } from 'lucide-react';

interface CameraCaptureModalProps {
  open: boolean;
  title?: string;
  onCapture: (dataUrl: string) => void;
  onClose: () => void;
}

/**
 * Single reusable in-app camera component for iOS Standalone PWAs (no window.open popups).
 * Always sets `playsInline` and `muted`, and stops all MediaStreamTracks on unmount/close.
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

  const stopTracks = () => {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
  };

  useEffect(() => {
    if (!open) {
      stopTracks();
      return;
    }

    let cancelled = false;
    setError(null);
    navigator.mediaDevices
      ?.getUserMedia({ video: { facingMode: 'user' }, audio: false })
      .then((stream) => {
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        if (videoRef.current) videoRef.current.srcObject = stream;
      })
      .catch(() => {
        if (!cancelled) setError('Camera permission unavailable. Use the upload fallback below.');
      });

    return () => {
      cancelled = true;
      stopTracks();
    };
  }, [open]);

  if (!open) return null;

  const snap = () => {
    const video = videoRef.current;
    if (!video) return;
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
    if (!file) return;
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
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-espresso/80 backdrop-blur-md p-4">
      <div className="w-full max-w-md rounded-3xl bg-beanCore border border-roast text-latte p-5 shadow-roast">
        <div className="flex items-center justify-between mb-4">
          <h3 className="font-heading text-lg font-bold">{title}</h3>
          <button
            type="button"
            onClick={() => { stopTracks(); onClose(); }}
            aria-label="Close camera"
            className="h-11 w-11 rounded-2xl bg-roast/70 flex items-center justify-center hover:bg-caramel transition-colors"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="relative aspect-[4/3] w-full overflow-hidden rounded-2xl bg-espresso border border-roast flex items-center justify-center">
          {error ? (
            <p className="px-6 text-center text-sm text-latte/80">{error}</p>
          ) : (
            <video ref={videoRef} autoPlay playsInline muted className="h-full w-full object-cover scale-x-[-1]" />
          )}
        </div>

        <div className="mt-4 flex flex-col gap-2.5 sm:flex-row">
          {!error && (
            <button type="button" onClick={snap} className="btn-caramel flex-1">
              <Camera className="h-4 w-4" /> Take Photo
            </button>
          )}
          <label className="btn-ghost flex-1 cursor-pointer bg-roast text-latte border-roast hover:bg-roast/80">
            <Upload className="h-4 w-4" /> Upload Photo
            <input type="file" accept="image/*" capture="user" onChange={handleFile} className="sr-only" />
          </label>
        </div>
      </div>
    </div>
  );
};
