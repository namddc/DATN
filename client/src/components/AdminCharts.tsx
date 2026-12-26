import React from 'react';

export function AreaSparkline({
  id,
  points,
  stroke = '#0D9488'
}: {
  id: string;
  points: number[];
  stroke?: string;
}) {
  const safePts = points.length >= 2 ? points : [40, 60];
  const w = 104;
  const h = 34;
  const coords = safePts.map((v, i) => [
    Math.round((i * w) / (safePts.length - 1)),
    Math.round(h - 4 - (Math.min(100, Math.max(0, v)) / 100) * (h - 10))
  ]);
  const linePath = coords.map((p, i) => `${i === 0 ? 'M' : 'L'}${p[0]},${p[1]}`).join(' ');
  const areaPath = `${linePath} L${w},${h} L0,${h} Z`;

  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="w-24 h-8 overflow-visible shrink-0">
      <defs>
        <linearGradient id={`asg-${id}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={stroke} stopOpacity="0.26" />
          <stop offset="100%" stopColor={stroke} stopOpacity="0.0" />
        </linearGradient>
      </defs>
      <path d={areaPath} fill={`url(#asg-${id})`} />
      <path
        d={linePath}
        fill="none"
        stroke={stroke}
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

const TIMEFRAME_DATA: Record<
  '1d' | '7d' | '30d',
  { labels: string[]; learners: number[]; ai: number[] }
> = {
  '1d': {
    labels: ['06h', '09h', '12h', '15h', '18h', '21h', '24h'],
    learners: [18, 42, 55, 48, 72, 88, 60],
    ai: [25, 58, 74, 66, 90, 96, 70]
  },
  '7d': {
    labels: ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'],
    learners: [34, 48, 44, 62, 56, 78, 70],
    ai: [50, 72, 65, 86, 78, 96, 88]
  },
  '30d': {
    labels: ['Tuần 1', 'Tuần 2', 'Tuần 3', 'Tuần 4', 'Tuần 5', 'Tuần 6', 'Nay'],
    learners: [25, 38, 49, 55, 68, 82, 90],
    ai: [32, 54, 64, 76, 85, 92, 98]
  }
};

function buildSmoothCurve(
  arr: number[],
  padX: number,
  padY: number,
  chartW: number,
  chartH: number
) {
  const pts = arr.map((v, i) => [
    padX + (i * chartW) / (arr.length - 1),
    padY + chartH - (v / 100) * chartH
  ]);
  let path = `M${pts[0][0].toFixed(1)},${pts[0][1].toFixed(1)}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const mx = ((pts[i][0] + pts[i + 1][0]) / 2).toFixed(1);
    path += ` C${mx},${pts[i][1].toFixed(1)} ${mx},${pts[i + 1][1].toFixed(1)} ${pts[i + 1][0].toFixed(1)},${pts[i + 1][1].toFixed(1)}`;
  }
  const area = `${path} L${pts[pts.length - 1][0].toFixed(1)},${padY + chartH} L${pts[0][0].toFixed(1)},${padY + chartH} Z`;
  return { path, area, pts };
}

export function DualAreaChart({ timeframe }: { timeframe: '1d' | '7d' | '30d' }) {
  const d = TIMEFRAME_DATA[timeframe] || TIMEFRAME_DATA['7d'];
  const W = 620;
  const H = 195;
  const padX = 34;
  const padY = 16;
  const chartW = W - padX * 2;
  const chartH = H - padY * 2;

  const sAi = buildSmoothCurve(d.ai, padX, padY, chartW, chartH);
  const sLearn = buildSmoothCurve(d.learners, padX, padY, chartW, chartH);

  return (
    <svg viewBox={`0 0 ${W} ${H + 22}`} className="w-full h-56 overflow-visible">
      <defs>
        <linearGradient id="g-ai-v3" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#4F46E5" stopOpacity="0.22" />
          <stop offset="100%" stopColor="#4F46E5" stopOpacity="0.0" />
        </linearGradient>
        <linearGradient id="g-cel-v3" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#0D9488" stopOpacity="0.22" />
          <stop offset="100%" stopColor="#0D9488" stopOpacity="0.0" />
        </linearGradient>
      </defs>

      {[0, 25, 50, 75, 100].map((tick) => {
        const y = padY + chartH - (tick / 100) * chartH;
        return (
          <g key={tick}>
            <line
              x1={padX}
              y1={y}
              x2={W - padX}
              y2={y}
              stroke="rgba(20,22,31,0.08)"
              strokeDasharray="4 4"
            />
            <text x={padX - 8} y={y + 3} textAnchor="end" fontSize="9.5" fill="#64748B">
              {tick}
            </text>
          </g>
        );
      })}

      <path d={sAi.area} fill="url(#g-ai-v3)" />
      <path d={sLearn.area} fill="url(#g-cel-v3)" />
      <path d={sAi.path} fill="none" stroke="#4F46E5" strokeWidth="2.5" strokeLinecap="round" />
      <path d={sLearn.path} fill="none" stroke="#0D9488" strokeWidth="2.5" strokeLinecap="round" />

      {sAi.pts.map((p, i) => (
        <circle
          key={`ai-${i}`}
          cx={p[0].toFixed(1)}
          cy={p[1].toFixed(1)}
          r="3.4"
          fill="#4F46E5"
          stroke="#fff"
          strokeWidth="1.5"
        />
      ))}
      {sLearn.pts.map((p, i) => (
        <circle
          key={`lr-${i}`}
          cx={p[0].toFixed(1)}
          cy={p[1].toFixed(1)}
          r="3.4"
          fill="#0D9488"
          stroke="#fff"
          strokeWidth="1.5"
        />
      ))}

      {d.labels.map((lb, i) => (
        <text
          key={lb}
          x={(padX + (i * chartW) / (d.labels.length - 1)).toFixed(1)}
          y={H + 10}
          textAnchor="middle"
          fontSize="10"
          fontWeight="700"
          fill="#64748B"
        >
          {lb}
        </text>
      ))}
    </svg>
  );
}

export function LevelDonutChart({
  totalCount,
  segments
}: {
  totalCount: number;
  segments: Array<{ label: string; pct: number; color: string }>;
}) {
  const r = 38;
  const c = 2 * Math.PI * r;
  let offsetAcc = 0;

  return (
    <div className="relative inline-flex items-center justify-center shrink-0">
      <svg className="w-36 h-36 -rotate-90" viewBox="0 0 100 100">
        {segments.map((seg) => {
          const strokeLen = (Math.max(0, seg.pct) / 100) * c;
          const dashOffset = -offsetAcc;
          offsetAcc += strokeLen;
          return (
            <circle
              key={seg.label}
              cx="50"
              cy="50"
              r={r}
              stroke={seg.color}
              strokeWidth="10"
              fill="none"
              strokeDasharray={`${strokeLen} ${c}`}
              strokeDashoffset={dashOffset}
            />
          );
        })}
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className="text-xl font-extrabold font-mono text-ink tabular-nums">{totalCount}</span>
        <span className="text-[10px] font-bold text-muted">Tài khoản</span>
      </div>
    </div>
  );
}
