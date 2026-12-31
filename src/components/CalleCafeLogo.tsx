import React, { useId } from 'react';

interface CalleCafeLogoProps {
  variant?: 'mark' | 'hero' | 'loader';
  tone?: 'light' | 'dark';
  static?: boolean;
  compact?: boolean;
  sizeClass?: string;
  className?: string;
}

const SCRIPT_TEXT = 'Calle Cafe';

export const CalleCafeLogo: React.FC<CalleCafeLogoProps> = ({
  variant = 'mark',
  tone = 'light',
  static: isStatic = false,
  compact = false,
  sizeClass,
  className = ''
}) => {
  const uid = useId().replace(/:/g, '');
  const clipId = `calle-cup-pool-${uid}`;
  const gradId = `calle-coffee-grad-${uid}`;

  const isLightOnDark = tone === 'light';
  const strokeColor = isLightOnDark ? '#F5ECE0' : '#7A3500';
  const ringGap = isLightOnDark ? '#1C0F0A' : '#FAF8F5';
  const poolStart = isLightOnDark ? '#9A5220' : '#8C3F08';
  const poolEnd = isLightOnDark ? '#5C2709' : '#6A2C00';
  const swirlColor = isLightOnDark ? '#E9B98A' : '#D58F53';
  const pinColor = '#FAF8F5';
  const wordmarkColor = isLightOnDark ? '#F5ECE0' : '#7A3500';
  const subColor = isLightOnDark ? '#C67C4E' : '#7A3500';

  const isLoader = variant === 'loader';
  const isHero = variant === 'hero';
  const svgClass =
    sizeClass ??
    (isLoader
      ? 'h-28 w-36'
      : isHero
        ? compact
          ? 'h-12 w-[62px] sm:h-16 sm:w-[84px] shrink-0'
          : 'h-24 w-32 sm:h-28 sm:w-36'
        : 'h-11 w-14 shrink-0');

  const CupEmblem = (
    <svg
      viewBox="0 0 156 120"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={svgClass}
      role="img"
      aria-label="Calle Cafe logo"
    >
      <defs>
        <clipPath id={clipId}>
          <circle cx="68" cy="60" r="39.5" />
        </clipPath>
        <radialGradient id={gradId} cx="42%" cy="38%" r="65%">
          <stop offset="0%" stopColor={poolStart} />
          <stop offset="100%" stopColor={poolEnd} />
        </radialGradient>
      </defs>

      {/* Handle on the right — faithful to original Calle Cafe emblem */}
      <path
        d="M111 49 H132 C139.5 49 144 53.6 144 60 C144 66.4 139.5 71 132 71 H111"
        stroke={strokeColor}
        strokeWidth="5.2"
        strokeLinecap="round"
        strokeLinejoin="round"
        fill="none"
      />
      <path
        d="M111 54.5 H131.5 C135.2 54.5 137.8 56.9 137.8 60 C137.8 63.1 135.2 65.5 131.5 65.5 H111"
        fill={ringGap}
      />

      {/* Outer cup rim */}
      <circle cx="68" cy="60" r="46.5" fill={ringGap} stroke={strokeColor} strokeWidth="5.2" />

      {/* Rich coffee pool inside the cup */}
      <circle cx="68" cy="60" r="39.5" fill={`url(#${gradId})`} />

      {/* Stirring crema arcs clipped cleanly inside the coffee pool */}
      <g clipPath={`url(#${clipId})`}>
        <g className={isStatic ? undefined : isLoader ? 'calle-swirl-fast' : 'calle-swirl'}>
          <path
            d="M36 53 C44 33 71 25 90 36"
            stroke={swirlColor}
            strokeWidth="3.2"
            strokeLinecap="round"
            strokeOpacity="0.46"
            fill="none"
          />
          <path
            d="M99 68 C90 87 63 94 46 82"
            stroke={swirlColor}
            strokeWidth="2.8"
            strokeLinecap="round"
            strokeOpacity="0.4"
            fill="none"
          />
          <path
            d="M44 74 C36 60 40 44 53 35"
            stroke={pinColor}
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeOpacity="0.28"
            fill="none"
          />
          <circle cx="96" cy="46" r="2.2" fill={swirlColor} fillOpacity="0.48" />
          <circle cx="42" cy="72" r="1.7" fill={pinColor} fillOpacity="0.34" />
        </g>

        {/* Subtle target ripple beneath the pointing tip */}
        <ellipse
          cx="68"
          cy="80"
          rx="11"
          ry="4.2"
          stroke={pinColor}
          strokeWidth="1.6"
          strokeOpacity="0.65"
          fill="none"
          className={isStatic ? undefined : 'calle-pin-ripple'}
        />
      </g>

      {/* Center pointing location pin — hollow teardrop + inner ring */}
      <g className={isStatic ? undefined : 'calle-pin-point'}>
        <path
          d="M68 35 C56.4 35 47 44.3 47 55.7 C47 68.1 61.5 79.1 66.2 82.8 C67.3 83.6 68.7 83.6 69.8 82.8 C74.5 79.1 89 68.1 89 55.7 C89 44.3 79.6 35 68 35 Z"
          stroke={pinColor}
          strokeWidth="4.2"
          strokeLinejoin="round"
          fill={poolEnd}
          fillOpacity="0.22"
        />
        <circle cx="68" cy="55.5" r="8.2" stroke={pinColor} strokeWidth="4" fill="none" />
      </g>
    </svg>
  );

  if (variant === 'mark' || variant === 'loader') {
    return <span className={`inline-flex items-center justify-center ${className}`}>{CupEmblem}</span>;
  }

  const wordmark = (
    <div
      className={compact ? 'select-none leading-[0.98] tracking-normal' : 'mt-1 select-none leading-[1.02] tracking-normal'}
      style={{
        fontFamily: "'Allura', 'Brush Script MT', 'Snell Roundhand', cursive",
        fontSize: compact ? 'clamp(1.95rem, 6vw, 2.75rem)' : 'clamp(2.35rem, 5vw, 3.15rem)',
        color: wordmarkColor
      }}
      aria-label={SCRIPT_TEXT}
    >
      {isStatic ? (
        SCRIPT_TEXT
      ) : (
        SCRIPT_TEXT.split('').map((char, idx) => (
          <span
            key={`${char}-${idx}`}
            aria-hidden="true"
            className="calle-letter-wave"
            style={{
              animationDelay: `${idx * 0.11}s`,
              marginRight: char === ' ' ? '0.28em' : undefined
            }}
          >
            {char === ' ' ? '\u00A0' : char}
          </span>
        ))
      )}
    </div>
  );

  const subtitle = (
    <p
      className={
        compact
          ? 'mt-0.5 text-[10px] sm:text-[11px] font-medium tracking-[0.14em] uppercase'
          : 'mt-0.5 text-[11px] sm:text-xs font-medium tracking-[0.14em] uppercase'
      }
      style={{ color: subColor }}
    >
      by Don Gabriel Corporation
    </p>
  );

  if (compact) {
    return (
      <div className={`inline-flex flex-row sm:flex-col items-center gap-2.5 sm:gap-1 text-left sm:text-center ${className}`}>
        {CupEmblem}
        <div className="flex flex-col items-start sm:items-center">
          {wordmark}
          {subtitle}
        </div>
      </div>
    );
  }

  return (
    <div className={`inline-flex flex-col items-start sm:items-center text-left sm:text-center ${className}`}>
      {CupEmblem}
      {wordmark}
      {subtitle}
    </div>
  );
};
