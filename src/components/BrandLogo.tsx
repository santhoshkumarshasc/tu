import React, { useEffect, useState } from 'react';
import { Pickaxe } from 'lucide-react';
import { resolveTransparentLogoSrc } from '../utils/logoTransparency';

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
  const initialSrc = trimmed || DEFAULT_BRAND_LOGO_PATH;
  const [src, setSrc] = useState<string>(initialSrc);
  const [exhausted, setExhausted] = useState(false);

  useEffect(() => {
    let active = true;
    const target = trimmed || DEFAULT_BRAND_LOGO_PATH;
    setSrc(target);
    setExhausted(false);

    if (target !== DEFAULT_BRAND_LOGO_PATH) {
      void resolveTransparentLogoSrc(target).then((resolved) => {
        if (active && resolved && resolved !== target) {
          setSrc(resolved);
        }
      });
    }

    return () => {
      active = false;
    };
  }, [trimmed]);

  if (exhausted) {
    return (
      <span className="inline-flex items-center justify-center bg-transparent p-1 shrink-0">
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
      className={`bg-transparent ${floating ? 'admin-float-slow ' : ''}${className}`}
    />
  );
};
