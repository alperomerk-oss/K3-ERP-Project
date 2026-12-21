// Order list: summary, follow-up (G1 waiting, due dates), status split and a filterable grid.
import { useEffect, useMemo, useState } from 'react';
import { C, fmtDate, label, list, ref, SET, SIPARIS_DURUM, today, type Rec } from './data';
import { Badge, useMasters } from './ui';
import { useNav } from './App';
import { DataGrid, FollowUp, StatusSplit, SummaryCards, type Col, type FollowRow, type Tone } from './grid';

const tone = (r: Rec): Tone => (r.k3_durum === C(5) ? 'red' : r.k3_durum === C(4) ? 'green' : r.k3_g1onay ? 'blue' : 'amber');
const days = (d: string) => Math.round((Date.parse(d) - Date.parse(today())) / 864e5);

export default function Siparisler() {
  const { byId } = useMasters();
  const go = useNav();
  const [rows, setRows] = useState<Rec[] | null>(null);
  const [sk, setSk] = useState<Rec[]>([]);
  const [st, setSt] = useState<number | string | null>(null);
  const [err, setErr] = useState('');
  useEffect(() => {
    Promise.all([
      list(SET.siparis, { select: ['k3_siparisid', 'k3_siparisno', 'k3_durum', 'k3_g1onay', 'k3_musteripono', 'k3_siparistarihi', '_k3_musteri_value', '_k3_teklif_value', 'createdon'], orderBy: ['createdon desc'] }),
      list(SET.sipariskalemi, { select: ['_k3_siparis_value', 'k3_lot', 'k3_miktar', 'k3_termin', 'k3_musteriparcano'] }),
    ]).then(([a, b]) => { setRows(a); setSk(b); }).catch(e => setErr(e.message));
  }, []);
  const all = rows ?? [];
  const info = useMemo(() => new Map(all.map(r => {
    const ks = sk.filter(k => ref(k, 'k3_siparis') === r.k3_siparisid);
    return [r.k3_siparisid, { ks, adet: ks.reduce((a, k) => a + (k.k3_miktar ?? 0), 0), termin: ks.map(k => k.k3_termin).filter(Boolean).sort()[0] as string | undefined }];
  })), [all, sk]);
  const cust = (r: Rec) => { const m = byId.get(ref(r, 'k3_musteri') ?? ''); return m ? `${m.k3_kod} ${m.k3_ad}` : ''; };
  const open = (r: Rec) => ref(r, 'k3_teklif') && go({ page: 'teklif', id: ref(r, 'k3_teklif') });
  const acik = all.filter(r => r.k3_durum < C(4));
  const follow: FollowRow[] = [];
  for (const r of acik) {
    const i = info.get(r.k3_siparisid)!;
    const base = { title: r.k3_siparisno, sub: `PO ${r.k3_musteripono ?? '—'}`, mid: cust(r), midSub: i.ks.map(k => k.k3_musteriparcano).filter(Boolean).join(', '), right: `${i.adet} adet`, onClick: () => open(r) };
    if (!r.k3_g1onay) follow.push({ ...base, key: r.k3_siparisid + 'g', badge: { text: 'G1 sözleşme gözden geçirme', tone: 'amber' } });
    if (i.termin) {
      const d = days(i.termin);
      if (d < 0) follow.push({ ...base, key: r.k3_siparisid + 't', badge: { text: `Termin ${-d} gün geçti`, tone: 'red' } });
      else if (d <= 14) follow.push({ ...base, key: r.k3_siparisid + 't', badge: { text: d ? `Termine ${d} gün` : 'Termin bugün', tone: d <= 3 ? 'red' : 'amber' } });
    }
  }
  const cols: Col<Rec>[] = [
    { key: 'no', title: 'Sipariş no', value: r => r.k3_siparisno, filter: 'text', hideMobileLabel: true, render: r => <><b>{r.k3_siparisno}</b><div className="muted small">{fmtDate(r.k3_siparistarihi)}</div></> },
    { key: 'mus', title: 'Müşteri', value: cust, filter: 'select' },
    { key: 'po', title: 'Müşteri PO', value: r => r.k3_musteripono, filter: 'text' },
    { key: 'parca', title: 'Parça no', value: r => info.get(r.k3_siparisid)!.ks.map(k => k.k3_musteriparcano).filter(Boolean).join(', '), filter: 'text' },
    { key: 'adet', title: 'Kalem / adet', value: r => info.get(r.k3_siparisid)!.adet, align: 'right', render: r => { const i = info.get(r.k3_siparisid)!; return <>{i.ks.length} / {i.adet}<div className="muted small">Lot {i.ks.map(k => String(k.k3_lot).padStart(3, '0')).join(', ')}</div></>; } },
    { key: 'ter', title: 'En yakın termin', value: r => info.get(r.k3_siparisid)!.termin, nowrap: true, render: r => {
      const t = info.get(r.k3_siparisid)!.termin; const d = t ? days(t) : 99;
      return <>{fmtDate(t)}{r.k3_durum < C(4) && d < 0 && <> <Badge text="Geçti" tone="red" /></>}</>;
    } },
    { key: 'dur', title: 'Durum', value: r => label(SIPARIS_DURUM, r.k3_durum), filter: 'select', render: r => <Badge text={label(SIPARIS_DURUM, r.k3_durum)} tone={tone(r)} /> },
  ];
  const near = acik.filter(r => { const t = info.get(r.k3_siparisid)!.termin; return t && days(t) <= 14; }).length;
  return (
    <div className="page wide">
      <div className="page-head"><div><h1>Siparişler</h1><p className="muted small">Müşteri siparişleri ve sözleşme gözden geçirme (G1)</p></div></div>
      {err && <div className="card err">{err}</div>}
      {!rows && !err && <div className="loading">Yükleniyor…</div>}
      {rows && <>
        <SummaryCards items={[
          { label: 'Açık sipariş', value: String(acik.length), sub: `${acik.reduce((a, r) => a + info.get(r.k3_siparisid)!.adet, 0)} adet`, tone: 'blue', onClick: () => setSt(null) },
          { label: 'G1 bekleyen', value: String(acik.filter(r => !r.k3_g1onay).length), sub: 'Sözleşme gözden geçirme', tone: 'amber', onClick: () => setSt(label(SIPARIS_DURUM, C(0))) },
          { label: 'Termini 14 gün içinde', value: String(near), sub: 'Geçmiş dahil', tone: near ? 'red' : 'green' },
          { label: 'Tamamlanan', value: String(all.filter(r => r.k3_durum === C(4)).length), sub: `${all.length} siparişin`, tone: 'green', onClick: () => setSt(label(SIPARIS_DURUM, C(4))) },
        ]} />
        <div className="dash2">
          <FollowUp rows={follow} head={['Sipariş', 'Müşteri / parça', 'Miktar']} />
          <StatusSplit rows={SIPARIS_DURUM.map((t, i) => ({ key: t, label: t, tone: tone({ k3_durum: C(i), k3_g1onay: i >= 1 && i <= 4 } as Rec), count: all.filter(r => r.k3_durum === C(i)).length }))} active={st} onPick={setSt} />
        </div>
        <DataGrid rows={all} cols={cols} rowKey={r => r.k3_siparisid} onRow={open} file="siparisler" search="Sipariş no, PO, müşteri, parça ara…" pre={r => !st || label(SIPARIS_DURUM, r.k3_durum) === st} />
      </>}
    </div>
  );
}
