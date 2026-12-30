import React, { useState } from 'react';

interface BrandLogoProps {
  logoUrl?: string;
  size?: 'sm' | 'md' | 'lg';
  showWordmark?: boolean;
  appName?: string;
}

/**
 * Displays the original ALSHUKRI logo file unmodified when uploaded via Admin Settings
 * or placed at /public/alshukri-logo.png. Otherwise shows a restrained neutral silver
 * monogram placeholder without pretending to redraw the original logo.
 */
export const BrandLogo: React.FC<BrandLogoProps> = ({
  logoUrl,
  size = 'md',
  showWordmark = true,
  appName = 'ALSHUKRI PLUS',
}) => {
  const [imgFailed, setImgFailed] = useState(false);
  const src = logoUrl && !imgFailed ? logoUrl : !imgFailed ? '/alshukri-logo.png' : '';

  const dim = size === 'sm' ? 'w-9 h-9' : size === 'lg' ? 'w-16 h-16' : 'w-11 h-11';
  const wordSize = size === 'sm' ? 'text-base' : size === 'lg' ? 'text-2xl' : 'text-lg';

  return (
    <div className="flex items-center gap-3 shrink-0">
      <div
        className={`${dim} rounded-xl bg-[#101015] border border-[#2C2C38] flex items-center justify-center overflow-hidden shrink-0`}
      >
        {src ? (
          <img
            src={src}
            alt="شعار ALSHUKRI الأصلي"
            referrerPolicy="no-referrer"
            onError={() => setImgFailed(true)}
            className="w-full h-full object-contain p-1"
          />
        ) : (
          <div className="relative w-full h-full flex items-center justify-center">
            <img
              src="/src/assets/images/app_icon_obsidian_1798612964386.jpg"
              alt="إطار شعار ALSHUKRI PLUS"
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover opacity-85"
            />
            <span
              className="absolute inset-0 flex items-center justify-center font-semibold tracking-wider text-[#F1F3F6]"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              A+
            </span>
          </div>
        )}
      </div>
      {showWordmark && (
        <span
          dir="ltr"
          className={`${wordSize} font-semibold tracking-[0.14em] silver-gradient-text whitespace-nowrap shrink-0`}
          style={{ fontFamily: 'var(--font-display)' }}
        >
          {appName}
        </span>
      )}
    </div>
  );
};

interface AvatarProps {
  name: string;
  url?: string;
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  online?: boolean;
}

export const UserAvatar: React.FC<AvatarProps> = ({ name, url, size = 'md', online }) => {
  const [failed, setFailed] = useState(false);
  const dims =
    size === 'xs'
      ? 'w-7 h-7 text-xs'
      : size === 'sm'
        ? 'w-9 h-9 text-sm'
        : size === 'lg'
          ? 'w-14 h-14 text-lg'
          : size === 'xl'
            ? 'w-20 h-20 text-2xl'
            : 'w-11 h-11 text-base';

  const initial = (name || 'م').trim().slice(0, 1);

  return (
    <div className={`relative ${dims} shrink-0`}>
      <div className="w-full h-full rounded-full overflow-hidden bg-[#1D1D25] border border-[#323240] flex items-center justify-center font-semibold text-[#D4D8DF]">
        {url && !failed ? (
          <img
            src={url}
            alt={name}
            referrerPolicy="no-referrer"
            onError={() => setFailed(true)}
            className="w-full h-full object-cover"
          />
        ) : (
          <span>{initial}</span>
        )}
      </div>
      {online && (
        <span
          aria-label="متصل الآن"
          className="absolute bottom-0 left-0 w-2.5 h-2.5 rounded-full bg-[#E5E7EB] ring-2 ring-[#0E0E12]"
        />
      )}
    </div>
  );
};
