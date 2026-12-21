import QRCode from 'qrcode';
import React, { useEffect, useState } from 'react';

export const QrCodeCanvas: React.FC<{
  value: string;
  size?: number;
  className?: string;
  alt?: string;
}> = ({ value, size = 140, className = '', alt = 'QR Code' }) => {
  const [dataUrl, setDataUrl] = useState<string>('');

  useEffect(() => {
    let active = true;
    QRCode.toDataURL(value || 'upi://pay', {
      width: size,
      margin: 1,
      color: { dark: '#0f172a', light: '#ffffff' },
    })
      .then((url) => {
        if (active) setDataUrl(url);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [value, size]);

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
      className={`rounded-lg border border-slate-200 bg-white p-1 ${className}`}
    />
  );
};
