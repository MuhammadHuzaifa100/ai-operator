import { dayLabel } from '@/lib/format';

/** Small line chart of cost per day (last 14 days). Pure SVG, no chart library. */
export function CostChart({ data }: { data: { day: string; cost: number }[] }) {
  const W = 560;
  const H = 150;
  const L = 8;
  const R = 8;
  const T = 14;
  const B = 24;
  const max = Math.max(...data.map((d) => d.cost), 0);

  if (data.length === 0 || max <= 0) {
    return (
      <div className="empty">
        <b>No cost yet</b>
        Run a job and its cost per day shows up here.
      </div>
    );
  }

  const x = (i: number) => L + (i * (W - L - R)) / Math.max(1, data.length - 1);
  const y = (v: number) => T + (1 - v / max) * (H - T - B);
  const points = data.map((d, i) => `${x(i).toFixed(1)},${y(d.cost).toFixed(1)}`).join(' ');
  const area = `${L},${y(0).toFixed(1)} ${points} ${x(data.length - 1).toFixed(1)},${y(0).toFixed(1)}`;
  const labelIdx = [0, Math.floor((data.length - 1) / 2), data.length - 1];

  return (
    <svg className="chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Cost per day, last 14 days">
      {[0, 0.5, 1].map((f) => (
        <line
          key={f}
          x1={L}
          x2={W - R}
          y1={T + f * (H - T - B)}
          y2={T + f * (H - T - B)}
          stroke="#1d1d26"
          strokeWidth="1"
          strokeDasharray={f === 1 ? undefined : '3 4'}
        />
      ))}
      <polygon points={area} fill="rgba(92,225,230,0.07)" />
      <polyline points={points} fill="none" stroke="#5CE1E6" strokeWidth="1.8" strokeLinejoin="round" strokeLinecap="round" />
      {data.map((d, i) => (
        <circle key={d.day} cx={x(i)} cy={y(d.cost)} r={i === data.length - 1 ? 3.2 : 1.8} fill={i === data.length - 1 ? '#C6F24E' : '#5CE1E6'} />
      ))}
      {labelIdx.map((i) => (
        <text
          key={i}
          x={x(i)}
          y={H - 7}
          fill="#8A8A99"
          fontSize="9"
          fontFamily="ui-monospace, Menlo, monospace"
          textAnchor={i === 0 ? 'start' : i === data.length - 1 ? 'end' : 'middle'}
        >
          {dayLabel(data[i].day + 'T00:00:00Z')}
        </text>
      ))}
      <text x={L} y={T - 3} fill="#8A8A99" fontSize="9" fontFamily="ui-monospace, Menlo, monospace">
        max ${max.toFixed(4)}
      </text>
    </svg>
  );
}
