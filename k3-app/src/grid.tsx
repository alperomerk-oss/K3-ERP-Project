// Shared list-page building blocks: summary cards, follow-up list, status split and a data grid
// (global search, per-column filters, sort, paging, CSV export; rows become cards on narrow screens).
import { useMemo, useState, type ReactNode } from 'react';
import { Badge } from './ui';

export type Tone = 'grey' | 'green' | 'red' | 'amber' | 'blue';
const lc = (s: unknown) => String(s ?? '').toLocaleLowerCase('tr');

/* ---------- summary cards (coloured left edge) ---------- */
export type Summary = { label: string; value: string; sub?: string; tone?: Tone | 'purple'; onClick?: () => void };
export function SummaryCards({ items }: { items: Summary[] }) {
  return (
    <div className="sum-row">
      {items.map(s => {
        const body = <><span className="sum-label">{s.label}</span><b className="sum-value">{s.value}</b>{s.sub && <span className="sum-sub">{s.sub}</span>}</>;
        return s.onClick
          ? <button key={s.label} className={`sum-card ${s.tone ?? 'blue'}`} onClick={s.onClick}>{body}</button>
          : <div key={s.label} className={`sum-card ${s.tone ?? 'blue'}`}>{body}</div>;
      })}
    </div>
  );
}

/* ---------- follow-up list ("Takip edilecekler") ---------- */
export type FollowRow = { key: string; title: string; sub?: string; mid?: string; midSub?: string; right?: string; /** ISO tarih: liste termine göre sıralanır, tarihsizler sonda kalır. */ tarih?: string | null; badge: { text: string; tone: Tone }; onClick?: () => void };
export function FollowUp({ title = 'Takip edilecekler', rows, empty = 'Takip gerektiren kayıt yok.', head }: { title?: string; rows: FollowRow[]; empty?: string; head: [string, string, string?] }) {
  const [all, setAll] = useState(false);
  const sirali = [...rows].sort((a, b) => (a.tarih?.slice(0, 10) || '9999').localeCompare(b.tarih?.slice(0, 10) || '9999'));
  const shown = all ? sirali : sirali.slice(0, 6);
  return (
    <section className="panel">
      <div className="panel-head"><h3>{title} <span className={`count${rows.length ? '' : ' zero'}`}>{rows.length}</span></h3>
        {rows.length > 6 && <button className="link" onClick={() => setAll(!all)}>{all ? 'Daha az' : `Tümü (${rows.length}) →`}</button>}</div>
      {!rows.length ? <p className="muted panel-empty">{empty}</p> : (
        <table className="follow">
          <thead><tr><th>{head[0]}</th><th>{head[1]}</th>{head[2] && <th className="num">{head[2]}</th>}<th>Uyarı</th></tr></thead>
          <tbody>{shown.map(r => (
            <tr key={r.key} onClick={r.onClick} className={r.onClick ? 'click' : ''}>
              <td><b>{r.title}</b>{r.sub && <div className="muted small">{r.sub}</div>}</td>
              <td>{r.mid}{r.midSub && <div className="muted small">{r.midSub}</div>}</td>
              {head[2] && <td className="num">{r.right}</td>}
              <td><Badge text={r.badge.text} tone={r.badge.tone} /></td>
            </tr>
          ))}</tbody>
        </table>
      )}
    </section>
  );
}

/* ---------- status split ("Durum dağılımı"), click filters the grid ---------- */
export function StatusSplit({ title = 'Durum dağılımı', rows, active, onPick }: { title?: string; rows: { key: number | string; label: string; tone: Tone; count: number; extra?: string }[]; active?: number | string | null; onPick?: (k: number | string | null) => void }) {
  const total = rows.reduce((a, r) => a + r.count, 0) || 1;
  return (
    <section className="panel">
      <div className="panel-head"><h3>{title}</h3>{active != null && onPick && <button className="link" onClick={() => onPick(null)}>Filtreyi kaldır</button>}</div>
      <div className="split">
        {rows.filter(r => r.count).map(r => (
          <button key={r.key} className={`split-row${active === r.key ? ' on' : ''}`} onClick={() => onPick?.(active === r.key ? null : r.key)} disabled={!onPick}>
            <Badge text={r.label} tone={r.tone} />
            <span className="split-bar"><i className={r.tone} style={{ width: `${(100 * r.count) / total}%` }} /></span>
            <b>{r.count}</b>{r.extra && <span className="muted small">{r.extra}</span>}
          </button>
        ))}
        {!rows.some(r => r.count) && <p className="muted panel-empty">Kayıt yok.</p>}
      </div>
    </section>
  );
}

/* ---------- data grid ---------- */
export type Col<T> = {
  key: string; title: string;
  value: (r: T) => string | number | undefined;   // used for search, filter, sort and CSV
  render?: (r: T) => ReactNode;                   // cell content (defaults to value)
  filter?: 'text' | 'select'; align?: 'right'; nowrap?: boolean; hideMobileLabel?: boolean;
};
export function DataGrid<T>({ rows, cols, rowKey, onRow, search = 'Ara…', file = 'liste', extra, sort: sort0, pre }: {
  rows: T[]; cols: Col<T>[]; rowKey: (r: T) => string; onRow?: (r: T) => void; search?: string; file?: string;
  extra?: ReactNode; sort?: { key: string; dir: 1 | -1 }; pre?: (r: T) => boolean;
}) {
  const [q, setQ] = useState('');
  const [showF, setShowF] = useState(false);
  const [f, setF] = useState<Record<string, string>>({});
  const [sort, setSort] = useState<{ key: string; dir: 1 | -1 } | null>(sort0 ?? null);
  const [size, setSize] = useState(25);
  const [page, setPage] = useState(0);
  const opts = useMemo(() => Object.fromEntries(cols.filter(c => c.filter === 'select').map(c =>
    [c.key, [...new Set(rows.map(r => String(c.value(r) ?? '')).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'tr'))])), [rows, cols]);
  const out = useMemo(() => {
    const qq = lc(q);
    let r = rows.filter(x => (!pre || pre(x)) && (!qq || cols.some(c => lc(c.value(x)).includes(qq))) &&
      cols.every(c => !f[c.key] || (c.filter === 'select' ? String(c.value(x) ?? '') === f[c.key] : lc(c.value(x)).includes(lc(f[c.key])))));
    if (sort) {
      const c = cols.find(k => k.key === sort.key);
      if (c) r = [...r].sort((a, b) => {
        const A = c.value(a), B = c.value(b);
        if (A == null || A === '') return 1; if (B == null || B === '') return -1;
        return (typeof A === 'number' && typeof B === 'number' ? A - B : String(A).localeCompare(String(B), 'tr', { numeric: true })) * sort.dir;
      });
    }
    return r;
  }, [rows, cols, q, f, sort, pre]);
  const pages = Math.max(1, Math.ceil(out.length / size));
  const pg = Math.min(page, pages - 1);
  const view = out.slice(pg * size, pg * size + size);
  const nf = Object.values(f).filter(Boolean).length;
  const csv = () => {
    const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const text = [cols.map(c => esc(c.title)).join(';'), ...out.map(r => cols.map(c => esc(c.value(r))).join(';'))].join('\r\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob(['﻿' + text], { type: 'text/csv;charset=utf-8' }));
    a.download = `${file}.csv`; a.click(); URL.revokeObjectURL(a.href);
  };
  return (
    <section className="grid-card">
      <div className="grid-tools">
        <input className="grid-search" placeholder={search} value={q} onChange={e => { setQ(e.target.value); setPage(0); }} />
        {extra}
        <button className={`tool ftool${showF || nf ? ' on' : ''}`} onClick={() => setShowF(!showF)} title="Sütun filtreleri">⛉ Filtre{nf ? ` (${nf})` : ''}</button>
        {nf > 0 && <button className="tool" onClick={() => { setF({}); setPage(0); }}>Temizle</button>}
        <button className="tool" onClick={csv} title="Görünen kayıtları CSV olarak indir">⭳ CSV</button>
      </div>
      <div className="table-wrap flat"><table className={`dgrid fit${onRow ? ' clickable-rows' : ''}`}>
        <thead>
          <tr>{cols.map(c => (
            <th key={c.key} className={c.align === 'right' ? 'num' : ''} aria-sort={sort?.key === c.key ? (sort.dir === 1 ? 'ascending' : 'descending') : undefined}>
              <button className="sort" onClick={() => setSort(s => s?.key === c.key ? (s.dir === 1 ? { key: c.key, dir: -1 } : null) : { key: c.key, dir: 1 })}>
                {c.title}<span className="arrow">{sort?.key === c.key ? (sort.dir === 1 ? '▲' : '▼') : '↕'}</span>
              </button>
            </th>
          ))}</tr>
          {showF && <tr className="frow">{cols.map(c => (
            <th key={c.key}>{c.filter === 'select'
              ? <select value={f[c.key] ?? ''} onChange={e => { setF({ ...f, [c.key]: e.target.value }); setPage(0); }}><option value="">Tümü</option>{opts[c.key].map(o => <option key={o}>{o}</option>)}</select>
              : c.filter === 'text' ? <input value={f[c.key] ?? ''} placeholder="İçerir…" onChange={e => { setF({ ...f, [c.key]: e.target.value }); setPage(0); }} /> : null}</th>
          ))}</tr>}
        </thead>
        <tbody>{view.map(r => (
          <tr key={rowKey(r)} onClick={onRow ? () => onRow(r) : undefined}>
            {cols.map(c => <td key={c.key} className={`${c.align === 'right' ? 'num' : ''}${c.nowrap ? ' nowrap-sm' : ''}`} data-l={c.hideMobileLabel ? undefined : `${c.title}: `}>{c.render ? c.render(r) : c.value(r)}</td>)}
          </tr>
        ))}</tbody>
      </table></div>
      {!out.length && <p className="muted panel-empty">{rows.length ? 'Filtreye uyan kayıt yok.' : 'Kayıt yok.'}</p>}
      <div className="grid-foot">
        <div className="sizes">{[10, 25, 50, 100].map(n => <button key={n} className={size === n ? 'on' : ''} onClick={() => { setSize(n); setPage(0); }}>{n}</button>)}</div>
        <span className="muted small">{out.length ? `${pg * size + 1}–${pg * size + view.length} / ${out.length} kayıt` : '0 kayıt'}{out.length !== rows.length ? ` (toplam ${rows.length})` : ''}</span>
        <div className="pager">
          <button disabled={pg === 0} onClick={() => setPage(pg - 1)} aria-label="Önceki sayfa">‹</button>
          <span>{pg + 1} / {pages}</span>
          <button disabled={pg >= pages - 1} onClick={() => setPage(pg + 1)} aria-label="Sonraki sayfa">›</button>
        </div>
      </div>
    </section>
  );
}
