// Sevkiyat ve CoC (QP-LOG-002 r03 · FR-LOG-005 · FR-LOG-006 · FR-QMS-013): list, new shipment, workflow, prints and package labels.
import { useCallback, useEffect, useState } from 'react';
import { AMBALAJ_SINIF, C, COC_DURUM, fmtDate, fmtDateTime, fmtNum, label, list, ref, SET, SEVK_DURUM, today, type Rec } from './data';
import { AdminOnay, Ara, Badge, Barcode, Choice, Field, useAction, useMasters, useMe, Yukleniyor } from './ui';
import { adminNotu, useAdmin, useUser } from './onay';
import { sayiYaz } from './ihtiyac';
import { useNav } from './App';
import { PrintArea } from './Labels';
import { DataGrid, FollowUp, StatusSplit, SummaryCards, type Col, type FollowRow, type Tone } from './grid';
import {
  activeCocs, addItems, autoChecks, cancelShipment, candidates, createShipment, decideShipment, generateCocs, itemView, LOG005, loadShipment, mergedChecks, onTime,
  packingRows, parseKontrol, removeItem, savePacking, shipOut, signCoc, submitForApproval, type Ans, type Candidate, type Kontrol, type Packing, type Ship,
} from './sevk';

export const sevkTone = (v?: number): Tone => (v === C(3) ? 'green' : v === C(4) ? 'grey' : v === C(2) ? 'blue' : v === C(1) ? 'amber' : 'amber');
const STEPS = ['Hazırlık (ürün, ambalaj, CoC)', 'Kalite onayı (FR-LOG-005)', 'Sevke hazır', 'Sevk edildi'];
const ANS: Record<Ans, string> = { E: 'Evet', H: 'Hayır', UD: 'N/A' };
const AMBALAJ_NOT = [
  'Polimer köşe koruyucu + bubble wrap + onaylı ahşap kasa + silika jel (zorunlu)',
  'PE köpük astar + karton koli + dolgu; gerekirse silika jel',
  'ESD torba + pembe bubble wrap + ESD etiket; silika jel zorunlu; topraklı bileklik ve ESD mat',
  'Müşteri ambalaj şartnamesine birebir uyum; Kalite onayı gerekir; iş emrinde belirtilir',
];

export default function Sevkiyat({ initialId, q }: { initialId?: string; q?: string }) {
  const [view, setView] = useState<{ v: 'list' } | { v: 'new'; siparis?: string } | { v: 'detail'; id: string }>(
    initialId ? { v: 'detail', id: initialId } : q?.startsWith('new') ? { v: 'new', siparis: new URLSearchParams(q.split('?')[1] ?? '').get('siparis') ?? undefined } : { v: 'list' });
  if (view.v === 'new') return <NewShipment siparis={view.siparis} onDone={id => setView(id ? { v: 'detail', id } : { v: 'list' })} />;
  if (view.v === 'detail') return <Detail id={view.id} onBack={() => setView({ v: 'list' })} />;
  return <ShipList onOpen={id => setView({ v: 'detail', id })} onNew={siparis => setView({ v: 'new', siparis })} />;
}

/* ------------------------------------------------------------------ list */
function ShipList({ onOpen, onNew }: { onOpen: (id: string) => void; onNew: (siparis?: string) => void }) {
  const { byId } = useMasters();
  const [d, setD] = useState<{ s: Rec[]; it: Rec[]; sk: Rec[]; sp: Rec[]; ready: Rec[] } | null>(null);
  const [st, setSt] = useState<number | string | null>(null);
  const [f, setF] = useState<'acik' | 'hepsi'>('acik');
  const [err, setErr] = useState('');
  useEffect(() => {
    Promise.all([
      list(SET.sevkiyat, { orderBy: ['createdon desc'], top: 1000 }),
      list(SET.sevkkalemi, { select: ['_k3_sevkiyat_value', '_k3_urun_value', '_k3_sipariskalemi_value', 'k3_ad'] }),
      list(SET.sipariskalemi, { select: ['k3_sipariskalemiid', '_k3_siparis_value', 'k3_termin', 'k3_musteriparcano'] }),
      list(SET.siparis, { select: ['k3_siparisid', 'k3_siparisno', 'k3_musteripono', '_k3_musteri_value', 'k3_durum'] }),
      list(SET.urun, { filter: `k3_durum eq ${C(3)}`, select: ['k3_urunid', 'k3_urunkodu', '_k3_sipariskalemi_value'] }),
    ]).then(([s, it, sk, sp, ready]) => setD({ s, it, sk, sp, ready })).catch(e => setErr(e.message));
  }, []);
  const all = d?.s ?? [];
  const isOpen = (r: Rec) => r.k3_durum < C(3);
  const acik = all.filter(isOpen);
  const spOf = (r: Rec) => d?.sp.find(x => x.k3_siparisid === ref(r, 'k3_siparis'));
  const items = (r: Rec) => d?.it.filter(i => ref(i, 'k3_sevkiyat') === r.k3_sevkiyatid) ?? [];
  const mus = (r: Rec) => byId.get(ref(r, 'k3_musteri') ?? '')?.k3_ad ?? '';
  // product IDs released but not in any active shipment, per order
  const activeIds = new Set(all.filter(r => r.k3_durum !== C(4)).map(r => r.k3_sevkiyatid));
  const inShip = new Set(d?.it.filter(i => activeIds.has(ref(i, 'k3_sevkiyat')!)).map(i => ref(i, 'k3_urun')) ?? []);
  const waiting = (d?.ready ?? []).filter(u => !inShip.has(u.k3_urunid));
  const bySp = new Map<string, Rec[]>();
  for (const u of waiting) { const sk = d?.sk.find(k => k.k3_sipariskalemiid === ref(u, 'k3_sipariskalemi')); const id = sk && ref(sk, 'k3_siparis'); if (id) bySp.set(id, [...(bySp.get(id) ?? []), u]); }
  // OTD over shipped product IDs
  const shipped = all.filter(r => r.k3_durum === C(3));
  const shippedItems = shipped.flatMap(r => items(r).map(i => ({ r, sk: d?.sk.find(k => k.k3_sipariskalemiid === ref(i, 'k3_sipariskalemi')) })));
  const otd = shippedItems.length ? Math.round((100 * shippedItems.filter(x => onTime(x.r.k3_sevktarihi, x.sk?.k3_termin)).length) / shippedItems.length) : null;
  const month = today().slice(0, 7);
  const follow: FollowRow[] = [
    ...[...bySp.entries()].map(([id, us]) => {
      const sp = d?.sp.find(x => x.k3_siparisid === id);
      return { key: 'sp' + id, tarih: us.map(u => d?.sk.find(k => k.k3_sipariskalemiid === ref(u, 'k3_sipariskalemi'))?.k3_termin).filter(Boolean).sort()[0] as string | undefined, title: sp?.k3_siparisno ?? '', sub: byId.get(ref(sp ?? {}, 'k3_musteri') ?? '')?.k3_ad, mid: `${us.length} ürün ID serbest`, midSub: us.slice(0, 4).map(u => u.k3_urunkodu).join(', ') + (us.length > 4 ? '…' : ''), right: sp?.k3_musteripono ? `PO ${sp.k3_musteripono}` : '', badge: { text: 'Sevkiyat açılmadı', tone: 'red' as Tone }, onClick: () => onNew(id) };
    }),
    ...acik.map(r => {
      const late = r.k3_plantarih && r.k3_plantarih < today();
      const badge = r.k3_durum === C(0) ? { text: r.k3_kararnot ? 'BEKLE — eksik giderilecek' : 'Hazırlanıyor', tone: (r.k3_kararnot ? 'red' : 'amber') as Tone }
        : r.k3_durum === C(1) ? { text: 'Kalite onayı bekliyor', tone: 'amber' as Tone } : { text: 'Sevke hazır', tone: 'blue' as Tone };
      return { key: r.k3_sevkiyatid, tarih: r.k3_plantarih, title: r.k3_sevkno, sub: mus(r), mid: `${spOf(r)?.k3_siparisno ?? ''} · ${items(r).length} ürün ID`, midSub: r.k3_kararnot ?? '', right: late ? `Plan ${fmtDate(r.k3_plantarih)} geçti` : fmtDate(r.k3_plantarih), badge, onClick: () => onOpen(r.k3_sevkiyatid) };
    }),
  ];
  const cols: Col<Rec>[] = [
    { key: 'no', title: 'Sevkiyat', value: r => r.k3_sevkno, filter: 'text', hideMobileLabel: true, render: r => <><b>{r.k3_sevkno}</b><div className="muted small">{fmtDate(r.createdon?.slice(0, 10))}</div></> },
    { key: 'mus', title: 'Müşteri / sipariş', value: r => `${mus(r)} ${spOf(r)?.k3_siparisno ?? ''}`, filter: 'text', render: r => <>{mus(r)}<div className="muted small">{spOf(r)?.k3_siparisno}{spOf(r)?.k3_musteripono ? ` · PO ${spOf(r)?.k3_musteripono}` : ''}</div></> },
    { key: 'urun', title: 'Ürün ID', value: r => items(r).length, render: r => <>{items(r).length} adet<div className="muted small">{items(r).slice(0, 2).map(i => i.k3_ad).join(', ')}{items(r).length > 2 ? '…' : ''}</div></> },
    { key: 'kargo', title: 'Kargo / irsaliye', value: r => `${r.k3_kargo ?? ''} ${r.k3_takipno ?? ''} ${r.k3_irsaliye ?? ''}`, filter: 'text', render: r => <>{r.k3_kargo ?? '—'}<div className="muted small">{[r.k3_takipno, r.k3_irsaliye && `İrs. ${r.k3_irsaliye}`].filter(Boolean).join(' · ')}</div></> },
    { key: 'tar', title: 'Plan / sevk', value: r => r.k3_sevktarihi ?? r.k3_plantarih ?? '', render: r => r.k3_sevktarihi ? <>{fmtDate(r.k3_sevktarihi.slice(0, 10))}<div className="muted small">plan {fmtDate(r.k3_plantarih)}</div></> : <span className={r.k3_plantarih && r.k3_plantarih < today() ? 'neg' : ''}>{fmtDate(r.k3_plantarih)}</span> },
    { key: 'dur', title: 'Durum', value: r => label(SEVK_DURUM, r.k3_durum), filter: 'select', render: r => <Badge text={label(SEVK_DURUM, r.k3_durum)} tone={sevkTone(r.k3_durum)} /> },
  ];
  return (
    <div className="page wide">
      <div className="page-head"><div><h1>Sevkiyat ve CoC</h1><p className="muted small">QP-LOG-002 · FR-LOG-005 sevkiyat kontrol listesi · FR-LOG-006 ambalaj listesi · FR-QMS-013 CoC</p></div><button className="primary" onClick={() => onNew()}>+ Yeni sevkiyat</button></div>
      {err && <div className="card err">{err}</div>}
      {!d && !err && <div className="loading">Yükleniyor…</div>}
      {d && <>
        <SummaryCards items={[
          { label: 'Sevke hazır, sevkiyatı yok', value: String(waiting.length), sub: `${bySp.size} sipariş · serbest ürün ID`, tone: waiting.length ? 'red' : 'green' },
          { label: 'Açık sevkiyat', value: String(acik.length), sub: `${acik.filter(r => r.k3_durum === C(1)).length} kalite onayında`, tone: acik.length ? 'amber' : 'green', onClick: () => { setF('acik'); setSt(null); } },
          { label: 'Bu ay sevk edilen', value: String(shipped.filter(r => r.k3_sevktarihi?.slice(0, 7) === month).length), sub: `${shippedItems.length} ürün ID toplam`, tone: 'blue' },
          { label: 'Zamanında sevk edilen ürün', value: otd == null ? '—' : `%${otd}`, sub: 'Ürün adedine göre; resmî OTD KPI panosunda', tone: 'purple' },
        ]} />
        <div className="dash2">
          <FollowUp rows={follow} head={['Sevkiyat / sipariş', 'İçerik', 'Plan']} empty="Bekleyen sevkiyat işi yok." />
          <StatusSplit rows={SEVK_DURUM.map((t, i) => ({ key: t, label: t, tone: sevkTone(C(i)), count: all.filter(r => r.k3_durum === C(i)).length }))} active={st} onPick={k => { setSt(k); if (k) setF('hepsi'); }} />
        </div>
        <DataGrid rows={all} cols={cols} rowKey={r => r.k3_sevkiyatid} onRow={r => onOpen(r.k3_sevkiyatid)} file="sevkiyat" search="Sevkiyat no, müşteri, sipariş, takip no ara…"
          pre={r => (f === 'hepsi' || isOpen(r)) && (!st || label(SEVK_DURUM, r.k3_durum) === st)}
          extra={<div className="chips"><button className={f === 'acik' ? 'on' : ''} onClick={() => setF('acik')}>Açık</button><button className={f === 'hepsi' ? 'on' : ''} onClick={() => setF('hepsi')}>Hepsi</button></div>} />
      </>}
    </div>
  );
}

/* ----------------------------------------------------- product picker */
function CandidateTable({ cs, sel, setSel }: { cs: Candidate[]; sel: Set<string>; setSel: (s: Set<string>) => void }) {
  const ok = cs.filter(c => !c.b.length);
  const toggle = (id: string) => { const n = new Set(sel); if (n.has(id)) n.delete(id); else n.add(id); setSel(n); };
  if (!cs.length) return <p className="muted small">Bu siparişte sevk edilmemiş ürün ID yok.</p>;
  return <>
    <div className="chips"><button onClick={() => setSel(new Set(ok.map(c => c.u.k3_urunid)))}>Uygun olanların hepsini seç ({ok.length})</button><button onClick={() => setSel(new Set())}>Seçimi temizle</button></div>
    <table className="grid-table fit"><thead><tr><th></th><th>Ürün ID</th><th>Parça / iş emri</th><th>Serbest bırakma kanıtı</th></tr></thead><tbody>
      {cs.map(c => (
        <tr key={c.u.k3_urunid}>
          <td><input type="checkbox" disabled={!!c.b.length} checked={sel.has(c.u.k3_urunid)} onChange={() => toggle(c.u.k3_urunid)} /></td>
          <td><b>{c.u.k3_urunkodu}</b></td>
          <td>{c.sk?.k3_musteriparcano ?? c.ev?.ie.k3_parcano ?? '—'} {c.ev?.ie.k3_parcarev ? `rev ${c.ev.ie.k3_parcarev}` : ''}<div className="muted small">{c.ev?.ie.k3_iseno ?? 'İş emri yok'} · termin {fmtDate(c.sk?.k3_termin) || '—'}</div></td>
          <td>{c.b.length ? c.b.map(t => <div key={t} className="neg small">✗ {t}</div>) : <span className="small">✓ {c.ev?.fqc?.k3_muayeneno} kalite + sevk onaylı{c.ev?.fai ? ` · ${c.ev.fai.k3_faino}` : ''}</span>}{c.w.map(t => <div key={t} className="warn small">{t}</div>)}</td>
        </tr>
      ))}
    </tbody></table>
  </>;
}

/* ------------------------------------------------------------------ new */
function NewShipment({ siparis, onDone }: { siparis?: string; onDone: (id?: string) => void }) {
  const { byId } = useMasters();
  const me = useMe();
  const { busy, run } = useAction();
  const [orders, setOrders] = useState<Rec[]>([]);
  const [spId, setSpId] = useState(siparis ?? '');
  const [cs, setCs] = useState<Candidate[] | null>(null);
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [plan, setPlan] = useState(today());
  useEffect(() => { list(SET.siparis, { filter: `k3_g1onay eq true and k3_durum ne ${C(4)} and k3_durum ne ${C(5)}`, orderBy: ['createdon desc'] }).then(setOrders).catch(() => setOrders([])); }, []);
  useEffect(() => {
    setCs(null); setSel(new Set());
    if (spId) candidates(spId).then(x => { setCs(x); setSel(new Set(x.filter(c => !c.b.length).map(c => c.u.k3_urunid))); }).catch(() => setCs([]));
  }, [spId]);
  const sp = orders.find(o => o.k3_siparisid === spId);
  const save = () => run(async () => {
    if (!sp) throw new Error('Sipariş seçilmeli.');
    const s = await createShipment(sp, [...sel], plan, me);
    onDone(s.k3_sevkiyatid);
    return `${s.k3_sevkno} açıldı`;
  });
  return (
    <div className="page wide">
      <button className="back" onClick={() => onDone()}>← Sevkiyat listesi</button>
      <h1>Yeni sevkiyat</h1>
      <p className="muted small">Bir sevkiyat bir müşteri siparişine aittir. Yalnız final muayenesi kalite ve sevkiyat onaylı, açık NCR'ı olmayan, serbest bırakılmış ürün ID'ler seçilebilir (QP-QUA-003 §9, K3-AKIS-001).</p>
      <section className="card">
        <div className="grid2">
          <Field label="Sipariş (G1 onaylı)"><Ara value={spId} onChange={setSpId} secenekler={orders.map(o => ({ id: o.k3_siparisid, ad: `${o.k3_siparisno} · ${byId.get(ref(o, 'k3_musteri') ?? '')?.k3_ad ?? ''}`, alt: o.k3_musteripono ? `PO ${o.k3_musteripono}` : undefined }))} /></Field>
          <Field label="Planlanan sevk tarihi"><input type="date" value={plan} onChange={e => setPlan(e.target.value)} /></Field>
        </div>
        {spId && !cs && <div className="loading">Ürünler kontrol ediliyor…</div>}
        {cs && <CandidateTable cs={cs} sel={sel} setSel={setSel} />}
        <div className="actions"><button className="primary" disabled={busy || !sel.size} onClick={save}>Sevkiyatı aç ({sel.size} ürün ID)</button></div>
      </section>
    </div>
  );
}

/* ---------------------------------------------------------------- detail */
type PrintKind = null | 'f005' | 'f006' | 'coc' | 'etiket' | { coc: string };

function Detail({ id, onBack }: { id: string; onBack: () => void }) {
  const me = useMe();
  const go = useNav();
  const u = useUser(), admin = useAdmin(u);
  const { busy, run } = useAction();
  const [d, setD] = useState<Ship | null>(null);
  const [err, setErr] = useState('');
  const [print, setPrint] = useState<PrintKind>(null);
  const load = useCallback(async () => { try { setD(await loadShipment(id)); } catch (e) { setErr((e as Error).message); } }, [id]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { if (!print) return; const t = setTimeout(() => { window.print(); setPrint(null); }, 300); return () => clearTimeout(t); }, [print]);

  const [pk, setPk] = useState<Packing | null>(null);
  const [adding, setAdding] = useState<Candidate[] | null>(null);
  const [addSel, setAddSel] = useState<Set<string>>(new Set());
  const [yetkili, setYetkili] = useState<Record<string, string>>({});
  const [kontrol, setKontrol] = useState<Kontrol>({});
  const [onay, setOnay] = useState({ degisiklik: '', kararnot: '' });
  const [sh, setSh] = useState({ kargo: '', takipno: '', irsaliye: '', faturano: '', musteribildirim: '' });
  const [iptal, setIptal] = useState('');
  const sid = d?.s.k3_sevkiyatid, sdur = d?.s.k3_durum;
  // refill the editable sections only when the record or its stage changes, so unsaved text elsewhere survives a save
  useEffect(() => {
    if (!d) return;
    const s = d.s;
    setPk({ alici: s.k3_alici ?? '', teslimadresi: s.k3_teslimadresi ?? '', plantarih: s.k3_plantarih ?? '', ambalajsinif: s.k3_ambalajsinif ?? undefined, paketsayisi: s.k3_paketsayisi ?? 1,
      agirlik: sayiYaz(s.k3_agirlik), tehlikeli: !!s.k3_tehlikeli, tehlikeliref: s.k3_tehlikeliref ?? '', sogukzincir: !!s.k3_sogukzincir, logger: s.k3_logger ?? '', ozelnot: s.k3_ozelnot ?? '',
      paket: Object.fromEntries(d.items.map(i => [i.k3_sevkkalemiid, i.k3_paketno ?? 1])) });
    setKontrol(parseKontrol(s.k3_kontrol));
    setOnay({ degisiklik: s.k3_degisiklik ?? '', kararnot: '' });
    setSh(x => ({ ...x, kargo: s.k3_kargo ?? x.kargo, takipno: s.k3_takipno ?? x.takipno, irsaliye: s.k3_irsaliye ?? x.irsaliye, faturano: s.k3_faturano ?? x.faturano, musteribildirim: s.k3_musteribildirim ?? x.musteribildirim }));
  }, [sid, sdur, d?.items.length]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (me) setYetkili(y => y.__me ? y : { ...y, __me: `${me} / Kalite Mühendisi` }); }, [me]);

  if (err) return <div className="page"><button className="back" onClick={onBack}>← Sevkiyat listesi</button><div className="card err">{err}</div></div>;
  if (!d || !pk) return <Yukleniyor />;
  const s = d.s, dur = s.k3_durum, cur = dur - C(0);
  const prep = dur === C(0);
  const v = itemView(d);
  const cocs = activeCocs(d);
  const auto = autoChecks(d);
  const checks = mergedChecks(d, kontrol);
  const act = (f: () => Promise<unknown>, msg: string | (() => string)) => run(async () => { await f(); await load(); return typeof msg === 'string' ? msg : msg(); });
  const kv = (k: string, val: React.ReactNode) => val ? <div><dt>{k}</dt><dd>{val}</dd></div> : null;
  const firstIe = v[0]?.ev?.ie;
  const dmg = () => go({ page: 'ncr', q: `new?kaynak=${C(4)}&sevk=1${firstIe ? `&ie=${firstIe.k3_isemriid}` : ''}&urun=${v.filter(x => ref(x.i, 'k3_isemri') === firstIe?.k3_isemriid).map(x => x.u.k3_urunid).join(',')}&bulgu=${encodeURIComponent(`Hasarlı teslimat (FR-LOG-007) · ${s.k3_sevkno} · ${s.k3_kargo ?? ''} ${s.k3_takipno ?? ''}: `)}` });
  return (
    <div className="page wide">
      <div className="page-head"><button className="back" onClick={onBack}>← Sevkiyat listesi</button>
        <div className="chips">
          <button onClick={() => setPrint('f006')}>FR-LOG-006 ambalaj listesi</button>
          <button onClick={() => setPrint('f005')}>FR-LOG-005 kontrol listesi</button>
          <button disabled={!cocs.length} onClick={() => setPrint('coc')}>CoC (FR-QMS-013)</button>
          <button disabled={!s.k3_hazirlayan && dur < C(2)} onClick={() => setPrint('etiket')}>Koli etiketleri</button>
        </div>
      </div>
      <div className="card">
        <div className="row-main"><h1 style={{ margin: 0 }}>{s.k3_sevkno}</h1><Badge text={label(SEVK_DURUM, dur)} tone={sevkTone(dur)} /></div>
        <div className="row-sub"><span>{s.k3_alici}</span><span>{d.sp.k3_siparisno}{d.sp.k3_musteripono ? ` · PO ${d.sp.k3_musteripono}` : ''}</span><span>{d.items.length} ürün ID</span><span>Plan {fmtDate(s.k3_plantarih)}</span></div>
        <ol className="stepper">{STEPS.map((t, i) => <li key={t} className={dur === C(4) ? 'off' : i < cur || dur === C(3) ? 'done' : i === cur ? 'now' : ''}>{t}</li>)}</ol>
        {prep && s.k3_kararnot && <p className="warn small">BEKLE kararı (FR-LOG-005): {s.k3_kararnot}</p>}
      </div>

      {/* 1 — products */}
      <section className={`card ${prep ? 'accent' : ''}`}>
        <h2>1 · Sevk edilen ürünler</h2>
        <table className="grid-table fit"><thead><tr><th>Ürün ID</th><th>Parça / rev</th><th>İş emri · FQC</th><th>CoC</th><th>Paket</th>{prep && <th></th>}</tr></thead><tbody>
          {v.map(x => (
            <tr key={x.i.k3_sevkkalemiid}>
              <td><b>{x.u.k3_urunkodu}</b>{x.b.map(t => <div key={t} className="neg small">✗ {t}</div>)}{x.w.map(t => <div key={t} className="warn small">{t}</div>)}</td>
              <td>{x.sk?.k3_musteriparcano ?? x.ev?.ie.k3_parcano}<div className="muted small">rev {x.ev?.ie.k3_parcarev ?? '—'} · termin {fmtDate(x.sk?.k3_termin) || '—'}</div></td>
              <td>{x.ev?.ie.k3_iseno}<div className="muted small">{x.ev?.fqc?.k3_muayeneno ?? 'FQC yok'}</div></td>
              <td>{x.coc ? <>{x.coc.k3_cocno}<div className="muted small">{label(COC_DURUM, x.coc.k3_durum)}</div></> : <span className="muted">—</span>}</td>
              <td>{prep ? <input type="number" min={1} max={pk.paketsayisi} value={pk.paket[x.i.k3_sevkkalemiid] ?? 1} onChange={e => setPk({ ...pk, paket: { ...pk.paket, [x.i.k3_sevkkalemiid]: Number(e.target.value) } })} style={{ maxWidth: 80 }} /> : `${x.i.k3_paketno ?? '—'} / ${s.k3_paketsayisi ?? '—'}`}</td>
              {prep && <td><button className="link" disabled={busy} onClick={() => act(() => removeItem(d, x.i, me), `${x.u.k3_urunkodu} çıkarıldı`)}>Çıkar</button></td>}
            </tr>
          ))}
        </tbody></table>
        {prep && (adding ? <>
          <h3>Ürün ekle</h3>
          <CandidateTable cs={adding} sel={addSel} setSel={setAddSel} />
          <div className="actions"><button className="primary" disabled={busy || !addSel.size} onClick={() => act(async () => { await addItems(d, [...addSel], me); setAdding(null); }, 'Ürünler eklendi')}>Seçilenleri ekle</button><button className="secondary" onClick={() => setAdding(null)}>Vazgeç</button></div>
        </> : <div className="actions"><button className="secondary" disabled={busy} onClick={() => run(async () => { const c = await candidates(d.sp.k3_siparisid); setAdding(c); setAddSel(new Set()); return c.length ? '' : 'Eklenecek ürün yok'; })}>+ Siparişten ürün ekle</button></div>)}
      </section>

      {/* 2 — packing list */}
      <section className={`card ${prep && !s.k3_hazirlayan ? 'accent' : ''}`}>
        <h2>2 · Ambalaj listesi (FR-LOG-006) ve etiketleme</h2>
        {prep ? <>
          <div className="grid2">
            <Field label="Alıcı"><input value={pk.alici} onChange={e => setPk({ ...pk, alici: e.target.value })} /></Field>
            <Field label="Planlanan sevk tarihi"><input type="date" value={pk.plantarih} onChange={e => setPk({ ...pk, plantarih: e.target.value })} /></Field>
          </div>
          <Field label="Teslim adresi (tam sözleşme adresi; kısa ad kabul edilmez)" hint="Müşteri kartında adres yoksa buraya yazılan kaydedilir."><textarea rows={2} value={pk.teslimadresi} onChange={e => setPk({ ...pk, teslimadresi: e.target.value })} /></Field>
          <Field label="Ambalaj sınıfı (QP-LOG-002 §6)"><Choice options={AMBALAJ_SINIF} value={pk.ambalajsinif} onChange={i => setPk({ ...pk, ambalajsinif: i })} /></Field>
          {pk.ambalajsinif != null && <p className="muted small">{AMBALAJ_NOT[pk.ambalajsinif - C(0)]}</p>}
          <div className="grid2">
            <Field label="Paket sayısı"><input type="number" min={1} value={pk.paketsayisi} onChange={e => setPk({ ...pk, paketsayisi: Number(e.target.value) })} /></Field>
            <Field label="Toplam ağırlık (kg)"><input inputMode="decimal" value={pk.agirlik} onChange={e => setPk({ ...pk, agirlik: e.target.value })} /></Field>
          </div>
          <label className="check"><input type="checkbox" checked={pk.tehlikeli} onChange={e => setPk({ ...pk, tehlikeli: e.target.checked })} /> Tehlikeli madde içeriyor</label>
          {pk.tehlikeli && <><Field label="FR-LOG-008 tehlikeli madde sevkiyat kontrol kaydı no"><input value={pk.tehlikeliref} onChange={e => setPk({ ...pk, tehlikeliref: e.target.value })} /></Field>
            <p className="warn small">ADR/IATA sertifikalı taşıyıcı, UN no + piktogram etiketi, her pakete SDS (orijinal + Türkçe), müşteriye bildirim; Kalite Müdürü onayı (QP-LOG-002 §12).</p></>}
          <label className="check"><input type="checkbox" checked={pk.sogukzincir} onChange={e => setPk({ ...pk, sogukzincir: e.target.checked })} /> Soğuk zincir (prepreg, film yapıştırıcı vb.)</label>
          {pk.sogukzincir && <><Field label="Veri logger no / sıcaklık kaydı"><input value={pk.logger} onChange={e => setPk({ ...pk, logger: e.target.value })} /></Field>
            <p className="warn small">Soğuk depodan en fazla 30 dk önce çıkarılır; taşıma süresi out-time'a dahildir; şüphede ürün karantinaya alınır, CoC askıya alınır (QP-LOG-002 §11).</p></>}
          <Field label="Özel taşıma / depolama talimatı (varsa)"><input value={pk.ozelnot} onChange={e => setPk({ ...pk, ozelnot: e.target.value })} /></Field>
          <p className="muted small">Paket numaralarını ürün tablosunda verin. Her koli n/N numaralanır, etikette alıcı adresi, parça no, lot/seri, miktar, PO, CoC no ve kalite onayı bulunur (QP-LOG-002 §8).</p>
          <div className="actions">
            <button className="secondary" disabled={busy} onClick={() => act(() => savePacking(d, pk, false, me), 'Taslak kaydedildi')}>Kaydet</button>
            <button className="primary" disabled={busy} onClick={() => act(() => savePacking(d, pk, true, me), 'Ambalaj listesi hazır')}>Ambalaj listesi hazır</button>
          </div>
          {s.k3_hazirlayan && <p className="ok small">✓ Hazırlandı: {s.k3_hazirlayan} · {fmtDateTime(s.k3_hazirlamazamani)}</p>}
        </> : <dl className="kvgrid">
          {kv('Alıcı / adres', <span style={{ whiteSpace: 'pre-wrap' }}>{`${s.k3_alici ?? ''}\n${s.k3_teslimadresi ?? ''}`}</span>)}{kv('Ambalaj sınıfı', label(AMBALAJ_SINIF, s.k3_ambalajsinif))}
          {kv('Paket / ağırlık', `${s.k3_paketsayisi ?? '—'} paket · ${s.k3_agirlik != null ? `${fmtNum(s.k3_agirlik)} kg` : '—'}`)}
          {kv('Tehlikeli madde', s.k3_tehlikeli ? `Evet · FR-LOG-008 ${s.k3_tehlikeliref ?? ''}` : 'Hayır')}{kv('Soğuk zincir', s.k3_sogukzincir ? `Evet · ${s.k3_logger ?? ''}` : 'Hayır')}
          {kv('Özel talimat', s.k3_ozelnot)}{kv('Hazırlayan', `${s.k3_hazirlayan ?? ''} · ${fmtDateTime(s.k3_hazirlamazamani)}`)}
        </dl>}
      </section>

      {/* 3 — CoC */}
      <section className={`card ${prep && s.k3_hazirlayan ? 'accent' : ''}`}>
        <h2>3 · Ürün uygunluk belgesi — CoC (FR-QMS-013)</h2>
        <p className="muted small">Her iş emri (parça / revizyon) için bir CoC. İçerik kayıtlardan dolar: final kabul (FR-QMS-007), FAI, kür çevrimleri, malzeme lot / CoC'leri, onaylı sapmalar (NCR kararları ve müşteri onayı).</p>
        {cocs.map(c => (
          <div key={c.k3_cocid} className="consume">
            <div className="row-main"><b>{c.k3_cocno}</b><Badge text={label(COC_DURUM, c.k3_durum)} tone={c.k3_durum === C(1) ? 'green' : 'amber'} /></div>
            <dl className="kvgrid">
              {kv('Parça / rev / tanım', `${c.k3_parcano ?? ''} · rev ${c.k3_parcarev ?? ''} · ${c.k3_parcaadi ?? ''}`)}{kv('Miktar', `${c.k3_miktar} adet`)}
              {kv('Lot / seri no', c.k3_seriler)}{kv('Çizim ve şartname', c.k3_cizim)}
              {kv('FAI / özel proses / sertifika', <span style={{ whiteSpace: 'pre-wrap' }}>{c.k3_ozelproses}</span>)}{kv('Onaylı sapma / imtiyaz', <span style={{ whiteSpace: 'pre-wrap' }}>{c.k3_sapma}</span>)}
              {kv('Düzenleyen', c.k3_duzenleyen)}{kv('Serbest bırakmaya yetkili', c.k3_yetkili && `${c.k3_yetkili} · ${fmtDateTime(c.k3_yetkilizamani)}`)}
            </dl>
            {prep && c.k3_durum === C(0) && <div className="grid2">
              <Field label="Serbest bırakmaya yetkili ad / görev"><input value={yetkili[c.k3_cocid] ?? yetkili.__me ?? ''} onChange={e => setYetkili({ ...yetkili, [c.k3_cocid]: e.target.value })} /></Field>
              <div className="actions"><button className="primary" disabled={busy} onClick={() => act(() => signCoc(d, c, yetkili[c.k3_cocid] ?? yetkili.__me ?? '', me), `${c.k3_cocno} imzalandı`)}>Beyanı onayla ve imzala</button></div>
            </div>}
            <button className="link" onClick={() => setPrint({ coc: c.k3_cocid })}>Bu CoC'yi yazdır</button>
          </div>
        ))}
        {prep && <div className="actions"><button className={cocs.length ? 'secondary' : 'primary'} disabled={busy || !d.items.length} onClick={() => run(async () => { const m = await generateCocs(d, me); await load(); return `CoC hazır: ${m.join(', ')}`; })}>{cocs.length ? 'CoC güncelle' : 'CoC oluştur'}</button></div>}
        {prep && <div className="actions"><button className="primary" disabled={busy} onClick={() => act(() => submitForApproval(d, me), 'Kalite onayına gönderildi')}>Sevkiyat kontrolüne gönder (FR-LOG-005)</button></div>}
      </section>

      {/* 4 — FR-LOG-005 */}
      <section className={`card ${dur === C(1) ? 'accent' : ''}`}>
        <h2>4 · Sevkiyat kontrol listesi (FR-LOG-005)</h2>
        <p className="muted small">Tüm maddeler tamamlanmadan sevkiyat yapılamaz; herhangi bir madde olumsuzsa sevkiyat durdurulur. Kalite Mühendisi imzası zorunludur.</p>
        {dur >= C(1) && dur !== C(4) ? <>
          <table className="grid-table fit"><thead><tr><th>Kontrol maddesi</th><th>Sonuç</th><th>Not / kanıt</th></tr></thead><tbody>
            {LOG005.map(r => {
              const x = checks[r.key] ?? {}, isAuto = !!auto[r.key], open = dur === C(1) && !isAuto;
              return <tr key={r.key}>
                <td>{r.ad}{r.src && <div className="muted small">{r.src}</div>}{isAuto && <div className="muted small">kayıtlardan</div>}</td>
                <td>{open ? <div className="chips">{(['E', 'H', 'UD'] as const).map(k => <button key={k} className={x.s === k ? 'on' : ''} onClick={() => setKontrol({ ...kontrol, [r.key]: { ...kontrol[r.key], s: k } })}>{ANS[k]}</button>)}</div>
                  : <Badge text={x.s ? ANS[x.s] : '—'} tone={x.s === 'E' ? 'green' : x.s === 'H' ? 'red' : 'grey'} />}</td>
                <td>{open ? <input value={x.not ?? ''} placeholder={x.s === 'UD' ? 'Gerekçe' : x.s === 'H' ? 'Eksik' : ''} onChange={e => setKontrol({ ...kontrol, [r.key]: { ...kontrol[r.key], not: e.target.value } })} /> : <span className="small">{x.not}</span>}</td>
              </tr>;
            })}
          </tbody></table>
          {dur === C(1) ? <>
            <Field label="Değişiklik yönetimi bağlantısı: ECR/ECO no, geçiş lotu, FR-QMS-021 doğrulama, müşteri kabulü (yoksa “Değişiklik yok” ve gerekçe)"><textarea rows={2} value={onay.degisiklik} onChange={e => setOnay({ ...onay, degisiklik: e.target.value })} /></Field>
            <div className="grid2">
              <Field label="Kargo firması / taşıyıcı *" hint="Listedeki taşıyıcı uygunluğu bu firma içindir; sevk adımına aynen gelir"><input value={sh.kargo} onChange={e => setSh({ ...sh, kargo: e.target.value })} /></Field>
              <Field label="Müşteriye sevkiyat bildirimi (e-posta / yazı ref.)"><input value={sh.musteribildirim} onChange={e => setSh({ ...sh, musteribildirim: e.target.value })} /></Field>
            </div>
            <Field label="Eksik / not (BEKLE için zorunlu)"><input value={onay.kararnot} onChange={e => setOnay({ ...onay, kararnot: e.target.value })} /></Field>
            {me === s.k3_hazirlayan && <p className="warn small">Ambalaj listesini siz hazırladınız; sevkiyat onayı Kalite Mühendisi imzasıdır. Onaylarsanız kayda not düşülür.</p>}
            <div className="actions">
              <button className="primary" disabled={busy} onClick={() => act(() => decideShipment(d, { kontrol, ...onay, kargo: sh.kargo, musteribildirim: sh.musteribildirim }, true, me), 'ONAY — sevkiyat yapılabilir')}>ONAY — sevkiyat yapılabilir</button>
              <button className="secondary" disabled={busy} onClick={() => act(() => decideShipment(d, { kontrol, ...onay, kargo: sh.kargo, musteribildirim: sh.musteribildirim }, false, me), 'BEKLE — hazırlığa geri gönderildi')}>BEKLE — eksik var</button>
            </div>
            <AdminOnay admin={admin} busy={busy} ne="Sevkiyat onayı verilir. Cevapsız ve olumsuz maddeler yine engeller." onGec={g => act(async () => decideShipment(d, { kontrol, ...onay, kargo: sh.kargo, musteribildirim: sh.musteribildirim }, true, `${me} (admin)`, await adminNotu(u, g, 'FR-LOG-005 sevkiyat onayı')), 'ONAY — sevkiyat yapılabilir')} />
          </> : <dl className="kvgrid">{kv('Değişiklik kontrolü', s.k3_degisiklik)}{kv('Sevkiyat onayı (Kalite Mühendisi)', s.k3_kaliteonay && `${s.k3_kaliteonay} · ${fmtDateTime(s.k3_kaliteonayzamani)}`)}{kv('Not', s.k3_kararnot)}</dl>}
        </> : <p className="muted small">Ürünler, ambalaj listesi ve imzalı CoC hazır olunca.</p>}
      </section>

      {/* 5 — ship */}
      <section className={`card ${dur === C(2) ? 'accent' : ''}`}>
        <h2>5 · Sevk ve sevkiyat belgeleri</h2>
        {dur === C(2) ? <>
          <div className="grid2">
            <Field label="Kargo firması / taşıyıcı"><input value={sh.kargo} onChange={e => setSh({ ...sh, kargo: e.target.value })} /></Field>
            <Field label="Takip no (elden teslimde teslim alan)"><input value={sh.takipno} onChange={e => setSh({ ...sh, takipno: e.target.value })} /></Field>
            <Field label="İrsaliye no"><input value={sh.irsaliye} onChange={e => setSh({ ...sh, irsaliye: e.target.value })} /></Field>
            <Field label="Fatura no (varsa)"><input value={sh.faturano} onChange={e => setSh({ ...sh, faturano: e.target.value })} /></Field>
          </div>
          <Field label="Müşteriye sevkiyat bildirimi (e-posta / yazı ref.)"><input value={sh.musteribildirim} onChange={e => setSh({ ...sh, musteribildirim: e.target.value })} /></Field>
          <p className="muted small">Pakete eklenecekler: ambalaj listesi, imzalı CoC, irsaliye; müşteri talep ettiyse test raporu; tehlikeli maddede SDS (QP-LOG-002 §10).</p>
          <div className="actions"><button className="primary" disabled={busy} onClick={() => act(() => shipOut(d, sh, me), 'Sevk edildi; ürün ID durumları ve sipariş güncellendi')}>Sevk et</button></div>
        </> : dur === C(3) ? <>
          <dl className="kvgrid">
            {kv('Sevk zamanı / eden', `${fmtDateTime(s.k3_sevktarihi)} · ${s.k3_sevkeden ?? ''}`)}{kv('Kargo / takip', `${s.k3_kargo ?? ''} · ${s.k3_takipno ?? ''}`)}
            {kv('İrsaliye / fatura', [s.k3_irsaliye, s.k3_faturano].filter(Boolean).join(' · '))}{kv('Müşteri bildirimi', s.k3_musteribildirim)}
          </dl>
          <p className="muted small">Taşıma hasarı bildirilirse (müşteri 48 saat içinde yazılı bildirir) hasarlı teslimat kaydı açılır; NCR ve gerekirse CAPA başlatılır (QP-LOG-002 §13).</p>
          <div className="actions"><button className="secondary" onClick={dmg}>Hasarlı teslimat bildir (FR-LOG-007 → NCR)</button></div>
        </> : <p className="muted small">FR-LOG-005 ONAY kararından sonra.</p>}
      </section>

      {dur < C(3) && <details className="card"><summary>Sevkiyatı iptal et</summary>
        <Field label="İptal gerekçesi"><input value={iptal} onChange={e => setIptal(e.target.value)} /></Field>
        <button className="secondary" disabled={busy} onClick={() => act(() => cancelShipment(d, iptal, me), 'Sevkiyat iptal edildi; ürünler serbest kaldı')}>İptal et</button>
      </details>}
      {s.k3_gecmis && <details className="card"><summary>Geçmiş</summary><p className="small pre">{s.k3_gecmis}</p></details>}
      {print && <PrintArea>
        {print === 'f005' && <Log005Print d={d} checks={checks} />}
        {print === 'f006' && <Log006Print d={d} />}
        {print === 'coc' && cocs.map(c => <CocPrint key={c.k3_cocid} d={d} c={c} />)}
        {typeof print === 'object' && print && <CocPrint d={d} c={d.cocs.find(c => c.k3_cocid === print.coc)!} />}
        {print === 'etiket' && <PackageLabels d={d} />}
      </PrintArea>}
    </div>
  );
}

/* ---------------------------------------------------------------- prints */
const sig = (t: string, who?: string, when?: string) => <td style={{ height: 52, verticalAlign: 'top' }}><b>{t}</b><div>Ad Soyad: {who ?? ''}</div><div>İmza:</div><div>Tarih: {when ? fmtDate(when.slice(0, 10)) : ''}</div></td>;
const row = (k: string, val?: React.ReactNode) => <tr><th style={{ width: '34%' }}>{k}</th><td>{val ?? ''}</td></tr>;
const head = (no: string, title: string, form: string) => <div className="tr-head"><div><b>K3 Teknoloji</b><div>{title}</div></div><div style={{ textAlign: 'right' }}><b>{no}</b><div>{form}</div></div></div>;

function Log005Print({ d, checks }: { d: Ship; checks: Kontrol }) {
  const s = d.s, v = itemView(d);
  const box = (x?: Ans, k?: Ans) => (x === k ? '☒' : '☐');
  const ies = [...new Set(v.map(x => x.ev?.ie.k3_iseno).filter(Boolean))].join(', ');
  const parts = [...new Set(v.map(x => `${x.sk?.k3_musteriparcano ?? x.ev?.ie.k3_parcano ?? ''} rev ${x.ev?.ie.k3_parcarev ?? ''}`))].join(', ');
  return (
    <div className="traveler">
      {head(s.k3_sevkno, 'Sevkiyat kontrol listesi', 'FR-LOG-005')}
      <p>Bu listenin tüm maddeleri tamamlanmadan sevkiyat yapılamaz. Kalite Mühendisi imzası zorunludur.</p>
      <table className="tr-grid"><tbody>
        <tr><th colSpan={2}>A. Sevkiyat bilgileri</th></tr>
        {row('Sevkiyat tarihi', fmtDate((s.k3_sevktarihi ?? s.k3_plantarih ?? '').slice(0, 10)))}{row('Müşteri adı', s.k3_alici)}
        {row('İş emri no', ies)}{row('Sipariş / PO no', `${d.sp.k3_siparisno} · ${d.sp.k3_musteripono ?? ''}`)}
        {row('Parça no / revizyon', parts)}{row('Adet', String(v.length))}{row('Kargo firması / takip no', `${s.k3_kargo ?? ''} ${s.k3_takipno ?? ''}`)}
      </tbody></table>
      <table className="tr-grid"><thead><tr><th>B. Kontrol maddesi</th><th>Evet</th><th>Hayır</th><th>N/A</th><th>Not</th></tr></thead><tbody>
        {LOG005.map(r => { const x = checks[r.key] ?? {}; return <tr key={r.key}><td>{r.ad}{r.src ? ` (${r.src})` : ''}</td><td>{box(x.s, 'E')}</td><td>{box(x.s, 'H')}</td><td>{box(x.s, 'UD')}</td><td>{x.not}</td></tr>; })}
      </tbody></table>
      <table className="tr-grid"><tbody>
        <tr><th colSpan={2}>C. Karar</th></tr>
        {row('Sevkiyat onayı', `${s.k3_kaliteonay ? '☒' : '☐'} ONAY — sevkiyat yapılabilir   ${!s.k3_kaliteonay && s.k3_kararnot ? '☒' : '☐'} BEKLE — eksik var`)}{row('Eksik / not', s.k3_kararnot)}
        <tr><th colSpan={2}>Değişiklik yönetimi bağlantısı (QP-QMS-009)</th></tr>
        {row('ECR/ECO, geçiş lotu, FR-QMS-021 / FR-QMS-007 referansı, müşteri kabulü', s.k3_degisiklik)}
      </tbody></table>
      <table className="tr-grid"><tbody><tr>{sig('Depo / Lojistik Sorumlusu', s.k3_hazirlayan, s.k3_hazirlamazamani)}{sig('Kalite Mühendisi (Sevkiyat Onayı)', s.k3_kaliteonay, s.k3_kaliteonayzamani)}</tr></tbody></table>
      <p className="tr-foot">{label(SEVK_DURUM, s.k3_durum)} · Yazdırma: {new Date().toLocaleString('tr-TR')}</p>
    </div>
  );
}

function Log006Print({ d }: { d: Ship }) {
  const s = d.s, rows = packingRows(d);
  return (
    <div className="traveler">
      {head(s.k3_sevkno, 'Ambalaj listesi (packing list)', 'FR-LOG-006')}
      <table className="tr-grid"><tbody>
        <tr><th colSpan={2}>A. Sevkiyat bilgileri</th></tr>
        {row('Gönderen', 'K3 İleri Kompozit ve Malzeme San. Tic. A.Ş.')}{row('Alıcı', s.k3_alici)}
        {row('Sevkiyat tarihi', fmtDate((s.k3_sevktarihi ?? s.k3_plantarih ?? '').slice(0, 10)))}{row('Sipariş / PO no', `${d.sp.k3_siparisno} · ${d.sp.k3_musteripono ?? ''}`)}
        {row('Kargo firması / takip no', `${s.k3_kargo ?? ''} ${s.k3_takipno ?? ''}`)}{row('Paket sayısı / toplam ağırlık', `${s.k3_paketsayisi ?? ''} / ${s.k3_agirlik != null ? `${fmtNum(s.k3_agirlik)} kg` : ''}`)}
        {row('Teslim adresi', <span style={{ whiteSpace: 'pre-wrap' }}>{s.k3_teslimadresi}</span>)}{row('Fatura no (varsa)', s.k3_faturano)}
      </tbody></table>
      <table className="tr-grid"><thead><tr><th>#</th><th>Parça adı / açıklama</th><th>Parça no</th><th>Rev</th><th>Lot no (ürün ID)</th><th>Miktar</th><th>Paket no</th><th>CoC no</th></tr></thead><tbody>
        {rows.map((r, i) => <tr key={i}><td>{i + 1}</td><td>{r.ad}</td><td>{r.parcano}</td><td>{r.rev}</td><td>{r.lot}</td><td>{r.miktar}</td><td>{r.paket}/{s.k3_paketsayisi ?? ''}</td><td>{r.coc}</td></tr>)}
      </tbody></table>
      <table className="tr-grid"><tbody>
        <tr><th colSpan={2}>C. Özel notlar</th></tr>
        {row('Özel taşıma / depolama talimatları', [s.k3_ozelnot, s.k3_sogukzincir && `Soğuk zincir · logger ${s.k3_logger ?? ''}`, label(AMBALAJ_SINIF, s.k3_ambalajsinif) && `Ambalaj sınıfı ${label(AMBALAJ_SINIF, s.k3_ambalajsinif)}`].filter(Boolean).join(' · '))}
        {row('Tehlikeli madde içeriyor mu?', s.k3_tehlikeli ? `☐ Hayır  ☒ Evet — ilgili belgeler eklendi (FR-LOG-008 ${s.k3_tehlikeliref ?? ''})` : '☒ Hayır  ☐ Evet')}
      </tbody></table>
      <table className="tr-grid"><tbody><tr>{sig('Hazırlayan (Depo Sorumlusu)', s.k3_hazirlayan, s.k3_hazirlamazamani)}{sig('Onaylayan (Ops. Sorumlusu)')}</tr></tbody></table>
      <p className="tr-foot">FR-LOG-005 ve FR-LOG-006 aynı sevkiyat kimliğiyle saklanır (QP-LOG-002). Yazdırma: {new Date().toLocaleString('tr-TR')}</p>
    </div>
  );
}

function CocPrint({ d, c }: { d: Ship; c: Rec }) {
  const sk = d.sks.find(k => k.k3_sipariskalemiid === ref(c, 'k3_sipariskalemi'));
  const ie = d.ev.get(ref(c, 'k3_isemri') ?? '')?.ie;
  const fqc = d.ev.get(ref(c, 'k3_isemri') ?? '')?.fqc;
  return (
    <div className="traveler" style={{ breakAfter: 'page' }}>
      {head(c.k3_cocno, 'Ürün uygunluk belgesi (CoC)', 'FR-QMS-013')}
      <p className="small">Bağlı süreç / prosedür: O05 · QP-QUA-003 · Sipariş: {d.sp.k3_siparisno} · Düzenleyen: {c.k3_duzenleyen} · Tarih: {fmtDate(c.createdon?.slice(0, 10))}</p>
      <table className="tr-grid"><tbody>
        <tr><th colSpan={2}>Ürün ve sözleşme</th></tr>
        {row('CoC no / tarih; müşteri ve teslim adresi', <span style={{ whiteSpace: 'pre-wrap' }}>{`${c.k3_cocno} · ${fmtDate((c.k3_yetkilizamani ?? c.createdon)?.slice(0, 10))}\n${d.s.k3_alici ?? ''}\n${d.s.k3_teslimadresi ?? ''}`}</span>)}
        {row('K3 iş emri / müşteri PO / kalem no', `${ie?.k3_iseno ?? ''} · PO ${d.sp.k3_musteripono ?? ''}${d.sp.k3_musteriporev ? ` rev ${d.sp.k3_musteriporev}` : ''} · kalem ${sk?.k3_musteripokalemi ?? ''}`)}
        {row('Parça no / tanım / miktar / birim / lot / seri no', <>{`${c.k3_parcano ?? ''} · ${c.k3_parcaadi ?? ''} · ${c.k3_miktar} adet`}<div>{c.k3_seriler}</div></>)}
        {row('Çizim ve şartname numaraları / geçerli revizyonlar', c.k3_cizim)}
        {row('Final kabul kaydı FR-QMS-007 no / tarihi', fqc ? `${fqc.k3_muayeneno} · ${fmtDate(fqc.k3_onayzamani?.slice(0, 10))} · ${fqc.k3_onaylayan ?? ''}` : '')}
        {row('FAI ve özel proses raporları / sertifika referansları', <span style={{ whiteSpace: 'pre-wrap' }}>{c.k3_ozelproses}</span>)}
        {row('Onaylı sapma / imtiyaz no ve müşteri onayı; yoksa “yok”', <span style={{ whiteSpace: 'pre-wrap' }}>{c.k3_sapma}</span>)}
        <tr><th colSpan={2}>Beyan ve yetki</th></tr>
        {row('Beyan', 'Tanımlanan ürünün, belirtilen onaylı sapmalar dahil, yukarıdaki sözleşme ve teknik şartlara uygunluğu doğrulanmıştır.')}
        {row('Serbest bırakmaya yetkili ad / görev / imza / tarih', c.k3_yetkili ? `${c.k3_yetkili} · ${fmtDateTime(c.k3_yetkilizamani)}` : '')}
        {row('Ekler ve sevkiyat FR-LOG-005 / FR-LOG-006 bağlantısı', `${d.s.k3_sevkno} · ambalaj listesi FR-LOG-006 · kontrol listesi FR-LOG-005`)}
      </tbody></table>
      <table className="tr-grid"><tbody><tr>{sig('Hazırlayan', c.k3_duzenleyen, c.createdon)}{sig('Kontrol / onay', c.k3_yetkili, c.k3_yetkilizamani)}</tr></tbody></table>
      <p className="tr-foot">Durum: {label(COC_DURUM, c.k3_durum)}{c.k3_durum !== C(1) ? ' — İMZASIZ TASLAK, SEVKİYATTA KULLANILMAZ' : ''} · Yazdırma: {new Date().toLocaleString('tr-TR')}</p>
    </div>
  );
}

/** QP-LOG-002 §8 package label, 100 × 60 mm, n/N. */
function PackageLabels({ d }: { d: Ship }) {
  const s = d.s, n = s.k3_paketsayisi ?? 1;
  const rows = packingRows(d);
  const warn = [s.k3_ambalajsinif === C(2) && 'ESD DUYARLI ÜRÜN — DİKKATLİ TAŞIYINIZ', s.k3_tehlikeli && 'TEHLİKELİ MADDE', s.k3_sogukzincir && 'SOĞUK ZİNCİR', 'KIRILGAN · ▲ BU TARAF YUKARI'].filter(Boolean).join(' · ');
  return <>{Array.from({ length: n }, (_, k) => k + 1).map(p => {
    const rs = rows.filter(r => r.paket === p);
    return (
      <div key={p} className="label">
        <div className="label-top"><b>K3 TEKNOLOJİ</b><span className="label-state">KOLİ {p}/{n}</span></div>
        <div style={{ fontSize: '7.5pt', whiteSpace: 'pre-line', lineHeight: 1.15 }}><b>{s.k3_alici}</b>{'\n'}{s.k3_teslimadresi}</div>
        <Barcode value={`${s.k3_sevkno}-${p}`} />
        <div className="label-grid">
          <span>PO / sevk</span><b>{d.sp.k3_musteripono ?? '—'} · {s.k3_sevkno}</b>
          <span>Parça no</span><b>{[...new Set(rs.map(r => `${r.parcano} rev ${r.rev}`))].join(', ')}</b>
          <span>Lot / seri</span><b>{rs.map(r => r.lot).join(', ')}</b>
          <span>Miktar / CoC</span><b>{rs.reduce((a, r) => a + r.miktar, 0)} adet · {[...new Set(rs.map(r => r.coc))].join(', ')}</b>
          <span>Kalite onay</span><b>{s.k3_kaliteonay ?? '—'} {s.k3_kaliteonayzamani ? fmtDate(s.k3_kaliteonayzamani.slice(0, 10)) : ''}</b>
        </div>
        <div style={{ fontSize: '7pt', fontWeight: 700, marginTop: 'auto' }}>{warn}</div>
      </div>
    );
  })}</>;
}

