import { money } from "../format";

export function Donut({
  data,
  size = 168,
  thickness = 18,
  center,
}: {
  data: { value: number; color: string; key: string }[];
  size?: number;
  thickness?: number;
  center?: React.ReactNode;
}) {
  const total = data.reduce((s, d) => s + d.value, 0);
  const r = (size - thickness) / 2;
  const C = 2 * Math.PI * r;
  const gap = data.length > 1 ? 3 : 0;
  let offset = 0;
  return (
    <div className="donut" style={{ width: size, height: size }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--track)" strokeWidth={thickness} />
        {total > 0 &&
          data.map((d) => {
            const len = (d.value / total) * C;
            const seg = (
              <circle
                key={d.key}
                cx={size / 2}
                cy={size / 2}
                r={r}
                fill="none"
                stroke={d.color}
                strokeWidth={thickness}
                strokeDasharray={`${Math.max(0, len - gap)} ${C}`}
                strokeDashoffset={-offset}
                strokeLinecap="butt"
                transform={`rotate(-90 ${size / 2} ${size / 2})`}
              >
                <title>{d.key}</title>
              </circle>
            );
            offset += len;
            return seg;
          })}
      </svg>
      {center && <div className="donut-center">{center}</div>}
    </div>
  );
}

export function Bars({
  data,
  currency,
  height = 150,
}: {
  data: { label: string; value: number; highlight?: boolean; compare?: number }[];
  currency: string;
  height?: number;
}) {
  const max = Math.max(1, ...data.map((d) => Math.max(d.value, d.compare ?? 0)));
  return (
    <div className="bars" style={{ height }}>
      {data.map((d, i) => (
        <div key={i} className="bar-col" title={`${d.label} : ${money(d.value, currency)}`}>
          <div className="bar-value">{d.highlight ? money(d.value, currency, { compact: true }) : ""}</div>
          <div className="bar-track">
            <div className={d.highlight ? "bar on" : "bar"} style={{ height: `${(d.value / max) * 100}%` }} />
          </div>
          <div className="bar-label">{d.label}</div>
        </div>
      ))}
    </div>
  );
}

export function Progress({ value, max, color }: { value: number; max: number; color?: string }) {
  const pct = max > 0 ? Math.min(100, (value / max) * 100) : 0;
  const over = value > max;
  return (
    <div className="progress">
      <div
        className={over ? "progress-fill over" : "progress-fill"}
        style={{ width: `${pct}%`, background: over ? undefined : color }}
      />
    </div>
  );
}
