// Work orders (planning side): list, open from an order line, G2 gate, progress, HOLD release, section D close-out, traveler print.
import { Fragment, useCallback, useEffect, useMemo, useState } from 'react';
import { BIRIM, C, CEVRIM_SONUC, fmtDate, fmtDateTime, fmtNum, get, ISEMRI_DURUM, ISEMRI_TUR, label, list, listAll, ONCELIK, OP_DURUM, ref, SET, today, URUN_DURUM, type Rec } from './data';
import { AdminOnay, Ara, Badge, Barcode, Choice, Field, Picker, useAction, useMasters, useMe, Yukleniyor } from './ui';
import { useNav } from './App';
import { PrintArea, ProductLabelView } from './Labels';
import KaliteIe from './KaliteIe';
import { FormHead } from './IqcPrint';
import { UrunKalip } from './Kaliplar';
import { listByIds } from './malzemekural';
import { DataGrid, FollowUp, StatusSplit, SummaryCards, type Col, type FollowRow } from './grid';
import { bomAdi, bomuIsEmrineAl } from './bomkural';
import { isemriIhtiyaci, type IeIhtiyac } from './isler';
import { Aktarma, EtkiListesi, PlanTarih } from './PlanEtki';
import { IhtiyacTablo } from './IhtiyacTablo';
import { malzemeKaniti, sayiOku } from './ihtiyac';
import { adminNotu, useAdmin, useUser } from './onay';
import { CevrimKapsami, partiAdi, PartiBol, PartiListe } from './PartiListe';
import { kalemPartileri, type KalemPartileri } from './partikural';
import { acikAdet, partiOf } from './planlama';
import { approveG2, closeWorkOrder, createWorkOrder, G2_ITEMS, g2IlkOnayGeri, g2Missing, g2No, G2_ROL_AD, loadWorkOrder, parseG2, releaseHold, saveG2, urunlerOf, type G2State } from './mfg';

// same-day ranges read "15.12.2026 12:32–13:02"; otherwise both full stamps
function span(a: string, b?: string) {
  const A = fmtDateTime(a), B = b ? fmtDateTime(b) : '';
  if (!B) return A;
  const [da, ta] = A.split(' '), [db, tb] = B.split(' ');
  return da === db && ta && tb ? `${da} ${ta}–${tb}` : <>{A} –<br />{B}</>;
}

export const durumTone = (v?: number) => (v === C(3) ? 'red' : v === C(4) || v === C(5) ? 'green' : v === C(2) ? 'blue' : v === C(1) ? 'amber' : 'grey') as 'red' | 'green' | 'blue' | 'amber' | 'grey';
const opTone = (o: Rec) => (o.k3_durum === C(3) ? (o._needKk && !o.k3_kkonay ? 'amber' : 'green') : o.k3_durum === C(1) ? 'blue' : 'grey') as 'green' | 'amber' | 'blue' | 'grey';

export default function IsEmirleri({ initialId }: { initialId?: string }) {
  const [view, setView] = useState<{ v: 'list' } | { v: 'new' } | { v: 'detail'; id: string }>(initialId ? { v: 'detail', id: initialId } : { v: 'list' });
  if (view.v === 'new') return <NewWorkOrder onDone={id => setView(id ? { v: 'detail', id } : { v: 'list' })} />;
  if (view.v === 'detail') return <Detail id={view.id} onBack={() => setView({ v: 'list' })} />;
  return <WorkOrderList onOpen={id => setView({ v: 'detail', id })} onNew={() => setView({ v: 'new' })} />;
}

function WorkOrderList({ onOpen, onNew }: { onOpen: (id: string) => void; onNew: () => void }) {
  const { byId } = useMasters();
  const [rows, setRows] = useState<Rec[] | null>(null);
  const [ops, setOps] = useState<Rec[]>([]);
  const [f, setF] = useState<'acik' | 'hepsi'>('acik');
  const [st, setSt] = useState<number | string | null>(null);
  const [err, setErr] = useState('');
  useEffect(() => {
    Promise.all([
      list(SET.isemri, { orderBy: ['createdon desc'], select: ['k3_isemriid', 'k3_iseno', 'k3_partino', 'k3_parcano', 'k3_parcaadi', 'k3_planlanan', 'k3_plabas', 'k3_plabit', 'k3_durum', 'k3_tur', 'k3_uretilen', 'k3_kabul', 'k3_hurda', '_k3_musteri_value', 'createdon'] }),
      list(SET.isemriop, { select: ['k3_isemriopid', '_k3_isemri_value', '_k3_operasyon_value', 'k3_durum', 'k3_kkonay', 'k3_ad', 'k3_sira'] }),
      list(SET.operasyon, { select: ['k3_operasyonid', 'k3_kkonay'] }),
    ]).then(([a, b, c]) => {
      const kk = new Set(c.filter(o => o.k3_kkonay).map(o => o.k3_operasyonid));
      setRows(a); setOps(b.map(o => ({ ...o, _needKk: kk.has(ref(o, 'k3_operasyon') ?? '') })));
    }).catch(e => setErr(e.message));
  }, []);
  const all = rows ?? [];
  const prog = useMemo(() => new Map(all.map(r => {
    const my = ops.filter(o => ref(o, 'k3_isemri') === r.k3_isemriid && o.k3_durum !== C(4));
    return [r.k3_isemriid, { done: my.filter(o => o.k3_durum === C(3)).length, n: my.length, kk: my.filter(o => o._needKk && o.k3_durum === C(3) && !o.k3_kkonay) }];
  })), [all, ops]);
  const isLate = (r: Rec) => !!r.k3_plabit && r.k3_plabit < today() && r.k3_durum < C(4);
  const acik = all.filter(r => r.k3_durum < C(5)); // closed (Kapandı) and cancelled are not open
  const cust = (r: Rec) => { const m = byId.get(ref(r, 'k3_musteri') ?? ''); return m ? `${m.k3_kod} ${m.k3_ad}` : ''; };
  const closed = all.filter(r => r.k3_durum === C(4) || r.k3_durum === C(5));
  const ur = closed.reduce((a, r) => a + (r.k3_uretilen ?? 0), 0), kb = closed.reduce((a, r) => a + (r.k3_kabul ?? 0), 0);
  const follow: FollowRow[] = [];
  for (const r of all) {
    const p = prog.get(r.k3_isemriid)!;
    const base = { title: r.k3_iseno, sub: cust(r), mid: r.k3_parcano, midSub: r.k3_parcaadi, right: `${r.k3_planlanan ?? ''} adet`, tarih: r.k3_plabit, onClick: () => onOpen(r.k3_isemriid) };
    if (r.k3_durum === C(3)) follow.push({ ...base, key: r.k3_isemriid + 'h', badge: { text: 'HOLD · NCR bekliyor', tone: 'red' } });
    if (isLate(r)) follow.push({ ...base, key: r.k3_isemriid + 'l', badge: { text: `${Math.round((Date.parse(today()) - Date.parse(r.k3_plabit)) / 864e5)} gün gecikti`, tone: 'red' } });
    if (r.k3_durum === C(0)) follow.push({ ...base, key: r.k3_isemriid + 'g', badge: { text: 'G2 onayı bekliyor', tone: 'amber' } });
    if (p.kk.length) follow.push({ ...base, key: r.k3_isemriid + 'k', badge: { text: `KK onayı bekliyor: ${p.kk.map(o => o.k3_sira / 10).join(', ')}. adım`, tone: 'amber' } });
    if (r.k3_durum === C(2) && p.n && p.done === p.n) follow.push({ ...base, key: r.k3_isemriid + 'c', badge: { text: 'Kapanış (D) bekliyor', tone: 'blue' } });
  }
  const cols: Col<Rec>[] = [
    { key: 'no', title: 'İş emri', value: r => r.k3_iseno, filter: 'text', hideMobileLabel: true, render: r => <><b>{r.k3_iseno}</b>{r.k3_tur !== C(0) && r.k3_tur != null && <> <Badge text={label(ISEMRI_TUR, r.k3_tur)} tone={r.k3_tur === C(1) ? 'red' : 'blue'} /></>}<div className="muted small">{partiAdi(r)}</div></> },
    { key: 'mus', title: 'Müşteri', value: cust, filter: 'select' },
    { key: 'parca', title: 'Parça', value: r => `${r.k3_parcano ?? ''} ${r.k3_parcaadi ?? ''}`, filter: 'text', render: r => <>{r.k3_parcano}<div className="muted small">{r.k3_parcaadi}</div></> },
    { key: 'adet', title: 'Miktar', value: r => r.k3_planlanan, align: 'right' },
    { key: 'bit', title: 'Plan', value: r => r.k3_plabit, nowrap: true, render: r => <>{fmtDate(r.k3_plabas)} –<br />{fmtDate(r.k3_plabit)}{isLate(r) && <> <Badge text="Gecikti" tone="red" /></>}</> },
    { key: 'ilr', title: 'İlerleme', value: r => { const p = prog.get(r.k3_isemriid)!; return p.n ? Math.round((100 * p.done) / p.n) : 0; },
      render: r => { const p = prog.get(r.k3_isemriid)!; return <div style={{ minWidth: 110 }}><div className="pbar"><i style={{ width: `${p.n ? (100 * p.done) / p.n : 0}%` }} /></div><span className="muted small">{p.done} / {p.n} adım</span></div>; } },
    { key: 'durum', title: 'Durum', value: r => label(ISEMRI_DURUM, r.k3_durum), filter: 'select', render: r => <Badge text={label(ISEMRI_DURUM, r.k3_durum)} tone={durumTone(r.k3_durum)} /> },
  ];
  return (
    <div className="page wide">
      <div className="page-head"><div><h1>İş emirleri</h1><p className="muted small">Planlama · FR-MFG-001</p></div><button className="primary" onClick={onNew}>+ Yeni iş emri</button></div>
      {err && <div className="card err">{err}</div>}
      {!rows && !err && <div className="loading">Yükleniyor…</div>}
      {rows && <>
        <SummaryCards items={[
          { label: 'Açık iş emri', value: String(acik.length), sub: `${acik.reduce((a, r) => a + (r.k3_planlanan ?? 0), 0)} adet planlı`, tone: 'blue', onClick: () => { setF('acik'); setSt(null); } },
          { label: 'Üretimde', value: String(all.filter(r => r.k3_durum === C(2)).length), sub: `${all.filter(r => r.k3_durum === C(1)).length} serbest, başlamadı`, tone: 'purple', onClick: () => setSt(label(ISEMRI_DURUM, C(2))) },
          { label: 'HOLD / gecikmiş', value: `${all.filter(r => r.k3_durum === C(3)).length} / ${all.filter(isLate).length}`, sub: 'NCR veya plan aşımı', tone: all.some(r => r.k3_durum === C(3) || isLate(r)) ? 'red' : 'green' },
          { label: 'İlk seferde doğru (FPY)', value: ur ? `%${Math.round((100 * kb) / ur)}` : '—', sub: `${closed.length} kapanmış iş emri · ${kb}/${ur} adet`, tone: 'green' },
        ]} />
        <div className="dash2">
          <FollowUp rows={follow} head={['İş emri', 'Parça', 'Miktar']} />
          <StatusSplit rows={ISEMRI_DURUM.map((t, i) => ({ key: t, label: t, tone: durumTone(C(i)), count: all.filter(r => r.k3_durum === C(i)).length }))} active={st} onPick={k => { setSt(k); if (k) setF('hepsi'); }} />
        </div>
        <DataGrid rows={all} cols={cols} rowKey={r => r.k3_isemriid} onRow={r => onOpen(r.k3_isemriid)} file="is-emirleri" search="İş emri, müşteri, parça ara…"
          pre={r => (f === 'hepsi' || r.k3_durum < C(5)) && (!st || label(ISEMRI_DURUM, r.k3_durum) === st)}
          extra={<div className="chips"><button className={f === 'acik' ? 'on' : ''} onClick={() => setF('acik')}>Açık</button><button className={f === 'hepsi' ? 'on' : ''} onClick={() => setF('hepsi')}>Hepsi</button></div>} />
      </>}
    </div>
  );
}

/** Yeni iş emrinin adımı; sırası listedeki yeridir. `ek`: rotada yok, elle eklendi. */
type Adim = { key: string; op: Rec; dahil: boolean; opsiyonel?: boolean; ek?: boolean };
function NewWorkOrder({ onDone }: { onDone: (id?: string) => void }) {
  const { byId } = useMasters();
  const { busy, run } = useAction();
  const [lines, setLines] = useState<{ sk: Rec; sip: Rec; kalan: number }[] | null>(null);
  const [rotas, setRotas] = useState<Rec[]>([]);
  const [pick, setPick] = useState<{ sk: Rec; sip: Rec } | null>(null);
  const [rota, setRota] = useState('');
  const [steps, setSteps] = useState<Adim[]>([]);
  const [ops, setOps] = useState<Rec[]>([]);
  const [ekle, setEkle] = useState<string[]>([]);
  const [f, setF] = useState({ parcaadi: '', tur: C(0), plabas: today(), plabit: '', talimat: '', adet: '', ilk: '' });
  const [kp, setKp] = useState<KalemPartileri | null>(null);
  useEffect(() => {
    Promise.all([
      listAll(SET.sipariskalemi, { orderBy: ['createdon desc'] }), listAll(SET.siparis, {}),
      listAll(SET.isemri, { filter: `k3_durum ne ${C(6)}`, select: ['k3_isemriid', '_k3_sipariskalemi_value', 'k3_planlanan', 'k3_durum', 'k3_partino'] }), list(SET.rota, { filter: 'k3_aktif eq true' }),
    ]).then(([sk, sp, ie, ro]) => {
      const sipById = new Map(sp.map(s => [s.k3_siparisid, s]));
      setLines(sk.map(k => ({ sk: k, sip: sipById.get(ref(k, 'k3_siparis')!)!, kalan: acikAdet(k.k3_miktar ?? 0, ie.filter(x => ref(x, 'k3_sipariskalemi') === k.k3_sipariskalemiid).map(partiOf)) })).filter(x => x.sip && x.kalan > 0 && x.sip.k3_durum !== C(5)));
      setRotas(ro); if (ro[0]) setRota(ro[0].k3_rotaid);
    });
  }, []);
  useEffect(() => {
    if (!rota) return;
    Promise.all([list(SET.rotaadimi, { filter: `_k3_rota_value eq ${rota}`, orderBy: ['k3_sira asc'] }), list(SET.operasyon, {})]).then(([ad, ops]) => {
      const byOp = new Map(ops.map(o => [o.k3_operasyonid, o]));
      setOps([...ops].sort((a, b) => (a.k3_sira ?? 0) - (b.k3_sira ?? 0)));
      setSteps(ad.filter(a => byOp.has(ref(a, 'k3_operasyon')!)).map(a => ({ key: a.k3_rotaadimiid, op: byOp.get(ref(a, 'k3_operasyon')!)!, dahil: !a.k3_opsiyonel, opsiyonel: !!a.k3_opsiyonel })));
    });
  }, [rota]);
  if (!lines) return <Yukleniyor />;
  if (!pick) return (
    <div className="page">
      <div className="page-head"><h1>Yeni iş emri</h1><button className="link" onClick={() => onDone()}>Vazgeç</button></div>
      <p className="muted">İş emri açılacak sipariş kalemini seçin. Bir kalem birden çok iş emrine (parti) bölünebilir; partilerin toplamı sipariş adedini aşamaz.</p>
      <Picker items={lines} placeholder="Sipariş no, parça no veya müşteri ara" onPick={p => { setPick(p); setKp(null); setF(x => ({ ...x, plabit: p.sk.k3_termin ?? '', adet: String(p.kalan), ilk: '', plabas: p.sk.k3_planbas ?? today() })); kalemPartileri(p.sk.k3_sipariskalemiid).then(setKp).catch(() => undefined); }}
        text={x => `${x.sip.k3_siparisno} · Lot ${String(x.sk.k3_lot).padStart(3, '0')} · ${x.sk.k3_musteriparcano ?? ''}`}
        sub={x => `${byId.get(ref(x.sip, 'k3_musteri')!)?.k3_ad ?? ''} · ${x.kalan === x.sk.k3_miktar ? '' : `${x.kalan} / `}${x.sk.k3_miktar} adet${x.kalan === x.sk.k3_miktar ? '' : ' açılmadı'} · termin ${fmtDate(x.sk.k3_termin)}${x.sip.k3_g1onay ? '' : ' · G1 bekliyor'}`} />
    </div>
  );
  const tasi = (i: number, yon: number) => setSteps(s => { const n = [...s], j = i + yon; if (j < 0 || j >= n.length) return s; [n[i], n[j]] = [n[j], n[i]]; return n; });
  const topluEkle = () => { setSteps(s => [...s, ...ops.filter(o => ekle.includes(o.k3_operasyonid)).map(op => ({ key: crypto.randomUUID(), op, dahil: true, ek: true }))]); setEkle([]); };
  const save = () => run(async () => {
    if (!f.parcaadi.trim()) throw new Error('Parça adı yazılmalı.');
    if (!rota) throw new Error('Rota seçilmeli.');
    if (!steps.some(s => s.dahil)) throw new Error('En az bir proses adımı işaretlenmeli.');
    const id = await createWorkOrder({ ...pick, rotaId: rota, steps, parcaadi: f.parcaadi, tur: f.tur, plabas: f.plabas, plabit: f.plabit, talimat: f.talimat, adet: sayiOku(f.adet, 'Bu partinin adedi') ?? NaN, ilkUrun: f.ilk || undefined }, byId);
    onDone(id); return 'İş emri açıldı. G2 kontrol listesini doldurun.';
  });
  return (
    <div className="page">
      <div className="page-head"><h1>Yeni iş emri</h1><button className="link" onClick={() => setPick(null)}>← Kalem seçimi</button></div>
      <div className="card">
        <div className="kv"><span>Sipariş / lot</span><b>{pick.sip.k3_siparisno} · Lot {String(pick.sk.k3_lot).padStart(3, '0')}</b></div>
        <div className="kv"><span>Müşteri parça no / rev.</span><b>{pick.sk.k3_musteriparcano} {pick.sk.k3_teknikresimrev}</b></div>
        <div className="kv"><span>Sipariş miktarı</span><b>{pick.sk.k3_miktar} adet</b></div>
        <PartiListe skId={pick.sk.k3_sipariskalemiid} miktar={pick.sk.k3_miktar ?? 0} />
        {!pick.sip.k3_g1onay && <p className="warn small">Bu siparişte G1 sözleşme onayı yok. İş emri açılabilir ama G2 üretime izni verilemez.</p>}
      </div>
      <div className="grid2">
        <Field label="Bu partinin adedi" hint="Kalanı sonra ayrı iş emriyle açabilirsiniz"><input inputMode="numeric" value={f.adet} onChange={e => setF({ ...f, adet: e.target.value })} /></Field>
        <Field label="İlk ürün ID" hint="Ürünler buradan başlayarak sırayla bağlanır"><Ara value={f.ilk} onChange={v => setF({ ...f, ilk: v })} placeholder="Boştaki en küçük numara" secenekler={[...(kp?.bos ?? [])].sort((a, b) => a.kod.localeCompare(b.kod)).map(u => ({ id: u.kod, ad: u.kod }))} /></Field>
        <Field label="Parça adı"><input value={f.parcaadi} onChange={e => setF({ ...f, parcaadi: e.target.value })} placeholder="Ör. Backcover, STD" /></Field>
        <Field label="Rota"><select value={rota} onChange={e => setRota(e.target.value)}>{rotas.map(r => <option key={r.k3_rotaid} value={r.k3_rotaid}>{r.k3_ad}</option>)}</select></Field>
        <Field label="Planlanan başlangıç"><input type="date" value={f.plabas} onChange={e => setF({ ...f, plabas: e.target.value })} /></Field>
        <Field label="Planlanan bitiş"><input type="date" value={f.plabit} onChange={e => setF({ ...f, plabit: e.target.value })} /></Field>
      </div>
      <Field label="İş emri türü"><Choice options={ISEMRI_TUR} value={f.tur} onChange={v => setF({ ...f, tur: v })} /></Field>
      <h2>Proses adımları</h2>
      <p className="muted small">Uygulanmayacak adımların işaretini kaldırın; bu adımlar iş emrinde "Uygulanmadı" olarak gerekçesiyle kaydedilir. Sırayı oklarla değiştirin; rotada olmayan operasyonları alttan ekleyin.</p>
      <div className="table-wrap"><table>
        <thead><tr><th></th><th>Adım</th><th>Operasyon</th><th>İş talimatı</th><th>KK onayı</th><th>Sıra</th></tr></thead>
        <tbody>{steps.map((s, i) => (
          <tr key={s.key}>
            <td><input type="checkbox" checked={s.dahil} onChange={e => setSteps(steps.map((x, j) => (j === i ? { ...x, dahil: e.target.checked } : x)))} /></td>
            <td>{i + 1}</td><td>{s.op?.k3_ad}{s.ek && <> <Badge text="Eklendi" tone="blue" /></>}{s.opsiyonel && <span className="muted small"> (uygulanıyorsa)</span>}</td>
            <td>{s.op?.k3_wi}</td><td>{s.op?.k3_kkonay ? 'Gerekli' : ''}{s.op?.k3_kur ? ' · Kür C1–C2' : ''}</td>
            <td><div className="chips"><button aria-label="Yukarı taşı" disabled={!i} onClick={() => tasi(i, -1)}>↑</button><button aria-label="Aşağı taşı" disabled={i === steps.length - 1} onClick={() => tasi(i, 1)}>↓</button>{s.ek && <button aria-label="Kaldır" onClick={() => setSteps(steps.filter(x => x !== s))}>✕</button>}</div></td>
          </tr>
        ))}</tbody>
      </table></div>
      <details className="card">
        <summary>Operasyon ekle (birden çok seçebilirsiniz)</summary>
        {ops.map(o => <label key={o.k3_operasyonid} className="check"><input type="checkbox" checked={ekle.includes(o.k3_operasyonid)} onChange={e => setEkle(e.target.checked ? [...ekle, o.k3_operasyonid] : ekle.filter(x => x !== o.k3_operasyonid))} /> {o.k3_ad} <span className="muted small">{o.k3_wi}</span></label>)}
        <button className="secondary" disabled={!ekle.length} onClick={topluEkle}>Seçilenleri sona ekle{ekle.length ? ` (${ekle.length})` : ''}</button>
      </details>
      <Field label="Uygulama talimatı ve işe özel açıklamalar"><textarea rows={3} value={f.talimat} onChange={e => setF({ ...f, talimat: e.target.value })} /></Field>
      <div className="sticky-bar"><button className="primary" disabled={busy} onClick={save}>{busy ? 'Açılıyor…' : 'İş emrini aç'}</button></div>
    </div>
  );
}

function Detail({ id, onBack }: { id: string; onBack: () => void }) {
  const { byId } = useMasters();
  const go = useNav();
  const me = useMe();
  const { busy, run } = useAction();
  const [d, setD] = useState<Awaited<ReturnType<typeof loadWorkOrder>> & { sip?: Rec; sk?: Rec; urun: Rec[]; ist: Map<string, Rec>; lots: Map<string, Rec>; har: Map<string, string> } | null>(null);
  const u = useUser(), admin = useAdmin(u);
  const [g2, setG2] = useState<G2State>({});
  const [g2Bak, setG2Bak] = useState(false); // Kaydet'ten sonra boş kanıtlar kırmızı
  const [hold, setHold] = useState('');
  const [res, setRes] = useState<Record<string, number>>({});
  const [not, setNot] = useState('');
  const [g2Ger, setG2Ger] = useState('');
  const [print, setPrint] = useState<'' | 'kart' | 'etiket'>('');
  const [mzl, setMzl] = useState<IeIhtiyac | null>(null);
  const [mzErr, setMzErr] = useState('');
  /** `g2Koru`: ekrandaki kaydedilmemiş G2 girişleri silinmesin. */
  const load = useCallback(async (g2Koru = false) => {
    const w = await loadWorkOrder(id);
    const hids = w.tk.map(t => ref(t, 'k3_hmhareket')).filter((x): x is string => !!x);
    const [sk, sip, urun, ist, lots, har] = await Promise.all([
      ref(w.ie, 'k3_sipariskalemi') ? get(SET.sipariskalemi, ref(w.ie, 'k3_sipariskalemi')!, ['k3_sipariskalemiid', 'k3_miktar', 'k3_k3satir', 'k3_oncelik']) : Promise.resolve(undefined),
      ref(w.ie, 'k3_siparis') ? get(SET.siparis, ref(w.ie, 'k3_siparis')!) : Promise.resolve(undefined), urunlerOf(id), list(SET.istasyon, {}),
      w.tk.length ? list(SET.hmlot, { filter: w.tk.map(t => `k3_hmlotid eq ${ref(t, 'k3_hmlot')}`).join(' or ') }) : Promise.resolve([]),
      hids.length ? listByIds(SET.hmhareket, 'k3_hmhareketid', hids, { select: ['k3_hmhareketid', 'k3_hareketno'] }) : Promise.resolve([]),
    ]);
    setD({ ...w, sip, sk, urun, ist: new Map(ist.map(s => [s.k3_istasyonid, s])), lots: new Map(lots.map(l => [l.k3_hmlotid, l])), har: new Map(har.map(h => [h.k3_hmhareketid, h.k3_hareketno])) });
    if (!g2Koru) setG2(parseG2(w.ie.k3_g2kontrol));
    if (!w.ie.k3_bomkontrol) return;
    try {
      const v = await isemriIhtiyaci(w.ie, byId); setMzl(v); setMzErr('');
      if (!w.ie.k3_g2onay && !w.ie.k3_g2onaylayan && !w.ie.k3_g2kaliteonaylayan && v.kopya.length) { // 4: BOM önerisi · 7: stok ve lot kayıtlarından otomatik
        const mk = malzemeKaniti(v.satirlar, v.stokLotlari, { bugun: today(), bitis: w.ie.k3_plabit ?? undefined, ad: z => byId.get(z)?.k3_ad ?? '', tarih: fmtDate });
        setG2(g => { const oner = (n: number, k: string) => (k && !g[n]?.k?.trim() ? { [n]: { d: g[n]?.d ?? ('B' as const), k } } : {}); 
          const ad = bomAdi(v.bomlar[0]), eskiAd = /^BOM-\S+ v\d+$/.test(g[4]?.k?.trim() ?? '') && g[4].k.trim() !== ad; // yalnız önceki öneriyse yenile
          return { ...g, ...oner(4, ad), ...(eskiAd ? { 4: { ...g[4], k: ad } } as G2State : {}), ...(v.satirlar.length && (!g[7]?.k?.trim() || g[7].oto === g[7].k) ? { 7: { ...mk, oto: mk.k } } as G2State : {}) }; });
      }
    } catch (e) { setMzl(null); setMzErr((e as Error).message); }
  }, [id, byId]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { if (!print) return; const t = setTimeout(() => { window.print(); setPrint(''); }, 300); return () => clearTimeout(t); }, [print]);
  if (!d) return <Yukleniyor />;
  const { ie, ops, tk, cy, sip, urun } = d;
  const m = byId.get(ref(ie, 'k3_musteri') ?? '');
  const applicable = ops.filter(o => o.k3_durum !== C(4));
  const done = applicable.filter(o => o.k3_durum === C(3)).length;
  const allDone = applicable.length > 0 && done === applicable.length;
  const setItem = (n: number, p: Partial<{ d: 'T' | 'B' | 'UD'; k: string }>) => setG2({ ...g2, [n]: Object.assign({ d: 'B' as const, k: '' }, g2[n], p, { oto: undefined }) });
  const missing = g2Missing(g2);
  const ilkOnay = !ie.k3_g2onay && (ie.k3_g2onaylayan || ie.k3_g2kaliteonaylayan); // liste ikinci onaya kadar kilitli
  const eksikMz = (mzl?.satirlar ?? []).filter(s => s.ayrilan + s.stok < s.miktar).map(s => s.malzeme);
  const fpy = ie.k3_uretilen ? (100 * (ie.k3_kabul ?? 0)) / ie.k3_uretilen : null;

  return (
    <div className="page wide">
      <div className="page-head"><button className="link" onClick={onBack}>← İş emirleri</button></div>
      <div className="trace-head">
        <div><span className="muted small">İş emri{ie.k3_partino ? ` · ${partiAdi(ie)}` : ''}</span><h2>{ie.k3_iseno} <Badge text={label(ISEMRI_DURUM, ie.k3_durum)} tone={durumTone(ie.k3_durum)} /></h2></div>
        <div className="actions">
          <button className="secondary" onClick={() => setPrint('kart')}>Yolculuk kartı yazdır</button>
          {urun.length > 0 && <button className="secondary" onClick={() => setPrint('etiket')}>Ürün etiketlerini yazdır ({urun.length})</button>}
          {ie.k3_g2onay && ie.k3_durum < C(4) && <button className="primary" onClick={() => go({ page: 'uretim', id })}>Operatör ekranında aç</button>}
        </div>
      </div>
      <div className="stat-row">
        <div className="stat"><span className="stat-label">Müşteri / sipariş</span><b>{m?.k3_kod} {m?.k3_ad}</b><span className="stat-sub">{sip?.k3_siparisno} · PO {sip?.k3_musteripono}</span></div>
        <div className="stat"><span className="stat-label">Parça</span><b>{ie.k3_parcano} {ie.k3_parcarev}</b><span className="stat-sub">{ie.k3_parcaadi}</span></div>
        <div className="stat"><span className="stat-label">Miktar / plan</span><b>{ie.k3_planlanan} adet · {label(ISEMRI_TUR, ie.k3_tur)}</b><span className="stat-sub">{fmtDate(ie.k3_plabas)} – {fmtDate(ie.k3_plabit)}</span></div>
        <div className="stat"><span className="stat-label">İlerleme</span><b>{done} / {applicable.length} adım</b><div className="pbar"><i style={{ width: `${applicable.length ? (100 * done) / applicable.length : 0}%` }} /></div></div>
      </div>
      {ie.k3_talimat && <div className="card"><b>İşe özel talimat</b><p style={{ whiteSpace: 'pre-wrap', margin: '6px 0 0' }}>{ie.k3_talimat}</p></div>}

      {d.sk && (
        <section className="card">
          <h2>Sipariş kaleminin partileri</h2>
          <PartiListe key={`${ie.k3_planlanan}-${ie.k3_durum}`} skId={d.sk.k3_sipariskalemiid} miktar={d.sk.k3_miktar ?? 0} aktif={id} />
          {[C(0), C(1)].includes(ie.k3_durum) && urun.length > 1 && !tk.length && ops.every(o => [C(0), C(4)].includes(o.k3_durum)) && <PartiBol key={`b${ie.k3_planlanan}`} ie={ie} urun={urun} onDone={() => load()} />}
        </section>
      )}
      {[C(0), C(1)].includes(ie.k3_durum) && <PlanTarih key={`p${ie.k3_plabas}${ie.k3_plabit}`} ie={ie} onDone={() => load(true)} />}

      {/* Malzeme listesi (BOM) ve ihtiyaç */}
      <section className="card">
        <h2>Malzeme listesi ve durumu</h2>
        {!ie.k3_bomkontrol ? <p className="muted">Bu iş emri BOM kontrolünden önce açıldı.</p> : mzErr ? <p className="warn small">Malzeme ihtiyacı okunamadı: {mzErr}</p> : !mzl ? <p className="muted small">Hesaplanıyor…</p> : <>
          {mzl.kopya.length ? <p className="small">İş emrine alınan liste: <button className="link" onClick={() => go({ page: 'bom', id: mzl.bomlar[0].k3_bomid })}>{bomAdi(mzl.bomlar[0])}</button></p>
            : <p className="warn small">{mzl.bomlar.length ? `Malzeme listesi iş emrine alınmamış (yürürlükte: ${bomAdi(mzl.bomlar[0])}).` : 'Yürürlükte BOM yok; G2 verilemez.'}</p>}
          {mzl.yeniVersiyon && <p className="warn small">{ie.k3_g2onay ? `Yeni versiyon yürürlükte (${bomAdi(mzl.yeniVersiyon)}); G2 verildiği için bu iş emrinin listesi değişmez.` : `Yeni versiyon yürürlükte: ${bomAdi(mzl.yeniVersiyon)}. G2 için listeyi yenileyin.`}</p>}
          {ie.k3_durum < C(4) && <IhtiyacTablo veri={mzl} onTalep={() => go({ page: 'satinalma', q: `new?isemri=${id}` })} />}
          {ie.k3_g2onay && [C(1), C(2), C(3)].includes(ie.k3_durum) && mzl.satirlar.length > 0 && mzl.satirlar.every(s => !s.ayrilan) && <p className="warn small">Bu iş emrine ayrılmış malzeme yok (G2, ayırma özelliğinden önce verilmiş veya ayrılan stok artık uygun değil).</p>}
          {ie.k3_durum === C(0) && eksikMz.length > 0 && <Aktarma ie={ie} malzemeler={eksikMz} onDone={() => load(true)} />}
          {!ie.k3_g2onay && ie.k3_durum === C(0) && (mzl.bomlar.length > 0) && <button className="secondary" disabled={busy} onClick={() => run(async () => { const b = await bomuIsEmrineAl(id, byId); await load(true); return `${bomAdi(b)} iş emrine alındı`; })}>BOM'u iş emrine al</button>}
        </>}
      </section>

      {/* G2 gate */}
      {!ie.k3_g2onay ? (
        <section className="card">
          <h2>G2 · Üretime izin kontrolü <span className="muted small">FR-MFG-001-01</span></h2>
          <p className="muted small">Her satır için "Tamam" ise kanıt no, "UD" ise gerekçe yazın. "Bekliyor" kalan satır G2'yi bloke eder. G1: {sip?.k3_g1onay ? <Badge text="Verildi" tone="green" /> : <Badge text="Bekliyor" tone="red" />}</p>
          <div className="g2">
            {G2_ITEMS.map(i => (
              <div key={i.n} className="g2-row" data-alan={`madde ${g2No(i.n)}`}>
                <div><b>{g2No(i.n)}. {i.t}</b><span className="muted small">{i.ref}{g2[i.n]?.oto ? ' · stok ve lot kayıtlarından otomatik dolduruldu, değiştirebilirsiniz' : ''}</span></div>
                <div className="chips">{(['T', 'B', 'UD'] as const).map(x => <button key={x} className={(g2[i.n]?.d ?? 'B') === x ? 'on' : ''} onClick={() => setItem(i.n, { d: x })} disabled={!!ilkOnay}>{x === 'T' ? 'Tamam' : x === 'B' ? 'Bekliyor' : 'UD'}</button>)}</div>
                {i.n === 7 ? <textarea rows={3} className={g2Bak && !g2[7]?.k?.trim() ? 'bos' : ''} disabled={!!ilkOnay} placeholder={g2[7]?.d === 'UD' ? 'Gerekçe ve yetkili' : 'Kanıt no / açıklama'} value={g2[7]?.k ?? ''} onChange={e => setItem(7, { k: e.target.value })} />
                  : <input className={g2Bak && !g2[i.n]?.k?.trim() ? 'bos' : ''} disabled={!!ilkOnay} placeholder={g2[i.n]?.d === 'UD' ? 'Gerekçe ve yetkili' : 'Kanıt no / açıklama'} value={g2[i.n]?.k ?? ''} onChange={e => setItem(i.n, { k: e.target.value })} />}
              </div>
            ))}
          </div>
          <p className="muted small">G2 iki onayla verilir: operasyon kaynakları, kalite teknik uygunluğu onaylar (QP-MFG-001 §3.4). İkinci onayla malzeme bu iş emrine ayrılır.</p>
          {ilkOnay && <p className="small"><Badge text={ie.k3_g2onaylayan ? `Operasyon onayladı: ${ie.k3_g2onaylayan}` : `Kalite onayladı: ${ie.k3_g2kaliteonaylayan}`} tone="blue" /> {fmtDateTime(ie.k3_g2zaman ?? ie.k3_g2kalitezaman)} · {ie.k3_g2onaylayan ? 'Kalite' : 'Operasyon'} onayı bekleniyor. Liste kilitli.</p>}
          {!!mzl?.etkilenen.length && <><EtkiListesi etki={mzl.etkilenen} baslik="Bu G2 verilirse sırada önde olan şu işler eksiğe düşer" /><Field label="G2'yi öne alma gerekçesi *"><input value={g2Ger} onChange={e => setG2Ger(e.target.value)} /></Field></>}
          <div className="actions">
            <button className="secondary" disabled={busy || !!ilkOnay} onClick={() => run(async () => { setG2Bak(true); await saveG2(ie, g2); const bos = G2_ITEMS.filter(i => !g2[i.n]?.k?.trim()).length; return `Kontrol listesi kaydedildi${bos ? `; ${bos} kanıt / açıklama alanı boş (kırmızı)` : ''}`; })}>Kaydet</button>
            {(['op', 'kalite'] as const).filter(r => !(r === 'op' ? ie.k3_g2onaylayan : ie.k3_g2kaliteonaylayan)).map(r => <button key={r} className="primary" disabled={busy || !sip?.k3_g1onay || (!!mzl?.etkilenen.length && !g2Ger.trim())} onClick={() => run(async () => { setG2Bak(true); const t = await approveG2(ie, r, g2, me, byId, g2Ger); setG2Ger(''); await load(); return t ? 'G2 verildi. Malzeme ayrıldı, iş emri üretime serbest.' : `${G2_ROL_AD[r]} onayı kaydedildi. Diğer onay bekleniyor.`; })}>G2 {G2_ROL_AD[r].toLocaleLowerCase('tr')} onayı ver</button>)}
            {ilkOnay && <button className="link" disabled={busy} onClick={() => run(async () => { await g2IlkOnayGeri(id, me); await load(); return 'İlk onay geri alındı'; })}>Onayı geri al</button>}
            {missing.length > 0 && <span className="muted small">Eksik: {missing.map(x => g2No(x.n)).join(', ')}</span>}
          </div>
          <AdminOnay admin={admin} busy={busy} ne="Bekleyen G2 onayları geçilir ve malzeme ayrılır. Eksik madde ve yetersiz stok yine engeller." onGec={ger => run(async () => {
            setG2Bak(true); const not = await adminNotu(u, ger, 'G2 onayları beklenmeden geçildi');
            await approveG2(ie, ie.k3_g2onaylayan ? 'kalite' : 'op', g2, me, byId, g2Ger, not); setG2Ger(''); await load(); return 'G2 verildi. Malzeme ayrıldı, iş emri üretime serbest.'; })} />
        </section>
      ) : <p className="muted small">G2 üretime izin: {ie.k3_g2kaliteonaylayan ? `operasyon ${ie.k3_g2onaylayan} (${fmtDateTime(ie.k3_g2zaman)}), kalite ${ie.k3_g2kaliteonaylayan} (${fmtDateTime(ie.k3_g2kalitezaman)})` : `${ie.k3_g2onaylayan} · ${fmtDateTime(ie.k3_g2zaman)}`}</p>}

      {ie.k3_durum === C(3) && (
        <section className="card err">
          <h2>HOLD</h2>
          <p>Ürün ID'ler beklemede. {ref(ie, 'k3_holdncr') ? <>İlgili NCR'de MRB kararı (gerekiyorsa müşteri onayı) verilmeden devam edilemez. <button className="link" onClick={() => go({ page: 'ncr', id: ref(ie, 'k3_holdncr') })}>NCR'yi aç</button></> : 'Kalite kararı olmadan devam edilemez.'}</p>
          <Field label="Not (kalite kararı / referans)"><input value={hold} onChange={e => setHold(e.target.value)} /></Field>
          <button className="primary" disabled={busy} onClick={() => run(async () => { await releaseHold(ie, hold, me); await load(); return 'HOLD kaldırıldı'; })}>HOLD'u kaldır</button>
        </section>
      )}

      <h2>C · Proses adımları ve onaylar</h2>
      <div className="table-wrap"><table className="fit">
        <thead><tr><th>Adım</th><th>Operasyon / iş talimatı</th><th>İstasyon</th><th>Zaman</th><th>Operatör</th><th>KK onayı</th><th>Durum</th></tr></thead>
        <tbody>{ops.map(o => {
          const st = d.ist.get(ref(o, 'k3_istasyon') ?? '');
          return (
            <tr key={o.k3_isemriopid} className={o.k3_durum === C(4) ? 'muted' : ''}>
              <td>{o.k3_sira / 10}</td>
              <td><b>{o.k3_ad}</b><div className="muted small">{o.k3_wi}</div>{o.k3_gozlem && <div className="muted small">{o.k3_gozlem}</div>}</td>
              <td>{st ? <>{st.k3_kod}<div className="muted small">{st.k3_ad}</div></> : ''}</td>
              <td className="nowrap-sm">{o.k3_baslangic && <>{span(o.k3_baslangic, o.k3_bitis)}{o.k3_suredk != null && o.k3_durum === C(3) && <div className="muted small">{o.k3_suredk} dk</div>}</>}</td>
              <td data-l="Operatör: ">{o.k3_operator}</td>
              <td data-l="KK onayı: ">{o._needKk ? (o.k3_kkonay ? <span>{o.k3_kkonaylayan}<br /><span className="muted small">{fmtDateTime(o.k3_kkzaman)}</span></span> : <Badge text="Gerekli" tone="amber" />) : ''}</td>
              <td><Badge text={label(OP_DURUM, o.k3_durum)} tone={opTone(o)} /></td>
            </tr>
          );
        })}</tbody>
      </table></div>

      <h2>B · Malzeme kullanım kaydı</h2>
      {tk.length ? (
        <div className="table-wrap"><table className="clickable-rows fit">
          <thead><tr><th>HM lotu / üretici lotu</th><th>Malzeme</th><th>Miktar</th><th>SKT</th><th>Toplam out-time</th><th>Operasyon</th><th>Kaydeden / zaman</th></tr></thead>
          <tbody>{tk.map(t => {
            const l = d.lots.get(ref(t, 'k3_hmlot') ?? ''); const mz = byId.get(ref(l ?? {}, 'k3_malzeme') ?? '');
            const op = ops.find(o => o.k3_isemriopid === ref(t, 'k3_isemriop'));
            return (
              <tr key={t.k3_tuketimid} onClick={() => l && go({ page: 'iz', q: l.k3_hmlotno })}>
                <td><b>{l?.k3_hmlotno}</b><div className="muted small">{l?.k3_ureticilotu}</div></td><td>{mz?.k3_ad}</td><td>{fmtNum(t.k3_miktar)}</td><td>{fmtDate(l?.k3_skt)}</td>
                <td>{t.k3_outtimetoplam} dk{mz?.k3_outtimelimitsaat ? ` / ${mz.k3_outtimelimitsaat * 60}` : ''}</td><td>{op?.k3_ad}</td><td>{t.k3_operator}<br /><span className="muted small">{fmtDateTime(t.k3_zaman)}</span></td>
              </tr>
            );
          })}</tbody>
        </table></div>
      ) : <p className="muted">Henüz malzeme kullanımı yok. Operatör ekranında lot okutulunca burada görünür.</p>}

      <h2>C1–C2 · Kür çevrimleri</h2>
      {cy.length ? (
        <div className="table-wrap"><table className="fit">
          <thead><tr><th>CY no / zaman</th><th>Ekipman / DAQ</th><th>Reçete</th><th>Sıcaklık hedef (alt–üst) / süre</th><th>Basınç / vakum</th><th>Karar</th></tr></thead>
          <tbody>{cy.map(c => (<Fragment key={c.k3_kurcevrimiid}>
            <tr>
              <td><b>{c.k3_cyno}</b>{!c._ana && <div className="muted small">Ortak çevrim</div>}<div className="muted small">{fmtDateTime(c.k3_baslangic)} – {fmtDateTime(c.k3_bitis)}</div></td><td>{d.ist.get(ref(c, 'k3_ekipman') ?? '')?.k3_ad}<br /><span className="muted small">{d.ist.get(ref(c, 'k3_daq') ?? '')?.k3_ad} {c.k3_daqdosya}</span></td>
              <td>{c.k3_recete}</td><td>{fmtNum(c.k3_sicaklikhedef)} °C ({fmtNum(c.k3_sicaklikalt)}–{fmtNum(c.k3_sicaklikust)})<div className="muted small">{c.k3_surehedef} dk</div></td>
              <td>{c.k3_basinc} / {c.k3_vakum}</td>
              <td><Badge text={label(CEVRIM_SONUC, c.k3_sonuc)} tone={c.k3_sonuc === C(1) ? 'green' : c.k3_sonuc === C(0) ? 'grey' : 'red'} />{c.k3_sapma && <div className="muted small">{c.k3_sapma}</div>}</td>
            </tr>
            <tr><td colSpan={6}><span className="muted small">Çevrime giren ürünler</span><CevrimKapsami cy={c} /></td></tr>
          </Fragment>
          ))}</tbody>
        </table></div>
      ) : <p className="muted">Kür çevrimi kaydı yok.</p>}

      <KaliteIe ie={ie} />

      <h2>D · Kalite kontrol özeti</h2>
      {ie.k3_durum >= C(4) ? (
        <div className="stat-row">
          <div className="stat"><span className="stat-label">Üretilen</span><span className="stat-value">{ie.k3_uretilen}</span></div>
          <div className="stat"><span className="stat-label">Kabul</span><span className="stat-value">{ie.k3_kabul}</span><span className="stat-sub">İlk seferde doğru {fpy == null ? '—' : fmtNum(fpy, 1)}%</span></div>
          <div className="stat"><span className="stat-label">Ret / yeniden işleme</span><span className="stat-value">{ie.k3_red}</span></div>
          <div className="stat"><span className="stat-label">Hurda</span><span className="stat-value">{ie.k3_hurda}</span><span className="stat-sub">Fire {ie.k3_uretilen ? fmtNum((100 * (ie.k3_hurda ?? 0)) / ie.k3_uretilen, 1) : '—'}%</span></div>
        </div>
      ) : allDone ? (
        <section className="card">
          <p className="muted small">Her ürün ID için sonucu seçin. Sayılar bu seçimden hesaplanır.</p>
          <div className="g2">{urun.map(u => (
            <div key={u.k3_urunid} className="g2-row">
              <b>{u.k3_urunkodu}</b>
              <Choice options={URUN_DURUM.slice(3, 6)} value={res[u.k3_urunid] == null ? undefined : res[u.k3_urunid] - 3} onChange={v => setRes({ ...res, [u.k3_urunid]: v + 3 })} />
              <span />
            </div>
          ))}</div>
          <Field label="Kalite değerlendirmesi / rapor referansları"><textarea rows={2} value={not} onChange={e => setNot(e.target.value)} /></Field>
          <button className="primary" disabled={busy || urun.some(u => res[u.k3_urunid] == null)} onClick={() => run(async () => { await closeWorkOrder(ie, ops, urun, res, not, me, byId); await load(); return 'Üretim tamamlandı'; })}>Üretimi tamamla</button>
        </section>
      ) : <p className="muted">Tüm adımlar tamamlanınca ürün ID bazında sonuç girilir.</p>}

      {ie.k3_kalitenot && <><h2>İş emri geçmişi ve kalite notu</h2><p className="pre small">{ie.k3_kalitenot}</p></>}

      <h2>Bu iş emrinin ürün ID'leri</h2>
      <div className="chips">{urun.map(u => <button key={u.k3_urunid} onClick={() => go({ page: 'iz', q: u.k3_urunkodu })}>{u.k3_urunkodu} · {label(URUN_DURUM, u.k3_durum)}</button>)}</div>

      <UrunKalip ie={ie} urun={urun} onDone={() => load(true)} />

      {print === 'etiket' && <PrintArea>{urun.map(u => <ProductLabelView key={u.k3_urunid} l={{ urunId: u.k3_urunkodu, musteri: `${m?.k3_kod ?? ''} ${m?.k3_ad ?? ''}`, musteriParcaNo: ie.k3_parcano, siparisNo: sip?.k3_siparisno ?? '', musteriPo: sip?.k3_musteripono, lot: u.k3_lot, adet: u.k3_adet }} />)}</PrintArea>}
      {print === 'kart' && <PrintArea><Traveler ie={ie} sip={sip} sk={d.sk} m={m} ops={ops} urun={urun} tk={tk} lots={d.lots} har={d.har} cy={cy} byId={byId} bom={mzl?.kopya.length ? bomAdi(mzl.bomlar[0]) : ''} /></PrintArea>}
    </div>
  );
}

const kutu = (acik: boolean, t: string) => <span key={t} className="pf-box">{acik ? '☒' : '☐'} {t} </span>;
/** FR-MFG-001 r06 düzeninde baskı. Sistemde olmayan alanlar elle doldurulmak üzere boş kalır. */
function Traveler({ ie, sip, sk, m, ops, urun, bom, tk, lots, har, cy, byId }: { ie: Rec; sip?: Rec; sk?: Rec; m?: Rec; ops: Rec[]; urun: Rec[]; bom: string; tk: Rec[]; lots: Map<string, Rec>; har: Map<string, string>; cy: Rec[]; byId: Map<string, Rec> }) {
  const g2 = [ie.k3_g2onaylayan && `Operasyon: ${ie.k3_g2onaylayan} ${fmtDateTime(ie.k3_g2zaman)}`, ie.k3_g2kaliteonaylayan && `Kalite: ${ie.k3_g2kaliteonaylayan} ${fmtDateTime(ie.k3_g2kalitezaman)}`].filter(Boolean).join(' · ');
  return (
    <div className="traveler pform kart">
      <FormHead title="Üretim İş Emri ve Yolculuk Kartı" no="FR-MFG-001" rev="06" date="06.11.2026" rec={ie.k3_iseno} />
      <div className="kart-bar"><Barcode value={ie.k3_iseno} height={30} /></div>
      <div className="pf-sec">A. ÜRETİM İŞ EMRİ BİLGİLERİ</div>
      <table className="tr-grid"><tbody>
        <tr><th>İş Emri ID / Revizyon</th><td>{ie.k3_iseno} / {ie.k3_revizyon ?? 0}</td><th>Müşteri</th><td>{m?.k3_kod} {m?.k3_ad}</td><th>Müşteri PO No</th><td>{sip?.k3_musteripono}</td></tr>
        <tr><th>Parça No</th><td>{ie.k3_parcano}</td><th>Parça Adı</th><td>{ie.k3_parcaadi}</td><th>Revizyon</th><td>{ie.k3_parcarev}</td></tr>
        <tr><th>Ürün ID listesi</th><td colSpan={5}>{urun.map(u => u.k3_urunkodu + (u.k3_kalipno ? ` (kalıp ${u.k3_kalipno})` : '')).join(', ')}</td></tr>
        <tr><th>Planlanan Miktar</th><td>{ie.k3_planlanan} adet{ie.k3_partino ? ` · ${partiAdi(ie)}` : ''}</td><th>Planlanan Başlangıç</th><td>{fmtDate(ie.k3_plabas)}</td><th>Planlanan Bitiş</th><td>{fmtDate(ie.k3_plabit)}</td></tr>
        <tr><th>Öncelik</th><td>{sk?.k3_oncelik != null ? label(ONCELIK, sk.k3_oncelik) : ''}</td><th>İş Emri Hazırlayan</th><td /><th>İş Emri Onaylayan</th><td>{g2}</td></tr>
        <tr><th>İş Emri Türü</th><td colSpan={5}>{ISEMRI_TUR.map((t, i) => kutu(ie.k3_tur === C(i), t))}</td></tr>
        <tr><th>K3 İç Sipariş No</th><td>{sip?.k3_siparisno}</td><th>FR-SAL-001-07 Ref.</th><td /><th>FR-MFG-006 Kayıt No / Lot Tahsisi</th><td /></tr>
        <tr><th>Malzeme listesi (BOM)</th><td colSpan={5}>{bom || '—'}</td></tr>
        <tr><th>Uygulama talimatı</th><td colSpan={5} className="pf-pre">{ie.k3_talimat}</td></tr>
      </tbody></table>
      <div className="pf-sec">B. MALZEME KULLANIM KAYDI</div>
      <table className="tr-grid pf-small"><thead><tr><th>#</th><th>Malzeme Kodu / Adı</th><th>Spesifikasyon</th><th>K3 HM Lotu / Üretici Lotu</th><th>Miktar / Birim / Hareket No</th><th>Raf Ömrü Bitiş</th><th>Out-Time Başlangıç</th><th>Out-Time Bitiş</th><th>İmza</th></tr></thead>
        <tbody>{Array.from({ length: Math.max(6, tk.length) }, (_, i) => {
          const t = tk[i], l = t && lots.get(ref(t, 'k3_hmlot') ?? ''), mz = l && byId.get(ref(l, 'k3_malzeme') ?? '');
          return <tr key={i}><td>{i + 1}</td><td>{mz && `${mz.k3_kod} ${mz.k3_ad}`}</td><td>{mz?.k3_sartname}</td><td>{l && `${l.k3_hmlotno} / ${l.k3_ureticilotu ?? ''}`}</td>
            <td>{t && `${fmtNum(t.k3_miktar)} ${mz ? label(BIRIM, mz.k3_birim) : ''} ${har.get(ref(t, 'k3_hmhareket') ?? '') ?? ''}`}</td><td>{l && fmtDate(l.k3_skt)}</td><td /><td>{t?.k3_outtimetoplam != null && `Toplam ${t.k3_outtimetoplam} dk`}</td><td>{t?.k3_operator}</td></tr>;
        })}</tbody></table>
      <div className="pf-sec">C. PROSES ADIMLARI VE ONAYLAR</div>
      <table className="tr-grid pf-small"><thead><tr><th>Adım</th><th>Proses / Operasyon</th><th>İş Talimatı / Rev.</th><th>KKD</th><th>Kritik Proses Parametreleri / Limitleri</th><th>Kontrol Parametreleri</th><th>Başlangıç</th><th>Bitiş</th><th>Operatör</th><th>KK Onayı</th><th>Gözlem / Kayıt Ref.</th></tr></thead>
        <tbody>{ops.map(o => {
          const c = cy.filter(x => x._ops?.includes(o.k3_isemriopid));
          return <tr key={o.k3_isemriopid}><td>{o.k3_sira / 10}</td><td>{o.k3_ad}{o.k3_durum === C(4) ? ' (UD)' : ''}</td><td>{o.k3_wi}</td><td>{o._def?.k3_kkd}</td>
            <td>{c.map(x => `${x.k3_recete ?? ''} ${fmtNum(x.k3_sicaklikhedef)} °C (${fmtNum(x.k3_sicaklikalt)}–${fmtNum(x.k3_sicaklikust)}), ${x.k3_surehedef ?? '—'} dk`).join('; ')}</td><td />
            <td>{fmtDateTime(o.k3_baslangic)}</td><td>{fmtDateTime(o.k3_bitis)}</td><td>{o.k3_operator}</td><td>{o._needKk ? (o.k3_kkonay ? `${o.k3_kkonaylayan} ${fmtDateTime(o.k3_kkzaman)}` : '☐') : '—'}</td><td>{[o.k3_gozlem, ...c.map(x => x.k3_cyno)].filter(Boolean).join(' · ')}</td></tr>;
        })}</tbody></table>
      <p className="tr-foot">Bu kart sistemdeki iş emri kaydının çıktısıdır. Güncel durum için {ie.k3_iseno} barkodunu operatör ekranında okutun.</p>
    </div>
  );
}
