import React, { useEffect, useState } from 'react';
import { Pickaxe } from 'lucide-react';

export const DEFAULT_BRAND_LOGO_PATH = '/assets/aistudio/image_de800389.png';

interface BrandLogoProps {
  logoUrl?: string;
  alt: string;
  className?: string;
  floating?: boolean;
  fallbackIconClassName?: string;
}

export const BrandLogo: React.FC<BrandLogoProps> = ({
  logoUrl,
  alt,
  className = 'w-11 h-11 object-contain',
  floating = false,
  fallbackIconClassName = 'w-6 h-6',
}) => {
  const trimmed = (logoUrl || '').trim();
  const [src, setSrc] = useState<string>(trimmed || DEFAULT_BRAND_LOGO_PATH);
  const [exhausted, setExhausted] = useState(false);

  useEffect(() => {
    setSrc(trimmed || DEFAULT_BRAND_LOGO_PATH);
    setExhausted(false);
  }, [trimmed]);

  if (exhausted) {
    return (
      <span className="inline-flex items-center justify-center rounded-full site-accent-soft-bg p-2 shrink-0">
        <Pickaxe className={fallbackIconClassName} />
      </span>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => {
        if (src !== DEFAULT_BRAND_LOGO_PATH) {
          setSrc(DEFAULT_BRAND_LOGO_PATH);
        } else {
          setExhausted(true);
        }
      }}
      className={`${floating ? 'admin-float-slow ' : ''}${className}`}
    />
  );
};
