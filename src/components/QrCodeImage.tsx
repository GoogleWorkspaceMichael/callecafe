import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';

export interface QrCodeImageProps {
  value: string;
  size?: number;
  alt?: string;
  className?: string;
  darkColor?: string;
  lightColor?: string;
  onDataUrlReady?: (dataUrl: string) => void;
}

export const QrCodeImage: React.FC<QrCodeImageProps> = ({
  value,
  size = 180,
  alt = 'QR code',
  className = '',
  darkColor = '#1C0F0A',
  lightColor = '#FFFFFF',
  onDataUrlReady
}) => {
  const [dataUrl, setDataUrl] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    if (!value) {
      setDataUrl(null);
      return;
    }

    QRCode.toDataURL(value, {
      width: Math.max(240, size * 2),
      margin: 2,
      errorCorrectionLevel: 'M',
      color: {
        dark: darkColor,
        light: lightColor
      }
    })
      .then((url) => {
        if (!active) return;
        setDataUrl(url);
        onDataUrlReady?.(url);
      })
      .catch(() => {
        if (active) setDataUrl(null);
      });

    return () => {
      active = false;
    };
  }, [value, size, darkColor, lightColor, onDataUrlReady]);

  if (!dataUrl) {
    return (
      <div
        style={{ width: size, height: size }}
        className={`rounded-xl bg-stone-100 border border-stone-200 animate-pulse ${className}`}
        aria-label={alt}
      />
    );
  }

  return (
    <img
      src={dataUrl}
      width={size}
      height={size}
      alt={alt}
      className={`block rounded-xl ${className}`}
    />
  );
};
