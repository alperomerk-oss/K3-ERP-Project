// Small chart kit (dataviz skill rules): thin marks, rounded data-ends, 2px surface gaps, direct value labels,
// recessive axes, hover tooltip on every mark, legend for ≥2 series, table fallback via "Tablo" toggle.
import { useState, type ReactNode } from 'react';

export const SERIES = ['#257de0', '#f47230', '#00b894']; // validated categorical slots 1–3 (light)
export const STATUS = { good: '#0aac23', warning: '#fbb315', serious: '#f18a59', critical: '#dc3c3d' };

type Tip = { x: number; y: number; html: ReactNode } | null;
function useTip() {
  const [tip, setTip] = useState<Tip>(null);
  const bind = (html: ReactNode) => ({
    onMouseMove: (e: React.MouseEvent) => setTip({ x: e.clientX, y: e.clientY, html }),
    onMouseLeave: () => setTip(null),
    onClick: (e: React.MouseEvent) => setTip({ x: e.clientX, y: e.clientY, html }),
  });
  const el = tip && <div className="viz-tip" style={{ left: tip.x + 12, top: tip.y + 12 }}>{tip.html}</div>;
  return { bind, el };
}

export function ChartCard({ title, sub, children, table }: { title: string; sub?: string; children: ReactNode; table?: { head: string[]; rows: (string | number)[][] } }) {
  const [asTable, setAsTable] = useState(false);
  return (
    <section className="chart-card">
      <header><div><h3>{title}</h3>{sub && <p>{sub}</p>}</div>
        {table && <button className="link small" onClick={() => setAsTable(v => !v)}>{asTable ? 'Grafik' : 'Tablo'}</button>}</header>
      {asTable && table ? (
        <div className="table-wrap"><table><thead><tr>{table.head.map(h => <th key={h}>{h}</th>)}</tr></thead>
          <tbody>{table.rows.map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j}>{c}</td>)}</tr>)}</tbody></table></div>
      ) : children}
    </section>
  );
}

export function StatTile({ label, value, unit, sub, target, onClick }: { label: string; value: string; unit?: string; sub?: string; target?: string; onClick?: () => void }) {
  const Tag = onClick ? 'button' : 'div';
  return (
    <Tag className={`stat ${onClick ? 'clickable' : ''}`} onClick={onClick}>
      <span className="stat-label">{label}</span>
      <span className="stat-value">{value}{unit && <small>{unit}</small>}</span>
      {(sub || target) && <span className="stat-sub">{sub}{sub && target ? ' · ' : ''}{target && <b>Hedef {target}</b>}</span>}
    </Tag>
  );
}

/** Horizontal bars, one series (or status-coloured rows with an icon+label). */
export function BarList({ rows, max, fmt = v => String(v) }: { rows: { label: string; value: number; color?: string; note?: string }[]; max?: number; fmt?: (v: number) => string }) {
  const { bind, el } = useTip();
  const m = max ?? Math.max(1, ...rows.map(r => r.value));
  if (!rows.length) return <p className="muted small">Henüz veri yok.</p>;
  return (
    <div className="barlist">
      {rows.map(r => (
        <div key={r.label} className="barlist-row" {...bind(<><b>{r.label}</b><br />{fmt(r.value)}{r.note ? ` · ${r.note}` : ''}</>)}>
          <span className="barlist-label">{r.label}</span>
          <span className="barlist-track"><span className="barlist-bar" style={{ width: `${(100 * r.value) / m}%`, background: r.color ?? SERIES[0] }} /></span>
          <span className="barlist-val">{fmt(r.value)}</span>
        </div>
      ))}
      {el}
    </div>
  );
}

/** Vertical stacked columns over months. */
export function StackedColumns({ cats, series }: { cats: string[]; series: { name: string; color: string; values: number[] }[] }) {
  const { bind, el } = useTip();
  const W = 520, H = 200, L = 28, B = 22, T = 10;
  const totals = cats.map((_, i) => series.reduce((a, s) => a + s.values[i], 0));
  const maxV = Math.max(1, ...totals);
  const step = maxV <= 5 ? 1 : Math.ceil(maxV / 4);
  const top = Math.ceil(maxV / step) * step;
  const y = (v: number) => T + (H - T - B) * (1 - v / top);
  const bw = Math.min(36, ((W - L) / cats.length) * 0.55);
  const cx = (i: number) => L + ((W - L) / cats.length) * (i + 0.5);
  const ticks = Array.from({ length: top / step + 1 }, (_, i) => i * step);
  return (
    <div className="viz">
      <div className="legend">{series.map(s => <span key={s.name}><i style={{ background: s.color }} />{s.name}</span>)}</div>
      <svg viewBox={`0 0 ${W} ${H}`} className="viz-svg" role="img" aria-label="Aylara göre yığılmış sütun grafik">
        {ticks.map(t => <g key={t}><line x1={L} x2={W} y1={y(t)} y2={y(t)} className={t === 0 ? 'axis' : 'grid'} /><text x={L - 6} y={y(t) + 4} className="tick" textAnchor="end">{t}</text></g>)}
        {cats.map((c, i) => {
          let acc = 0;
          const segs = series.map((s, si) => { const v = s.values[i]; const y0 = y(acc), y1 = y(acc + v); acc += v; return { s, si, v, y0, y1 }; }).filter(g => g.v > 0);
          return (
            <g key={c} {...bind(<><b>{c}</b>{series.map(s => <div key={s.name}>{s.name}: {s.values[i]}</div>)}</>)}>
              <rect x={cx(i) - bw / 2 - 6} y={T} width={bw + 12} height={H - T - B} fill="transparent" />
              {segs.map((g, k) => {
                const last = k === segs.length - 1;
                const h = Math.max(0, g.y0 - g.y1 - (k > 0 ? 2 : 0));
                const yTop = g.y1;
                return last
                  ? <path key={g.si} fill={g.s.color} d={`M${cx(i) - bw / 2},${yTop + h} V${yTop + 4} q0,-4 4,-4 H${cx(i) + bw / 2 - 4} q4,0 4,4 V${yTop + h} Z`} />
                  : <rect key={g.si} x={cx(i) - bw / 2} y={yTop} width={bw} height={h} fill={g.s.color} />;
              })}
              {totals[i] > 0 && <text x={cx(i)} y={y(totals[i]) - 5} textAnchor="middle" className="val">{totals[i]}</text>}
              <text x={cx(i)} y={H - 6} textAnchor="middle" className="tick">{c}</text>
            </g>
          );
        })}
      </svg>
      {el}
    </div>
  );
}
