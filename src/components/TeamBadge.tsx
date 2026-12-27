interface TeamBadgeProps {
  shortName: string;
  primaryColor: string;
  secondaryColor?: string;
  size?: 'sm' | 'md' | 'lg';
}

const SIZE_MAP = {
  sm: 'w-8 h-8 text-xs',
  md: 'w-11 h-11 text-sm',
  lg: 'w-14 h-14 text-lg',
} as const;

export function TeamBadge({
  shortName,
  primaryColor,
  secondaryColor = '#0F172A',
  size = 'md',
}: TeamBadgeProps) {
  return (
    <div
      className={`${SIZE_MAP[size]} shrink-0 rounded-xl flex items-center justify-center font-display font-bold tracking-wider border border-white/15 select-none`}
      style={{
        background: `linear-gradient(135deg, ${primaryColor}28 0%, ${secondaryColor} 100%)`,
        color: '#F8FAFC',
        boxShadow: `inset 0 1px 0 ${primaryColor}55`,
      }}
      aria-hidden="true"
    >
      {shortName.slice(0, 3)}
    </div>
  );
}
