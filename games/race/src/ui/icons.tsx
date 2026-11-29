// Small inline SVG icons used by the HUD and menus.

type P = { size?: number };

export function CoinIcon({ size = 24 }: P) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="12" cy="12" r="10.5" fill="#f0a500" stroke="#9c5d00" strokeWidth="1.5" />
      <circle cx="12" cy="12" r="7.3" fill="#ffd23f" stroke="#c27a00" strokeWidth="1" />
      <path d="M12 7.2l1.4 2.9 3.2.4-2.3 2.2.6 3.1L12 14.3l-2.9 1.5.6-3.1-2.3-2.2 3.2-.4z" fill="#fff3b0" />
    </svg>
  );
}

export function FuelIcon({ size = 22 }: P) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      <path d="M5 6.5h7.5l3.5 3.5v10a1.5 1.5 0 0 1-1.5 1.5h-9A1.5 1.5 0 0 1 4 20V8a1.5 1.5 0 0 1 1-1.5z" fill="currentColor" />
      <rect x="5.5" y="2.5" width="6" height="3" rx="1.2" fill="currentColor" />
      <path d="M17 4l3 3v8.5a1.5 1.5 0 0 1-3 0V12" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
      <path d="M7.5 11l5 6M12.5 11l-5 6" stroke="rgba(0,0,0,0.35)" strokeWidth="1.4" strokeLinecap="round" />
    </svg>
  );
}

export function WrenchIcon({ size = 22 }: P) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      <path
        d="M20.5 6.2l-3 3-2.6-.6-.6-2.6 3-3a5.5 5.5 0 0 0-7.1 6.9L3.6 16.5a2.1 2.1 0 0 0 3 3l6.6-6.6a5.5 5.5 0 0 0 7.3-6.7z"
        fill="currentColor"
      />
    </svg>
  );
}

export function FlagIcon({ size = 16 }: P) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      <path d="M5 21V3.5" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
      <path d="M6 4h11l-2.5 4L17 12H6z" fill="currentColor" />
    </svg>
  );
}

export function PauseIcon({ size = 22 }: P) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      <rect x="6" y="4.5" width="4" height="15" rx="1.4" fill="currentColor" />
      <rect x="14" y="4.5" width="4" height="15" rx="1.4" fill="currentColor" />
    </svg>
  );
}

export function PlayIcon({ size = 22 }: P) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      <path d="M7 4.8v14.4a1 1 0 0 0 1.5.9l11.3-7.2a1 1 0 0 0 0-1.8L8.5 3.9A1 1 0 0 0 7 4.8z" fill="currentColor" />
    </svg>
  );
}

export function RestartIcon({ size = 22 }: P) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      <path d="M4.5 12a7.5 7.5 0 1 0 2.2-5.3" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" />
      <path d="M4 3.5v5h5" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function HomeIcon({ size = 22 }: P) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      <path d="M3.5 11L12 4l8.5 7" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M6 10v9.5h4.5V14h3v5.5H18V10" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinejoin="round" />
    </svg>
  );
}

export function SoundIcon({ muted, size = 22 }: P & { muted: boolean }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      <path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z" fill="currentColor" />
      {muted ? (
        <path d="M16 9.5l5 5M21 9.5l-5 5" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
      ) : (
        <>
          <path d="M15.5 9a4 4 0 0 1 0 6" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
          <path d="M18 6.5a7.5 7.5 0 0 1 0 11" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
        </>
      )}
    </svg>
  );
}

export function ChevronIcon({ dir, size = 22 }: P & { dir: 'left' | 'right' }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      <path
        d={dir === 'left' ? 'M15 5l-7 7 7 7' : 'M9 5l7 7-7 7'}
        fill="none"
        stroke="currentColor"
        strokeWidth="2.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function LockIcon({ size = 18 }: P) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      <path d="M7.5 10.5V8a4.5 4.5 0 0 1 9 0v2.5" fill="none" stroke="currentColor" strokeWidth="2.4" />
      <rect x="5" y="10" width="14" height="11" rx="2.5" fill="currentColor" />
    </svg>
  );
}

export function CheckIcon({ size = 18 }: P) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      <path d="M5 12.5l4.5 4.5L19 7.5" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function GarageIcon({ size = 22 }: P) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      <path d="M2.5 10L12 4l9.5 6v10.5h-3.5v-8H6v8H2.5z" fill="currentColor" />
      <path d="M7.5 14h9M7.5 17h9" stroke="currentColor" strokeWidth="1.8" />
    </svg>
  );
}

export function EngineIcon({ size = 22 }: P) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      <path d="M8 4.5h6M11 4.5v3" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
      <path d="M5 9h3l1.5-1.5h5L16 9h2v2.5h2V9.5h1.5v7H20v-2h-2V18h-3l-1.5 1.5h-4L8 18H5z" fill="currentColor" />
      <path d="M2.5 11v5" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
    </svg>
  );
}

export function TireIcon({ size = 22 }: P) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="12" cy="12" r="9.5" fill="currentColor" />
      <circle cx="12" cy="12" r="4.6" fill="rgba(0,0,0,0.35)" />
      <circle cx="12" cy="12" r="2" fill="currentColor" />
      {[0, 45, 90, 135, 180, 225, 270, 315].map((a) => (
        <rect key={a} x="11" y="2" width="2" height="2.6" rx="0.6" fill="rgba(0,0,0,0.3)" transform={`rotate(${a} 12 12)`} />
      ))}
    </svg>
  );
}

export function SpringIcon({ size = 22 }: P) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      <rect x="5" y="2.5" width="14" height="2.6" rx="1.2" fill="currentColor" />
      <rect x="5" y="18.9" width="14" height="2.6" rx="1.2" fill="currentColor" />
      <path d="M8 6.5l8 2-8 2.5 8 2.5-8 2.5 8 2" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinejoin="round" strokeLinecap="round" />
    </svg>
  );
}

export function ShieldIcon({ size = 22 }: P) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      <path d="M12 2.5l8 3v6c0 5.2-3.4 8.7-8 10-4.6-1.3-8-4.8-8-10v-6z" fill="currentColor" />
      <path d="M8.5 12l2.5 2.5 4.5-5" fill="none" stroke="rgba(0,0,0,0.35)" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function CarIcon({ size = 18 }: P) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      <path d="M3 15.5v-3l2-1 2.5-4h8l3 4 2.5 1v3z" fill="currentColor" />
      <circle cx="7.5" cy="16" r="2.4" fill="currentColor" stroke="#fff" strokeWidth="1.2" />
      <circle cx="16.5" cy="16" r="2.4" fill="currentColor" stroke="#fff" strokeWidth="1.2" />
    </svg>
  );
}

export function MapIcon({ size = 22 }: P) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      <path d="M3 6.5l5.5-2.5 7 2.5 5.5-2.5v13.5L15.5 20l-7-2.5L3 20z" fill="currentColor" opacity="0.9" />
      <path d="M8.5 4v13.5M15.5 6.5V20" stroke="rgba(0,0,0,0.3)" strokeWidth="1.6" />
    </svg>
  );
}

export function UserIcon({ size = 20 }: P) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="12" cy="8" r="4.2" fill="currentColor" />
      <path d="M3.8 20.5a8.2 8.2 0 0 1 16.4 0z" fill="currentColor" />
    </svg>
  );
}

export function TrophyIcon({ size = 22 }: P) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      <path d="M7 3.5h10v5.5a5 5 0 0 1-10 0z" fill="currentColor" />
      <path d="M7 5.5H4.2a3.3 3.3 0 0 0 3.6 4.4M17 5.5h2.8a3.3 3.3 0 0 1-3.6 4.4" fill="none" stroke="currentColor" strokeWidth="1.8" />
      <path d="M10.6 13.6h2.8l.6 3.4h-4z" fill="currentColor" />
      <rect x="7.5" y="17" width="9" height="3.5" rx="1" fill="currentColor" />
    </svg>
  );
}

export function CloudIcon({ size = 16 }: P) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      <path d="M7 19.5a4.5 4.5 0 0 1-.6-9 6 6 0 0 1 11.6 1.3 3.9 3.9 0 0 1-.5 7.7z" fill="currentColor" />
    </svg>
  );
}

export function StarIcon({ size = 18, filled = true }: P & { filled?: boolean }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" className={filled ? 'star on' : 'star'}>
      <path
        d="M12 2.8l2.8 5.8 6.3.9-4.6 4.4 1.1 6.3L12 17.2l-5.6 3 1.1-6.3L2.9 9.5l6.3-.9z"
        fill="currentColor"
        stroke="rgba(0,0,0,0.15)"
        strokeWidth="1"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function PedalArt({ kind }: { kind: 'gas' | 'brake' }) {
  const ridges = kind === 'gas' ? [10, 18, 26, 34, 42, 50] : [14, 24, 34, 44];
  return (
    <svg viewBox="0 0 64 80" className="pedal-art" aria-hidden="true">
      <rect x="4" y="4" width="56" height="72" rx="14" fill="currentColor" opacity="0.92" />
      {ridges.map((y) => (
        <rect key={y} x="14" y={y + 8} width="36" height="4" rx="2" fill="rgba(0,0,0,0.28)" />
      ))}
    </svg>
  );
}
