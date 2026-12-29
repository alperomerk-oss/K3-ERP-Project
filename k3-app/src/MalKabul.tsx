// Mal kabul — FR-QMS-007 r01 "Girdi muayene ve kabul formu" (QP-QUA-001 r04). PO → PO eşleşme → A teslimat, B girdi muayene
// tablosu, C belge kontrolü, D kabul kararı, E imzalar → IQC kaydı, HM lotları. Ret → NCR (FR-QMS-002-F01); kabul → CoC
// (FR-QMS-013); kimyasal → SDS/MSDS + CoA. Lot, belgeler doğrulanınca serbest olur. Kurallar iqc.ts'te.
import { useEffect, useMemo, useState } from 'react';
import { BIRIM, C, DEPO, ESLESME, fmtDate, fmtDateTime, fmtNum, GB_DURUM, GB_KISA, GB_TUR, KALEM_KARAR, KALITE, KARAR, label, list, NCR_DURUM, ref, SA_DURUM, SET, TESLIM_TIPI, today, update, downloadFile, openBytes, type Rec } from './data';
import { DataGrid, FollowUp, StatusSplit, SummaryCards, type Col, type FollowRow, type Tone } from './grid';
import { Icon } from './icons';
import { useNav } from './App';
import { Badge, Choice, Field, YesNo, useAction, useMasters, useMe, Yukleniyor } from './ui';
import { LotLabelView, PrintArea, type LotLabel } from './Labels';
import { saKalan, sayiYaz } from './ihtiyac';
import { DocPrint, Fr007Print } from './IqcPrint';
import {
  attachDoc, DOC_ACCEPT, DOC_MAX_MB, docAd, fileError, BELGE_ROWS, coldOk, decideDoc, docErrors, docNcr, docsOf, FORMS, frozen, GBD, GHS, lineBlockers, lineErrors, loadReceipt, lotOf, num, overall, parseJson,
  receiptErrors, requiredDocs, sameKeyLots, saveDoc, saveReceipt, signReceipt, suggest, TEST_SUGGEST, trackKey, type Ans3, type BelgeKontrol, type DocData, type FDef, type Line, type Receipt, type TestRow,
  belgeOf, satirBelge, sonMusteriNo,
} from './iqc';
import { rafOmru } from './uretimkural';
import { listByIds } from './malzemekural';
import { parseFlow } from './satinalmakural';

let seq = 0;

export default function MalKabul({ initialId }: { initialId?: string }) {
  const [view, setView] = useState<{ v: 'list' } | { v: 'receive'; sa: Rec } | { v: 'detail'; id: string }>(initialId ? { v: 'detail', id: initialId } : { v: 'list' });
  if (view.v === 'receive') return <Receive sa={view.sa} onBack={() => setView({ v: 'list' })} onDone={id => setView({ v: 'detail', id })} />;
  if (view.v === 'detail') return <Detail id={view.id} onBack={() => setView({ v: 'list' })} />;
  return <PickPo onPick={sa => setView({ v: 'receive', sa })} onOpen={id => setView({ v: 'detail', id })} />;
}

function PickPo({ onPick, onOpen }: { onPick: (sa: Rec) => void; onOpen: (id: string) => void }) {
  const { byId } = useMasters();
  const { busy, run } = useAction();
  const [q, setQ] = useState('');
  const [sas, setSas] = useState<Rec[] | null>(null);
  const [sak, setSak] = useState<Rec[]>([]);
  const [mks, setMks] = useState<Rec[]>([]);
  const [st, setSt] = useState<number | string | null>(null);
  const [err, setErr] = useState('');
  useEffect(() => {
    Promise.all([
      list(SET.satinalma, { orderBy: ['k3_sano desc'], top: 500 }),
      list(SET.satinalmakalemi, { select: ['_k3_satinalma_value', '_k3_malzeme_value', 'k3_miktar', 'k3_teslimalinan', 'k3_kapananmiktar', 'k3_termin'] }),
      list(SET.malkabul, { orderBy: ['createdon desc'], top: 500 }),
    ]).then(([a, b, c]) => { setSas(a); setSak(b); setMks(c); }).catch(e => setErr(e.message));
  }, []);
  const all = sas ?? [];
  const isOpen = (r: Rec) => [C(1), C(2), C(3)].includes(r.k3_durum);
  const ted = (r: Rec) => byId.get(ref(r, 'k3_tedarikci') ?? '')?.k3_ad ?? '';
  const info = useMemo(() => new Map(all.map(r => {
    const ks = sak.filter(k => ref(k, 'k3_satinalma') === r.k3_satinalmaid);
    const kalan = ks.filter(k => saKalan(k) > 0);
    return [r.k3_satinalmaid, { ks, kalan, termin: kalan.map(k => k.k3_termin).filter(Boolean).sort()[0] as string | undefined,
      mz: [...new Set(ks.map(k => byId.get(ref(k, 'k3_malzeme') ?? '')?.k3_ad).filter(Boolean))].join(', ') }];
  })), [all, sak, byId]);
  const days = (d: string) => Math.round((Date.parse(d) - Date.parse(today())) / 864e5);
  const scan = () => run(async () => {
    const v = q.trim().toUpperCase(); if (!v) return;
    const r = all.find(x => String(x.k3_sano).toUpperCase() === v);
    if (!r) throw new Error(`${v} bulunamadı.`);
    if (!isOpen(r)) throw new Error(`${v} teslim almaya açık değil (${label(SA_DURUM, r.k3_durum)}).`);
    onPick(r);
  });
  const open = all.filter(isOpen);
  const follow: FollowRow[] = [];
  for (const r of open) {
    const i = info.get(r.k3_satinalmaid)!;
    const base = { tarih: i.termin, title: r.k3_sano, sub: fmtDate(r.k3_tarih), mid: ted(r), midSub: i.mz, right: i.termin ? fmtDate(i.termin) : '', onClick: () => onPick(r) };
    if (r.k3_eslesme === C(2)) follow.push({ ...base, key: r.k3_satinalmaid + 'u', badge: { text: 'PO eşleşmesi uyumsuz', tone: 'red' } });
    else if (r.k3_eslesme !== C(1)) follow.push({ ...base, key: r.k3_satinalmaid + 'e', badge: { text: 'Tedarikçi teyidi eksik', tone: 'amber' } });
    if (i.termin) {
      const d = days(i.termin);
      if (d < 0) follow.push({ ...base, key: r.k3_satinalmaid + 't', badge: { text: `Teslim ${-d} gün gecikti`, tone: 'red' } });
      else if (d <= 3) follow.push({ ...base, key: r.k3_satinalmaid + 't', badge: { text: d ? `${d} gün içinde gelecek` : 'Bugün gelecek', tone: 'blue' } });
    }
  }
  const late = open.filter(r => { const t = info.get(r.k3_satinalmaid)!.termin; return t && days(t) < 0; }).length;
  const son30 = mks.filter(m => m.k3_kabulzamani && days(m.k3_kabulzamani.slice(0, 10)) >= -30);
  const tam = son30.filter(m => m.k3_karar === C(1)).length;
  const cols: Col<Rec>[] = [
    { key: 'no', title: 'SA no', value: r => r.k3_sano, filter: 'text', hideMobileLabel: true, render: r => <><b>{r.k3_sano}</b><div className="muted small">{fmtDate(r.k3_tarih)}</div></> },
    { key: 'ted', title: 'Tedarikçi', value: ted, filter: 'select' },
    { key: 'mz', title: 'Malzeme', value: r => info.get(r.k3_satinalmaid)!.mz, filter: 'text' },
    { key: 'kal', title: 'Bekleyen kalem', value: r => info.get(r.k3_satinalmaid)!.kalan.length, align: 'right', render: r => { const i = info.get(r.k3_satinalmaid)!; return `${i.kalan.length} / ${i.ks.length}`; } },
    { key: 'ter', title: 'Termin', value: r => info.get(r.k3_satinalmaid)!.termin, nowrap: true, render: r => {
      const t = info.get(r.k3_satinalmaid)!.termin; return <>{fmtDate(t)}{t && isOpen(r) && days(t) < 0 && <> <Badge text="Gecikti" tone="red" /></>}</>;
    } },
    { key: 'es', title: 'PO eşleşme', value: r => label(ESLESME, r.k3_eslesme ?? C(0)), filter: 'select', render: r => <Badge text={label(ESLESME, r.k3_eslesme ?? C(0))} tone={r.k3_eslesme === C(1) ? 'green' : r.k3_eslesme === C(2) ? 'red' : 'amber'} /> },
    { key: 'dur', title: 'Durum', value: r => label(SA_DURUM, r.k3_durum), filter: 'select', render: r => <Badge text={label(SA_DURUM, r.k3_durum)} tone={saTone(r.k3_durum)} /> },
  ];
  const mkCols: Col<Rec>[] = [
    { key: 'iqc', title: 'IQC no', value: r => r.k3_iqcno, filter: 'text', hideMobileLabel: true, render: r => <><b>{r.k3_iqcno}</b><div className="muted small">{fmtDateTime(r.k3_kabulzamani)}</div></> },
    { key: 'sa', title: 'SA no', value: r => all.find(x => x.k3_satinalmaid === ref(r, 'k3_satinalma'))?.k3_sano, filter: 'text' },
    { key: 'ted', title: 'Tedarikçi', value: r => byId.get(ref(r, 'k3_tedarikci') ?? '')?.k3_ad, filter: 'select' },
    { key: 'irs', title: 'İrsaliye', value: r => r.k3_irsaliyeno, filter: 'text' },
    { key: 'tip', title: 'Teslim tipi', value: r => label(TESLIM_TIPI, r.k3_teslimtipi), filter: 'select' },
    { key: 'kar', title: 'Karar', value: r => label(KARAR, r.k3_karar), filter: 'select', render: r => <Badge text={label(KARAR, r.k3_karar)} tone={r.k3_karar === C(1) ? 'green' : r.k3_karar === C(2) ? 'amber' : r.k3_karar === C(3) ? 'red' : 'grey'} /> },
  ];
  return (
    <div className="page wide">
      <div className="page-head"><div><h1>Mal kabul</h1><p className="muted small">FR-QMS-007 girdi muayenesi · ret → NCR · kabul → CoC · kimyasal → SDS / CoA</p></div></div>
      <div className="search-hero">
        <Icon name="search" />
        <input autoFocus placeholder="SA numarasını okutun veya yazın" value={q} onChange={e => setQ(e.target.value)} onKeyDown={e => e.key === 'Enter' && scan()} />
        <button className="primary" disabled={busy || !sas} onClick={scan}>Teslim al</button>
      </div>
      {err && <div className="card err">{err}</div>}
      {!sas && !err && <div className="loading">Yükleniyor…</div>}
      {sas && <>
        <SummaryCards items={[
          { label: 'Teslim bekleyen SA', value: String(open.length), sub: `${open.reduce((a, r) => a + info.get(r.k3_satinalmaid)!.kalan.length, 0)} kalem`, tone: 'blue', onClick: () => setSt(null) },
          { label: 'Geciken teslimat', value: String(late), sub: 'Termini geçmiş, gelmemiş', tone: late ? 'red' : 'green' },
          { label: 'Son 30 gün mal kabul', value: String(son30.length), sub: son30.length ? `%${Math.round((100 * tam) / son30.length)} tam kabul` : 'Kayıt yok', tone: 'purple' },
          { label: 'Ret / şartlı (30 gün)', value: String(son30.filter(m => m.k3_karar === C(2) || m.k3_karar === C(3)).length), sub: 'Tedarikçi performansı', tone: 'amber' },
        ]} />
        <div className="dash2">
          <FollowUp rows={follow} head={['SA', 'Tedarikçi / malzeme', 'Termin']} />
          <StatusSplit title="Satın alma durumu" rows={SA_DURUM.map((t, i) => ({ key: t, label: t, tone: saTone(C(i)), count: all.filter(r => r.k3_durum === C(i)).length }))} active={st} onPick={setSt} />
        </div>
        <h2>Satın alma siparişleri</h2>
        <DataGrid rows={all} cols={cols} rowKey={r => r.k3_satinalmaid} onRow={r => isOpen(r) && onPick(r)} file="satin-alma" search="SA no, tedarikçi, malzeme ara…"
          pre={r => (st ? label(SA_DURUM, r.k3_durum) === st : isOpen(r))} />
        <h2>Mal kabul kayıtları (IQC)</h2>
        <DataGrid rows={mks} cols={mkCols} rowKey={r => r.k3_malkabulid} onRow={r => onOpen(r.k3_malkabulid)} file="mal-kabul" search="IQC, SA, irsaliye, tedarikçi ara…" />
      </>}
    </div>
  );
}

const saTone = (v?: number): Tone => (v === C(4) ? 'green' : v === C(5) ? 'red' : v === C(3) ? 'blue' : v === C(2) ? 'blue' : v === C(1) ? 'amber' : 'grey');

const ANS: Record<Ans3, string> = { E: 'Evet', H: 'Hayır', UD: 'U/D' };
const KABUL_ONLY = [C(1), C(2), C(3)];
const kararTone = (v?: number): Tone => (v === C(1) ? 'green' : v === C(2) ? 'amber' : v === C(3) ? 'red' : 'grey');
const lotTone = (v?: number): Tone => (v === C(1) ? 'green' : v === C(2) ? 'red' : v === C(3) ? 'red' : 'amber');
const docTone = (v?: number): Tone => (v === GBD.dogru ? 'green' : v === GBD.uygunsuz ? 'red' : 'amber');
const kv = (k: string, val: React.ReactNode) => (val ? <div><dt>{k}</dt><dd>{val}</dd></div> : null);

const sade = (s?: string) => (s ?? '').toLocaleUpperCase('tr').replace(/\s+/g, '');
/** Etikette yazan ile malzeme kartı karşılaştırması. Kartı kopyalamak kişinin bilinçli seçimidir. */
function EtiketKarsilastir({ r, mz, onAyni }: { r: Line; mz: Rec; onAyni: (p: Partial<Line>) => void }) {
  const no: string = mz.k3_ureticiurunkodu || mz.k3_kod || '', ad: string = mz.k3_ad || '';
  const fark = [r.etMalzno.trim() && sade(r.etMalzno) !== sade(no) && 'malzeme no', r.etMalzad.trim() && sade(r.etMalzad) !== sade(ad) && 'malzeme adı'].filter(Boolean);
  return <div className="small">Malzeme kartı: <b>{no}</b> · {ad} {(!r.etMalzno.trim() || !r.etMalzad.trim()) && <button type="button" className="link" onClick={() => onAyni({ etMalzno: no, etMalzad: ad })}>Etikette de aynısı yazıyor</button>}
    {fark.length > 0 && <div className="warn">Etiketteki {fark.join(' ve ')} karttakinden farklı. Doğru malzeme mi, kontrol edin.</div>}</div>;
}
/** Siparişteki asgari kalan raf ömrü şartının sonucu. */
function RafDurumu({ r }: { r: Line }) {
  if (!r.sart?.rafomru) return null;
  const s = rafOmru(r.sart.rafomru, r.skt, r.uretim, today());
  return <div className="small"><span className="muted">Raf ömrü şartı: {r.sart.rafomru}.</span> {s.hata ? <span className="neg">Karşılanmıyor: {s.hata}.</span> : s.okunamadi ? <span className="warn">Şart otomatik denetlenemiyor; siz değerlendirin.</span> : r.skt && !s.uretimGerek ? <span className="ok">Karşılanıyor.</span> : null}</div>;
}

/* ================================================================== FR-QMS-007 formu */
function Receive({ sa, onBack, onDone }: { sa: Rec; onBack: () => void; onDone: (id: string) => void }) {
  const me = useMe();
  const { byId } = useMasters();
  const { busy, run } = useAction();
  const ted = byId.get(ref(sa, 'k3_tedarikci') ?? '');
  const [eslesme, setEslesme] = useState<number>(sa.k3_eslesme ?? C(0));
  const [teyitNo, setTeyitNo] = useState('');
  const [teyitsiz, setTeyitsiz] = useState(false);
  const [irsaliye, setIrsaliye] = useState('');
  const [tip, setTip] = useState(C(0));
  const [rows, setRows] = useState<Line[] | null>(null);
  const [bk, setBk] = useState<BelgeKontrol>({});
  const [genel, setGenel] = useState('');
  const [tbilgi, setTbilgi] = useState(false);
  const [tried, setTried] = useState(false);
  const [hata, setHata] = useState('');
  const [now] = useState(() => new Date().toLocaleString('tr-TR', { dateStyle: 'short', timeStyle: 'short' }));
  useEffect(() => {
    list(SET.satinalmakalemi, { filter: `_k3_satinalma_value eq ${sa.k3_satinalmaid}`, orderBy: ['k3_satir asc'] }).then(async ks => {
      const sat = await listByIds(SET.satkalemi, 'k3_satkalemiid', ks.map(k => ref(k, 'k3_satkalemi') ?? ''), { select: ['k3_satkalemiid', 'k3_flowdown'] });
      setRows(ks.filter(k => saKalan(k) > 0).map(k => {
        const kalan = sayiYaz(saKalan(k));
        const talep = sat.find(x => x.k3_satkalemiid === ref(k, 'k3_satkalemi'));
        return { key: ++seq, sak: k, include: true, uretim: '', sart: talep && parseFlow(talep.k3_flowdown), ureticilotu: '', seri: '', etMusno: '', etMalzno: '', etMalzad: '', miktar: kalan, irsaliyemiktar: kalan, skt: '', sicaklik: '', aciklama: '', kimyasal: false };
      }));
    }).catch(e => setHata((e as Error).message));
  }, [sa]);

  // Etiketteki malzeme no ve adı karttan kendiliğinden dolmaz: kişi etiketi okuyup yazar, kartla farkı ekran gösterir.
  // tedarikçinin K3'e verdiği müşteri no: aynı tedarikçiden son teslim alınan etiketten gelir
  const [sonMusNo, setSonMusNo] = useState('');
  useEffect(() => { const t = ref(sa, 'k3_tedarikci'); if (t) sonMusteriNo(t).then(setSonMusNo).catch(() => undefined); }, [sa]);
  const satirVar = !!rows;
  useEffect(() => { if (sonMusNo && satirVar) setRows(rs => rs?.map(r => (r.etMusno ? r : { ...r, etMusno: sonMusNo })) ?? rs); }, [sonMusNo, satirVar]);
  // same supplier label received before? (tracking key lookup, debounced)
  const keys = (rows ?? []).filter(r => r.include && r.ureticilotu.trim()).map(r => trackKey({ malzno: r.etMalzno, lot: r.ureticilotu, skt: r.skt, musno: r.etMusno }).key);
  const keySig = keys.join(',');
  const [dups, setDups] = useState<Map<string, string>>(new Map());
  useEffect(() => {
    const t = setTimeout(() => { sameKeyLots(keys).then(ls => setDups(new Map(ls.map(x => [x.k3_takipkey, x.k3_hmlotno])))).catch(() => {}); }, 600);
    return () => clearTimeout(t);
  }, [keySig]); // eslint-disable-line react-hooks/exhaustive-deps
  const matched = eslesme === C(1);
  const checkTeyit = () => run(async () => {
    const ok = teyitNo.trim().toUpperCase() === String(sa.k3_sano).toUpperCase();
    const v = ok ? C(1) : C(2);
    await update(SET.satinalma, sa.k3_satinalmaid, { k3_teyittekisano: teyitNo.trim(), k3_teyittarihi: today(), k3_eslesme: v, ...(ok && sa.k3_durum === C(1) ? { k3_durum: C(2) } : {}) });
    setEslesme(v);
    if (!ok) throw new Error(`Uyumsuz: teyitte ${teyitNo.trim()}, sipariş ${sa.k3_sano}. Satın almaya bildirin.`);
    return 'PO eşleşmesi uygun';
  });
  const setRow = (key: number, p: Partial<Line>) => setRows(rs => rs!.map(r => {
    if (r.key !== key) return r;
    const n = { ...r, ...p }; n.belge = belgeOf(n);
    // follow the three checks with the suggested decision until the user picks one that differs
    if (('belgeler' in p || 'kimyasal' in p || 'fiziksel' in p || 'teknik' in p) && (r.karar == null || r.karar === suggest(r))) n.karar = suggest(n);
    return n;
  }));
  const splitRow = (r: Line) => setRows(rs => { const i = rs!.indexOf(r); const n = [...rs!]; n.splice(i + 1, 0, { ...r, key: ++seq, ureticilotu: '', seri: '', miktar: '', irsaliyemiktar: '', skt: '', uretim: '', sicaklik: '', aciklama: '', files: undefined, belgeler: undefined, belge: undefined, fiziksel: undefined, teknik: undefined, karar: undefined }); return n; });
  const pickTip = (v: number) => { setTip(v); setRows(rs => rs?.map(r => { const n = { ...r, kimyasal: v === C(1) ? true : r.kimyasal }; return { ...n, belge: belgeOf(n) }; }) ?? rs); };
  const active = (rows ?? []).filter(r => r.include);
  const genelKarar = overall(active.filter(r => r.karar), false);
  const anyNotOk = active.some(r => r.karar === C(2) || r.karar === C(3));
  const setB = (k: string, p: Partial<BelgeKontrol[string]>) => setBk(b => ({ ...b, [k]: { ...b[k], ...p, ...(p.m && p.m !== 'E' ? { u: undefined } : {}) } }));

  const save = () => run(async () => {
    setTried(true);
    if (!matched && !teyitsiz) throw new Error('Önce PO eşleşme kontrolünü yapın');
    const p = { sa, lines: rows ?? [], irsaliye, tip, teyitsiz, bk, genel, tedarikcibilgi: tbilgi, byId };
    const errs = receiptErrors(p);
    if (errs.length) throw new Error(`${errs.length} eksik: ${errs[0]}${errs.length > 1 ? ' (diğerleri formda kırmızı)' : ''}`);
    const id = await saveReceipt(p, me);
    onDone(id);
    const ret = active.filter(r => r.karar === C(3)).length;
    return `Mal kabul kaydedildi${ret ? `; ${ret} ret için NCR açıldı` : ''}. Belgeleri (CoC / SDS / CoA) doldurun.`;
  });
  const bErrs = tried ? receiptErrors({ sa, lines: rows ?? [], irsaliye, tip, teyitsiz, bk, genel, tedarikcibilgi: tbilgi, byId }).filter(e => e.startsWith('Belge kontrolü') || e.startsWith('Raf')) : [];

  return (
    <div className="page">
      <div className="page-head"><button className="back" onClick={onBack}>‹ Geri</button><div><h1>{sa.k3_sano}</h1><p className="muted small">Girdi muayene ve kabul formu</p></div></div>

      <div className={`card ${matched ? 'ok' : eslesme === C(2) ? 'err' : 'warn'}`}>
        <h3>PO eşleşme kontrolü <Badge text={label(ESLESME, eslesme)} tone={matched ? 'green' : eslesme === C(2) ? 'red' : 'amber'} /></h3>
        {matched ? <p className="small">Tedarikçi teyidindeki K3 SA no siparişle aynı{sa.k3_teyittekisano || teyitNo ? ` (${sa.k3_teyittekisano || teyitNo})` : ''}.</p> : <>
          <Field label="Tedarikçi teyidinde yazan K3 SA no" hint="Teyit belgesindeki numarayı okutun ya da yazın">
            <input value={teyitNo} onChange={e => setTeyitNo(e.target.value)} onKeyDown={e => e.key === 'Enter' && checkTeyit()} />
          </Field>
          <div className="actions">
            <button className="primary" disabled={busy || !teyitNo.trim()} onClick={checkTeyit}>Kontrol et</button>
            <label className="check"><input type="checkbox" checked={teyitsiz} onChange={e => setTeyitsiz(e.target.checked)} /> Teyit yok: lotları karantinaya alarak devam et</label>
          </div>
        </>}
      </div>

      <section className="card">
        <h2>A · Teslimat bilgileri</h2>
        <dl className="kvgrid">{kv('Tarih – saat', `${now} (kayıtta otomatik)`)}{kv('Teslim alan', me || '…')}{kv('Tedarikçi firma', ted?.k3_ad)}{kv('Sipariş no (PO)', `${sa.k3_sano}${sa.k3_tedarikcisiparisno ? ` · tedarikçi ${sa.k3_tedarikcisiparisno}` : ''}`)}</dl>
        <Field label="İrsaliye no *"><input value={irsaliye} onChange={e => setIrsaliye(e.target.value)} /></Field>
        <Field label="Teslimat tipi"><Choice options={TESLIM_TIPI} value={tip} onChange={pickTip} /></Field>
      </section>

      <h2>B · Girdi muayene tablosu</h2>
      {hata && <div className="card err">Kalemler okunamadı: {hata}</div>}
      {!rows && !hata && <Yukleniyor satir />}
      {rows && !rows.length && <div className="card">Bu siparişte teslim bekleyen kalem yok.</div>}
      {rows?.map((r, idx) => {
        const mz = byId.get(ref(r.sak, 'k3_malzeme') ?? '');
        const kalan = saKalan(r.sak);
        const over = rows.filter(x => x.include && x.sak === r.sak).reduce((a, x) => a + num(x.miktar), 0) > kalan;
        const errs = tried && r.include ? lineErrors(r, mz, bk) : [];
        const birim = label(BIRIM, mz?.k3_birim);
        return (
          <div key={r.key} className={`card line ${!r.include ? 'off' : r.karar === C(1) ? 'ok' : r.karar === C(3) ? 'err' : r.karar === C(2) ? 'warn' : ''}`}>
            <div className="line-head">
              <div><b>{idx + 1} · {mz?.k3_ad}</b><div className="muted small">{mz?.k3_kod} · SA satır {r.sak.k3_satir} · bekleyen {fmtNum(kalan)} {birim} · {label(DEPO, mz?.k3_depolamasarti)}</div></div>
              <label className="check"><input type="checkbox" checked={r.include} onChange={e => setRow(r.key, { include: e.target.checked })} /> Geldi</label>
            </div>
            {r.include && <>
              <div className="grid2">
                <Field label={`Teslim miktarı (${birim}) *`} hint={over ? 'Bekleyen miktarı aşıyor' : undefined}><input inputMode="decimal" value={r.miktar} onChange={e => setRow(r.key, { miktar: e.target.value.replace(/[^\d.,]/g, '') })} /></Field>
                <Field label={`İrsaliye miktarı (${birim}) *`} hint={num(r.miktar) !== num(r.irsaliyemiktar) && r.irsaliyemiktar ? 'Teslim miktarından farklı: açıklama yazın' : undefined}><input inputMode="decimal" value={r.irsaliyemiktar} onChange={e => setRow(r.key, { irsaliyemiktar: e.target.value.replace(/[^\d.,]/g, '') })} /></Field>
                <Field label="Model / seri no"><input value={r.seri} onChange={e => setRow(r.key, { seri: e.target.value })} /></Field>
                {frozen(mz) && <Field label="Teslim anı sıcaklığı (°C) *" hint={r.sicaklik && !coldOk(r.sicaklik) ? '−18 °C ± 2 dışında: HOLD (QP-QUA-001 7.6)' : 'Veri logger okuması, hedef −18 °C ± 2'}><input data-nokta inputMode="decimal" value={r.sicaklik} onChange={e => setRow(r.key, { sicaklik: e.target.value.replace(/[^\d.,-]/g, '') })} /></Field>}
              </div>
              <fieldset className="vlabel">
                <legend>Tedarikçi ambalaj etiketi</legend>
                <div className="grid2">
                  <Field label="Lot no *"><input value={r.ureticilotu} onChange={e => setRow(r.key, { ureticilotu: e.target.value })} placeholder="Etiketteki lot / batch" /></Field>
                  <Field label={`SKT${mz?.k3_rafomruzorunlu ? ' *' : ''}`} hint={r.skt && r.skt < today() ? 'Tarihi geçmiş: lot "Tarihi geçmiş" olarak açılır' : undefined}><input type="date" value={r.skt} onChange={e => setRow(r.key, { skt: e.target.value })} /></Field>
                  {(r.uretim || rafOmru(r.sart?.rafomru, r.skt || '9999-12-31', '', today()).uretimGerek || mz?.k3_rafomruzorunlu) && <Field label="Üretim tarihi" hint={rafOmru(r.sart?.rafomru, r.skt || '9999-12-31', '', today()).uretimGerek ? 'Raf ömrü şartı yüzde olduğu için tam kabulde zorunlu' : undefined}><input type="date" max={today()} value={r.uretim} onChange={e => setRow(r.key, { uretim: e.target.value })} /></Field>}
                  <Field label="Müşteri no" hint={sonMusNo ? 'Bu tedarikçinin son etiketinden geldi; etiketle karşılaştırın' : 'Etikette K3 için yazan müşteri no; yoksa boş. Sonraki teslimatta otomatik gelir'}><input value={r.etMusno} onChange={e => setRow(r.key, { etMusno: e.target.value })} /></Field>
                  <Field label="Malzeme no *" hint="Etiketten okuyup yazın"><input value={r.etMalzno} onChange={e => setRow(r.key, { etMalzno: e.target.value })} /></Field>
                  <Field label="Malzeme adı *" hint="Etiketten okuyup yazın"><input value={r.etMalzad} onChange={e => setRow(r.key, { etMalzad: e.target.value })} /></Field>
                </div>
                {mz && <EtiketKarsilastir r={r} mz={mz} onAyni={p => setRow(r.key, p)} />}
                <RafDurumu r={r} />
                {r.ureticilotu.trim() && (() => { const k = trackKey({ malzno: r.etMalzno, lot: r.ureticilotu, skt: r.skt, musno: r.etMusno }).key; const dup = dups.get(k);
                  return <div className="small">Takip anahtarı <b className="mono">{k}</b>{dup ? <> · <span className="warn">Bu etiket daha önce {dup} olarak alındı; aynı lotun ikinci teslimatı mı kontrol edin.</span></> : <span className="muted"> · iç etikete ve lot kaydına yazılır</span>}</div>; })()}
              </fieldset>
              <label className="check"><input type="checkbox" checked={r.kimyasal} onChange={e => setRow(r.key, { kimyasal: e.target.checked })} /> Kimyasal / reçine: SDS ve CoA zorunlu</label>
              {(r.sart?.coa || r.sart?.sds) && !r.kimyasal && <p className="muted small">Satın alma şartında istenen belge: {[r.sart.coa && 'CoA', r.sart.sds && 'SDS'].filter(Boolean).join(', ')}</p>}
              <div className="grid3">{requiredDocs(r.kimyasal, r.sart).map(t => <Field key={t} label={`${docAd(t)} belgesi`}><YesNo value={r.belgeler?.[t]} onChange={v => setRow(r.key, { belgeler: { ...r.belgeler, [t]: v } })} yes="Var" no="Eksik" /></Field>)}</div>
              <Field label="Fiziksel durum (ambalaj / hasar)"><YesNo value={r.fiziksel} onChange={v => setRow(r.key, { fiziksel: v })} no="Hasarlı" /></Field>
              <Field label="Teknik uygunluk (şartname)"><YesNo value={r.teknik} onChange={v => setRow(r.key, { teknik: v })} no="Değil" /></Field>
              <Field label="Kabul türü *"><Choice options={KALEM_KARAR} only={KABUL_ONLY} value={r.karar} onChange={v => setRow(r.key, { karar: v })} /></Field>
              <Field label={`Açıklama${r.karar === C(2) || r.karar === C(3) ? ' *' : ''}`}><input value={r.aciklama} onChange={e => setRow(r.key, { aciklama: e.target.value })} placeholder={r.karar === C(3) ? 'Ret nedeni: NCR bulgusuna yazılır' : r.karar === C(2) ? 'Eksik belge / şart' : ''} /></Field>
              {r.karar && r.karar !== C(3) && <fieldset className="vlabel">
                <legend>Tedarikçi belgeleri {r.karar === C(1) ? '(tam kabulde zorunlu)' : '(gelmediyse sonra IQC sayfasından yüklenir)'}</legend>
                <p className="muted small">Belgeyi tedarikçi düzenler; burada taranmış hali (PDF / JPG, en fazla {DOC_MAX_MB} MB) yüklenir. Kontrol alanları kayıttan sonra doldurulup doğrulanır.</p>
                {requiredDocs(r.kimyasal, r.sart).map(t => { const f = r.files?.[t]; const fe = f && fileError(f);
                  return <div key={t} className="file-row">
                    <b>{docAd(t)}</b>
                    {f ? <span className={fe ? 'neg small' : 'small'}>{f.name} · {Math.ceil(f.size / 1024)} KB</span> : <span className="muted small">yüklenmedi</span>}
                    <label className="btn-file">{f ? 'Değiştir' : 'Dosya seç'}<input type="file" accept={DOC_ACCEPT} onChange={e => { const x = e.target.files?.[0]; e.target.value = ''; if (x) setRow(r.key, { files: { ...r.files, [t]: x } }); }} /></label>
                    {f && <button className="link" onClick={() => { const n = { ...r.files }; delete n[t]; setRow(r.key, { files: n }); }}>Kaldır</button>}
                  </div>; })}
              </fieldset>}
              {errs.map(e => <div key={e} className="neg small">✗ {e.replace(/^[^:]*: /, '')}</div>)}
              <div className="line-foot">
                {r.karar === C(3) ? <Badge text="Ret: lot karantinaya, NCR (FR-QMS-002-F01) açılır" tone="red" />
                  : r.karar ? <Badge text={`Doldurulacak: ${requiredDocs(r.kimyasal, r.sart).map(t => GB_KISA[t - C(0)]).join(', ')}${r.karar === C(2) ? ' + KK onayı' : ''}`} tone={r.karar === C(1) ? 'green' : 'amber'} /> : null}
                <button className="link" onClick={() => splitRow(r)}>+ Aynı malzemeden başka üretici lotu</button>
              </div>
            </>}
          </div>
        );
      })}

      <section className="card">
        <h2>C · Belge kontrolü</h2>
        <table className="grid-table fit bk"><thead><tr><th>Kontrol edilen belge</th><th>Mevcut mu?</th><th>Uygun mu?</th><th>Not</th></tr></thead><tbody>
          {BELGE_ROWS.map(b => {
            const x = bk[b.key] ?? {};
            return <tr key={b.key}>
              <td><b>{b.ad}</b><div className="muted small">{b.ger}</div></td>
              <td><div className="chips">{(['E', 'H', 'UD'] as const).map(k => <button key={k} className={x.m === k ? 'on' : ''} onClick={() => setB(b.key, { m: k })}>{ANS[k]}</button>)}</div></td>
              <td><div className="chips">{x.m === 'E' ? [true, false].map(v => <button key={String(v)} className={x.u === v ? 'on' : ''} onClick={() => setB(b.key, { u: v })}>{v ? 'Uygun' : 'Değil'}</button>) : <span className="muted small">—</span>}</div></td>
              <td><input value={x.not ?? ''} placeholder={x.m === 'UD' ? 'Gerekçe *' : x.m === 'H' ? 'Eksik / talep edildi' : ''} onChange={e => setB(b.key, { not: e.target.value })} /></td>
            </tr>;
          })}
        </tbody></table>
        {bErrs.map(e => <div key={e} className="neg small">✗ {e}</div>)}
        <p className="muted small">Uygulanamaz seçimi gerekçelendirilir. Eksik belge nedeniyle şartlı kabul, üretimde kullanım izni değildir; malzeme bekletilir.</p>
      </section>

      <section className="card">
        <h2>D · Kabul kararı</h2>
        <p>{active.some(r => r.karar) ? <Badge text={teyitsiz ? 'Beklemede — teyit yok, karantina' : label(KARAR, genelKarar)} tone={teyitsiz ? 'grey' : kararTone(genelKarar)} /> : <span className="muted small">Kalemlerin kabul türü seçilince hesaplanır.</span>}</p>
        <Field label="Not (isteğe bağlı)" hint="Teslimatın genelini ilgilendiren açıklama veya çekilen fotoğrafın dosya adı"><textarea rows={2} value={genel} onChange={e => setGenel(e.target.value)} /></Field>
        {anyNotOk && <label className="check"><input type="checkbox" checked={tbilgi} onChange={e => setTbilgi(e.target.checked)} /> Tedarikçi bilgilendirildi (şartlı kabul / ret)</label>}
        {tried && anyNotOk && !tbilgi && genelKarar === C(2) && <div className="neg small">✗ Tedarikçinin bilgilendirildiğini işaretleyin</div>}
      </section>

      <section className="card">
        <h2>E · İmzalar</h2>
        <dl className="kvgrid">{kv('Mal kabul yapan (Depo / Ops.)', `${me || '…'} — kayıtta imzalanır`)}{kv('Kalite kontrol (gerekirse)', 'IQC kaydında; şartlı kabulde zorunlu')}{kv('Satın alma bilgi', 'IQC kaydında')}</dl>
      </section>

      <div className="sticky-bar">
        <div><small>{active.length} lot</small><b>{active.filter(r => r.karar === C(1)).length} kabul · {active.filter(r => r.karar === C(2)).length} şartlı · {active.filter(r => r.karar === C(3)).length} ret</b></div>
        <button className="primary" disabled={busy || !rows?.length} onClick={save}>{busy ? 'Kaydediliyor…' : 'Formu kaydet'}</button>
      </div>
      <p className="muted small" style={{ textAlign: 'right' }}>FR-QMS-007 r01</p>
    </div>
  );
}

/* ================================================================== IQC kaydı */
function Detail({ id, onBack }: { id: string; onBack: () => void }) {
  const me = useMe();
  const go = useNav();
  const { byId } = useMasters();
  const { busy, run } = useAction();
  const [d, setD] = useState<Receipt | null>(null);
  const [err, setErr] = useState('');
  const [doc, setDoc] = useState<string | null>(null);
  const [print, setPrint] = useState<'' | 'labels' | 'forms'>('');
  const load = () => loadReceipt(id).then(setD).catch(e => setErr(e.message));
  useEffect(() => { load(); }, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (print) { const t = setTimeout(() => { window.print(); setPrint(''); }, 300); return () => clearTimeout(t); } }, [print]);
  if (err) return <div className="page"><button className="back" onClick={onBack}>← Mal kabul</button><div className="card err">{err}</div></div>;
  if (!d) return <Yukleniyor />;
  const mk = d.mk;
  const open = d.docs.find(x => x.k3_girisbelgeid === doc);
  if (open) return <DocForm d={d} doc={open} onBack={() => setDoc(null)} onChanged={load} />;

  const bk = parseJson<BelgeKontrol>(mk.k3_belgekontrol, {});
  const mzOf = (l: Rec) => byId.get(ref(l, 'k3_malzeme') ?? '');
  const ncrOf = (l: Rec) => d.ncrs.find(n => n.k3_ncrid === ref(l, 'k3_ncr'));
  const todo: { key: string; text: string; tone: Tone; act?: () => void; btn?: string }[] = [];
  for (const l of d.lines) {
    const lot = lotOf(d, l.k3_malkabulkalemiid), mz = mzOf(l);
    const n = ncrOf(l);
    if (n && n.k3_durum < C(5)) todo.push({ key: l.k3_malkabulkalemiid + 'n', text: `${mz?.k3_ad} · ${lot?.k3_hmlotno}: ${n.k3_ncrno} ${label(NCR_DURUM, n.k3_durum)}`, tone: 'red', btn: 'NCR formunu tamamla', act: () => go({ page: 'ncr', id: n.k3_ncrid }) });
    for (const b of lineBlockers(d, l)) todo.push({ key: l.k3_malkabulkalemiid + b, text: `${mz?.k3_ad} · ${lot?.k3_hmlotno}: ${b}`, tone: 'amber' });
  }
  const labels: LotLabel[] = d.lines.map(l => {
    const lot = lotOf(d, l.k3_malkabulkalemiid), mz = mzOf(l);
    return { hmNo: lot?.k3_hmlotno ?? '', malzeme: mz?.k3_ad ?? '', ureticiLotu: l.k3_ureticilotu, skt: l.k3_skt, iqcNo: mk.k3_iqcno, saNo: d.sa?.k3_sano,
      malzNo: lot?.k3_etiketmalzemeno ?? mz?.k3_kod, malzAd: lot?.k3_etiketmalzemeadi, musNo: lot?.k3_etiketmusterino, key: lot?.k3_takipkey, kabul: fmtDateTime(lot?.k3_kabulzamani ?? mk.k3_kabulzamani),
      durum: (lot?.k3_kalitedurumu === C(1) ? 'Kabul' : lot?.k3_kalitedurumu === C(0) ? 'Beklemede' : 'Karantina') as LotLabel['durum'], miktar: `${fmtNum(l.k3_miktar, 3)} ${label(BIRIM, mz?.k3_birim)}`, tarih: fmtDate(mk.k3_kabulzamani) };
  }).filter(l => l.hmNo);
  const sign = (kind: 'kk' | 'sa') => run(async () => { const rel = await signReceipt(d, kind, me); await load(); return kind === 'kk' ? `Kalite kontrol onayı verildi${rel.length ? `; serbest: ${rel.join(', ')}` : ''}` : 'Satın alma bilgisi imzalandı'; });
  const sig = (t: string, who?: string, when?: string, btn?: React.ReactNode) => <div className="card" style={{ margin: 0 }}><div className="muted small">{t}</div>{who ? <><b>{who}</b><div className="muted small">{fmtDateTime(when)}</div></> : btn ?? <span className="muted small">—</span>}</div>;

  return (
    <div className="page wide">
      <div className="page-head"><button className="back" onClick={onBack}>← Mal kabul</button>
        <div className="chips"><button className="primary" onClick={() => setPrint('forms')} title="FR-QMS-007 ve giriş belgeleri, ıslak imza için">Formları yazdır ({1 + d.docs.length})</button><button disabled={!labels.length} onClick={() => setPrint('labels')}>Lot etiketleri ({labels.length})</button><button onClick={() => go({ page: 'iz', q: mk.k3_iqcno })}>İzlenebilirlik</button></div>
      </div>
      <div className="card">
        <div className="row-main"><h1 style={{ margin: 0 }}>{mk.k3_iqcno}</h1><Badge text={label(KARAR, mk.k3_karar)} tone={kararTone(mk.k3_karar)} /></div>
        <div className="row-sub"><span>Girdi muayene ve kabul</span><span>{byId.get(ref(mk, 'k3_tedarikci') ?? '')?.k3_ad}</span><span>{d.sa?.k3_sano}</span><span>İrsaliye {mk.k3_irsaliyeno}</span><span>{label(TESLIM_TIPI, mk.k3_teslimtipi)}</span><span>{fmtDateTime(mk.k3_kabulzamani)}</span></div>
      </div>

      <section className={`card ${todo.length ? 'accent' : 'ok'}`}>
        <h2>Yapılacaklar</h2>
        {!todo.length ? <p className="small">Tüm kalemler karara bağlandı; kabul edilen lotlar kullanıma uygun.</p> :
          <table className="follow"><tbody>{todo.map(t => <tr key={t.key}><td><Badge text={t.tone === 'red' ? 'NCR' : 'Bekliyor'} tone={t.tone} /> {t.text}</td><td className="num">{t.act && <button className="link" onClick={t.act}>{t.btn}</button>}</td></tr>)}</tbody></table>}
      </section>

      <section className="card">
        <h2>B · Girdi muayene tablosu</h2>
        <table className="grid-table fit"><thead><tr><th>#</th><th>Malzeme / lot</th><th>Miktar</th><th>Kontroller</th><th>Kabul türü</th><th>HM lotu</th><th>Belgeler / NCR</th></tr></thead><tbody>
          {d.lines.map((l, i) => {
            const mz = mzOf(l), lot = lotOf(d, l.k3_malkabulkalemiid), n = ncrOf(l), birim = label(BIRIM, mz?.k3_birim);
            const ck = (ok: boolean, no: string) => <div className={ok ? 'ok small' : 'neg small'}>{ok ? '✓' : '✗'} {ok ? no.split('|')[0] : no.split('|')[1]}</div>;
            return <tr key={l.k3_malkabulkalemiid}>
              <td>{i + 1}</td>
              <td><b>{mz?.k3_ad}</b><div className="muted small">{l.k3_etiketmalzemeno ? `${l.k3_etiketmalzemeno} · ` : ''}{l.k3_etiketmusterino ? `müşteri no ${l.k3_etiketmusterino} · ` : ''}Lot {l.k3_ureticilotu}{l.k3_seri ? ` · seri ${l.k3_seri}` : ''}{l.k3_skt ? ` · SKT ${fmtDate(l.k3_skt)}` : ''}{l.k3_sicaklik != null ? ` · ${fmtNum(l.k3_sicaklik, 1)} °C` : ''}{l.k3_kimyasal ? ' · kimyasal' : ''}</div>{l.k3_aciklama && <div className="small">{l.k3_aciklama}</div>}</td>
              <td>{fmtNum(l.k3_miktar, 3)} {birim}<div className="muted small">irsaliye {fmtNum(l.k3_irsaliyemiktar, 3)}</div></td>
              <td>{[C(0), C(1), C(2)].some(t => bk[satirBelge(l.k3_satir, t)]) ? [C(0), C(1), C(2)].filter(t => bk[satirBelge(l.k3_satir, t)]).map(t => <div key={t}>{ck(bk[satirBelge(l.k3_satir, t)].m === 'E', `${docAd(t)}|${docAd(t)} eksik`)}</div>) : ck(!!l.k3_belgeuygun, 'Belge|Belge eksik')}{ck(!!l.k3_fizikseluygun, 'Fiziksel|Hasarlı')}{ck(!!l.k3_teknikuygun, 'Teknik|Teknik değil')}</td>
              <td><Badge text={label(KALEM_KARAR, l.k3_karar)} tone={kararTone(l.k3_karar)} /></td>
              <td>{lot ? <><b>{lot.k3_hmlotno}</b>{lot.k3_takipkey && <div className="muted small mono">{lot.k3_takipkey}</div>}<div><Badge text={label(KALITE, lot.k3_kalitedurumu)} tone={lotTone(lot.k3_kalitedurumu)} /></div></> : '—'}</td>
              <td><div className="chips">{docsOf(d, l.k3_malkabulkalemiid).map(x => <button key={x.k3_girisbelgeid} onClick={() => setDoc(x.k3_girisbelgeid)} title={label(GB_DURUM, x.k3_durum)}>
                {x.k3_durum === GBD.dogru ? '✓' : x.k3_durum === GBD.uygunsuz ? '✗' : '○'} {GB_KISA[x.k3_tur - C(0)]}</button>)}
                {n && <button onClick={() => go({ page: 'ncr', id: n.k3_ncrid })}>{n.k3_ncrno}</button>}</div></td>
            </tr>;
          })}
        </tbody></table>
      </section>

      <section className="card">
        <h2>Giriş belgeleri</h2>
        {!d.docs.length ? <p className="muted small">Kabul edilen kalem yok; belge gerekmiyor.</p> :
          <table className="grid-table fit"><thead><tr><th>Kayıt no</th><th>Belge</th><th>Lot</th><th>Tedarikçi belgesi</th><th>Durum</th><th></th></tr></thead><tbody>
            {d.docs.map(x => {
              const lot = d.lots.find(t => t.k3_hmlotid === ref(x, 'k3_hmlot'));
              return <tr key={x.k3_girisbelgeid}>
                <td><b>{x.k3_kayitno}</b></td><td>{label(GB_TUR, x.k3_tur)}</td><td>{lot?.k3_hmlotno}<div className="muted small">{lot?.k3_ureticilotu}</div></td>
                <td>{x.k3_dosyaadi ? <button className="link" onClick={() => run(async () => { openBytes(await downloadFile(SET.girisbelge, x.k3_girisbelgeid, 'k3_dosya'), x.k3_dosyaadi); return ''; })}>📎 {x.k3_dosyaadi}</button> : <span className="warn small">dosya yok</span>}
                  <div className="muted small">{[x.k3_belgeno, fmtDate(x.k3_belgetarihi)].filter(Boolean).join(' · ')}</div></td>
                <td><Badge text={label(GB_DURUM, x.k3_durum)} tone={docTone(x.k3_durum)} />{x.k3_dogrulayan && <div className="muted small">{x.k3_dogrulayan} · {fmtDateTime(x.k3_dogrulamazamani)}</div>}</td>
                <td><button className={x.k3_durum === GBD.bekliyor ? 'primary' : 'secondary'} onClick={() => setDoc(x.k3_girisbelgeid)}>{x.k3_durum === GBD.bekliyor ? 'Doldur' : 'Aç'}</button></td>
              </tr>;
            })}
          </tbody></table>}
      </section>

      <section className="card">
        <h2>C · Belge kontrolü</h2>
        <table className="grid-table fit"><thead><tr><th>Belge</th><th>Mevcut mu?</th><th>Uygun mu?</th><th>Not</th></tr></thead><tbody>
          {BELGE_ROWS.map(b => { const x = bk[b.key] ?? {}; return <tr key={b.key}><td>{b.ad}</td>
            <td><Badge text={x.m ? ANS[x.m] : '—'} tone={x.m === 'E' ? 'green' : x.m === 'H' ? 'red' : 'grey'} /></td>
            <td>{x.m === 'E' ? <Badge text={x.u ? 'Uygun' : 'Değil'} tone={x.u ? 'green' : 'red'} /> : '—'}</td><td className="small">{x.not}</td></tr>; })}
        </tbody></table>
      </section>

      <section className="card">
        <h2>D · Kabul kararı</h2>
        <dl className="kvgrid">{kv('Karar', label(KARAR, mk.k3_karar))}{kv('Tedarikçi bilgilendirildi', mk.k3_tedarikcibilgi ? 'Evet' : mk.k3_karar === C(1) ? '' : 'Hayır')}{kv('Not', mk.k3_aciklama)}</dl>
      </section>

      <section className="card">
        <h2>E · İmzalar</h2>
        <div className="grid2" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))' }}>
          {sig('Mal kabul yapan (Depo / Ops.)', mk.k3_teslimalan, mk.k3_kabulzamani)}
          {sig('Kalite kontrol (gerekirse)', mk.k3_kkonaylayan, mk.k3_kkonayzamani, <>
            {me && me === mk.k3_teslimalan && <p className="warn small">Mal kabulü siz yaptınız; onaylarsanız kayda uyarı düşer.</p>}
            <button className="primary" disabled={busy} onClick={() => sign('kk')}>Kalite kontrol onayı ver</button></>)}
          {sig('Satın alma bilgi', mk.k3_sabilgi, mk.k3_sabilgizamani, <button className="secondary" disabled={busy} onClick={() => sign('sa')}>Bilgi alındı olarak imzala</button>)}
        </div>
      </section>

      {mk.k3_gecmis && <section className="card"><h2>Geçmiş</h2><div className="small pre">{mk.k3_gecmis}</div></section>}
      <p className="muted small" style={{ textAlign: 'right' }}>FR-QMS-007 r01</p>
      {print === 'labels' && <PrintArea>{labels.map(l => <LotLabelView key={l.hmNo} l={l} />)}</PrintArea>}
      {print === 'forms' && <PrintArea><Fr007Print d={d} byId={byId} />{d.docs.map(x => <DocPrint key={x.k3_girisbelgeid} doc={x} d={d} byId={byId} />)}</PrintArea>}
    </div>
  );
}

/* ================================================================== CoC / SDS / CoA formu */
function DocForm({ d, doc, onBack, onChanged }: { d: Receipt; doc: Rec; onBack: () => void; onChanged: () => Promise<void> }) {
  const me = useMe();
  const go = useNav();
  const { byId } = useMasters();
  const { busy, run } = useAction();
  const tur = doc.k3_tur as number, form = FORMS[tur];
  const [data, setData] = useState<DocData>(() => parseJson<DocData>(doc.k3_icerik, {}));
  const [belgeno, setBelgeno] = useState<string>(doc.k3_belgeno ?? '');
  const [tarih, setTarih] = useState<string>(doc.k3_belgetarihi ?? '');
  const [not, setNot] = useState('');
  const [tried, setTried] = useState(false);
  const ro = doc.k3_durum === GBD.dogru;
  const [print, setPrint] = useState(false);
  useEffect(() => { if (print) { const t = setTimeout(() => { window.print(); setPrint(false); }, 300); return () => clearTimeout(t); } }, [print]);
  const line = d.lines.find(l => l.k3_malkabulkalemiid === ref(doc, 'k3_malkabulkalemi'));
  const lot = d.lots.find(t => t.k3_hmlotid === ref(doc, 'k3_hmlot'));
  const mz = byId.get(ref(line ?? {}, 'k3_malzeme') ?? '');
  const errs = useMemo(() => (tried ? docErrors(tur, data, belgeno, tarih, !!doc.k3_dosyaadi) : []), [tried, tur, data, belgeno, tarih, doc.k3_dosyaadi]);
  const set = (k: string, v: unknown) => setData(x => ({ ...x, [k]: v }));
  const after = async (msg: string) => { await onChanged(); return msg; };
  const ncrOpen = lot?.k3_kalitedurumu === C(2);

  const field = (f: FDef) => {
    const v = data[f.key];
    const lbl = `${f.label}${f.req && f.type !== 'yn' ? ' *' : ''}`;
    if (f.type === 'yn') return <Field key={f.key} label={f.label}>{ro ? <Badge text={v === true ? 'Evet' : v === false ? 'Hayır' : '—'} tone={v === true ? 'green' : v === false ? 'red' : 'grey'} /> : <YesNo value={v as boolean | undefined} onChange={x => set(f.key, x)} yes="Evet" no="Hayır" />}</Field>;
    if (f.type === 'ghs') { const sel = (v as string[]) ?? []; return <Field key={f.key} label={lbl}><div className="chips">{GHS.map(([c, t]) => <button key={c} disabled={ro} className={sel.includes(c) ? 'on' : ''} onClick={() => set(f.key, sel.includes(c) ? sel.filter(s => s !== c) : [...sel, c])}>{c} · {t}</button>)}</div></Field>; }
    if (f.type === 'signal') return <Field key={f.key} label={lbl}><div className="chips">{['Tehlike', 'Dikkat', 'Yok'].map(s => <button key={s} disabled={ro} className={v === s ? 'on' : ''} onClick={() => set(f.key, s)}>{s}</button>)}</div></Field>;
    if (f.type === 'tests') return <TestTable key={f.key} rows={(v as TestRow[]) ?? []} ro={ro} onChange={r => set(f.key, r)} />;
    if (f.type === 'area') return <Field key={f.key} label={lbl} hint={f.hint}><textarea rows={2} disabled={ro} value={(v as string) ?? ''} onChange={e => set(f.key, e.target.value)} /></Field>;
    return <Field key={f.key} label={lbl} hint={f.hint}><input type={f.type === 'date' ? 'date' : 'text'} disabled={ro} value={(v as string) ?? ''} onChange={e => set(f.key, e.target.value)} /></Field>;
  };

  return (
    <div className="page">
      <div className="page-head"><button className="back" onClick={onBack}>← {d.mk.k3_iqcno}</button><div><h1>{form.title}</h1><p className="muted small">{form.std}</p></div><button className="secondary" onClick={() => setPrint(true)} title="Kaydedilmiş hali yazdırılır">Yazdır</button></div>
      {print && <PrintArea><DocPrint doc={doc} d={d} byId={byId} /></PrintArea>}
      <div className="card">
        <div className="row-main"><b>{doc.k3_kayitno}</b><Badge text={label(GB_DURUM, doc.k3_durum)} tone={docTone(doc.k3_durum)} /></div>
        <div className="row-sub"><span>{mz?.k3_ad}</span><span>{lot?.k3_hmlotno} · üretici lotu {lot?.k3_ureticilotu}</span><span>{d.mk.k3_iqcno}</span>{lot && <span>Lot: {label(KALITE, lot.k3_kalitedurumu)}</span>}</div>
        <div className="file-row">
          <b>Tedarikçi belgesi *</b>
          {doc.k3_dosyaadi ? <><button className="link" disabled={busy} onClick={() => run(async () => { openBytes(await downloadFile(SET.girisbelge, doc.k3_girisbelgeid, 'k3_dosya'), doc.k3_dosyaadi); return ''; })}>📎 {doc.k3_dosyaadi}</button>
            <span className="muted small">{doc.k3_dosyayukleyen} · {fmtDateTime(doc.k3_dosyazamani)}</span></> : <span className="warn small">Henüz yüklenmedi: tedarikçinin gönderdiği belgeyi tarayıp yükleyin (PDF / JPG, en fazla {DOC_MAX_MB} MB)</span>}
          {!ro && <label className="btn-file">{doc.k3_dosyaadi ? 'Değiştir' : 'Dosya yükle'}<input type="file" accept={DOC_ACCEPT} disabled={busy} onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) run(async () => { await attachDoc(doc, f, me); return after(`${f.name} yüklendi`); }); }} /></label>}
        </div>
        <p className="muted small">Belgeyi tedarikçi düzenler. Aşağıya yalnız kontrol için gereken bilgileri belgeden aktarın ve K3 doğrulamasını yapın.</p>
        <div className="grid2">
          <Field label="Tedarikçi belge no *"><input disabled={ro} value={belgeno} onChange={e => setBelgeno(e.target.value)} /></Field>
          <Field label="Belge tarihi *"><input type="date" disabled={ro} value={tarih} onChange={e => setTarih(e.target.value)} /></Field>
        </div>
      </div>
      {form.sections.map(s => <section key={s.title} className={`card ${s.title.startsWith('K3') ? 'accent' : ''}`}><h3>{s.title}</h3>{s.note && <p className="muted small">{s.note}</p>}{s.fields.map(field)}</section>)}
      {errs.length > 0 && <div className="card err">{errs.map(e => <div key={e} className="small">✗ {e}</div>)}</div>}
      {doc.k3_gecmis && <section className="card"><h3>Geçmiş</h3><div className="small pre">{doc.k3_gecmis}</div></section>}
      {!ro && <section className="card">
        <Field label="Uygun değil ise: eksik / hatalı olan"><input value={not} onChange={e => setNot(e.target.value)} /></Field>
        <div className="actions">
          <button className="primary" disabled={busy} onClick={() => { setTried(true); run(async () => { const e = docErrors(tur, data, belgeno, tarih, !!doc.k3_dosyaadi); if (e.length) throw new Error(`${e.length} eksik alan var; liste formun altında.`); const rel = await decideDoc(doc, data, belgeno, tarih, true, '', me); return after(`Belge doğrulandı${rel.length ? `; lot serbest: ${rel.join(', ')}` : ''}`); }); }}>Doğrula — uygun</button>
          <button className="secondary" disabled={busy} onClick={() => run(async () => { await saveDoc(doc, data, belgeno, tarih, me); return after('Taslak kaydedildi'); })}>Taslak kaydet</button>
          <button className="secondary" disabled={busy} onClick={() => run(async () => { await decideDoc(doc, data, belgeno, tarih, false, not, me); return after('Belge uygun değil olarak işaretlendi; lot serbest bırakılmaz'); })}>Uygun değil</button>
        </div>
      </section>}
      {doc.k3_durum === GBD.uygunsuz && <section className="card err">
        <p className="small">Uygun olmayan belge ile lot kullanılamaz. Tedarikçiden düzeltilmiş belge isteyin ve yeniden doğrulayın, ya da NCR açın.</p>
        <div className="actions"><button className="primary" disabled={busy || ncrOpen} onClick={() => run(async () => { const n = await docNcr(doc, not, me); await onChanged(); go({ page: 'ncr', id: n.k3_ncrid }); return `${n.k3_ncrno} açıldı, lot karantinada`; })}>{ncrOpen ? 'Lot karantinada (NCR açık)' : 'NCR aç (FR-QMS-002-F01)'}</button></div>
      </section>}
    </div>
  );
}

function TestTable({ rows, ro, onChange }: { rows: TestRow[]; ro: boolean; onChange: (r: TestRow[]) => void }) {
  const setR = (i: number, p: Partial<TestRow>) => onChange(rows.map((r, k) => {
    if (k !== i) return r;
    const n = { ...r, ...p };
    if ('p' in p) { const s = TEST_SUGGEST.find(t => t[0] === p.p); if (s) { n.y = n.y || s[1]; n.birim = n.birim || s[2]; } }
    const v = parseFloat(n.s.replace(',', '.')), lo = parseFloat(n.min.replace(',', '.')), hi = parseFloat(n.max.replace(',', '.'));
    if (('s' in p || 'min' in p || 'max' in p) && !isNaN(v) && (!isNaN(lo) || !isNaN(hi))) n.ok = (isNaN(lo) || v >= lo) && (isNaN(hi) || v <= hi);
    return n;
  }));
  return <>
    <table className="grid-table fit"><thead><tr><th>Parametre</th><th>Yöntem</th><th>Min</th><th>Max</th><th>Birim</th><th>Sonuç</th><th>Uygun?</th></tr></thead><tbody>
      {rows.map((r, i) => <tr key={i}>
        <td><input list="coa-tests" disabled={ro} value={r.p} onChange={e => setR(i, { p: e.target.value })} /></td>
        <td><input disabled={ro} value={r.y} onChange={e => setR(i, { y: e.target.value })} /></td>
        <td><input disabled={ro} data-nokta inputMode="decimal" value={r.min} onChange={e => setR(i, { min: e.target.value })} /></td>
        <td><input disabled={ro} data-nokta inputMode="decimal" value={r.max} onChange={e => setR(i, { max: e.target.value })} /></td>
        <td><input disabled={ro} value={r.birim} onChange={e => setR(i, { birim: e.target.value })} /></td>
        <td><input disabled={ro} value={r.s} onChange={e => setR(i, { s: e.target.value })} /></td>
        <td><div className="chips">{[true, false].map(v => <button key={String(v)} disabled={ro} className={r.ok === v ? 'on' : ''} onClick={() => setR(i, { ok: v })}>{v ? 'Uygun' : 'Değil'}</button>)}</div></td>
      </tr>)}
    </tbody></table>
    <datalist id="coa-tests">{TEST_SUGGEST.map(t => <option key={t[0]} value={t[0]}>{t[1]} · {t[2]}</option>)}</datalist>
    {!ro && <button className="link" onClick={() => onChange([...rows, { p: '', y: '', min: '', max: '', birim: '', s: '' }])}>+ Test satırı ekle</button>}
    <p className="muted small">Min / max ve sayısal sonuç girilince uygunluk otomatik işaretlenir.</p>
  </>;
}
