// CAPA (FR-QMS-002-F02) and 8D (FR-QMS-002-F03 / FR-SAL-003-03) per QP-QMS-004: list, open, workflow and print.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { C, CAPA_DURUM, CAPA_ONCELIK, CAPA_TETIK, CAPA_TETIK_FORM, CAPA_TIP, ETKINLIK, fmtDate, fmtDateTime, get, KOK_KATEGORI, KOK_YONTEM, label, list, ref, SCAR_DURUM, SET, type Rec } from './data';
import { Badge, Choice, Field, useAction, useMasters, useMe } from './ui';
import { useNav } from './App';
import { PrintArea } from './Labels';
import { DataGrid, FollowUp, StatusSplit, SummaryCards, type Col, type FollowRow, type Tone } from './grid';
import {
  approvePlan, cancelCapa, capaOverdue, closeCapa, completeActions, containmentDue, containmentLate, createCapa, defaultHedef, emptyAnaliz, isOpenCapa, M6, markAction,
  parseArr, parseJson, returnPlan, saveContainment, saveSistemik, saveTeam, set8D, submitPlan, suggests8D, verifyCapa, verifyWindow, type Aksiyon, type Analiz, type Uye,
} from './capaflow';

export const capaTone = (v?: number): Tone => (v === C(6) ? 'green' : v === C(7) ? 'grey' : v === C(0) ? 'red' : v === C(2) || v === C(5) ? 'amber' : 'blue');
const days = (a?: string, b?: string) => (a ? Math.round(((b ? Date.parse(b) : Date.now()) - Date.parse(a)) / 864e5) : 0);
const STEPS = ['Geçici aksiyon', 'Kök neden + plan', 'Plan onayı', 'Uygulama', 'Etkinlik doğrulaması', 'Kapanış onayı', 'Kapandı'];

export default function Capa({ initialId, q }: { initialId?: string; q?: string }) {
  const [view, setView] = useState<{ v: 'list' } | { v: 'new'; pre?: string } | { v: 'detail'; id: string }>(
    initialId ? { v: 'detail', id: initialId } : q?.startsWith('new') ? { v: 'new', pre: q } : { v: 'list' });
  if (view.v === 'new') return <NewCapa pre={view.pre} onDone={id => setView(id ? { v: 'detail', id } : { v: 'list' })} />;
  if (view.v === 'detail') return <Detail id={view.id} onBack={() => setView({ v: 'list' })} />;
  return <CapaList onOpen={id => setView({ v: 'detail', id })} onNew={() => setView({ v: 'new' })} />;
}

/* ------------------------------------------------------------------ list */
function CapaList({ onOpen, onNew }: { onOpen: (id: string) => void; onNew: () => void }) {
  const [rows, setRows] = useState<Rec[] | null>(null);
  const [st, setSt] = useState<number | string | null>(null);
  const [f, setF] = useState<'acik' | 'hepsi'>('acik');
  const [err, setErr] = useState('');
  useEffect(() => { list(SET.capa, { orderBy: ['createdon desc'], top: 1000 }).then(setRows).catch(e => setErr(e.message)); }, []);
  const all = rows ?? [];
  const acik = all.filter(isOpenCapa);
  const closed = all.filter(r => r.k3_durum === C(6) && r.k3_kapanis);
  const onTime = closed.filter(r => !r.k3_hedef || r.k3_kapanis.slice(0, 10) <= r.k3_hedef).length;
  const avg = (p: number) => { const x = closed.filter(r => r.k3_oncelik === p); return x.length ? Math.round(x.reduce((a, r) => a + days(r.k3_acilis ?? r.createdon, r.k3_kapanis), 0) / x.length) : null; };
  const late = acik.filter(r => capaOverdue(r) || containmentLate(r));
  const follow: FollowRow[] = acik.map(r => {
    const base = { key: r.k3_capaid, title: r.k3_capano, sub: `${label(CAPA_ONCELIK, r.k3_oncelik).slice(0, 2)} · ${label(CAPA_TETIK, r.k3_tetikleyici)}`, mid: r.k3_bulguref ?? r.k3_parcano ?? '', midSub: String(r.k3_sorun ?? '').slice(0, 90), right: r.k3_hedef ? fmtDate(r.k3_hedef) : '', onClick: () => onOpen(r.k3_capaid) };
    const d = r.k3_durum;
    if (containmentLate(r)) return { ...base, badge: { text: `Geçici aksiyon süresi aşıldı (${containmentDue(r).rule})`, tone: 'red' as Tone } };
    if (capaOverdue(r)) return { ...base, badge: { text: 'Hedef kapatma tarihi geçti', tone: 'red' as Tone } };
    const w = verifyWindow(r);
    const text = d === C(0) ? 'Geçici aksiyon' : d === C(1) ? (r.k3_etkinlik != null && r.k3_etkinlik !== C(0) ? 'Etkin değil — yeniden analiz' : 'Kök neden analizi') : d === C(2) ? 'Plan onayı (Kalite Müd.)'
      : d === C(3) ? 'Faaliyetler uygulanıyor' : d === C(4) ? (w && Date.now() >= +w.from ? 'Etkinlik doğrulaması zamanı' : `Doğrulama ${w ? w.from.toLocaleDateString('tr-TR') : ''}`) : 'Kapanış onayı (Kalite Müd.)';
    return { ...base, badge: { text: (r.k3_tekrar ? 'TEKRAR · ' : '') + text, tone: (d === C(2) || d === C(5) ? 'amber' : r.k3_tekrar ? 'red' : 'blue') as Tone } };
  });
  const cols: Col<Rec>[] = [
    { key: 'no', title: 'CAPA', value: r => r.k3_capano, filter: 'text', hideMobileLabel: true, render: r => <><b>{r.k3_capano}</b><div className="muted small">{fmtDate((r.k3_acilis ?? r.createdon)?.slice(0, 10))}</div></> },
    { key: 'tet', title: 'Tetikleyici', value: r => label(CAPA_TETIK, r.k3_tetikleyici), filter: 'select', render: r => <>{label(CAPA_TETIK, r.k3_tetikleyici)}<div className="muted small">{r.k3_bulguref}</div></> },
    { key: 'sor', title: 'Sorun / kök neden', value: r => `${r.k3_sorun ?? ''} ${r.k3_kokneden ?? ''}`, filter: 'text', render: r => <>{String(r.k3_sorun ?? '').slice(0, 90)}<div className="muted small">{r.k3_kokneden ? `Kök neden: ${String(r.k3_kokneden).slice(0, 80)}` : r.k3_parcano}</div></> },
    { key: 'onc', title: 'Öncelik', value: r => label(CAPA_ONCELIK, r.k3_oncelik), filter: 'select', render: r => <><Badge text={label(CAPA_ONCELIK, r.k3_oncelik).slice(0, 2)} tone={r.k3_oncelik === C(0) ? 'red' : r.k3_oncelik === C(1) ? 'amber' : 'grey'} />{r.k3_sekizd && <> <Badge text="8D" tone="blue" /></>}{r.k3_tekrar && <> <Badge text="Tekrar" tone="red" /></>}</> },
    { key: 'sorm', title: 'Sorumlu / hedef', value: r => r.k3_sorumlu, filter: 'text', render: r => <>{r.k3_sorumlu}<div className={`small ${capaOverdue(r) ? 'neg' : 'muted'}`}>{fmtDate(r.k3_hedef)}</div></> },
    { key: 'dur', title: 'Durum', value: r => label(CAPA_DURUM, r.k3_durum), filter: 'select', render: r => <Badge text={label(CAPA_DURUM, r.k3_durum)} tone={capaTone(r.k3_durum)} /> },
  ];
  const a1 = avg(C(0)), a2 = avg(C(1));
  return (
    <div className="page wide">
      <div className="page-head"><div><h1>Düzeltici ve önleyici faaliyet (CAPA)</h1><p className="muted small">FR-QMS-002-F02 · 8D FR-QMS-002-F03 · QP-QMS-004 · ISO 9001 §10.2 / AS9100 10.2</p></div><button className="primary" onClick={onNew}>+ Yeni CAPA</button></div>
      {err && <div className="card err">{err}</div>}
      {!rows && !err && <div className="loading">Yükleniyor…</div>}
      {rows && <>
        <SummaryCards items={[
          { label: 'Açık CAPA', value: String(acik.length), sub: `${acik.filter(r => r.k3_oncelik === C(0)).length} P1 · ${all.length} toplam`, tone: acik.length ? 'amber' : 'green', onClick: () => { setF('acik'); setSt(null); } },
          { label: 'Süresi geçmiş', value: String(late.length), sub: 'hedef 0 (QP-QMS-004 §11)', tone: late.length ? 'red' : 'green' },
          { label: 'Zamanında kapatma', value: closed.length ? `%${Math.round((100 * onTime) / closed.length)}` : '—', sub: `hedef ≥ %85 · ${closed.length} kapanmış`, tone: 'blue' },
          { label: 'Ortalama kapanış', value: a1 == null && a2 == null ? '—' : `P1 ${a1 ?? '—'} · P2 ${a2 ?? '—'}`, sub: 'gün · hedef P1 ≤ 30, P2 ≤ 45', tone: 'purple' },
        ]} />
        <div className="dash2">
          <FollowUp rows={follow} head={['CAPA', 'Konu', 'Hedef']} empty="Bekleyen CAPA adımı yok." />
          <StatusSplit rows={CAPA_DURUM.map((t, i) => ({ key: t, label: t, tone: capaTone(C(i)), count: all.filter(r => r.k3_durum === C(i)).length }))} active={st} onPick={k => { setSt(k); if (k) setF('hepsi'); }} />
        </div>
        <DataGrid rows={all} cols={cols} rowKey={r => r.k3_capaid} onRow={r => onOpen(r.k3_capaid)} file="capa" search="CAPA no, NCR / bulgu no, parça, sorun ara…"
          pre={r => (f === 'hepsi' || isOpenCapa(r)) && (!st || label(CAPA_DURUM, r.k3_durum) === st)}
          extra={<div className="chips"><button className={f === 'acik' ? 'on' : ''} onClick={() => setF('acik')}>Açık</button><button className={f === 'hepsi' ? 'on' : ''} onClick={() => setF('hepsi')}>Hepsi</button></div>} />
      </>}
    </div>
  );
}

/* ------------------------------------------------------------------ new */
function NewCapa({ pre, onDone }: { pre?: string; onDone: (id?: string) => void }) {
  const { musteri, tedarikci } = useMasters();
  const me = useMe();
  const { busy, run } = useAction();
  const p = useMemo(() => new URLSearchParams(pre?.split('?')[1] ?? ''), [pre]);
  const [v, setV] = useState({ tetik: undefined as number | undefined, diger: '', oncelik: undefined as number | undefined, tip: C(0), bulguref: '', parcano: '', sorun: '', etkilenen: '',
    sorumlu: '', hedef: '', hedefEdited: false, sekizd: false, sekizdEdited: false, musteri: '', tedarikci: p.get('ted') ?? '' });
  useEffect(() => { if (me && !v.sorumlu) setV(s => ({ ...s, sorumlu: me })); }, [me, v.sorumlu]);
  const upd = (x: Partial<typeof v>) => setV(s => {
    const n = { ...s, ...x };
    if (!n.hedefEdited && n.oncelik != null) n.hedef = defaultHedef(n.oncelik);
    if (!n.sekizdEdited) n.sekizd = suggests8D(n.tetik, n.oncelik);
    return n;
  });
  const save = () => run(async () => {
    const c = await createCapa({ tetikleyici: v.tetik, tetikdiger: v.diger, oncelik: v.oncelik, tip: v.tip, sorun: v.sorun, etkilenen: v.etkilenen, sorumlu: v.sorumlu, hedef: v.hedef,
      bulguref: v.bulguref, parcano: v.parcano, sekizd: v.sekizd, musteriId: v.musteri || undefined, tedarikciId: v.tedarikci || undefined }, me);
    onDone(c.k3_capaid);
    return `${c.k3_capano} açıldı`;
  });
  return (
    <div className="page">
      <button className="back" onClick={() => onDone()}>← CAPA listesi</button>
      <h1>Yeni CAPA</h1>
      <p className="muted small">FR-QMS-002-F02 · CAPA no (CAPA-YYYY-NNN), açılış tarihi ve açan otomatik atanır. NCR'den gelen CAPA'lar MRB kararında otomatik açılır.</p>
      <section className="card">
        <h2>1–2 · Kimlik, tetikleyici ve sınıflandırma</h2>
        <Field label="Tetikleyici kaynak"><Choice options={CAPA_TETIK} only={CAPA_TETIK_FORM} value={v.tetik} onChange={i => upd({ tetik: i })} /></Field>
        {v.tetik === C(6) && <Field label="Diğer — açıklama"><input value={v.diger} onChange={e => upd({ diger: e.target.value })} /></Field>}
        <Field label="NCR / tetkik bulgu / şikâyet no (varsa)"><input value={v.bulguref} onChange={e => upd({ bulguref: e.target.value })} placeholder="ör. dış tetkik bulgu no, iç tetkik bulgu no, şikâyet no (FR-SAL-003-01)" /></Field>
        <Field label="Öncelik"><Choice options={CAPA_ONCELIK} value={v.oncelik} onChange={i => upd({ oncelik: i })} /></Field>
        <p className="muted small">P1: Majör NCR, müşteri P1 şikâyeti, majör tetkik bulgusu, tekrarlayan uygunsuzluk · P2: minör tetkik bulgusu, müşteri P2, KPI sapması (2+ ay), YGG çıktısı (QP-QMS-004 §6).</p>
        <Field label="CAPA tipi"><Choice options={CAPA_TIP} value={v.tip} onChange={i => upd({ tip: i })} /></Field>
        <div className="grid2">
          {(v.tetik === C(2)) && <Field label="Müşteri"><select value={v.musteri} onChange={e => upd({ musteri: e.target.value })}><option value="">—</option>{musteri.map(m => <option key={m.k3_musteriid} value={m.k3_musteriid}>{m.k3_kod} · {m.k3_ad}</option>)}</select></Field>}
          {(v.tetik === C(3)) && <Field label="Tedarikçi"><select value={v.tedarikci} onChange={e => upd({ tedarikci: e.target.value })}><option value="">—</option>{tedarikci.map(t => <option key={t.k3_tedarikciid} value={t.k3_tedarikciid}>{t.k3_ad}</option>)}</select></Field>}
          <Field label="Parça no (varsa)"><input value={v.parcano} onChange={e => upd({ parcano: e.target.value })} /></Field>
        </div>
      </section>
      <section className="card">
        <h2>3 · Uygunsuzluk / sorun tanımı</h2>
        <Field label="Sorun tanımı (ne, nerede, ne zaman, kapsam, etki)"><textarea rows={3} value={v.sorun} onChange={e => upd({ sorun: e.target.value })} /></Field>
        <Field label="Mevcut durumda etkilenen ürün / süreç / müşteri"><textarea rows={2} value={v.etkilenen} onChange={e => upd({ etkilenen: e.target.value })} /></Field>
        <div className="grid2">
          <Field label="CAPA sorumlusu"><input value={v.sorumlu} onChange={e => upd({ sorumlu: e.target.value })} /></Field>
          <Field label="Hedef kapatma tarihi" hint="Varsayılan: P1 30 gün, P2/P3 45 gün (QP-QMS-004 §11)"><input type="date" value={v.hedef} onChange={e => upd({ hedef: e.target.value, hedefEdited: true })} /></Field>
        </div>
        <label className="check"><input type="checkbox" checked={v.sekizd} onChange={e => upd({ sekizd: e.target.checked, sekizdEdited: true })} /> 8D metodolojisi uygulanacak (FR-QMS-002-F03) — P1 müşteri şikâyeti ve kritik tetkik bulgularında zorunlu (§8)</label>
        <div className="actions"><button className="primary" disabled={busy} onClick={save}>CAPA aç</button></div>
      </section>
    </div>
  );
}

/* ---------------------------------------------------------------- detail */
function Detail({ id, onBack }: { id: string; onBack: () => void }) {
  const { byId } = useMasters();
  const me = useMe();
  const go = useNav();
  const { busy, run } = useAction();
  const [c, setC] = useState<Rec | null>(null);
  const [ncr, setNcr] = useState<Rec | null>(null);
  const [ie, setIe] = useState<Rec | null>(null);
  const [prev, setPrev] = useState<Rec | null>(null);
  const [scars, setScars] = useState<Rec[]>([]);
  const [print, setPrint] = useState<'' | 'f02' | 'f03' | 'sal'>('');
  const load = useCallback(async () => {
    const x = await get(SET.capa, id); setC(x);
    setNcr(ref(x, 'k3_ncr') ? await get(SET.ncr, ref(x, 'k3_ncr')!, ['k3_ncrid', 'k3_ncrno', 'k3_durum']) : null);
    setIe(ref(x, 'k3_isemri') ? await get(SET.isemri, ref(x, 'k3_isemri')!, ['k3_isemriid', 'k3_iseno']) : null);
    setPrev(ref(x, 'k3_oncekicapa') ? await get(SET.capa, ref(x, 'k3_oncekicapa')!, ['k3_capaid', 'k3_capano', 'k3_kokneden']) : null);
    setScars(await list(SET.scar, { filter: `_k3_capa_value eq ${id}`, select: ['k3_scarid', 'k3_scarno', 'k3_durum'] }));
  }, [id]);
  useEffect(() => { load(); }, [load]);
  const [a, setA] = useState({ gecici: '', gsor: '', sorumlu: '', hedef: '', yontem: undefined as number | undefined, analiz: emptyAnaliz(), kok: '', katkida: '', kokkat: undefined as number | undefined,
    ak: [] as Aksiyon[], ecr: '', iade: '', kanit: {} as Record<number, string>, sistemik: '', dyontem: '', dsonuc: '', etkinlik: undefined as number | undefined, erken: '', d8: '', m8d: '', iptal: '', takim: [] as Uye[] });
  useEffect(() => {
    if (!c) return;
    const an = parseJson<Analiz>(c.k3_analiz, emptyAnaliz());
    an.neden = [...an.neden, '', '', '', '', ''].slice(0, 5);
    const ak = parseArr<Aksiyon>(c.k3_aksiyonlar);
    setA(s => ({ ...s, gecici: c.k3_gecici ?? '', gsor: c.k3_gecicisorumlu ?? '', sorumlu: c.k3_sorumlu ?? '', hedef: c.k3_hedef ?? '', yontem: c.k3_kokyontem ?? undefined, analiz: an,
      kok: c.k3_kokneden ?? '', katkida: c.k3_katkida ?? '', kokkat: c.k3_kokkategori ?? undefined, ak: ak.length ? ak : [{ t: '', sorumlu: '', termin: '' }], ecr: c.k3_ecr ?? '',
      kanit: Object.fromEntries(ak.map((x, i) => [i, x.kanit ?? ''])), sistemik: c.k3_sistemik ?? '', d8: c.k3_d8 ?? '', m8d: c.k3_musteri8d ?? '',
      takim: (() => { const t = parseArr<Uye>(c.k3_takim); return t.length ? t : [{ ad: '', unvan: '', rol: 'Takım lideri', lider: true }, { ad: '', unvan: '', rol: 'Üye' }]; })() }));
  }, [c?.k3_capaid, c?.k3_durum]); // eslint-disable-line react-hooks/exhaustive-deps -- refill only when the record or its stage changes, so unsaved text in other sections survives a save
  useEffect(() => { if (!print) return; const t = setTimeout(() => { window.print(); setPrint(''); }, 300); return () => clearTimeout(t); }, [print]);
  if (!c) return <div className="page"><div className="loading">Yükleniyor…</div></div>;
  const d = c.k3_durum, cur = d === C(7) ? -1 : d - C(0);
  const act = (f: () => Promise<unknown>, msg: string) => run(async () => { const w = await f(); await load(); return typeof w === 'string' && w ? `${msg} · ${w}` : msg; });
  const kv = (k: string, v: React.ReactNode) => v ? <div><dt>{k}</dt><dd>{v}</dd></div> : null;
  const due = containmentDue(c);
  const ted = byId.get(ref(c, 'k3_tedarikci') ?? ''), mus = byId.get(ref(c, 'k3_musteri') ?? '');
  const ak = parseArr<Aksiyon>(c.k3_aksiyonlar);
  const an = parseJson<Analiz>(c.k3_analiz, emptyAnaliz());
  const w = verifyWindow(c);
  const early = !!w && Date.now() < +w.from;
  const setAk = (i: number, x: Partial<Aksiyon>) => setA({ ...a, ak: a.ak.map((r, k) => (k === i ? { ...r, ...x } : r)) });
  const setUye = (i: number, x: Partial<Uye>) => setA({ ...a, takim: a.takim.map((r, k) => (k === i ? { ...r, ...x } : x.lider ? { ...r, lider: false } : r)) });
  const customer = c.k3_tetikleyici === C(2);
  return (
    <div className="page wide">
      <div className="page-head"><button className="back" onClick={onBack}>← CAPA listesi</button>
        <div className="chips">
          <button className="secondary" onClick={() => setPrint('f02')}>FR-QMS-002-F02 yazdır</button>
          {c.k3_sekizd && <button className="secondary" onClick={() => setPrint('f03')}>8D raporu (F03)</button>}
          {c.k3_sekizd && customer && <button className="secondary" onClick={() => setPrint('sal')}>Müşteri 8D (FR-SAL-003-03)</button>}
        </div></div>
      <div className="card">
        <div className="row-main"><h1 style={{ margin: 0 }}>{c.k3_capano}</h1><Badge text={label(CAPA_DURUM, d)} tone={capaTone(d)} /></div>
        <div className="row-sub"><span>{label(CAPA_ONCELIK, c.k3_oncelik)}</span><span>{label(CAPA_TIP, c.k3_tip)}</span><span>{label(CAPA_TETIK, c.k3_tetikleyici)}{c.k3_tetikdiger ? `: ${c.k3_tetikdiger}` : ''}</span>
          {c.k3_sekizd && <span>8D</span>}<span>Açılış {fmtDateTime(c.k3_acilis ?? c.createdon)} · {c.k3_acan}</span></div>
        <ol className="stepper">{STEPS.map((s, i) => <li key={s} className={d === C(7) ? 'off' : i < cur || d === C(6) ? 'done' : i === cur ? 'now' : ''}>{s}</li>)}</ol>
        {c.k3_tekrar && <p className="warn small">Tekrarlayan uygunsuzluk: {prev ? <button className="link" onClick={() => go({ page: 'capa', id: prev.k3_capaid })}>{prev.k3_capano}</button> : 'önceki CAPA'} ile aynı kök neden kategorisi (6 ay içinde). Kalite Müdürü Üst Yönetimi yazılı bilgilendirmeli; önceki CAPA'nın etkinlik doğrulaması yeniden incelenir (QP-QMS-004 §10).</p>}
        {containmentLate(c) && <p className="warn small">Geçici aksiyon süresi aşıldı ({due.rule}; son: {due.due.toLocaleString('tr-TR', { dateStyle: 'short', timeStyle: 'short' })}).</p>}
        {capaOverdue(c) && <p className="warn small">Hedef kapatma tarihi ({fmtDate(c.k3_hedef)}) geçti — açık CAPA KPI'ı hedefi 0.</p>}
      </div>

      <section className="card">
        <h2>1–3 · Kimlik ve sorun tanımı{c.k3_sekizd ? ' (8D D2)' : ''}</h2>
        <dl className="kvgrid">
          {kv('NCR', ncr && <button className="link" onClick={() => go({ page: 'ncr', id: ncr.k3_ncrid })}>{ncr.k3_ncrno} →</button>)}
          {kv('NCR / tetkik bulgu no', !ncr && c.k3_bulguref)}
          {kv('Müşteri', mus?.k3_ad)}{kv('Tedarikçi', ted?.k3_ad)}
          {kv('İş emri', ie && <button className="link" onClick={() => go({ page: 'isemri', id: ie.k3_isemriid })}>{ie.k3_iseno}</button>)}
          {kv('Parça no', c.k3_parcano)}{kv('CAPA sorumlusu', c.k3_sorumlu)}{kv('Hedef kapatma', fmtDate(c.k3_hedef))}
          {kv('SCAR', scars.length > 0 && <span className="chips">{scars.map(s => <button key={s.k3_scarid} onClick={() => go({ page: 'scar', id: s.k3_scarid })}>{s.k3_scarno} · {label(SCAR_DURUM, s.k3_durum)}</button>)}</span>)}
        </dl>
        <p className="pre">{c.k3_sorun}</p>
        {c.k3_etkilenen && <p className="small"><b>Etkilenen:</b> {c.k3_etkilenen}</p>}
        {isOpenCapa(c) && (c.k3_tetikleyici === C(3) || ted) && <div className="actions"><button className="secondary" onClick={() => go({ page: 'scar', q: `new?capa=${c.k3_capaid}${ref(c, 'k3_ncr') ? `&ncr=${ref(c, 'k3_ncr')}` : ''}${ted ? `&ted=${ted.k3_tedarikciid}` : ''}` })}>Tedarikçiye SCAR aç (FR-QMS-002-F04)</button></div>}
      </section>

      <section className="card">
        <h2>8D · D1 takım</h2>
        {isOpenCapa(c) && <label className="check"><input type="checkbox" checked={!!c.k3_sekizd} onChange={e => act(() => set8D(c, e.target.checked, me), e.target.checked ? '8D açıldı' : '8D kaldırıldı')} /> 8D metodolojisi uygulanıyor{suggests8D(c.k3_tetikleyici, c.k3_oncelik) ? ' (bu CAPA için zorunlu: P1 müşteri şikâyeti / kritik tetkik bulgusu)' : ''}</label>}
        {c.k3_sekizd && (isOpenCapa(c) ? <>
          <table className="grid-table"><thead><tr><th>Takım üyesi</th><th>Unvan / departman</th><th>Rol</th><th>Lider</th><th></th></tr></thead><tbody>
            {a.takim.map((u, i) => <tr key={i}>
              <td><input value={u.ad} placeholder="Ad soyad" onChange={e => setUye(i, { ad: e.target.value })} /></td>
              <td><input value={u.unvan} placeholder="Unvan / departman" onChange={e => setUye(i, { unvan: e.target.value })} /></td>
              <td><input value={u.rol} placeholder="Rol" onChange={e => setUye(i, { rol: e.target.value })} /></td>
              <td><label className="check"><input type="radio" checked={!!u.lider} onChange={() => setUye(i, { lider: true })} /> Lider</label></td>
              <td>{a.takim.length > 1 && <button className="link" onClick={() => setA({ ...a, takim: a.takim.filter((_, k) => k !== i) })}>Sil</button>}</td>
            </tr>)}
          </tbody></table>
          <div className="actions"><button className="secondary" onClick={() => setA({ ...a, takim: [...a.takim, { ad: '', unvan: '', rol: 'Üye' }] })}>+ Üye</button>
            <button className="primary" disabled={busy} onClick={() => act(() => saveTeam(c, a.takim, me), 'Takım kaydedildi')}>Takımı kaydet</button></div>
        </> : <p className="small">{parseArr<Uye>(c.k3_takim).map(u => `${u.ad} (${u.unvan}, ${u.rol}${u.lider ? ', lider' : ''})`).join(' · ')}</p>)}
        {!c.k3_sekizd && <p className="muted small">8D uygulanmıyor; CAPA formu (F02) yeterli.</p>}
      </section>

      <section className={`card ${cur === 0 ? 'accent' : ''}`}>
        <h2>4 · Geçici düzeltme (containment){c.k3_sekizd ? ' · 8D D3' : ''}</h2>
        {d === C(0) ? <>
          <p className="muted small">Süre: {due.rule} → {due.due.toLocaleString('tr-TR', { dateStyle: 'short', timeStyle: 'short' })}. Etkilenen ürün karantina / HOLD, proses durdurma veya şartlı devam, sevk edilmiş ürün için risk değerlendirmesi (QP-QMS-004 7.2).</p>
          <Field label="Alınan geçici aksiyonlar"><textarea rows={3} value={a.gecici} onChange={e => setA({ ...a, gecici: e.target.value })} /></Field>
          <div className="grid2">
            <Field label="Geçici aksiyon sorumlusu"><input value={a.gsor} onChange={e => setA({ ...a, gsor: e.target.value })} /></Field>
            <Field label="CAPA sorumlusu"><input value={a.sorumlu} onChange={e => setA({ ...a, sorumlu: e.target.value })} /></Field>
            <Field label="Hedef kapatma tarihi"><input type="date" value={a.hedef} onChange={e => setA({ ...a, hedef: e.target.value })} /></Field>
          </div>
          <div className="actions"><button className="primary" disabled={busy} onClick={() => act(() => saveContainment(c, { gecici: a.gecici, gecicisorumlu: a.gsor, sorumlu: a.sorumlu, hedef: a.hedef }, me), 'Geçici aksiyon kaydedildi; kök neden analizine geçildi')}>Geçici aksiyon tamamlandı</button></div>
        </> : <dl className="kvgrid">{kv('Geçici aksiyonlar', c.k3_gecici)}{kv('Sorumlu / tamamlanma', [c.k3_gecicisorumlu, fmtDateTime(c.k3_gecicitarih)].filter(Boolean).join(' · '))}</dl>}
      </section>

      <section className={`card ${cur === 1 ? 'accent' : ''}`}>
        <h2>5–6 · Kök neden analizi ve kalıcı faaliyet planı{c.k3_sekizd ? ' · 8D D4–D5' : ''}</h2>
        {d === C(1) ? <>
          {c.k3_etkinlik != null && c.k3_etkinlik !== C(0) && <p className="warn small">Son etkinlik doğrulaması: {label(ETKINLIK, c.k3_etkinlik)} — {c.k3_etkinlik === C(1) ? 'faaliyet planını güncelleyin' : 'yeni kök neden analizi yapın'}. Önceki sonuç: {c.k3_dogsonuc}</p>}
          <Field label="Kullanılan yöntem"><Choice options={KOK_YONTEM} value={a.yontem} onChange={i => setA({ ...a, yontem: i })} /></Field>
          <p className="muted small">5-Neden: tek kök neden şüphesi · Ishikawa: çok boyutlu · FTA: kritik güvenlik (P1) · Pareto: tekrarlayanların önceliklendirilmesi · FMEA: proses / tasarım riski (QP-QMS-004 7.3).</p>
          {a.yontem === C(0) && a.analiz.neden.map((x, i) => <Field key={i} label={`Neden ${i + 1}: ${i === 0 ? 'Neden oldu?' : 'Peki bu neden oldu?'}`}><input value={x} onChange={e => setA({ ...a, analiz: { ...a.analiz, neden: a.analiz.neden.map((y, k) => (k === i ? e.target.value : y)) } })} /></Field>)}
          {a.yontem === C(1) && <div className="grid2">{M6.map(k => <Field key={k} label={k}><input value={a.analiz.m6[k] ?? ''} onChange={e => setA({ ...a, analiz: { ...a.analiz, m6: { ...a.analiz.m6, [k]: e.target.value } } })} /></Field>)}</div>}
          {a.yontem != null && a.yontem >= C(2) && <Field label="Analiz özeti / kayıt referansı"><textarea rows={3} value={a.analiz.not} onChange={e => setA({ ...a, analiz: { ...a.analiz, not: e.target.value } })} /></Field>}
          <Field label="Tespit edilen kök neden (nihai özet)"><textarea rows={2} value={a.kok} onChange={e => setA({ ...a, kok: e.target.value })} /></Field>
          <Field label="Katkıda bulunan faktörler (gerçek kök nedenden ayrı)"><input value={a.katkida} onChange={e => setA({ ...a, katkida: e.target.value })} /></Field>
          <Field label="Kök neden kategorisi (tekrarlayan uygunsuzluk takibi)"><Choice options={KOK_KATEGORI} value={a.kokkat} onChange={i => setA({ ...a, kokkat: i })} /></Field>
          <h3>Kalıcı düzeltici / önleyici faaliyet planı</h3>
          <table className="grid-table"><thead><tr><th>#</th><th>Aksiyon maddesi</th><th>Sorumlu</th><th>Hedef tarih</th><th></th></tr></thead><tbody>
            {a.ak.map((r, i) => <tr key={i}><td>{i + 1}</td>
              <td><input value={r.t} placeholder="Aksiyon maddesi" onChange={e => setAk(i, { t: e.target.value })} /></td>
              <td><input value={r.sorumlu} placeholder="Sorumlu" onChange={e => setAk(i, { sorumlu: e.target.value })} /></td>
              <td><input type="date" value={r.termin} onChange={e => setAk(i, { termin: e.target.value })} /></td>
              <td>{a.ak.length > 1 && <button className="link" onClick={() => setA({ ...a, ak: a.ak.filter((_, k) => k !== i) })}>Sil</button>}</td></tr>)}
          </tbody></table>
          <div className="actions"><button className="secondary" onClick={() => setA({ ...a, ak: [...a.ak, { t: '', sorumlu: '', termin: '' }] })}>+ Faaliyet</button></div>
          <Field label="Değişiklik talebi (FR-QMS-012 / ECR no) — proses, doküman veya ürün değişiyorsa" hint="CAPA kapanışı değişiklik onayının yerine geçmez (QP-QMS-009)."><input value={a.ecr} onChange={e => setA({ ...a, ecr: e.target.value })} /></Field>
          {c.k3_tetikleyici === C(3) && !scars.length && <p className="warn small">Tedarikçi kaynaklı: plan onaya gönderilmeden SCAR açılmalı (QP-QMS-004 7.4).</p>}
          <div className="actions"><button className="primary" disabled={busy} onClick={() => act(() => submitPlan(c, { yontem: a.yontem, analiz: a.analiz, kokneden: a.kok, katkida: a.katkida, kokkategori: a.kokkat, aksiyonlar: a.ak, ecr: a.ecr }, me), 'Plan Kalite Müdürü onayına gönderildi')}>Planı onaya gönder</button></div>
        </> : c.k3_kokneden ? <>
          <dl className="kvgrid">
            {kv('Yöntem', label(KOK_YONTEM, c.k3_kokyontem))}{kv('Kök neden kategorisi', label(KOK_KATEGORI, c.k3_kokkategori))}
            {kv('Tespit edilen kök neden', c.k3_kokneden)}{kv('Katkıda bulunan faktörler', c.k3_katkida)}{kv('Değişiklik talebi', c.k3_ecr)}
          </dl>
          <AnalizView an={an} yontem={c.k3_kokyontem} />
          <ActionTable ak={ak} />
        </> : <p className="muted small">Geçici aksiyondan sonra.</p>}
      </section>

      {d === C(2) && (
        <section className="card accent">
          <h2>Plan onayı (Kalite Müdürü — QP-QMS-004 7.4)</h2>
          {me === c.k3_sorumlu && <p className="warn small">CAPA sorumlusu sizsiniz; plan onayı Kalite Müdürü'ndedir. Onaylarsanız kayda not düşülür.</p>}
          <Field label="İade gerekçesi (planı düzeltmeye gönderecekseniz)"><input value={a.iade} onChange={e => setA({ ...a, iade: e.target.value })} /></Field>
          <div className="actions">
            <button className="primary" disabled={busy} onClick={() => act(() => approvePlan(c, me), 'Plan onaylandı; faaliyetler uygulanıyor')}>Planı onayla</button>
            <button className="secondary" disabled={busy} onClick={() => act(() => returnPlan(c, a.iade, me), 'Plan düzeltmeye iade edildi')}>Düzeltmeye iade et</button>
          </div>
        </section>
      )}

      <section className={`card ${cur === 3 ? 'accent' : ''}`}>
        <h2>Uygulama{c.k3_sekizd ? ' · 8D D6–D7' : ''}</h2>
        {d === C(3) ? <>
          <p className="muted small">Plan onayı: {c.k3_planonay} · {fmtDateTime(c.k3_planonayzamani)}</p>
          <table className="grid-table"><thead><tr><th>#</th><th>Faaliyet</th><th>Sorumlu / hedef</th><th>Uygulama kanıtı</th><th></th></tr></thead><tbody>
            {ak.map((r, i) => <tr key={i}><td>{i + 1}</td><td>{r.t}</td><td>{r.sorumlu}<div className={`small ${!r.bitti && r.termin < new Date().toISOString().slice(0, 10) ? 'neg' : 'muted'}`}>{fmtDate(r.termin)}</div></td>
              <td>{r.bitti ? <>{r.kanit}<div className="muted small">tamamlandı {fmtDate(r.bitti)}</div></> : <input value={a.kanit[i] ?? ''} onChange={e => setA({ ...a, kanit: { ...a.kanit, [i]: e.target.value } })} placeholder="revize WI no, eğitim kaydı, ECR…" />}</td>
              <td>{r.bitti ? <button className="link" disabled={busy} onClick={() => act(() => markAction(c, i, false, r.kanit ?? '', me), 'Faaliyet yeniden açıldı')}>Geri al</button>
                : <button className="secondary" disabled={busy} onClick={() => act(() => markAction(c, i, true, a.kanit[i] ?? '', me), `Faaliyet ${i + 1} tamamlandı`)}>Tamamlandı</button>}</td></tr>)}
          </tbody></table>
          {c.k3_sekizd && <>
            <Field label="D7 · Sistemik önlemler ve yayılım (FMEA, talimat, prosedür, benzer süreçler, FR-QMS-017 öğrenilmiş ders)"><textarea rows={3} value={a.sistemik} onChange={e => setA({ ...a, sistemik: e.target.value })} /></Field>
            <div className="actions"><button className="secondary" disabled={busy} onClick={() => act(() => saveSistemik(c, a.sistemik, me), 'D7 kaydedildi')}>D7'yi kaydet</button></div>
          </>}
          <div className="actions"><button className="primary" disabled={busy} onClick={() => act(() => completeActions(c, me), 'Uygulama tamamlandı; etkinlik doğrulaması 30–60 gün içinde')}>Tüm faaliyetler uygulandı</button></div>
        </> : d > C(3) && d !== C(7) ? <><ActionTable ak={ak} done />{c.k3_sistemik && <p className="small"><b>D7 sistemik önlemler:</b> {c.k3_sistemik}</p>}<p className="muted small">Uygulama tamamlandı: {fmtDateTime(c.k3_uygulamatamam)}</p></>
          : <p className="muted small">Plan onaylandıktan sonra.</p>}
      </section>

      <section className={`card ${cur === 4 ? 'accent' : ''}`}>
        <h2>7 · Etkinlik doğrulaması</h2>
        {d === C(4) ? <>
          {w && <p className={`small ${early ? 'warn' : ''}`}>Doğrulama penceresi: {w.from.toLocaleDateString('tr-TR')} – {w.to.toLocaleDateString('tr-TR')} (uygulamadan 30–60 gün sonra; QP-QMS-004 7.5){early ? '. Pencere henüz açılmadı.' : ''}</p>}
          <Field label="Doğrulama yöntemi ve kriterleri"><textarea rows={2} value={a.dyontem} onChange={e => setA({ ...a, dyontem: e.target.value })} placeholder="ör. son 30 günde benzer NCR yok; ilgili KPI hedefte; proses kontrol altında" /></Field>
          <Field label="Doğrulama sonucu (benzer uygunsuzluk tekrarı var mı? KPI'da iyileşme görüldü mü?)"><textarea rows={2} value={a.dsonuc} onChange={e => setA({ ...a, dsonuc: e.target.value })} /></Field>
          <Field label="Etkinlik sonucu"><Choice options={ETKINLIK} value={a.etkinlik} onChange={i => setA({ ...a, etkinlik: i })} /></Field>
          {a.etkinlik != null && a.etkinlik !== C(0) && <p className="warn small">{a.etkinlik === C(1) ? 'Kısmen etkin: CAPA plan aşamasına döner, faaliyetler güncellenir.' : 'Etkin değil: CAPA kök neden analizine döner (yeni analiz).'}</p>}
          {early && <Field label="Erken doğrulama gerekçesi"><input value={a.erken} onChange={e => setA({ ...a, erken: e.target.value })} /></Field>}
          <div className="actions"><button className="primary" disabled={busy} onClick={() => act(() => verifyCapa(c, { yontem: a.dyontem, sonuc: a.dsonuc, etkinlik: a.etkinlik, erken: a.erken }, me), a.etkinlik === C(0) ? 'Etkin; kapanış onayı bekleniyor' : 'CAPA analiz / plan aşamasına döndü')}>Doğrulamayı kaydet</button></div>
        </> : c.k3_etkinlik != null ? <dl className="kvgrid">{kv('Etkinlik sonucu', label(ETKINLIK, c.k3_etkinlik))}{kv('Doğrulayan / tarih', `${c.k3_dogrulayan} · ${fmtDateTime(c.k3_dogrulamazamani)}`)}{kv('Yöntem ve kriterler', c.k3_dogyontem)}{kv('Sonuç', c.k3_dogsonuc)}</dl>
          : <p className="muted small">Faaliyetler uygulandıktan 30–60 gün sonra.</p>}
      </section>

      <section className={`card ${cur === 5 ? 'accent' : ''}`}>
        <h2>8 · CAPA kapanışı{c.k3_sekizd ? ' · 8D D8' : ''}</h2>
        {d === C(5) ? <>
          {c.k3_sekizd && <Field label="D8 · Takım tebriki ve kapanış (başarıların paylaşılması)"><textarea rows={2} value={a.d8} onChange={e => setA({ ...a, d8: e.target.value })} /></Field>}
          {customer && <Field label="Müşteriye 8D gönderimi / müşteri onayı referansı (FR-SAL-003-03)" hint="Müşteriye gönderilmeden önce Kalite Müdürü imzalar."><input value={a.m8d} onChange={e => setA({ ...a, m8d: e.target.value })} /></Field>}
          {(me === c.k3_sorumlu || me === c.k3_acan) && <p className="warn small">Kapanış onayı Kalite Müdürü'ndedir; CAPA'yı açan / sorumlusu olarak kapatırsanız kayda not düşülür.</p>}
          <div className="actions"><button className="primary" disabled={busy} onClick={() => act(() => closeCapa(c, { d8: a.d8, musteri8d: a.m8d }, me), 'CAPA kapatıldı')}>Kalite Müdürü onayı ile kapat</button></div>
        </> : d === C(6) ? <dl className="kvgrid">{kv('Kalite Müdürü onayı', `${c.k3_kapatan} · ${fmtDateTime(c.k3_kapanis)}`)}{kv('Süre', `${days(c.k3_acilis ?? c.createdon, c.k3_kapanis)} gün`)}{kv('D8', c.k3_d8)}{kv('Müşteri 8D', c.k3_musteri8d)}</dl>
          : <p className="muted small">Etkinlik doğrulaması "Etkin" sonuçlanınca.</p>}
      </section>

      {d < C(3) && (
        <details className="card"><summary>CAPA'yı iptal et</summary>
          <Field label="İptal gerekçesi (ör. mükerrer, yanlış açılmış)"><input value={a.iptal} onChange={e => setA({ ...a, iptal: e.target.value })} /></Field>
          <button className="secondary" disabled={busy} onClick={() => act(() => cancelCapa(c, a.iptal, me), 'CAPA iptal edildi')}>İptal et</button>
        </details>
      )}
      {c.k3_gecmis && <details className="card"><summary>Geçmiş</summary><p className="small pre">{c.k3_gecmis}</p></details>}

      {print && <PrintArea><CapaPrint c={c} kind={print} ncr={ncr} ie={ie} ted={ted} mus={mus} /></PrintArea>}
    </div>
  );
}

function AnalizView({ an, yontem }: { an: Analiz; yontem?: number }) {
  if (yontem === C(0)) return <ol className="small">{an.neden.filter(x => x.trim()).map((x, i) => <li key={i}>{x}</li>)}</ol>;
  if (yontem === C(1)) return <dl className="kvgrid">{M6.filter(k => an.m6[k]?.trim()).map(k => <div key={k}><dt>{k}</dt><dd>{an.m6[k]}</dd></div>)}</dl>;
  return an.not ? <p className="small pre">{an.not}</p> : null;
}
function ActionTable({ ak, done }: { ak: Aksiyon[]; done?: boolean }) {
  return (
    <table className="grid-table"><thead><tr><th>#</th><th>Aksiyon maddesi</th><th>Sorumlu</th><th>Hedef tarih</th>{done && <th>Kanıt / tamamlanma</th>}</tr></thead><tbody>
      {ak.map((r, i) => <tr key={i}><td>{i + 1}</td><td>{r.t}</td><td>{r.sorumlu}</td><td>{fmtDate(r.termin)}</td>{done && <td>{r.kanit} {r.bitti && <span className="muted small">· {fmtDate(r.bitti)}</span>}</td>}</tr>)}
    </tbody></table>
  );
}

/* ----------------------------------------------------------------- print */
function CapaPrint({ c, kind, ncr, ie, ted, mus }: { c: Rec; kind: 'f02' | 'f03' | 'sal'; ncr: Rec | null; ie: Rec | null; ted?: Rec; mus?: Rec }) {
  const row = (k: string, v?: React.ReactNode) => <tr><th style={{ width: '32%' }}>{k}</th><td>{v ?? ''}</td></tr>;
  const h = (t: string) => <tr><th colSpan={2} style={{ background: '#eef1f5' }}>{t}</th></tr>;
  const sig = (t: string, who?: string, when?: string) => <td style={{ height: 56, verticalAlign: 'top' }}><b>{t}</b><div>Ad – Soyad: {who ?? ''}</div><div>İmza:</div><div>Tarih: {when ? fmtDate(when.slice(0, 10)) : ''}</div></td>;
  const ak = parseArr<Aksiyon>(c.k3_aksiyonlar);
  const an = parseJson<Analiz>(c.k3_analiz, emptyAnaliz());
  const takim = parseArr<Uye>(c.k3_takim);
  const lider = takim.find(u => u.lider)?.ad;
  const analizText = c.k3_kokyontem === C(0) ? an.neden.filter(x => x.trim()).map((x, i) => `Neden ${i + 1}: ${x}`).join('\n')
    : c.k3_kokyontem === C(1) ? M6.filter(k => an.m6[k]?.trim()).map(k => `${k}: ${an.m6[k]}`).join('\n') : an.not;
  const akTable = (n: number) => <table className="tr-grid"><tbody><tr><th>#</th><th>{kind === 'f02' ? 'Aksiyon maddesi' : 'Düzeltici faaliyet'}</th><th>Sorumlu</th><th>Hedef tarih</th></tr>
    {Array.from({ length: Math.max(n, ak.length) }, (_, i) => <tr key={i}><td>{i + 1}</td><td>{ak[i]?.t}</td><td>{ak[i]?.sorumlu}</td><td>{ak[i] ? fmtDate(ak[i].termin) : ''}</td></tr>)}</tbody></table>;
  const ref0 = ncr?.k3_ncrno ?? c.k3_bulguref ?? '';
  const d6 = [ak.map((a, i) => `${i + 1}. ${a.kanit ?? ''}${a.bitti ? ` (${fmtDate(a.bitti)})` : ''}`).join('\n'), c.k3_etkinlik != null && `Etkinlik: ${label(ETKINLIK, c.k3_etkinlik)} — ${c.k3_dogsonuc ?? ''}`].filter(Boolean).join('\n');
  if (kind === 'f02') return (
    <div className="traveler">
      <div className="tr-head"><div><b>K3 Teknoloji</b><div>Düzeltici ve önleyici faaliyet (CAPA) formu</div></div><div style={{ textAlign: 'right' }}><b>{c.k3_capano}</b><div>FR-QMS-002-F02</div></div></div>
      <table className="tr-grid"><tbody>
        {h('1. CAPA kimlik bilgileri')}
        {row('CAPA numarası / açılış tarihi', `${c.k3_capano} · ${fmtDate((c.k3_acilis ?? c.createdon).slice(0, 10))}`)}
        {row('NCR / tetkik bulgu no', ref0)}{row('Öncelik sınıfı', label(CAPA_ONCELIK, c.k3_oncelik))}
        {row('CAPA sorumlusu / hedef kapatma', `${c.k3_sorumlu ?? ''} · ${fmtDate(c.k3_hedef)}`)}
        {h('2. Tetikleyici ve sınıflandırma')}
        {row('Tetikleyici kaynak', `${label(CAPA_TETIK, c.k3_tetikleyici)}${c.k3_tetikdiger ? `: ${c.k3_tetikdiger}` : ''}${c.k3_tekrar ? ' · TEKRARLAYAN' : ''}`)}
        {row('CAPA tipi', label(CAPA_TIP, c.k3_tip))}
        {h('3. Uygunsuzluk / sorun tanımı')}
        {row('Sorun tanımı', c.k3_sorun)}{row('Etkilenen ürün / süreç / müşteri', [c.k3_etkilenen, mus?.k3_ad, ted?.k3_ad, ie?.k3_iseno, c.k3_parcano].filter(Boolean).join(' · '))}
        {h('4. Geçici düzeltme (containment)')}
        {row('Alınan geçici aksiyonlar', c.k3_gecici)}{row('Sorumlu / tamamlanma', `${c.k3_gecicisorumlu ?? ''} · ${fmtDate(c.k3_gecicitarih?.slice(0, 10))}`)}
        {h('5. Kök neden analizi')}
        {row('Kullanılan yöntem', label(KOK_YONTEM, c.k3_kokyontem))}{row('Analiz', <span className="pre">{analizText}</span>)}
        {row('Tespit edilen kök neden', c.k3_kokneden)}{row('Katkıda bulunan faktörler', c.k3_katkida)}
      </tbody></table>
      <h3>6. Kalıcı düzeltici / önleyici faaliyet planı</h3>
      {akTable(5)}
      <table className="tr-grid"><tbody>
        {row('Değişiklik talebi (FR-QMS-012)', c.k3_ecr)}{row('Plan onayı (Kalite Müdürü)', `${c.k3_planonay ?? ''} · ${fmtDate(c.k3_planonayzamani?.slice(0, 10))}`)}
        {h('7. Etkinlik doğrulaması')}
        {row('Doğrulama tarihi / yapan', `${fmtDate(c.k3_dogrulamazamani?.slice(0, 10))} · ${c.k3_dogrulayan ?? ''}`)}{row('Yöntem ve kriterler', c.k3_dogyontem)}
        {row('Doğrulama sonucu', c.k3_dogsonuc)}{row('Etkinlik sonucu', label(ETKINLIK, c.k3_etkinlik))}
        {h('8. CAPA kapanışı')}
        {row('Kapanış tarihi / Kalite Müdürü onayı', `${fmtDate(c.k3_kapanis?.slice(0, 10))} · ${c.k3_kapatan ?? ''}`)}
      </tbody></table>
      <table className="tr-grid"><tbody><tr>{sig('CAPA sorumlusu', c.k3_sorumlu)}{sig('Kalite Mühendisi', c.k3_dogrulayan, c.k3_dogrulamazamani)}{sig('Kalite Müdürü (kapanış onayı)', c.k3_kapatan, c.k3_kapanis)}</tr></tbody></table>
      <p className="tr-foot">Durum: {label(CAPA_DURUM, c.k3_durum)} · Yazdırma: {new Date().toLocaleString('tr-TR')}</p>
    </div>
  );
  const sal = kind === 'sal';
  return (
    <div className="traveler">
      <div className="tr-head"><div><b>K3 Teknoloji</b><div>{sal ? '8D müşteri kapanış raporu' : '8D problem çözme raporu'}</div></div><div style={{ textAlign: 'right' }}><b>{c.k3_capano}</b><div>{sal ? 'FR-SAL-003-03' : 'FR-QMS-002-F03'}</div></div></div>
      <table className="tr-grid"><tbody>
        {h('0. Kimlik bilgileri')}
        {sal ? <>{row('Şikâyet no (FR-SAL-003-01) / 8D rapor no', `${c.k3_bulguref ?? ''} · ${c.k3_capano}`)}{row('Müşteri adı / parça no / lot', [mus?.k3_ad, c.k3_parcano, c.k3_etkilenen].filter(Boolean).join(' · '))}
          {row('Açılış / kapanış tarihi', `${fmtDate((c.k3_acilis ?? c.createdon).slice(0, 10))} · ${fmtDate(c.k3_kapanis?.slice(0, 10))}`)}</>
          : <>{row('8D rapor no / CAPA no / NCR no', `${c.k3_capano} · ${ref0}`)}{row('Açılış tarihi / parça no / iş emri', `${fmtDate((c.k3_acilis ?? c.createdon).slice(0, 10))} · ${c.k3_parcano ?? ''} · ${ie?.k3_iseno ?? ''}`)}
          {row('Müşteri / kaynak / hedef kapatma', `${mus?.k3_ad ?? ted?.k3_ad ?? label(CAPA_TETIK, c.k3_tetikleyici)} · ${fmtDate(c.k3_hedef)}`)}</>}
      </tbody></table>
      <h3>D1 — Takım</h3>
      <table className="tr-grid"><tbody><tr><th>Takım üyesi</th><th>Unvan / departman</th><th>Rol</th></tr>{takim.map((u, i) => <tr key={i}><td>{u.ad}</td><td>{u.unvan}</td><td>{u.rol}{u.lider ? ' (lider)' : ''}</td></tr>)}</tbody></table>
      <table className="tr-grid"><tbody>
        {row('D2 — Sorun tanımı', c.k3_sorun)}{row(sal ? 'D3 — Acil sınırlandırma aksiyonu' : 'D3 — Geçici tedbirler', c.k3_gecici)}
        {row('D4 — Kök neden analizi', <span className="pre">{[label(KOK_YONTEM, c.k3_kokyontem), analizText, c.k3_kokneden && `Kök neden: ${c.k3_kokneden}`].filter(Boolean).join('\n')}</span>)}
      </tbody></table>
      <h3>D5 — Kalıcı düzeltici faaliyetler</h3>
      {akTable(sal ? 4 : 3)}
      <table className="tr-grid"><tbody>
        {row('D6 — Uygulama ve doğrulama', <span className="pre">{d6}</span>)}{row(sal ? 'D7 — Sistemik önlemler' : 'D7 — Sistemik önlemler ve yayılım', c.k3_sistemik)}
        {row(sal ? 'D8 — Kapanış ve teşekkür' : 'D8 — Takım tebriki ve kapanış', c.k3_d8)}
      </tbody></table>
      <table className="tr-grid"><tbody><tr>
        {sal ? <>{sig('8D hazırlayan', lider ?? c.k3_sorumlu)}{sig('Kalite Müdürü', c.k3_kapatan, c.k3_kapanis)}{sig('Müşteri onayı (varsa)', c.k3_musteri8d)}</>
          : <>{sig('8D takım lideri', lider)}{sig('Kalite Mühendisi', c.k3_dogrulayan, c.k3_dogrulamazamani)}{sig('Kalite Müdürü (kapanış onayı)', c.k3_kapatan, c.k3_kapanis)}</>}
      </tr></tbody></table>
      <p className="tr-foot">{sal ? 'P1 ve P2 şikâyetlerinde zorunludur; müşteriye gönderilmeden önce Kalite Müdürü imzalar. · ' : ''}Yazdırma: {new Date().toLocaleString('tr-TR')}</p>
    </div>
  );
}
