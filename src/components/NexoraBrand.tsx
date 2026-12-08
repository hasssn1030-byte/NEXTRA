import React from 'react';

export function NexoraLogo({
  light = false,
  showSubtitle = false,
  subtitle,
  className = '',
}: {
  light?: boolean;
  showSubtitle?: boolean;
  subtitle?: string;
  className?: string;
}) {
  return (
    <span className={`inline-flex items-center gap-2.5 whitespace-nowrap shrink-0 ${className}`}>
      {/* Ribbon 'N' Logo matching the reference design */}
      <svg
        width="34"
        height="34"
        viewBox="0 0 44 44"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
        className="shrink-0 drop-shadow-sm"
      >
        <defs>
          <linearGradient id="nexoraGradCyan" x1="6" y1="6" x2="22" y2="38" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#00E5FF" />
            <stop offset="50%" stopColor="#00A3FF" />
            <stop offset="100%" stopColor="#0072FF" />
          </linearGradient>
          <linearGradient id="nexoraGradBlue" x1="18" y1="6" x2="38" y2="40" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#2E86FA" />
            <stop offset="60%" stopColor="#1B60D4" />
            <stop offset="100%" stopColor="#0E3C8B" />
          </linearGradient>
          <linearGradient id="nexoraGradFold" x1="16" y1="12" x2="26" y2="32" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#00B4D8" stopOpacity="0.9" />
            <stop offset="100%" stopColor="#0077B6" stopOpacity="0.2" />
          </linearGradient>
        </defs>

        {/* Right stem & diagonal ribbon of N */}
        <path
          d="M13.5 8C11.57 8 10 9.57 10 11.5V32.5C10 34.43 11.57 36 13.5 36C15.43 36 17 34.43 17 32.5V19.8L28.2 34.4C29.6 36.2 31.8 37 34 36.4C36.3 35.8 37.5 33.7 37.5 31.5V11.5C37.5 9.57 35.93 8 34 8C32.07 8 30.5 9.57 30.5 11.5V24.2L19.3 9.6C17.9 7.8 15.7 7 13.5 8Z"
          fill="url(#nexoraGradBlue)"
        />

        {/* Cyan Left Ribbon Overlap */}
        <path
          d="M13.5 8C11.57 8 10 9.57 10 11.5V32.5C10 34.43 11.57 36 13.5 36C15.43 36 17 34.43 17 32.5V18.2L11.8 11.4C12.3 9.4 12.8 8.6 13.5 8Z"
          fill="url(#nexoraGradCyan)"
        />

        {/* Smooth Inner Ribbon Fold Glow */}
        <path
          d="M17 19.8L28.2 34.4C26.5 33.2 24 30.5 21.5 27L17 21V19.8Z"
          fill="url(#nexoraGradFold)"
        />
      </svg>

      <span className="flex flex-col leading-none">
        <span
          className={`text-[19px] font-black tracking-tight ${
            light ? 'text-white' : 'text-[#0F2C59]'
          }`}
          style={{ letterSpacing: '-0.02em' }}
        >
          NEXORA
        </span>
        {showSubtitle && (
          <span
            className={`text-[10px] font-semibold tracking-normal mt-0.5 ${
              light ? 'text-blue-200' : 'text-slate-500'
            }`}
          >
            {subtitle ?? 'تعلّم بلا حدود'}
          </span>
        )}
      </span>
    </span>
  );
}

export function StatusText({
  status,
  label,
}: {
  status: 'success' | 'warning' | 'danger' | 'neutral' | 'info';
  label: string;
}) {
  const colors: Record<string, string> = {
    success: 'text-[#10B981]',
    warning: 'text-amber-700',
    danger: 'text-red-700',
    info: 'text-[#2B80EB]',
    neutral: 'text-slate-600',
  };
  return (
    <span className={`inline-flex items-center gap-1.5 text-xs font-semibold ${colors[status]}`}>
      <span>{label}</span>
    </span>
  );
}

export function GraduationBooksGraphic({ className = '' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 240 180"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-label="Graduation Cap and Books"
      role="img"
    >
      <defs>
        {/* Shadow filter for 3D realism */}
        <filter id="bookShadow" x="10" y="80" width="220" height="90" filterUnits="userSpaceOnUse">
          <feDropShadow dx="0" dy="8" stdDeviation="6" floodColor="#0A2558" floodOpacity="0.35" />
        </filter>
        <filter id="capShadow" x="10" y="10" width="220" height="90" filterUnits="userSpaceOnUse">
          <feDropShadow dx="0" dy="6" stdDeviation="5" floodColor="#0A2558" floodOpacity="0.4" />
        </filter>

        {/* Gradients */}
        <linearGradient id="bottomBookSpine" x1="30" y1="120" x2="30" y2="152" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#D97706" />
          <stop offset="100%" stopColor="#92400E" />
        </linearGradient>
        <linearGradient id="midBookSpine" x1="40" y1="100" x2="40" y2="128" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#059669" />
          <stop offset="100%" stopColor="#065F46" />
        </linearGradient>
        <linearGradient id="topBookSpine" x1="50" y1="78" x2="50" y2="105" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#1D4ED8" />
          <stop offset="100%" stopColor="#1E3A8A" />
        </linearGradient>

        <linearGradient id="mortarboardTop" x1="120" y1="20" x2="120" y2="65" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#2A384C" />
          <stop offset="40%" stopColor="#192333" />
          <stop offset="100%" stopColor="#0D131D" />
        </linearGradient>
        <linearGradient id="mortarboardEdge" x1="120" y1="60" x2="120" y2="70" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#374151" />
          <stop offset="100%" stopColor="#111827" />
        </linearGradient>

        <linearGradient id="tasselGold" x1="120" y1="40" x2="185" y2="90" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FDE047" />
          <stop offset="50%" stopColor="#F59E0B" />
          <stop offset="100%" stopColor="#D97706" />
        </linearGradient>
      </defs>

      {/* Book 3 (Bottom - Terracotta/Leather) */}
      <g filter="url(#bookShadow)">
        <rect x="25" y="125" width="185" height="24" rx="4" fill="url(#bottomBookSpine)" />
        {/* Book pages */}
        <rect x="35" y="128" width="170" height="18" rx="2" fill="#FAF5ED" />
        <line x1="38" y1="132" x2="200" y2="132" stroke="#E2D9CC" strokeWidth="1" />
        <line x1="38" y1="136" x2="200" y2="136" stroke="#E2D9CC" strokeWidth="1" />
        <line x1="38" y1="140" x2="200" y2="140" stroke="#E2D9CC" strokeWidth="1" />
        {/* Spine rounded curve left */}
        <path d="M25 125 C 20 128, 20 146, 25 149 L 36 149 L 36 125 Z" fill="#78350F" />
      </g>

      {/* Book 2 (Middle - Emerald Green) */}
      <g>
        <rect x="38" y="102" width="162" height="22" rx="4" fill="url(#midBookSpine)" />
        <rect x="48" y="105" width="148" height="16" rx="2" fill="#F8FAFC" />
        <line x1="50" y1="109" x2="190" y2="109" stroke="#E2E8F0" strokeWidth="1" />
        <line x1="50" y1="113" x2="190" y2="113" stroke="#E2E8F0" strokeWidth="1" />
        <path d="M38 102 C 34 105, 34 121, 38 124 L 48 124 L 48 102 Z" fill="#064E3B" />
      </g>

      {/* Book 1 (Top - Royal Navy Blue) */}
      <g>
        <rect x="48" y="80" width="146" height="22" rx="4" fill="url(#topBookSpine)" />
        <rect x="58" y="83" width="132" height="16" rx="2" fill="#FFFFFF" />
        <line x1="60" y1="87" x2="185" y2="87" stroke="#CBD5E1" strokeWidth="1" />
        <line x1="60" y1="91" x2="185" y2="91" stroke="#CBD5E1" strokeWidth="1" />
        <path d="M48 80 C 44 83, 44 99, 48 102 L 58 102 L 58 80 Z" fill="#172554" />
        {/* Bookmark Ribbon */}
        <path d="M140 80 L 140 106 L 145 102 L 150 106 L 150 80 Z" fill="#EF4444" />
      </g>

      {/* Graduation Cap (Mortarboard) with Shadow */}
      <g filter="url(#capShadow)">
        {/* Cap skull cup / underband */}
        <path d="M85 45 C 85 45, 84 72, 120 72 C 156 72, 155 45, 155 45 Z" fill="#0F172A" />
        <ellipse cx="120" cy="46" rx="35" ry="10" fill="#1E293B" />

        {/* Diamond Mortarboard Rhombus Top */}
        <polygon points="120,18 205,38 120,58 35,38" fill="url(#mortarboardTop)" />
        {/* 3D Thickness bevel bottom edge */}
        <polygon points="35,38 120,58 120,63 35,43" fill="url(#mortarboardEdge)" />
        <polygon points="120,58 205,38 205,43 120,63" fill="#090D14" />

        {/* Cap Center Button */}
        <ellipse cx="120" cy="38" rx="6" ry="3.5" fill="#38BDF8" opacity="0.6" />
        <ellipse cx="120" cy="38" rx="4" ry="2.5" fill="#F59E0B" />

        {/* Golden Tassel ribbon and hanging fringe */}
        <path
          d="M120 38 Q 155 45, 172 58 Q 182 66, 185 82"
          stroke="url(#tasselGold)"
          strokeWidth="3.5"
          strokeLinecap="round"
          fill="none"
        />
        {/* Tassel golden bell ring */}
        <circle cx="185" cy="82" r="3.5" fill="#D97706" />
        {/* Tassel brush */}
        <polygon points="181,85 189,85 192,104 178,104" fill="url(#tasselGold)" />
        <line x1="181" y1="104" x2="189" y2="104" stroke="#B45309" strokeWidth="2" />
      </g>
    </svg>
  );
}

export function StudentAvatarGraphic({ className = '', size = 44 }: { className?: string; size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 100 100"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={`rounded-full shrink-0 ring-2 ring-white shadow-md shadow-blue-500/10 ${className}`}
      aria-label="Student Avatar"
    >
      <defs>
        <clipPath id="studentClipCircle">
          <circle cx="50" cy="50" r="50" />
        </clipPath>
        <radialGradient id="studBgGrad" cx="50%" cy="35%" r="70%">
          <stop offset="0%" stopColor="#87B7E6" />
          <stop offset="50%" stopColor="#4B88C4" />
          <stop offset="100%" stopColor="#2A649B" />
        </radialGradient>
        <linearGradient id="studSkin" x1="50" y1="28" x2="50" y2="72" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#F9CFB0" />
          <stop offset="100%" stopColor="#E6A67D" />
        </linearGradient>
        <linearGradient id="studPolo" x1="50" y1="70" x2="50" y2="100" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFFFFF" />
          <stop offset="100%" stopColor="#E2E8F0" />
        </linearGradient>
      </defs>

      <g clipPath="url(#studentClipCircle)">
        {/* Soft blue studio backdrop */}
        <rect width="100" height="100" fill="url(#studBgGrad)" />

        {/* Polo Shirt & Collar */}
        <path d="M15 100 L 18 80 C 22 74, 34 72, 50 72 C 66 72, 78 74, 82 80 L 85 100 Z" fill="url(#studPolo)" />
        {/* Collar Left */}
        <path d="M50 74 L 33 70 L 39 84 L 50 82 Z" fill="#F1F5F9" stroke="#CBD5E1" strokeWidth="0.75" />
        {/* Collar Right */}
        <path d="M50 74 L 67 70 L 61 84 L 50 82 Z" fill="#FFFFFF" stroke="#CBD5E1" strokeWidth="0.75" />
        {/* Placket */}
        <path d="M47 82 L 53 82 L 52 98 L 48 98 Z" fill="#E2E8F0" />
        <circle cx="50" cy="87" r="1.5" fill="#3B82F6" />
        <circle cx="50" cy="93" r="1.5" fill="#3B82F6" />

        {/* Neck */}
        <path d="M41 58 C 41 68, 59 68, 59 58 L 57 74 L 43 74 Z" fill="#DFA17A" />

        {/* Face Oval */}
        <ellipse cx="50" cy="48" rx="20" ry="24" fill="url(#studSkin)" />

        {/* Ears */}
        <ellipse cx="29" cy="50" rx="3.5" ry="6" fill="#EAA980" />
        <ellipse cx="71" cy="50" rx="3.5" ry="6" fill="#EAA980" />

        {/* Cheeks blush */}
        <ellipse cx="38" cy="54" rx="4" ry="2.5" fill="#F43F5E" opacity="0.15" />
        <ellipse cx="62" cy="54" rx="4" ry="2.5" fill="#F43F5E" opacity="0.15" />

        {/* Eyes */}
        <ellipse cx="42" cy="46" rx="3" ry="2.2" fill="#2E1C0C" />
        <circle cx="43" cy="45" r="0.9" fill="#FFFFFF" />
        <ellipse cx="58" cy="46" rx="3" ry="2.2" fill="#2E1C0C" />
        <circle cx="59" cy="45" r="0.9" fill="#FFFFFF" />

        {/* Eyebrows */}
        <path d="M37 40 C 40 38, 45 39, 46 41" stroke="#372412" strokeWidth="1.6" strokeLinecap="round" fill="none" />
        <path d="M63 40 C 60 38, 55 39, 54 41" stroke="#372412" strokeWidth="1.6" strokeLinecap="round" fill="none" />

        {/* Nose */}
        <path d="M48 49 C 49 52, 51 52, 52 49" stroke="#C2825C" strokeWidth="1.2" strokeLinecap="round" fill="none" />

        {/* Big Happy Smile with Teeth */}
        <path d="M42 56 C 45 63, 55 63, 58 56 Z" fill="#991B1B" />
        <path d="M43.5 56.5 C 46 59.5, 54 59.5, 56.5 56.5 Z" fill="#FFFFFF" />

        {/* Curly Dark Hair */}
        <path
          d="M28 44 C 26 34, 32 24, 45 22 C 55 20, 68 22, 73 32 C 76 38, 73 45, 71 47 C 69 41, 68 36, 62 33 C 58 31, 50 31, 44 34 C 38 37, 34 40, 31 46 C 29 46, 28 45, 28 44 Z"
          fill="#23170E"
        />
        {/* Hair Curls */}
        <circle cx="34" cy="28" r="7" fill="#23170E" />
        <circle cx="43" cy="23" r="7" fill="#2F1E14" />
        <circle cx="53" cy="22" r="8" fill="#23170E" />
        <circle cx="64" cy="25" r="7.5" fill="#2F1E14" />
        <circle cx="70" cy="33" r="6" fill="#23170E" />
        <circle cx="30" cy="36" r="6" fill="#23170E" />
      </g>
    </svg>
  );
}

export function TeacherAvatarGraphic({
  className = '',
  size = 64,
  showOnlineDot = true,
}: {
  className?: string;
  size?: number;
  showOnlineDot?: boolean;
}) {
  return (
    <div className={`relative inline-block shrink-0 ${className}`}>
      <svg
        width={size}
        height={size}
        viewBox="0 0 100 100"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className="rounded-[20px] shadow-sm"
        aria-label="Teacher Avatar"
      >
        <defs>
          <clipPath id="teacherClipRect">
            <rect width="100" height="100" rx="20" />
          </clipPath>
          <linearGradient id="teacherBgGrad" x1="0" y1="0" x2="100" y2="100" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#F1F5F9" />
            <stop offset="100%" stopColor="#CBD5E1" />
          </linearGradient>
          <linearGradient id="tSkin" x1="50" y1="25" x2="50" y2="70" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#FDDEC9" />
            <stop offset="100%" stopColor="#E9B191" />
          </linearGradient>
          <linearGradient id="blazerGrad" x1="50" y1="65" x2="50" y2="100" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#475569" />
            <stop offset="100%" stopColor="#334155" />
          </linearGradient>
        </defs>

        <g clipPath="url(#teacherClipRect)">
          {/* Studio Backdrop */}
          <rect width="100" height="100" fill="url(#teacherBgGrad)" />

          {/* Long Brunette Hair Back */}
          <path d="M22 45 C 20 65, 24 85, 28 95 L 72 95 C 76 85, 80 65, 78 45 C 75 25, 25 25, 22 45 Z" fill="#2B1E19" />

          {/* White Blouse V-Neck */}
          <path d="M38 72 L 50 92 L 62 72 Z" fill="#FFFFFF" />

          {/* Grey Blazer Suit */}
          <path d="M12 100 L 16 75 C 22 70, 32 68, 42 70 L 36 98 L 12 100 Z" fill="url(#blazerGrad)" />
          <path d="M88 100 L 84 75 C 78 70, 68 68, 58 70 L 64 98 L 88 100 Z" fill="url(#blazerGrad)" />
          {/* Lapels */}
          <path d="M36 72 L 44 88 L 36 94 Z" fill="#64748B" />
          <path d="M64 72 L 56 88 L 64 94 Z" fill="#475569" />

          {/* Neck */}
          <path d="M42 58 C 42 68, 58 68, 58 58 L 56 74 L 44 74 Z" fill="#E2A684" />

          {/* Face Oval */}
          <ellipse cx="50" cy="46" rx="18" ry="22" fill="url(#tSkin)" />

          {/* Hair Front Framing & Parting */}
          <path
            d="M26 44 C 28 32, 38 24, 50 24 C 62 24, 72 32, 74 44 C 71 36, 62 30, 52 30 C 44 30, 32 35, 26 44 Z"
            fill="#3B2A23"
          />
          <path d="M26 44 C 28 55, 34 68, 36 74 C 33 66, 30 54, 26 44 Z" fill="#2B1E19" />
          <path d="M74 44 C 72 55, 66 68, 64 74 C 67 66, 70 54, 74 44 Z" fill="#2B1E19" />

          {/* Eyes */}
          <ellipse cx="43" cy="45" rx="2.8" ry="2" fill="#271810" />
          <circle cx="44" cy="44.2" r="0.8" fill="#FFFFFF" />
          <ellipse cx="57" cy="45" rx="2.8" ry="2" fill="#271810" />
          <circle cx="58" cy="44.2" r="0.8" fill="#FFFFFF" />

          {/* Eyebrows */}
          <path d="M38 40 C 41 38, 45 39, 47 41" stroke="#3B2A23" strokeWidth="1.5" strokeLinecap="round" fill="none" />
          <path d="M62 40 C 59 38, 55 39, 53 41" stroke="#3B2A23" strokeWidth="1.5" strokeLinecap="round" fill="none" />

          {/* Nose */}
          <path d="M48 48 C 49 51, 51 51, 52 48" stroke="#D18F6A" strokeWidth="1.2" strokeLinecap="round" fill="none" />

          {/* Warm Professional Smile */}
          <path d="M43 54 C 46 60, 54 60, 57 54 Z" fill="#B91C1C" />
          <path d="M44.5 54.5 C 47 57.5, 53 57.5, 55.5 54.5 Z" fill="#FFFFFF" />
        </g>
      </svg>

      {/* Online indicator green dot */}
      {showOnlineDot && (
        <span className="absolute bottom-0 end-0 w-3.5 h-3.5 bg-[#10B981] border-2 border-white rounded-full shadow-sm" />
      )}
    </div>
  );
}

export function ImageWithFallback({
  src,
  alt,
  className = '',
}: {
  src?: string;
  alt: string;
  className?: string;
}) {
  const [errored, setErrored] = React.useState(false);

  if (!src || errored) {
    const isSmallAvatar = /\bw-(10|11|12|14|16)\b/.test(className);
    const initials = alt
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((w) => w[0]?.toUpperCase() || '')
      .join('');
    return (
      <div
        className={`flex flex-col items-center justify-center bg-[#173D6A]/10 border border-slate-200 text-[#173D6A] shrink-0 ${className}`}
        role="img"
        aria-label={alt}
      >
        {isSmallAvatar ? (
          <span className="text-sm font-bold tracking-tight">{initials || 'NX'}</span>
        ) : (
          <>
            <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" aria-hidden="true">
              <path d="M4 19.5v-15A2.5 2.5 0 0 1 6.5 2H20v20H6.5a2.5 2.5 0 0 1 0-5H20" />
            </svg>
            <span className="mt-1.5 text-xs font-medium text-slate-600 px-3 text-center">{alt}</span>
          </>
        )}
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setErrored(true)}
      className={className}
    />
  );
}
