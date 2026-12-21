// SCAR — tedarikçi düzeltici faaliyet talebi (FR-QMS-002-F04; QP-QMS-004 7.4, AS9100 8.4.1): list, open, workflow, print.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { ASL, C, ETKINLIK, fmtDate, fmtDateTime, get, label, list, ref, SCAR_DURUM, SCAR_KATEGORI, SET, type Rec } from './data';
import { Badge, Choice, Field, useAction, useMasters, useMe } from './ui';
import { useNav } from './App';
import { PrintArea } from './Labels';
import { DataGrid, FollowUp, StatusSplit, SummaryCards, type Col, type FollowRow, type Tone } from './grid';
import { addDays, cancelScar, createScar, defaultYanit, isoDate, scarClose, scarEvaluate, scarOverdue, scarResponse, scarVerify, scarVerifyDue } from './capaflow';

export const scarTone = (v?: number): Tone => (v === C(4) ? 'green' : v === C(5) ? 'grey' : v === C(0) ? 'amber' : v === C(3) ? 'red' : 'blue');
const STEPS = ['Yanıt bekleniyor', 'Yanıt değerlendirme', 'Etkinlik doğrulaması', 'ASL güncellemesi', 'Kapandı'];
const ONAY = ['Onaylı', 'Değerlendirmede', 'Askıda', 'Onaysız'];

export default function Scar({ initialId, q }: { initialId?: string; q?: string }) {
  const [view, setView] = useState<{ v: 'list' } | { v: 'new'; pre?: string } | { v: 'detail'; id: string }>(
    initialId ? { v: 'detail', id: initialId } : q?.startsWith('new') ? { v: 'new', pre: q } : { v: 'list' });
  if (view.v === 'new') return <NewScar pre={view.pre} onDone={id => setView(id ? { v: 'detail', id } : { v: 'list' })} />;
  if (view.v === 'detail') return <Detail id={view.id} onBack={() => setView({ v: 'list' })} />;
  return <ScarList onOpen={id => setView({ v: 'detail', id })} onNew={() => setView({ v: 'new' })} />;
}

/* ------------------------------------------------------------------ list */
function ScarList({ onOpen, onNew }: { onOpen: (id: string) => void; onNew: () => void }) {
  const { byId } = useMasters();
  const [rows, setRows] = useState<Rec[] | null>(null);
  const [st, setSt] = useState<number | string | null>(null);
  const [f, setF] = useState<'acik' | 'hepsi'>('acik');
  const [err, setErr] = useState('');
  useEffect(() => { list(SET.scar, { orderBy: ['createdon desc'], top: 1000 }).then(setRows).catch(e => setErr(e.message)); }, []);
  const all = rows ?? [];
  const isOpen = (r: Rec) => r.k3_durum < C(4);
  const acik = all.filter(isOpen);
  const ted = (r: Rec) => byId.get(ref(r, 'k3_tedarikci') ?? '')?.k3_ad ?? '';
  const answered = all.filter(r => r.k3_yanittarih && r.k3_yanittermin);
  const onTime = answered.filter(r => r.k3_yanittarih.slice(0, 10) <= r.k3_yanittermin).length;
  const follow: FollowRow[] = acik.map(r => {
    const base = { key: r.k3_scarid, title: r.k3_scarno, sub: ted(r), mid: r.k3_etkilenen ?? '', midSub: String(r.k3_tanim ?? '').slice(0, 90), right: fmtDate(r.k3_durum === C(2) ? r.k3_dogtermin : r.k3_yanittermin), onClick: () => onOpen(r.k3_scarid) };
    const d = r.k3_durum;
    const badge = d === C(0) ? { text: scarOverdue(r) ? 'Yanıt süresi geçti (≤10 iş günü)' : 'Tedarikçi yanıtı bekleniyor', tone: (scarOverdue(r) ? 'red' : 'amber') as Tone }
      : d === C(1) ? { text: 'Yanıtı değerlendir', tone: 'blue' as Tone }
      : d === C(2) ? { text: scarVerifyDue(r) ? 'Etkinlik doğrulaması zamanı' : 'Doğrulama bekleniyor', tone: (scarVerifyDue(r) ? 'amber' : 'blue') as Tone }
      : { text: r.k3_sonuc === C(2) ? 'Eskalasyon — ASL kararı' : 'ASL güncellemesi (Kalite Müd.)', tone: 'red' as Tone };
    return { ...base, badge };
  });
  const cols: Col<Rec>[] = [
    { key: 'no', title: 'SCAR', value: r => r.k3_scarno, filter: 'text', hideMobileLabel: true, render: r => <><b>{r.k3_scarno}</b><div className="muted small">{fmtDate((r.k3_acilis ?? r.createdon)?.slice(0, 10))}</div></> },
    { key: 'ted', title: 'Tedarikçi', value: ted, filter: 'select', render: r => <>{ted(r)}<div className="muted small">{r.k3_pono}</div></> },
    { key: 'kat', title: 'Kategori', value: r => label(SCAR_KATEGORI, r.k3_kategori), filter: 'select' },
    { key: 'kon', title: 'Etkilenen / tanım', value: r => `${r.k3_etkilenen ?? ''} ${r.k3_tanim ?? ''}`, filter: 'text', render: r => <>{r.k3_etkilenen}<div className="muted small">{String(r.k3_tanim ?? '').slice(0, 90)}</div></> },
    { key: 'yan', title: 'Yanıt termini', value: r => r.k3_yanittermin ?? '', render: r => <span className={scarOverdue(r) ? 'neg' : ''}>{fmtDate(r.k3_yanittermin)}</span> },
    { key: 'dur', title: 'Durum', value: r => label(SCAR_DURUM, r.k3_durum), filter: 'select', render: r => <><Badge text={label(SCAR_DURUM, r.k3_durum)} tone={scarTone(r.k3_durum)} />{r.k3_sonuc != null && <div className="muted small">{label(ETKINLIK, r.k3_sonuc)}{r.k3_asl != null ? ` · ASL ${label(ASL, r.k3_asl).slice(0, 1)}` : ''}</div>}</> },
  ];
  return (
    <div className="page wide">
      <div className="page-head"><div><h1>Tedarikçi düzeltici faaliyet talebi (SCAR)</h1><p className="muted small">FR-QMS-002-F04 · QP-QMS-004 7.4 · AS9100 8.4.1 · yanıt ≤ 10 iş günü</p></div><button className="primary" onClick={onNew}>+ Yeni SCAR</button></div>
      {err && <div className="card err">{err}</div>}
      {!rows && !err && <div className="loading">Yükleniyor…</div>}
      {rows && <>
        <SummaryCards items={[
          { label: 'Açık SCAR', value: String(acik.length), sub: `${all.length} toplam`, tone: acik.length ? 'amber' : 'green', onClick: () => { setF('acik'); setSt(null); } },
          { label: 'Yanıt süresi geçen', value: String(acik.filter(scarOverdue).length), sub: 'Tedarikçi yanıtı > 10 iş günü', tone: acik.some(scarOverdue) ? 'red' : 'green' },
          { label: 'Zamanında yanıt', value: answered.length ? `%${Math.round((100 * onTime) / answered.length)}` : '—', sub: `${answered.length} yanıt`, tone: 'blue' },
          { label: 'Etkin değil / eskalasyon', value: String(all.filter(r => r.k3_sonuc === C(2)).length), sub: 'ASL askıya alma değerlendirmesi', tone: 'purple' },
        ]} />
        <div className="dash2">
          <FollowUp rows={follow} head={['SCAR', 'Etkilenen', 'Termin']} empty="Bekleyen SCAR adımı yok." />
          <StatusSplit rows={SCAR_DURUM.map((t, i) => ({ key: t, label: t, tone: scarTone(C(i)), count: all.filter(r => r.k3_durum === C(i)).length }))} active={st} onPick={k => { setSt(k); if (k) setF('hepsi'); }} />
        </div>
        <DataGrid rows={all} cols={cols} rowKey={r => r.k3_scarid} onRow={r => onOpen(r.k3_scarid)} file="scar" search="SCAR no, tedarikçi, PO, lot ara…"
          pre={r => (f === 'hepsi' || isOpen(r)) && (!st || label(SCAR_DURUM, r.k3_durum) === st)}
          extra={<div className="chips"><button className={f === 'acik' ? 'on' : ''} onClick={() => setF('acik')}>Açık</button><button className={f === 'hepsi' ? 'on' : ''} onClick={() => setF('hepsi')}>Hepsi</button></div>} />
      </>}
    </div>
  );
}

/* ------------------------------------------------------------------ new */
function NewScar({ pre, onDone }: { pre?: string; onDone: (id?: string) => void }) {
  const { tedarikci } = useMasters();
  const me = useMe();
  const { busy, run } = useAction();
  const p = useMemo(() => new URLSearchParams(pre?.split('?')[1] ?? ''), [pre]);
  const [src, setSrc] = useState<{ ncr?: Rec; capa?: Rec; hmlot?: string }>({});
  const [v, setV] = useState({ ted: p.get('ted') ?? '', kategori: undefined as number | undefined, tanim: '', etkilenen: '', referans: '', pono: '', iletisim: '', aslkod: '', sorumlu: '', yanit: defaultYanit() });
  useEffect(() => { if (me && !v.sorumlu) setV(s => ({ ...s, sorumlu: me })); }, [me, v.sorumlu]);
  useEffect(() => {
    (async () => {
      const ncrId = p.get('ncr'), capaId = p.get('capa');
      const n = ncrId ? await get(SET.ncr, ncrId) : undefined;
      const c = capaId ? await get(SET.capa, capaId, ['k3_capaid', 'k3_capano', 'k3_sorun', 'k3_parcano', '_k3_tedarikci_value']) : undefined;
      let sano = '';
      if (n && ref(n, 'k3_malkabul')) {
        const mk = await get(SET.malkabul, ref(n, 'k3_malkabul')!, ['k3_iqcno', '_k3_satinalma_value']);
        if (ref(mk, 'k3_satinalma')) sano = (await get(SET.satinalma, ref(mk, 'k3_satinalma')!, ['k3_sano'])).k3_sano ?? '';
      }
      const lot = n && ref(n, 'k3_hmlot') ? await get(SET.hmlot, ref(n, 'k3_hmlot')!, ['k3_hmlotno', 'k3_ureticilotu']) : undefined;
      setSrc({ ncr: n, capa: c, hmlot: n ? ref(n, 'k3_hmlot') : undefined });
      setV(s => ({ ...s,
        ted: s.ted || (n && ref(n, 'k3_tedarikci')) || (c && ref(c, 'k3_tedarikci')) || '',
        kategori: n ? (n.k3_kategori === C(3) ? C(2) : C(0)) : s.kategori,
        tanim: n ? [n.k3_bulgu, n.k3_kanit && `Nesnel kanıt: ${n.k3_kanit}`].filter(Boolean).join('\n') : c?.k3_sorun ?? s.tanim,
        etkilenen: [n?.k3_parcano ?? c?.k3_parcano, lot && `HM lotu ${lot.k3_hmlotno}${lot.k3_ureticilotu ? ` (üretici lotu ${lot.k3_ureticilotu})` : ''}`, n?.k3_urunler].filter(Boolean).join(' · ') || s.etkilenen,
        referans: n?.k3_gereksinim ?? s.referans,
        pono: [n?.k3_ncrno, c?.k3_capano, sano && `PO ${sano}`].filter(Boolean).join(' / ') || s.pono,
      }));
    })().catch(() => undefined);
  }, [p]);
  useEffect(() => {
    if (!v.ted) return;
    get(SET.tedarikci, v.ted, ['k3_kod', 'k3_eposta']).then(t => setV(s => ({ ...s, aslkod: s.aslkod || (t.k3_kod ?? ''), iletisim: s.iletisim || (t.k3_eposta ?? '') }))).catch(() => undefined);
  }, [v.ted]);
  const save = () => run(async () => {
    const s = await createScar({ tedarikciId: v.ted || undefined, kategori: v.kategori, tanim: v.tanim, etkilenen: v.etkilenen, referans: v.referans, pono: v.pono, iletisim: v.iletisim,
      aslkod: v.aslkod, sorumlu: v.sorumlu, yanittermin: v.yanit, ncrId: src.ncr?.k3_ncrid, capaId: src.capa?.k3_capaid, hmlotId: src.hmlot }, me);
    onDone(s.k3_scarid);
    return `${s.k3_scarno} açıldı`;
  });
  return (
    <div className="page">
      <button className="back" onClick={() => onDone()}>← SCAR listesi</button>
      <h1>Yeni SCAR</h1>
      <p className="muted small">FR-QMS-002-F04 · SCAR no ve tarih otomatik atanır.{src.ncr ? ` Kaynak: ${src.ncr.k3_ncrno}.` : ''}{src.capa ? ` CAPA: ${src.capa.k3_capano}.` : ''}</p>
      <section className="card">
        <h2>1 · SCAR kimlik ve tedarikçi bilgileri</h2>
        <Field label="Tedarikçi firma"><select value={v.ted} onChange={e => setV({ ...v, ted: e.target.value, aslkod: '', iletisim: '' })}><option value="">—</option>{tedarikci.map(t => <option key={t.k3_tedarikciid} value={t.k3_tedarikciid}>{t.k3_ad}</option>)}</select></Field>
        <div className="grid2">
          <Field label="ASL kod / sertifika no"><input value={v.aslkod} onChange={e => setV({ ...v, aslkod: e.target.value })} /></Field>
          <Field label="Tedarikçi iletişim (ad, e-posta)"><input value={v.iletisim} onChange={e => setV({ ...v, iletisim: e.target.value })} /></Field>
          <Field label="NCR / PO no referansı"><input value={v.pono} onChange={e => setV({ ...v, pono: e.target.value })} /></Field>
          <Field label="K3 sorumlusu"><input value={v.sorumlu} onChange={e => setV({ ...v, sorumlu: e.target.value })} /></Field>
          <Field label="Yanıt beklenen tarih" hint="Varsayılan: 10 iş günü"><input type="date" value={v.yanit} onChange={e => setV({ ...v, yanit: e.target.value })} /></Field>
        </div>
      </section>
      <section className="card">
        <h2>2 · Uygunsuzluk tanımı</h2>
        <Field label="Uygunsuzluk kategorisi"><Choice options={SCAR_KATEGORI} value={v.kategori} onChange={i => setV({ ...v, kategori: i })} /></Field>
        {v.kategori === C(3) && <p className="warn small">Sahte / şüpheli parça: malzeme karantinada tutulur, AS9100 8.1.4 kapsamında raporlanır (gerekirse müşteri ve yetkili kurum bilgilendirilir).</p>}
        <Field label="Etkilenen malzeme / parça no / lot no"><input value={v.etkilenen} onChange={e => setV({ ...v, etkilenen: e.target.value })} /></Field>
        <Field label="Uygunsuzluk tanımı (nesnel kanıt, ölçüm değeri, fotoğraf ref.)"><textarea rows={4} value={v.tanim} onChange={e => setV({ ...v, tanim: e.target.value })} /></Field>
        <Field label="Referans spesifikasyon / PO no"><input value={v.referans} onChange={e => setV({ ...v, referans: e.target.value })} /></Field>
        <div className="actions"><button className="primary" disabled={busy} onClick={save}>SCAR aç</button></div>
        <p className="muted small">Tedarikçiye gönderim: kaydı açtıktan sonra "FR-QMS-002-F04 yazdır" ile PDF alıp e-postayla gönderin.</p>
      </section>
    </div>
  );
}

/* ---------------------------------------------------------------- detail */
function Detail({ id, onBack }: { id: string; onBack: () => void }) {
  const me = useMe();
  const go = useNav();
  const { busy, run } = useAction();
  const [s, setS] = useState<Rec | null>(null);
  const [ted, setTed] = useState<Rec | null>(null);
  const [ncr, setNcr] = useState<Rec | null>(null);
  const [capa, setCapa] = useState<Rec | null>(null);
  const [print, setPrint] = useState(false);
  const load = useCallback(async () => {
    const x = await get(SET.scar, id); setS(x);
    setTed(await get(SET.tedarikci, ref(x, 'k3_tedarikci')!, ['k3_tedarikciid', 'k3_ad', 'k3_kod', 'k3_asl', 'k3_onaydurumu']));
    setNcr(ref(x, 'k3_ncr') ? await get(SET.ncr, ref(x, 'k3_ncr')!, ['k3_ncrid', 'k3_ncrno']) : null);
    setCapa(ref(x, 'k3_capa') ? await get(SET.capa, ref(x, 'k3_capa')!, ['k3_capaid', 'k3_capano']) : null);
  }, [id]);
  useEffect(() => { load(); }, [load]);
  const [a, setA] = useState({ ykok: '', ygecici: '', ykalici: '', teyit: '', not: '', dogtermin: isoDate(addDays(new Date(), 30)), sonuc: undefined as number | undefined, dogsonuc: '', asl: undefined as number | undefined, iptal: '' });
  useEffect(() => { if (s && ted) setA(x => ({ ...x, asl: x.asl ?? ted.k3_asl ?? undefined })); }, [s, ted]);
  useEffect(() => { if (!print) return; const t = setTimeout(() => { window.print(); setPrint(false); }, 300); return () => clearTimeout(t); }, [print]);
  if (!s || !ted) return <div className="page"><div className="loading">Yükleniyor…</div></div>;
  const d = s.k3_durum, cur = d - C(0);
  const act = (f: () => Promise<unknown>, msg: string) => run(async () => { await f(); await load(); return msg; });
  const kv = (k: string, v: React.ReactNode) => v ? <div><dt>{k}</dt><dd>{v}</dd></div> : null;
  return (
    <div className="page wide">
      <div className="page-head"><button className="back" onClick={onBack}>← SCAR listesi</button><button className="secondary" onClick={() => setPrint(true)}>FR-QMS-002-F04 yazdır</button></div>
      <div className="card">
        <div className="row-main"><h1 style={{ margin: 0 }}>{s.k3_scarno}</h1><Badge text={label(SCAR_DURUM, d)} tone={scarTone(d)} /></div>
        <div className="row-sub"><span>{ted.k3_ad}</span><span>{label(SCAR_KATEGORI, s.k3_kategori)}</span><span>Açılış {fmtDateTime(s.k3_acilis ?? s.createdon)} · {s.k3_acan}</span></div>
        <ol className="stepper">{STEPS.map((t, i) => <li key={t} className={d === C(5) ? 'off' : i < cur || d === C(4) ? 'done' : i === cur ? 'now' : ''}>{t}</li>)}</ol>
        {scarOverdue(s) && <p className="warn small">Tedarikçi yanıt süresi ({fmtDate(s.k3_yanittermin)}) geçti; hatırlatma gönderin, gecikme tedarikçi performansına yansır.</p>}
      </div>

      <section className="card">
        <h2>1–2 · Kimlik ve uygunsuzluk tanımı</h2>
        <dl className="kvgrid">
          {kv('Tedarikçi', ted.k3_ad)}{kv('ASL kod / sertifika no', s.k3_aslkod)}{kv('Mevcut ASL statüsü', ted.k3_asl != null ? label(ASL, ted.k3_asl) : `— (onay durumu: ${label(ONAY, ted.k3_onaydurumu) || '—'})`)}
          {kv('Tedarikçi iletişim', s.k3_iletisim)}{kv('NCR / PO referansı', s.k3_pono)}{kv('K3 sorumlusu', s.k3_sorumlu)}{kv('Yanıt beklenen tarih', fmtDate(s.k3_yanittermin))}
          {kv('NCR', ncr && <button className="link" onClick={() => go({ page: 'ncr', id: ncr.k3_ncrid })}>{ncr.k3_ncrno} →</button>)}
          {kv('CAPA', capa && <button className="link" onClick={() => go({ page: 'capa', id: capa.k3_capaid })}>{capa.k3_capano} →</button>)}
          {kv('Kategori', label(SCAR_KATEGORI, s.k3_kategori))}{kv('Etkilenen malzeme / parça / lot', s.k3_etkilenen)}{kv('Referans spesifikasyon / PO', s.k3_referans)}
        </dl>
        <p className="pre">{s.k3_tanim}</p>
      </section>

      <section className={`card ${cur === 0 || cur === 1 ? 'accent' : ''}`}>
        <h2>3 · Tedarikçi yanıtı (≤ 10 iş günü)</h2>
        {d === C(0) ? <>
          <Field label="Kök neden analizi (8D D4 veya 5-Neden formatında)"><textarea rows={3} value={a.ykok} onChange={e => setA({ ...a, ykok: e.target.value })} /></Field>
          <Field label="Geçici tedbir / containment aksiyonu"><textarea rows={2} value={a.ygecici} onChange={e => setA({ ...a, ygecici: e.target.value })} /></Field>
          <Field label="Kalıcı düzeltici faaliyet planı (tarih ve sorumlu ile)"><textarea rows={3} value={a.ykalici} onChange={e => setA({ ...a, ykalici: e.target.value })} /></Field>
          <Field label="Yanıt teyidi (tedarikçide yanıtı veren, yazı / e-posta referansı)"><input value={a.teyit} onChange={e => setA({ ...a, teyit: e.target.value })} /></Field>
          <div className="actions"><button className="primary" disabled={busy} onClick={() => act(() => scarResponse(s, { ykok: a.ykok, ygecici: a.ygecici, ykalici: a.ykalici, teyit: a.teyit }, me), 'Tedarikçi yanıtı kaydedildi')}>Yanıt alındı</button></div>
        </> : <dl className="kvgrid">
          {kv('Kök neden analizi', s.k3_ykok)}{kv('Geçici tedbir', s.k3_ygecici)}{kv('Kalıcı faaliyet planı', s.k3_ykalici)}
          {kv('Yanıt teyidi / tarihi', [s.k3_yanitteyit, fmtDateTime(s.k3_yanittarih)].filter(Boolean).join(' · '))}
        </dl>}
        {d === C(1) && <>
          <h3>K3 değerlendirmesi</h3>
          <p className="muted small">Kök neden gerçek nedene iniyor mu, geçici tedbir eldeki / yoldaki stoğu kapsıyor mu, kalıcı plan tarihli ve sorumlulu mu?</p>
          <div className="grid2">
            <Field label="Değerlendirme notu (red için zorunlu)"><input value={a.not} onChange={e => setA({ ...a, not: e.target.value })} /></Field>
            <Field label="Etkinlik doğrulama tarihi"><input type="date" value={a.dogtermin} onChange={e => setA({ ...a, dogtermin: e.target.value })} /></Field>
          </div>
          <div className="actions">
            <button className="primary" disabled={busy} onClick={() => act(() => scarEvaluate(s, true, { not: a.not, dogtermin: a.dogtermin }, me), 'Yanıt kabul edildi; etkinlik doğrulaması planlandı')}>Yanıt yeterli</button>
            <button className="secondary" disabled={busy} onClick={() => act(() => scarEvaluate(s, false, { not: a.not, dogtermin: a.dogtermin }, me), 'Yanıt yetersiz; tedarikçiden revizyon istendi')}>Yetersiz — revizyon iste</button>
          </div>
        </>}
      </section>

      <section className={`card ${cur === 2 ? 'accent' : ''}`}>
        <h2>4 · K3 etkinlik doğrulaması</h2>
        {d === C(2) ? <>
          <p className="small">Planlanan doğrulama: <b>{fmtDate(s.k3_dogtermin)}</b>{s.k3_sonuc === C(1) ? ' (kısmen etkin sonrası 30 gün ek süre)' : ''}</p>
          <Field label="Doğrulama yöntemi ve sonucu (sonraki teslimatlar, IQC sonuçları, tedarikçi kanıtı)"><textarea rows={3} value={a.dogsonuc} onChange={e => setA({ ...a, dogsonuc: e.target.value })} /></Field>
          <Field label="SCAR sonucu"><Choice options={ETKINLIK} value={a.sonuc} onChange={i => setA({ ...a, sonuc: i })} /></Field>
          <p className="muted small">Etkin: SCAR kapatılır, tedarikçi puanı güncellenir · Kısmen etkin: 30 gün ek süre, SCAR açık kalır · Etkin değil: eskalasyon, ASL askıya alma değerlendirilir.</p>
          <div className="actions"><button className="primary" disabled={busy} onClick={() => act(() => scarVerify(s, { sonuc: a.sonuc, dogsonuc: a.dogsonuc }, me), a.sonuc === C(1) ? '30 gün ek süre verildi' : 'Doğrulama kaydedildi; ASL güncellemesi bekleniyor')}>Doğrulamayı kaydet</button></div>
        </> : s.k3_sonuc != null ? <dl className="kvgrid">{kv('SCAR sonucu', label(ETKINLIK, s.k3_sonuc))}{kv('Doğrulama yapan / tarih', `${s.k3_dogrulayan} · ${fmtDateTime(s.k3_dogrulamazamani)}`)}{kv('Yöntem ve sonuç', s.k3_dogsonuc)}</dl>
          : <p className="muted small">Yanıt kabul edildikten sonra.</p>}
      </section>

      <section className={`card ${cur === 3 ? 'accent' : ''}`}>
        <h2>5 · ASL durum güncellemesi</h2>
        {d === C(3) ? <>
          {s.k3_sonuc === C(2) && <p className="warn small">Etkin değil: eskalasyon. ASL askıya alma (E) veya risk altında (D — yeni sipariş kısıtlaması) değerlendirilmeli; tedarikçi statüsü QP-PUR-003'e göre gözden geçirilir.</p>}
          <Field label="ASL statüsü"><Choice options={ASL} value={a.asl} onChange={i => setA({ ...a, asl: i })} /></Field>
          <p className="muted small">D seçilirse tedarikçi onay durumu "Değerlendirmede", E seçilirse "Askıda" olur.</p>
          {me === s.k3_acan && <p className="warn small">ASL güncellemesi Kalite Müdürü onayıdır; SCAR'ı açan olarak onaylarsanız kayda not düşülür.</p>}
          <div className="actions"><button className="primary" disabled={busy} onClick={() => act(() => scarClose(s, a.asl, me), 'ASL güncellendi, SCAR kapatıldı')}>Kalite Müdürü onayı ile kapat</button></div>
        </> : s.k3_asl != null ? <dl className="kvgrid">{kv('ASL statüsü', label(ASL, s.k3_asl))}{kv('Güncelleme / Kalite Müdürü onayı', `${fmtDateTime(s.k3_aslzamani)} · ${s.k3_onaylayan ?? ''}`)}</dl>
          : <p className="muted small">Etkinlik doğrulamasından sonra.</p>}
      </section>

      {d < C(3) && (
        <details className="card"><summary>SCAR'ı iptal et</summary>
          <Field label="İptal gerekçesi"><input value={a.iptal} onChange={e => setA({ ...a, iptal: e.target.value })} /></Field>
          <button className="secondary" disabled={busy} onClick={() => act(() => cancelScar(s, a.iptal, me), 'SCAR iptal edildi')}>İptal et</button>
        </details>
      )}
      {s.k3_gecmis && <details className="card"><summary>Geçmiş</summary><p className="small pre">{s.k3_gecmis}</p></details>}
      {print && <PrintArea><ScarPrint s={s} ted={ted} /></PrintArea>}
    </div>
  );
}

function ScarPrint({ s, ted }: { s: Rec; ted: Rec }) {
  const row = (k: string, v?: React.ReactNode) => <tr><th style={{ width: '32%' }}>{k}</th><td>{v ?? ''}</td></tr>;
  const h = (t: string) => <tr><th colSpan={2} style={{ background: '#eef1f5' }}>{t}</th></tr>;
  const box = (opts: string[], v?: number) => opts.map((o, i) => `${v === C(i) ? '☒' : '☐'} ${o}`).join('   ');
  const sig = (t: string, who?: string, when?: string) => <td style={{ height: 56, verticalAlign: 'top' }}><b>{t}</b><div>Ad – Soyad: {who ?? ''}</div><div>İmza:</div><div>Tarih: {when ? fmtDate(when.slice(0, 10)) : ''}</div></td>;
  return (
    <div className="traveler">
      <div className="tr-head"><div><b>K3 Teknoloji</b><div>Tedarikçi düzeltici faaliyet talebi (SCAR)</div></div><div style={{ textAlign: 'right' }}><b>{s.k3_scarno}</b><div>FR-QMS-002-F04</div></div></div>
      <table className="tr-grid"><tbody>
        {h('1. SCAR kimlik ve tedarikçi bilgileri')}
        {row('SCAR numarası / tarihi', `${s.k3_scarno} · ${fmtDate((s.k3_acilis ?? s.createdon).slice(0, 10))}`)}
        {row('Tedarikçi firma adı / ASL kod', `${ted.k3_ad} · ${s.k3_aslkod ?? ''}`)}{row('Tedarikçi iletişim', s.k3_iletisim)}
        {row('NCR / PO no referansı', s.k3_pono)}{row('K3 sorumlusu / yanıt beklenen tarih', `${s.k3_sorumlu ?? ''} · ${fmtDate(s.k3_yanittermin)}`)}
        {h('2. Uygunsuzluk tanımı')}
        {row('Uygunsuzluk kategorisi', box(SCAR_KATEGORI, s.k3_kategori))}{row('Etkilenen malzeme / parça no / lot no', s.k3_etkilenen)}
        {row('Uygunsuzluk tanımı (nesnel kanıt)', <span className="pre">{s.k3_tanim}</span>)}{row('Referans spesifikasyon / PO no', s.k3_referans)}
        {h('3. Tedarikçiden beklenen yanıt (≤ 10 iş günü)')}
        {row('Kök neden analizi', s.k3_ykok)}{row('Geçici tedbir / containment', s.k3_ygecici)}{row('Kalıcı düzeltici faaliyet planı', s.k3_ykalici)}
        {h('4. K3 etkinlik doğrulaması')}
        {row('Doğrulama tarihi', fmtDate(s.k3_dogrulamazamani?.slice(0, 10) ?? s.k3_dogtermin))}{row('Doğrulama yöntemi ve sonucu', s.k3_dogsonuc)}
        {row('SCAR sonucu', box(['Etkin — SCAR kapatılır', 'Kısmen etkin — 30 gün ek süre', 'Etkin değil — eskalasyon'], s.k3_sonuc))}{row('Doğrulama yapan (K3)', s.k3_dogrulayan)}
        {h('5. ASL durum güncellemesi')}
        {row('ASL statüsü', box(ASL, s.k3_asl))}{row('ASL güncelleme tarihi / Kalite Müdürü onayı', `${fmtDate(s.k3_aslzamani?.slice(0, 10))} · ${s.k3_onaylayan ?? ''}`)}
      </tbody></table>
      <table className="tr-grid"><tbody><tr>{sig('Kalite Mühendisi (SCAR açan)', s.k3_acan, s.k3_acilis)}{sig('Kalite Müdürü (K3)', s.k3_onaylayan, s.k3_aslzamani)}{sig('Tedarikçi onayı (yanıt teyidi)', s.k3_yanitteyit, s.k3_yanittarih)}</tr></tbody></table>
      <p className="tr-foot">Durum: {label(SCAR_DURUM, s.k3_durum)} · Yazdırma: {new Date().toLocaleString('tr-TR')}</p>
    </div>
  );
}
