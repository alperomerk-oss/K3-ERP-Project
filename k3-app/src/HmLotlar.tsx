// Raw-material lots: summary, follow-up (expiry, quarantine, out-time), quality split and a filterable grid.
import { useEffect, useState } from 'react';
import { BIRIM, C, fmtDate, fmtDateTime, fmtNum, KALITE, label, list, ref, SET, today, type Rec } from './data';
import { Badge, useMasters } from './ui';
import { useNav } from './App';
import { DataGrid, FollowUp, StatusSplit, SummaryCards, type Col, type FollowRow, type Tone } from './grid';

const tone = (v?: number): Tone => (v === C(1) ? 'green' : v === C(2) || v === C(3) ? 'red' : 'amber');
const days = (d: string) => Math.round((Date.parse(d) - Date.parse(today())) / 864e5);

export default function HmLotlar() {
  const { byId } = useMasters();
  const go = useNav();
  const [rows, setRows] = useState<Rec[] | null>(null);
  const [st, setSt] = useState<number | string | null>(null);
  const [err, setErr] = useState('');
  useEffect(() => {
    list(SET.hmlot, { select: ['k3_hmlotid', 'k3_hmlotno', 'k3_ureticilotu', 'k3_kalitedurumu', 'k3_skt', 'k3_konum', 'k3_giris', 'k3_outtimedakika', '_k3_malzeme_value', 'createdon', 'k3_takipkey', 'k3_kabulzamani'], orderBy: ['createdon desc'] })
      .then(setRows).catch(e => setErr(e.message));
  }, []);
  const all = rows ?? [];
  const mz = (r: Rec) => byId.get(ref(r, 'k3_malzeme') ?? '');
  const otPct = (r: Rec) => { const lim = mz(r)?.k3_outtimelimitsaat; return lim ? Math.round(((r.k3_outtimedakika ?? 0) / 60 / lim) * 100) : undefined; };
  const iz = (r: Rec) => go({ page: 'iz', q: r.k3_hmlotno });
  const follow: FollowRow[] = [];
  for (const r of all) {
    const base = { tarih: r.k3_skt, title: r.k3_hmlotno, sub: r.k3_ureticilotu && `Üretici lotu ${r.k3_ureticilotu}`, mid: mz(r)?.k3_ad, midSub: r.k3_konum, right: r.k3_skt ? fmtDate(r.k3_skt) : '', onClick: () => iz(r) };
    if (r.k3_kalitedurumu === C(2)) follow.push({ ...base, key: r.k3_hmlotid + 'q', badge: { text: 'Karantinada', tone: 'red' } });
    if (r.k3_kalitedurumu === C(0)) follow.push({ ...base, key: r.k3_hmlotid + 'b', badge: { text: 'Giriş kontrolü bekliyor', tone: 'amber' } });
    if (r.k3_skt && r.k3_kalitedurumu !== C(3)) {
      const d = days(r.k3_skt);
      if (d < 0) follow.push({ ...base, key: r.k3_hmlotid + 's', badge: { text: `SKT ${-d} gün geçti`, tone: 'red' } });
      else if (d <= 30) follow.push({ ...base, key: r.k3_hmlotid + 's', badge: { text: `SKT'ye ${d} gün`, tone: 'amber' } });
    }
    const p = otPct(r);
    if (p != null && p >= 80 && r.k3_kalitedurumu === C(1)) follow.push({ ...base, key: r.k3_hmlotid + 'o', badge: { text: `Out-time %${p}`, tone: p >= 100 ? 'red' : 'amber' } });
  }
  const cols: Col<Rec>[] = [
    { key: 'no', title: 'HM lotu / üretici lotu', value: r => `${r.k3_hmlotno} ${r.k3_ureticilotu ?? ''} ${r.k3_takipkey ?? ''}`, filter: 'text', hideMobileLabel: true, render: r => <><b>{r.k3_hmlotno}</b><div className="muted small">{r.k3_ureticilotu}{r.k3_takipkey ? <> · <span className="mono">{r.k3_takipkey}</span></> : null}</div>{r.k3_kabulzamani && <div className="muted small">Kabul {fmtDateTime(r.k3_kabulzamani)}</div>}</> },
    { key: 'mz', title: 'Malzeme', value: r => mz(r)?.k3_ad, filter: 'select' },
    { key: 'gir', title: 'Giriş', value: r => r.k3_giris, align: 'right', render: r => `${fmtNum(r.k3_giris, 3)} ${label(BIRIM, mz(r)?.k3_birim)}` },
    { key: 'skt', title: 'SKT', value: r => r.k3_skt, nowrap: true, render: r => {
      const d = r.k3_skt ? days(r.k3_skt) : 999;
      return <>{fmtDate(r.k3_skt)} {d < 0 ? <Badge text="Geçmiş" tone="red" /> : d <= 30 ? <Badge text={`${d} gün`} tone="amber" /> : null}</>;
    } },
    { key: 'ot', title: 'Out-time', value: r => otPct(r), align: 'right', render: r => {
      const lim = mz(r)?.k3_outtimelimitsaat; if (!lim) return '—';
      const p = otPct(r)!;
      return <span title={`${p}% kullanıldı`}>{Math.round((r.k3_outtimedakika ?? 0) / 60)} / {lim} sa{p >= 80 && <> <Badge text={`%${p}`} tone={p >= 100 ? 'red' : 'amber'} /></>}</span>;
    } },
    { key: 'kon', title: 'Konum', value: r => r.k3_konum, filter: 'select' },
    { key: 'kal', title: 'Kalite', value: r => label(KALITE, r.k3_kalitedurumu), filter: 'select', render: r => <Badge text={label(KALITE, r.k3_kalitedurumu)} tone={tone(r.k3_kalitedurumu)} /> },
  ];
  const soon = all.filter(r => r.k3_skt && days(r.k3_skt) <= 30 && r.k3_kalitedurumu !== C(3)).length;
  return (
    <div className="page wide">
      <div className="page-head"><div><h1>Hammadde lotları</h1><p className="muted small">Lot durumu, SKT ve out-time takibi</p></div></div>
      {err && <div className="card err">{err}</div>}
      {!rows && !err && <div className="loading">Yükleniyor…</div>}
      {rows && <>
        <SummaryCards items={[
          { label: 'Toplam lot', value: String(all.length), sub: `${all.filter(r => r.k3_kalitedurumu === C(1)).length} kullanıma uygun`, tone: 'blue', onClick: () => setSt(null) },
          { label: 'Karantina', value: String(all.filter(r => r.k3_kalitedurumu === C(2)).length), sub: 'Kullanım engelli', tone: 'red', onClick: () => setSt(KALITE[2]) },
          { label: 'SKT 30 gün içinde', value: String(soon), sub: 'Geçmiş dahil', tone: soon ? 'amber' : 'green' },
          { label: 'Out-time ≥ %80', value: String(all.filter(r => (otPct(r) ?? 0) >= 80).length), sub: 'Limite yaklaşan lotlar', tone: 'purple' },
        ]} />
        <div className="dash2">
          <FollowUp rows={follow} head={['Lot', 'Malzeme / konum', 'SKT']} />
          <StatusSplit title="Kalite durumu" rows={KALITE.map((t, i) => ({ key: t, label: t, tone: tone(C(i)), count: all.filter(r => r.k3_kalitedurumu === C(i)).length }))} active={st} onPick={setSt} />
        </div>
        <DataGrid rows={all} cols={cols} rowKey={r => r.k3_hmlotid} onRow={iz} file="hammadde-lotlari" search="HM lotu, üretici lotu, takip anahtarı, malzeme ara…" pre={r => !st || label(KALITE, r.k3_kalitedurumu) === st} />
      </>}
    </div>
  );
}
