import { useId, useState } from 'preact/hooks';

export interface ChartPoint {
  readonly label: string;
  readonly value: number;
  readonly text: string;
}

const WIDTH = 640;
const HEIGHT = 180;
const PADDING = { top: 12, right: 8, bottom: 8, left: 8 };

/** 单条折线。拖动、悬停或用方向键可查看每一点的数值。 */
export function LineChart({ title, points }: { title: string; points: readonly ChartPoint[] }) {
  const [selected, setSelected] = useState<number | null>(null);
  const gradient = useId();
  const last = points.length - 1;
  const index = Math.min(selected ?? last, last);
  const active = points[index];
  if (!active) return null;

  const top = Math.max(...points.map((point) => point.value));
  const x = (position: number) =>
    last === 0 ? WIDTH / 2 : PADDING.left + (position / last) * (WIDTH - PADDING.left - PADDING.right);
  // 纵轴从 0 开始，避免夸大微小变化。
  const y = (value: number) =>
    HEIGHT - PADDING.bottom - (top > 0 ? value / top : 0) * (HEIGHT - PADDING.top - PADDING.bottom);
  const line = points.map((point, position) => `${x(position).toFixed(1)},${y(point.value).toFixed(1)}`);
  const base = HEIGHT - PADDING.bottom;

  const select = (event: PointerEvent) => {
    const box = (event.currentTarget as SVGElement).getBoundingClientRect();
    const position = ((event.clientX - box.left) / box.width) * WIDTH;
    const ratio = (position - PADDING.left) / (WIDTH - PADDING.left - PADDING.right);
    setSelected(Math.min(Math.max(Math.round(ratio * last), 0), last));
  };

  return (
    <figure class="chart">
      <figcaption>
        <span class="muted">{title}</span>
        <strong>{active.text}</strong>
        <span class="muted small">{active.label}</span>
      </figcaption>
      <svg
        viewBox={`0 0 ${WIDTH} ${HEIGHT}`} role="slider" tabIndex={0} aria-label={title}
        aria-valuemin={0} aria-valuemax={last} aria-valuenow={index} aria-valuetext={`${active.label} ${active.text}`}
        onPointerMove={select} onPointerDown={select} onPointerLeave={() => setSelected(null)}
        onKeyDown={(event) => {
          const step = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
          if (!step) return;
          event.preventDefault();
          setSelected(Math.min(Math.max(index + step, 0), last));
        }}
        onBlur={() => setSelected(null)}
      >
        <defs>
          <linearGradient id={gradient} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" class="chart-fill-start" />
            <stop offset="1" class="chart-fill-end" />
          </linearGradient>
        </defs>
        <line class="chart-grid" x1={0} x2={WIDTH} y1={base} y2={base} />
        <line class="chart-grid" x1={0} x2={WIDTH} y1={PADDING.top} y2={PADDING.top} />
        {last > 0 && (
          <>
            <polygon points={[`${x(0)},${base}`, ...line, `${x(last)},${base}`].join(' ')} fill={`url(#${gradient})`} />
            <polyline class="chart-line" points={line.join(' ')} />
          </>
        )}
        {selected !== null && <line class="chart-cursor" x1={x(index)} x2={x(index)} y1={PADDING.top} y2={base} />}
        <circle class="chart-dot" cx={x(index)} cy={y(active.value)} r={7} />
      </svg>
      <div class="chart-axis muted small" aria-hidden="true">
        <span>{points[0]?.label}</span>
        {last > 0 && <span>{points[last]?.label}</span>}
      </div>
    </figure>
  );
}
