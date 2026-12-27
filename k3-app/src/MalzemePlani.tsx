// Malzeme planı: bütün açık işlerin malzeme durumu, talep önerisi ve öneriden talep açma. Hesap: planlama.ts malzemePlani, okuma: isler.ts planOku.
import { useEffect, useMemo, useState } from 'react';
import { BIRIM, fmtDate, fmtNum, label } from './data';
import { Badge, useMasters } from './ui';
import { useNav } from './App';
import { DataGrid, FollowUp, StatusSplit, SummaryCards, type Col, type FollowRow, type Tone } from './grid';
import { yolMetni } from './IhtiyacTablo';
import { planOku, type Plan, type PlanSatir } from './isler';

const DURUM: [string, Tone][] = [['Talep gerekli', 'red'], ['Geç geliyor', 'red'], ['Eksik, talep açılmış', 'amber'], ['Minimum altı', 'amber'], ['Yeterli', 'green']];
export const planDurumu = (s: PlanSatir) => (s.oneri > 0 ? 0 : s.gec.length ? 1 : s.eksik > 0 ? 2 : s.minAlti ? 3 : 4);
/** Öneriden talep açılamıyorsa nedeni. */
const engel = (s: PlanSatir) => (s.oneri <= 0 ? 'Öneri yok' : s.pasif ? 'Malzeme pasif; talep için önce aktif edin' : '');

export default function MalzemePlani({ initialId }: { initialId?: string }) {
  const { malzeme, byId } = useMasters();
  const nav = useNav();
  const [p, setP] = useState<Plan | null>(null);
  const [err, setErr] = useState('');
  const [id, setId] = useState(initialId);
  const [st, setSt] = useState<number | string | null>(null);
  const [sec, setSec] = useState<Set<string>>(new Set());
  useEffect(() => { planOku(malzeme, byId).then(setP).catch(e => setErr((e as Error).message)); }, [malzeme, byId]);
  const ad = (s: PlanSatir) => byId.get(s.malzeme)?.k3_ad ?? '', br = (s: PlanSatir) => label(BIRIM, byId.get(s.malzeme)?.k3_birim);
  const rows = useMemo(() => p?.satirlar ?? [], [p]);
  const acilir = rows.filter(s => !engel(s));
  const talep = (ids: string[]) => nav({ page: 'satinalma', q: `new?plan=${ids.join(',')}` });
  const secili = id ? rows.find(s => s.malzeme === id) : undefined;
  if (p && secili) return <Ayrinti s={secili} geri={() => setId(undefined)} talep={() => talep([secili.malzeme])} />;

  const cols: Col<PlanSatir>[] = [
    { key: 'ad', title: 'Malzeme', value: s => `${ad(s)} ${byId.get(s.malzeme)?.k3_kod ?? ''}`, filter: 'text', hideMobileLabel: true, render: s => (
      <div style={{ display: 'flex', alignItems: 'flex-start', gap: 10 }}>
        <input type="checkbox" style={{ width: 20, height: 20, minHeight: 0, flex: 'none', margin: '2px 0 0' }} aria-label={`${ad(s)} seç`} title={engel(s) || 'Talebe ekle'} disabled={!!engel(s)} checked={sec.has(s.malzeme)} onClick={e => e.stopPropagation()}
          onChange={() => setSec(o => { const n = new Set(o); if (!n.delete(s.malzeme)) n.add(s.malzeme); return n; })} />
        <span><b>{ad(s)}</b><div className="muted small">{byId.get(s.malzeme)?.k3_kod}{s.kritik ? ' · KRİTİK' : ''}{s.pasif ? ' · pasif' : ''}</div></span></div>) },
    { key: 'iht', title: 'İhtiyaç', value: s => s.ihtiyac, align: 'right', render: s => <>{fmtNum(s.ihtiyac, 3)} {br(s)}{s.min > 0 && <div className="muted small">minimum {fmtNum(s.min, 3)}</div>}</> },
    { key: 'stok', title: 'Stok', value: s => s.stok, align: 'right', render: s => <>{fmtNum(s.stok, 3)}{s.ayrilan > 0 && <div className="muted small">{fmtNum(s.ayrilan, 3)} ayrılmış</div>}</> },
    { key: 'yol', title: 'Yolda', value: s => s.yolda, align: 'right', render: s => <>{fmtNum(s.yolda, 3)}{s.talepte > 0 && <div className="muted small">{fmtNum(s.talepte, 3)} talepte</div>}</> },
    { key: 'eks', title: 'Eksik', value: s => s.eksik, align: 'right', render: s => (s.eksik > 0 ? <>{fmtNum(s.eksik, 3)}<div className="muted small">{s.ilkEksik ? `${fmtDate(s.ilkEksik)} başlangıç` : 'tarih yok'}</div></> : <span className="muted">—</span>) },
    { key: 'on', title: 'Öneri', value: s => s.oneri, align: 'right', render: s => (s.oneri > 0 ? <b>{fmtNum(s.oneri, 3)} {br(s)}</b> : <span className="muted">—</span>) },
    { key: 'dur', title: 'Durum', value: s => DURUM[planDurumu(s)][0], filter: 'select', render: s => <Badge text={DURUM[planDurumu(s)][0]} tone={DURUM[planDurumu(s)][1]} /> },
  ];
  const follow: FollowRow[] = rows.filter(s => planDurumu(s) < 2).sort((a, b) => (a.ilkEksik ?? '9').localeCompare(b.ilkEksik ?? '9')).map(s => ({
    key: s.malzeme, title: ad(s), sub: s.oneri > 0 ? `Öneri ${fmtNum(s.oneri, 3)} ${br(s)}` : `${fmtNum(s.gec.reduce((a, n) => a + n.miktar, 0), 3)} ${br(s)} başlangıca yetişmiyor`,
    mid: s.isler.find(x => x.satir.eksik > 0)?.is.ad ?? '', midSub: s.ilkEksik ? `Başlangıç ${fmtDate(s.ilkEksik)}` : undefined,
    badge: { text: DURUM[planDurumu(s)][0], tone: DURUM[planDurumu(s)][1] }, onClick: () => setId(s.malzeme) }));
  const eksikIs = new Set(rows.flatMap(s => s.isler.filter(x => !x.is.min && x.satir.eksik > 0).map(x => x.is.id))).size;
  return (
    <div className="page wide">
      <div className="page-head"><div><h1>Malzeme planı</h1><p className="muted small">G1'i verilmiş açık siparişler ve iş emirleri. Öneri = ihtiyaç + minimum stok − stok − yoldaki − talepteki. Uygulama talebi kendisi göndermez.</p></div>
        <button className="primary" disabled={!sec.size} onClick={() => talep([...sec])}>{sec.size ? `Seçilen ${sec.size} malzeme için talep aç` : 'Talep için malzeme seçin'}</button></div>
      {err && <div className="card err">{err}</div>}
      {!p && !err && <div className="loading">Yükleniyor…</div>}
      {p && <>
        <SummaryCards items={[
          { label: 'Talep gerekli', value: String(rows.filter(s => s.oneri > 0).length), sub: acilir.length ? 'Tümünü seçmek için tıklayın' : rows.some(s => s.oneri > 0) ? 'Malzeme pasif; önce aktif edin' : 'Alınacak malzeme yok', tone: rows.some(s => s.oneri > 0) ? 'red' : 'green', onClick: acilir.length ? () => setSec(new Set(acilir.map(s => s.malzeme))) : undefined },
          { label: 'Eksiği olan iş', value: String(eksikIs), sub: 'Sipariş satırı veya iş emri', tone: eksikIs ? 'amber' : 'green' },
          { label: 'Geç gelen malzeme', value: String(rows.filter(s => s.gec.length).length), sub: 'Başlangıca yetişmeyen sipariş', tone: rows.some(s => s.gec.length) ? 'red' : 'green', onClick: () => setSt('Geç geliyor') },
          { label: "BOM'u olmayan iş", value: String(p.bomsuz.length), sub: 'İhtiyacı hesaba girmedi', tone: p.bomsuz.length ? 'amber' : 'green' },
        ]} />
        {p.bomsuz.length > 0 && <div className="card warn small">Malzeme listesi (BOM) olmadığı için ihtiyacı bu plana girmeyen parçalar: {[...new Set(p.bomsuz.map(b => `${b.k3_musteriparcano || 'parça no yazılmamış'} ${b.k3_teknikresimrev ?? ''}`.trim()))].join(', ')}. <button className="link" onClick={() => nav({ page: 'bom' })}>Malzeme listelerine git</button></div>}
        <div className="dash2">
          <FollowUp rows={follow} head={['Malzeme', 'İlk eksik kalan iş']} empty="Talep gerektiren veya geciken malzeme yok." />
          <StatusSplit rows={DURUM.map(([t, tone], i) => ({ key: t, label: t, tone, count: rows.filter(s => planDurumu(s) === i).length }))} active={st} onPick={setSt} />
        </div>
        <DataGrid rows={rows} cols={cols} rowKey={s => s.malzeme} onRow={s => setId(s.malzeme)} file="malzeme-plani" search="Malzeme adı, kod ara…" sort={{ key: 'on', dir: -1 }} pre={s => (!st || DURUM[planDurumu(s)][0] === st || (st === 'Geç geliyor' && s.gec.length > 0))} />
      </>}
    </div>
  );
}

function Ayrinti({ s, geri, talep }: { s: PlanSatir; geri: () => void; talep: () => void }) {
  const { byId } = useMasters();
  const nav = useNav();
  const m = byId.get(s.malzeme), b = label(BIRIM, m?.k3_birim), n = (x: number) => `${fmtNum(x, 3)} ${b}`;
  return (
    <div className="page wide">
      <div className="page-head"><button className="back" onClick={geri}>‹ Malzeme planı</button>
        <div className="actions"><button className="secondary" onClick={() => nav({ page: 'malzeme', id: s.malzeme })}>Malzeme kartı</button>
          <button className="primary" disabled={!!engel(s)} title={engel(s)} onClick={talep}>Talep aç</button></div></div>
      <div className="card">
        <div className="row-main"><h1 style={{ margin: 0 }}>{m?.k3_ad}</h1><Badge text={DURUM[planDurumu(s)][0]} tone={DURUM[planDurumu(s)][1]} /></div>
        <div className="row-sub"><span>{m?.k3_kod}</span>{s.pasif && <span>Pasif malzeme</span>}</div>
      </div>
      <section className="card"><h2>Öneri nasıl hesaplandı</h2>
        <table className="follow"><tbody>
          <tr><td>Açık işlerin ihtiyacı</td><td className="num">{n(s.ihtiyac)}</td></tr>
          <tr><td>+ Minimum stok</td><td className="num">{n(s.min)}</td></tr>
          <tr><td>− Kullanılabilir stok<div className="muted small">{n(s.ayrilan)} iş emirlerine ayrılmış, {n(s.serbest)} serbest</div></td><td className="num">{n(s.stok)}</td></tr>
          <tr><td>− Yolda<div className="muted small">Gönderilmiş siparişler ve kabul bekleyen lotlar</div></td><td className="num">{n(s.yolda)}</td></tr>
          <tr><td>− Talepte<div className="muted small">Talepler ve tedarikçiye gönderilmemiş siparişler</div></td><td className="num">{n(s.talepte)}</td></tr>
          <tr><td><b>Alınması önerilen</b>{s.oneri > 0 && <div className="muted small">İhtiyaç tarihi: {s.tarih ? fmtDate(s.tarih) : 'bilinmiyor, talepte girilmeli'}</div>}</td><td className="num"><b>{n(s.oneri)}</b></td></tr>
        </tbody></table>
        <p className="muted small">Sonuç bazen bu çıkarmadan farklı olabilir: süresi iş bitmeden dolan lot o işe sayılmaz, onaylı muadilin stoğu da ihtiyacı karşılayabilir, fazla stok eksiye düşmez.</p>
      </section>
      <section className="card"><h2>Bu malzemeyi bekleyen işler</h2>
        {s.isler.length ? <div className="table-wrap"><table className="fit">
          <thead><tr><th>İş</th><th>İhtiyaç</th><th>Ayrılan</th><th>Serbest stoktan</th><th>Yolda</th><th>Eksik</th></tr></thead>
          <tbody>{s.isler.map(({ is, satir: x }, i) => { const not = (kapsar: boolean) => x.notlar.filter(y => y.kapsar === kapsar).map((y, j) => <div key={j} className="muted small">{n(y.miktar)}: {yolMetni(y, is.bas)}{y.no ? ` · ${y.no}` : ''}</div>); return (
            <tr key={`${is.id}-${i}`}>
              <td>{is.min || is.kalem === undefined || is.id.startsWith('sk:') ? <b>{is.ad}</b> : <button className="link" onClick={() => nav({ page: 'isemri', id: is.id })}>{is.ad}</button>}
                <div className="muted small">{is.min ? 'En son sırada hesaplanır' : is.bas.startsWith('9999') ? 'Başlangıç tarihi yok' : `${is.tarihYok ? 'Termin' : 'Başlangıç'} ${fmtDate(is.bas)}`}</div></td>
              <td data-l="İhtiyaç: ">{n(x.miktar)}</td><td data-l="Ayrılan: ">{fmtNum(x.ayrilan, 3)}</td><td data-l="Serbest stoktan: ">{fmtNum(x.stok, 3)}</td><td data-l="Yolda: ">{fmtNum(x.yolda, 3)}{not(true)}</td>
              <td data-l="Eksik: ">{x.eksik > 0 ? <Badge text={n(x.eksik)} tone="red" /> : <span className="muted">—</span>}{not(false)}</td></tr>); })}</tbody></table></div>
          : <p className="muted">Bu malzemeyi bekleyen açık iş yok.</p>}
        <p className="muted small">İşler malzeme sırasına göre dizilidir: ayrılmış malzeme korunur, kalanı erken başlayan önce alır.</p>
      </section>
    </div>
  );
}
