import QRCode from 'qrcode';
import React, { useEffect, useState } from 'react';
import { isValidHexColor } from '../lib/upi-qr-style.ts';

export const QrCodeCanvas: React.FC<{
  value: string;
  size?: number;
  darkColor?: string;
  lightColor?: string;
  margin?: number;
  errorCorrectionLevel?: 'L' | 'M' | 'Q' | 'H';
  className?: string;
  alt?: string;
  onDataUrl?: (dataUrl: string) => void;
}> = ({
  value,
  size = 140,
  darkColor = '#0f172a',
  lightColor = '#ffffff',
  margin = 1,
  errorCorrectionLevel = 'M',
  className = '',
  alt = 'QR Code',
  onDataUrl,
}) => {
  const [dataUrl, setDataUrl] = useState<string>('');
  const safeDark = isValidHexColor(darkColor) ? darkColor : '#0f172a';
  const safeLight = isValidHexColor(lightColor) ? lightColor : '#ffffff';

  useEffect(() => {
    let active = true;
    QRCode.toDataURL(value || 'upi://pay', {
      width: Math.max(size, 200),
      margin: Math.max(0, Math.min(4, margin)),
      errorCorrectionLevel,
      color: { dark: safeDark, light: safeLight },
    })
      .then((url) => {
        if (active) {
          setDataUrl(url);
          onDataUrl?.(url);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [value, size, safeDark, safeLight, margin, errorCorrectionLevel, onDataUrl]);

  if (!dataUrl) {
    return (
      <div
        style={{ width: size, height: size }}
        className={`animate-pulse rounded-lg bg-slate-100 dark:bg-slate-800 ${className}`}
      />
    );
  }

  return (
    <img
      src={dataUrl}
      alt={alt}
      width={size}
      height={size}
      style={{ backgroundColor: safeLight }}
      className={`rounded-lg border border-slate-200 p-1 ${className}`}
    />
  );
};
