export function ShanShuiSvg({ dark = false }: { dark?: boolean }) {
  const c1 = dark ? 'rgba(255,255,255,0.05)' : 'rgba(13,148,136,0.07)';
  const c2 = dark ? 'rgba(255,255,255,0.03)' : 'rgba(200,138,46,0.06)';
  return (
    <svg viewBox="0 0 1200 220" preserveAspectRatio="none" className="w-full h-full pointer-events-none select-none">
      <path d="M0,170 Q180,95 360,150 T740,120 T1200,155 L1200,220 L0,220 Z" fill={c2} />
      <path d="M0,190 Q240,130 480,175 T920,140 T1200,180 L1200,220 L0,220 Z" fill={c1} />
    </svg>
  );
}

export function ProgressRingSvg({
  pct,
  valueLabel,
  subLabel,
  color = '#0D9488',
  track = 'rgba(255,255,255,0.15)',
  textColor = '#FFFFFF'
}: {
  pct: number;
  valueLabel: string;
  subLabel?: string;
  color?: string;
  track?: string;
  textColor?: string;
}) {
  const r = 40;
  const c = 2 * Math.PI * r;
  const off = c - (Math.min(100, Math.max(0, pct)) / 100) * c;
  return (
    <div className="relative inline-flex items-center justify-center">
      <svg className="w-24 h-24 -rotate-90" viewBox="0 0 100 100">
        <circle cx="50" cy="50" r={r} stroke={track} strokeWidth="7" fill="none" />
        <circle
          cx="50"
          cy="50"
          r={r}
          stroke={color}
          strokeWidth="7"
          fill="none"
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={off}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
        <span className="font-mono font-extrabold text-base leading-none" style={{ color: textColor }}>
          {valueLabel}
        </span>
        {subLabel && (
          <span className="text-[9px] font-semibold mt-0.5 opacity-75" style={{ color: textColor }}>
            {subLabel}
          </span>
        )}
      </div>
    </div>
  );
}

export function SkillRadarSvg({ stats }: { stats: Array<{ label: string; pct: number }> }) {
  const safeStats = stats.length
    ? stats
    : [
        { label: 'Từ vựng', pct: 0 },
        { label: 'Ngữ pháp', pct: 0 },
        { label: 'Nghe hiểu', pct: 0 },
        { label: 'Đọc hiểu', pct: 0 },
        { label: 'Viết', pct: 0 }
      ];
  const cx = 135;
  const cy = 115;
  const maxR = 76;
  const angles = safeStats.map((_, i) => -Math.PI / 2 + (i * 2 * Math.PI) / safeStats.length);

  const dataPts = safeStats
    .map((s, i) => {
      const val = s.pct / 100;
      return `${(cx + maxR * val * Math.cos(angles[i])).toFixed(1)},${(cy + maxR * val * Math.sin(angles[i])).toFixed(1)}`;
    })
    .join(' ');

  return (
    <svg viewBox="0 0 270 232" className="w-full max-w-[280px] mx-auto">
      {[0.25, 0.5, 0.75, 1].map((ratio) => {
        const pts = angles.map((a) => `${(cx + maxR * ratio * Math.cos(a)).toFixed(1)},${(cy + maxR * ratio * Math.sin(a)).toFixed(1)}`).join(' ');
        return <polygon key={ratio} points={pts} fill="none" stroke="rgba(20,22,31,0.09)" strokeWidth="1" />;
      })}
      {angles.map((a, idx) => (
        <line
          key={idx}
          x1={cx}
          y1={cy}
          x2={(cx + maxR * Math.cos(a)).toFixed(1)}
          y2={(cy + maxR * Math.sin(a)).toFixed(1)}
          stroke="rgba(20,22,31,0.09)"
          strokeWidth="1"
        />
      ))}
      <polygon points={dataPts} fill="rgba(209, 52, 47, 0.14)" stroke="#D1342F" strokeWidth="2" />
      {safeStats.map((s, i) => {
        const val = s.pct / 100;
        const x = cx + maxR * val * Math.cos(angles[i]);
        const y = cy + maxR * val * Math.sin(angles[i]);
        return <circle key={s.label} cx={x.toFixed(1)} cy={y.toFixed(1)} r="4" fill="#D1342F" stroke="#FFFFFF" strokeWidth="1.5" />;
      })}
      {safeStats.map((s, i) => {
        const lx = cx + (maxR + 24) * Math.cos(angles[i]);
        const ly = cy + (maxR + 18) * Math.sin(angles[i]);
        return (
          <text key={s.label} x={lx.toFixed(1)} y={ly.toFixed(1)} textAnchor="middle" dominantBaseline="middle" fill="#475569" fontSize="10" fontWeight="700">
            {s.label} {s.pct}%
          </text>
        );
      })}
    </svg>
  );
}
