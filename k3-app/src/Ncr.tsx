// NCR (FR-QMS-002): list, open (from a work order, products or a raw-material lot) and the MRB workflow
// tespit → ayırma → MRB kararı → müşteri onayı → kök neden / DÖF → doğrulama → kapanış.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { C, fmtDate, fmtDateTime, fmtNum, get, KOK_KATEGORI, label, list, MUSTERI_ONAY, NCR_DURUM, NCR_KAPSAM, NCR_KARAR, NCR_KARAR_FORM, NCR_KATEGORI, NCR_KAYNAK, NCR_KAYNAK_FORM, NCR_SINIF, ref, SET, YM_SONUC, type Rec } from './data';
import { CevrimKapsami } from './PartiListe';
import { Badge, Choice, Field, Picker, useAction, useMasters, useMe, Yukleniyor } from './ui';
import { useNav } from './App';
import { PrintArea } from './Labels';
import { DataGrid, FollowUp, StatusSplit, SummaryCards, type Col, type FollowRow, type Tone } from './grid';
import { canAskCustomer, cancelNcr, capaRequired, closeNcr, customerAnswer, decided, decideNcr, mrbHours, ncrImplement, needsCustomer, needsReinspection, openNcr, startMrb } from './kalite';
import { releaseHold } from './mfg';
import { sayiOku } from './ihtiyac';

export const ncrTone = (v?: number): Tone => (v === C(5) ? 'green' : v === C(6) ? 'grey' : v === C(0) || v === C(1) ? 'red' : v === C(2) ? 'amber' : 'blue');
const days = (a?: string, b?: string) => (a ? Math.round(((b ? Date.parse(b) : Date.now()) - Date.parse(a)) / 864e5) : 0);

export default function Ncr({ initialId, q }: { initialId?: string; q?: string }) {
  const [view, setView] = useState<{ v: 'list' } | { v: 'new'; pre?: string } | { v: 'detail'; id: string }>(
    initialId ? { v: 'detail', id: initialId } : q?.startsWith('new') ? { v: 'new', pre: q } : { v: 'list' });
  if (view.v === 'new') return <NewNcr pre={view.pre} onDone={id => setView(id ? { v: 'detail', id } : { v: 'list' })} />;
  if (view.v === 'detail') return <Detail id={view.id} onBack={() => setView({ v: 'list' })} />;
  return <NcrList onOpen={id => setView({ v: 'detail', id })} onNew={() => setView({ v: 'new' })} />;
}

/* ------------------------------------------------------------------ list */
function NcrList({ onOpen, onNew }: { onOpen: (id: string) => void; onNew: () => void }) {
  const { byId } = useMasters();
  const [rows, setRows] = useState<Rec[] | null>(null);
  const [ies, setIes] = useState<Map<string, Rec>>(new Map());
  const [st, setSt] = useState<number | string | null>(null);
  const [f, setF] = useState<'acik' | 'hepsi'>('acik');
  const [err, setErr] = useState('');
  useEffect(() => {
    Promise.all([list(SET.ncr, { orderBy: ['createdon desc'], top: 1000 }), list(SET.isemri, { select: ['k3_isemriid', 'k3_iseno'] })])
      .then(([a, b]) => { setRows(a); setIes(new Map(b.map(i => [i.k3_isemriid, i]))); }).catch(e => setErr(e.message));
  }, []);
  const all = rows ?? [];
  const isOpen = (r: Rec) => r.k3_durum < C(5);
  const acik = all.filter(isOpen);
  const konu = (r: Rec) => [ies.get(ref(r, 'k3_isemri') ?? '')?.k3_iseno, r.k3_urunler, r.k3_parcano].filter(Boolean).join(' · ');
  const taraf = (r: Rec) => byId.get(ref(r, 'k3_tedarikci') ?? '')?.k3_ad ?? byId.get(ref(r, 'k3_musteri') ?? '')?.k3_ad ?? '';
  const closed = all.filter(r => r.k3_durum === C(5) && r.k3_kapanis);
  const avg = closed.length ? Math.round(closed.reduce((a, r) => a + days(r.k3_tespit ?? r.createdon, r.k3_kapanis), 0) / closed.length) : null;
  const follow: FollowRow[] = [];
  for (const r of acik) {
    const base = { tarih: r.k3_tespit, title: r.k3_ncrno, sub: `${label(NCR_KAYNAK, r.k3_kaynak)} · ${fmtDate(r.k3_tespit?.slice(0, 10))}`, mid: konu(r), midSub: String(r.k3_bulgu ?? '').slice(0, 90), right: `${days(r.k3_tespit ?? r.createdon)} gün`, onClick: () => onOpen(r.k3_ncrid) };
    const late = r.k3_durum <= C(1) && Date.now() - Date.parse(r.k3_tespit ?? r.createdon) > mrbHours(r) * 36e5;
    if (r.k3_durum === C(0)) follow.push({ ...base, key: r.k3_ncrid, badge: { text: late ? 'MRB süresi aşıldı' : 'Karantina / acil önlem', tone: 'red' } });
    else if (r.k3_durum === C(1)) follow.push({ ...base, key: r.k3_ncrid, badge: { text: late ? `MRB süresi aşıldı (${mrbHours(r)} sa)` : 'MRB kararı bekliyor', tone: 'red' } });
    else if (r.k3_durum === C(2)) follow.push({ ...base, key: r.k3_ncrid, badge: { text: 'Müşteri onayı bekliyor', tone: 'amber' } });
    else if (r.k3_durum === C(3)) follow.push({ ...base, key: r.k3_ncrid, badge: { text: needsReinspection(r.k3_karar) ? 'Yeniden muayene bekliyor' : 'Karar uygulanıyor', tone: 'amber' } });
    else follow.push({ ...base, key: r.k3_ncrid, badge: { text: 'Kapanış onayı (Kalite Müd.)', tone: 'blue' } });
  }
  const cols: Col<Rec>[] = [
    { key: 'no', title: 'NCR', value: r => r.k3_ncrno, filter: 'text', hideMobileLabel: true, render: r => <><b>{r.k3_ncrno}</b><div className="muted small">{fmtDate(r.k3_tespit?.slice(0, 10))}</div></> },
    { key: 'kay', title: 'Tespit yeri', value: r => label(NCR_KAYNAK, r.k3_kaynak), filter: 'select', render: r => <>{label(NCR_KAYNAK, r.k3_kaynak)}<div className="muted small">{taraf(r)}</div></> },
    { key: 'konu', title: 'Konu / uygunsuzluk', value: r => `${konu(r)} ${r.k3_bulgu ?? ''}`, filter: 'text', render: r => <>{konu(r)}<div className="muted small">{String(r.k3_bulgu ?? '').slice(0, 110)}</div></> },
    { key: 'sin', title: 'Sınıf', value: r => label(NCR_SINIF, r.k3_sinif), filter: 'select', render: r => r.k3_sinif != null ? <Badge text={label(NCR_SINIF, r.k3_sinif)} tone={r.k3_sinif === C(0) ? 'red' : 'grey'} /> : '—' },
    { key: 'kar', title: 'MRB kararı', value: r => label(NCR_KARAR, r.k3_karar), filter: 'select', render: r => <>{label(NCR_KARAR, r.k3_karar) || '—'}{r.k3_musterionay === C(1) && <div className="muted small">müşteri onayı bekleniyor</div>}</> },
    { key: 'gun', title: 'Süre', value: r => days(r.k3_tespit ?? r.createdon, r.k3_kapanis), align: 'right', render: r => `${days(r.k3_tespit ?? r.createdon, r.k3_kapanis)} gün` },
    { key: 'dur', title: 'Durum', value: r => label(NCR_DURUM, r.k3_durum), filter: 'select', render: r => <Badge text={label(NCR_DURUM, r.k3_durum)} tone={ncrTone(r.k3_durum)} /> },
  ];
  return (
    <div className="page wide">
      <div className="page-head"><div><h1>Uygunsuzluklar (NCR)</h1><p className="muted small">FR-QMS-002-F01 · QP-QMS-005 uygunsuz ürün kontrolü · AS9100 8.7</p></div><button className="primary" onClick={onNew}>+ Yeni NCR</button></div>
      {err && <div className="card err">{err}</div>}
      {!rows && !err && <div className="loading">Yükleniyor…</div>}
      {rows && <>
        <SummaryCards items={[
          { label: 'Açık NCR', value: String(acik.length), sub: `${all.length} toplam`, tone: acik.length ? 'red' : 'green', onClick: () => { setF('acik'); setSt(null); } },
          { label: 'MRB kararı bekleyen', value: String(acik.filter(r => r.k3_durum <= C(1)).length), sub: 'Ürün / lot ayrılmış bekliyor', tone: 'amber', onClick: () => setSt(NCR_DURUM[1]) },
          { label: 'Majör açık', value: String(acik.filter(r => r.k3_sinif === C(0)).length), sub: 'CAPA zorunlu (P1)', tone: 'purple' },
          { label: 'Ortalama kapanış', value: avg == null ? '—' : `${avg} gün`, sub: `hedef ≤ 10 iş günü · ${closed.length} kapanmış`, tone: 'blue' },
        ]} />
        <div className="dash2">
          <FollowUp rows={follow} head={['NCR', 'Konu', 'Açık']} empty="Bekleyen NCR adımı yok." />
          <StatusSplit rows={NCR_DURUM.map((t, i) => ({ key: t, label: t, tone: ncrTone(C(i)), count: all.filter(r => r.k3_durum === C(i)).length }))} active={st} onPick={k => { setSt(k); if (k) setF('hepsi'); }} />
        </div>
        <DataGrid rows={all} cols={cols} rowKey={r => r.k3_ncrid} onRow={r => onOpen(r.k3_ncrid)} file="ncr" search="NCR no, iş emri, ürün ID, parça, bulgu ara…"
          pre={r => (f === 'hepsi' || isOpen(r)) && (!st || label(NCR_DURUM, r.k3_durum) === st)}
          extra={<div className="chips"><button className={f === 'acik' ? 'on' : ''} onClick={() => setF('acik')}>Açık</button><button className={f === 'hepsi' ? 'on' : ''} onClick={() => setF('hepsi')}>Hepsi</button></div>} />
      </>}
    </div>
  );
}

/* ------------------------------------------------------------------ new */
function NewNcr({ pre, onDone }: { pre?: string; onDone: (id?: string) => void }) {
  const { byId } = useMasters();
  const me = useMe();
  const { busy, run } = useAction();
  const p = useMemo(() => new URLSearchParams(pre?.split('?')[1] ?? ''), [pre]);
  const [link, setLink] = useState<'ie' | 'lot' | 'yok'>(p.get('lot') ? 'lot' : p.get('ie') ? 'ie' : 'ie');
  const [ies, setIes] = useState<Rec[]>([]);
  const [lots, setLots] = useState<Rec[]>([]);
  const [ie, setIe] = useState<Rec | null>(null);
  const [lot, setLot] = useState<Rec | null>(null);
  const [urun, setUrun] = useState<Rec[]>([]);
  const [sel, setSel] = useState<Set<string>>(new Set(p.get('urun') ? p.get('urun')!.split(',') : []));
  const [v, setV] = useState({ kaynak: Number(p.get('kaynak') ?? C(1)), sinif: undefined as number | undefined, kategori: undefined as number | undefined, kapsam: undefined as number | undefined,
    miktar: '', gereksinim: '', bulgu: p.get('bulgu') ?? '', kanit: '', sevk: p.get('sevk') === '1', ayirma: true, ayirmayeri: '', etiket: '', hold: false });
  useEffect(() => {
    list(SET.isemri, { filter: `k3_durum ne ${C(6)}`, orderBy: ['createdon desc'], select: ['k3_isemriid', 'k3_iseno', 'k3_parcano', 'k3_parcarev', 'k3_parcaadi', 'k3_durum', 'k3_planlanan', '_k3_musteri_value'] }).then(r => {
      setIes(r); const x = p.get('ie'); if (x) setIe(r.find(i => i.k3_isemriid === x) ?? null);
    });
    list(SET.hmlot, { orderBy: ['createdon desc'], select: ['k3_hmlotid', 'k3_hmlotno', 'k3_ureticilotu', '_k3_malzeme_value', '_k3_malkabulkalemi_value', 'k3_kalitedurumu', 'k3_giris'] }).then(r => {
      setLots(r); const x = p.get('lot'); if (x) setLot(r.find(l => l.k3_hmlotid === x || l.k3_hmlotno === x) ?? null);
    });
  }, [p]);
  useEffect(() => { if (ie) list(SET.urun, { filter: `_k3_isemri_value eq ${ie.k3_isemriid}`, orderBy: ['k3_urunkodu asc'], select: ['k3_urunid', 'k3_urunkodu', 'k3_durum'] }).then(setUrun); else setUrun([]); }, [ie]);
  const save = () => run(async () => {
    const us = urun.filter(u => sel.has(u.k3_urunid) || sel.has(u.k3_urunkodu));
    let tedarikciId: string | undefined, malkabulId: string | undefined;
    if (link === 'lot') {
      if (!lot) throw new Error('HM lotu seçilmeli.');
      const mkk = ref(lot, 'k3_malkabulkalemi');
      if (mkk) { const k = await get(SET.malkabulkalemi, mkk, ['_k3_malkabul_value']); malkabulId = ref(k, 'k3_malkabul'); if (malkabulId) tedarikciId = ref(await get(SET.malkabul, malkabulId, ['_k3_tedarikci_value']), 'k3_tedarikci'); }
    }
    if (link === 'ie' && !ie) throw new Error('İş emri seçilmeli.');
    if (v.ayirma && !v.ayirmayeri.trim()) throw new Error('Karantina alanı yazılmalı.');
    const mz = lot ? byId.get(ref(lot, 'k3_malzeme') ?? '') : undefined;
    const n = await openNcr({
      kaynak: v.kaynak, sinif: v.sinif, kategori: v.kategori, kapsam: v.kapsam, bulgu: v.bulgu, kanit: v.kanit, gereksinim: v.gereksinim, sevkedildi: v.sevk,
      miktar: sayiOku(v.miktar, 'Miktar') ?? (us.length || undefined), ayirma: v.ayirma, ayirmayeri: v.ayirmayeri, holdetiket: v.etiket,
      isemriId: link === 'ie' ? ie?.k3_isemriid : undefined, urunIds: link === 'ie' ? us.map(u => u.k3_urunid) : undefined, urunKodlar: link === 'ie' ? us.map(u => u.k3_urunkodu) : undefined,
      hold: link === 'ie' && v.hold, musteriId: link === 'ie' && ie ? ref(ie, 'k3_musteri') : undefined,
      parcano: link === 'ie' && ie ? `${ie.k3_parcano ?? ''} ${ie.k3_parcarev ?? ''}`.trim() : mz ? `${mz.k3_ad}${lot ? ` · ${lot.k3_hmlotno}` : ''}` : undefined,
      hmlotId: link === 'lot' ? lot?.k3_hmlotid : undefined, malkabulId, tedarikciId,
    }, me);
    onDone(n.k3_ncrid);
    return `${n.k3_ncrno} açıldı`;
  });
  return (
    <div className="page">
      <button className="back" onClick={() => onDone()}>← NCR listesi</button>
      <h1>Yeni uygunsuzluk (NCR)</h1>
      <p className="muted small">FR-QMS-002-F01 · NCR no, tarih ve açan kişi otomatik atanır.</p>
      <section className="card">
        <h2>1 · Kimlik</h2>
        <Field label="Neyle ilgili?"><div className="chips">
          <button className={link === 'ie' ? 'on' : ''} onClick={() => setLink('ie')}>İş emri / ürün ID</button>
          <button className={link === 'lot' ? 'on' : ''} onClick={() => setLink('lot')}>Hammadde lotu</button>
          <button className={link === 'yok' ? 'on' : ''} onClick={() => setLink('yok')}>Diğer (süreç, denetim)</button>
        </div></Field>
        {link === 'ie' && (ie ? <>
          <div className="kv"><span>İş emri</span><b>{ie.k3_iseno} · {ie.k3_parcano} {ie.k3_parcarev} {ie.k3_parcaadi}</b><button className="link" onClick={() => setIe(null)}>Değiştir</button></div>
          <Field label="Etkilenen ürün ID’leri" hint="Seçilen ürünler NCR kararına kadar 'Beklemede' olur.">
            <div className="chips">{urun.map(u => <button key={u.k3_urunid} className={sel.has(u.k3_urunid) || sel.has(u.k3_urunkodu) ? 'on' : ''}
              onClick={() => { const s = new Set(sel); if (s.has(u.k3_urunid) || s.has(u.k3_urunkodu)) { s.delete(u.k3_urunid); s.delete(u.k3_urunkodu); } else s.add(u.k3_urunid); setSel(s); }}>{u.k3_urunkodu}</button>)}
              {urun.length > 1 && <button onClick={() => setSel(new Set(urun.map(u => u.k3_urunid)))}>Tümü</button>}</div>
          </Field>
          {[C(1), C(2)].includes(ie.k3_durum) && <label className="check"><input type="checkbox" checked={v.hold} onChange={e => setV({ ...v, hold: e.target.checked })} /> İş emrini HOLD’a al (karar verilene kadar adım başlatılamaz)</label>}
        </> : <Picker items={ies} placeholder="İş emri no veya parça ara" text={i => i.k3_iseno} sub={i => `${i.k3_parcano ?? ''} ${i.k3_parcaadi ?? ''} · ${byId.get(ref(i, 'k3_musteri') ?? '')?.k3_ad ?? ''}`} onPick={setIe} />)}
        {link === 'lot' && (lot ? <div className="kv"><span>HM lotu</span><b>{lot.k3_hmlotno} · {byId.get(ref(lot, 'k3_malzeme') ?? '')?.k3_ad} · üretici lotu {lot.k3_ureticilotu}</b><button className="link" onClick={() => setLot(null)}>Değiştir</button></div>
          : <Picker items={lots} placeholder="HM lotu veya üretici lotu ara" text={l => l.k3_hmlotno} sub={l => `${byId.get(ref(l, 'k3_malzeme') ?? '')?.k3_ad ?? ''} · ${l.k3_ureticilotu ?? ''}`} onPick={setLot} />)}
        {link === 'lot' && <p className="muted small">Kaydedince lot "Karantina" durumuna alınır; üretimde okutulamaz.</p>}
      </section>
      <section className="card">
        <h2>2 · Sınıflandırma</h2>
        <Field label="Tespit aşaması"><Choice options={NCR_KAYNAK} only={NCR_KAYNAK_FORM} value={v.kaynak} onChange={i => setV({ ...v, kaynak: i })} /></Field>
        <Field label="NCR tipi (MRB'de kesinleşir)"><Choice options={NCR_SINIF} value={v.sinif} onChange={i => setV({ ...v, sinif: i })} /></Field>
        <Field label="Uygunsuzluk kategorisi"><Choice options={NCR_KATEGORI} value={v.kategori} onChange={i => setV({ ...v, kategori: i })} /></Field>
        <div className="grid2">
          <Field label="Etkilenen miktar"><Choice options={NCR_KAPSAM} value={v.kapsam} onChange={i => setV({ ...v, kapsam: i })} /></Field>
          <Field label="Miktar"><input inputMode="decimal" value={v.miktar} onChange={e => setV({ ...v, miktar: e.target.value })} placeholder={link === 'ie' ? `${[...sel].length} ürün seçili` : ''} /></Field>
        </div>
      </section>
      <section className="card">
        <h2>3 · Uygunsuzluk tanımı</h2>
        <Field label="Uygunsuzluk tanımı (ne, nerede, ne zaman, nasıl tespit edildi)"><textarea rows={4} value={v.bulgu} onChange={e => setV({ ...v, bulgu: e.target.value })} /></Field>
        <Field label="Nesnel kanıt (ölçüm değeri, fotoğraf referansı, doküman no)"><input value={v.kanit} onChange={e => setV({ ...v, kanit: e.target.value })} /></Field>
        <Field label="Referans spesifikasyon / çizim / prosedür"><input value={v.gereksinim} onChange={e => setV({ ...v, gereksinim: e.target.value })} /></Field>
        <label className="check"><input type="checkbox" checked={v.sevk} onChange={e => setV({ ...v, sevk: e.target.checked })} /> Ürün müşteriye sevk edildi</label>
        {v.sevk && <p className="warn small">QP-QMS-005 §10: Kalite Müdürü müşteriyi 24 saat içinde yazılı bilgilendirir, etkilenen tüm lot / seri no’lar bildirilir; CAPA zorunludur.</p>}
      </section>
      <section className="card">
        <h2>4 · Karantina (hold)</h2>
        <label className="check"><input type="checkbox" checked={v.ayirma} onChange={e => setV({ ...v, ayirma: e.target.checked })} /> Hold uygulandı: ürün ayrıldı, "KARANTİNA — NCR" etiketi takıldı</label>
        {v.ayirma ? <div className="grid2">
          <Field label="Karantina alanı"><input value={v.ayirmayeri} onChange={e => setV({ ...v, ayirmayeri: e.target.value })} placeholder="ör. Karantina bölgesi K-1" /></Field>
          <Field label="Hold etiketi no"><input value={v.etiket} onChange={e => setV({ ...v, etiket: e.target.value })} /></Field>
        </div> : <p className="muted small">Hold uygulanmadıysa gerekçesi MRB öncesi detayda istenir.</p>}
        <div className="actions"><button className="primary" disabled={busy} onClick={save}>NCR aç</button></div>
      </section>
    </div>
  );
}

/* ------------------------------------------------------------------ detail */
const STEPS = ['Tespit', 'Karantina / acil önlem', 'MRB kararı', 'Müşteri onayı', 'Uygulama / yeniden muayene', 'Kapanış onayı', 'Kapandı'];
const stepOf = (d: number) => [1, 2, 3, 4, 5, 6, 6][d - C(0)] ?? 0; // index of the step currently waiting

function Detail({ id, onBack }: { id: string; onBack: () => void }) {
  const { byId } = useMasters();
  const go = useNav();
  const me = useMe();
  const { busy, run } = useAction();
  const [n, setN] = useState<Rec | null>(null);
  const [ie, setIe] = useState<Rec | null>(null);
  const [lot, setLot] = useState<Rec | null>(null);
  const [cy, setCy] = useState<Rec | null>(null);
  const [mk, setMk] = useState<Rec | null>(null);
  const [print, setPrint] = useState(false);
  const load = useCallback(async () => {
    const x = await get(SET.ncr, id); setN(x);
    setIe(ref(x, 'k3_isemri') ? await get(SET.isemri, ref(x, 'k3_isemri')!, ['k3_isemriid', 'k3_iseno', 'k3_durum', 'k3_parcano', 'k3_parcaadi', '_k3_holdncr_value', 'k3_kalitenot']) : null);
    setLot(ref(x, 'k3_hmlot') ? await get(SET.hmlot, ref(x, 'k3_hmlot')!, ['k3_hmlotno', 'k3_kalitedurumu', 'k3_ureticilotu', '_k3_malzeme_value']) : null);
    setCy(ref(x, 'k3_kurcevrimi') ? await get(SET.kurcevrimi, ref(x, 'k3_kurcevrimi')!, ['k3_kurcevrimiid', 'k3_cyno', 'k3_recete', '_k3_isemri_value']) : null);
    setMk(ref(x, 'k3_malkabul') ? await get(SET.malkabul, ref(x, 'k3_malkabul')!, ['k3_iqcno', 'k3_irsaliyeno']) : null);
  }, [id]);
  useEffect(() => { load(); }, [load]);
  const [a, setA] = useState({ sinif: undefined as number | undefined, kategori: undefined as number | undefined, ayirma: true, ayirmayeri: '', etiket: '', holdgerekce: '', acil: '', acilsor: '', aciltar: '',
    karar: undefined as number | undefined, aciklama: '', musteri: false, uyeler: '', capa: false, caparef: '', capagerekce: '', kok: undefined as number | undefined,
    mref: '', uygulama: '', ym: undefined as number | undefined, ymnot: '', kapanis: '', iptal: '' });
  useEffect(() => { if (n) setA(s => ({ ...s, sinif: n.k3_sinif ?? s.sinif, kategori: n.k3_kategori ?? s.kategori, ayirma: n.k3_ayirma || !n.k3_holdgerekce, ayirmayeri: n.k3_ayirmayeri ?? '', etiket: n.k3_holdetiket ?? '',
    holdgerekce: n.k3_holdgerekce ?? '', acil: n.k3_acilonlem ?? '', acilsor: n.k3_acilsorumlu ?? '', aciltar: n.k3_aciltermin ?? '', capa: s.capa || !!capaRequired(n), kok: n.k3_kokkategori ?? s.kok })); }, [n]);
  useEffect(() => { if (!print) return; const t = setTimeout(() => { window.print(); setPrint(false); }, 300); return () => clearTimeout(t); }, [print]);
  if (!n) return <Yukleniyor />;
  const d = n.k3_durum, cur = stepOf(d);
  const ted = byId.get(ref(n, 'k3_tedarikci') ?? ''), mus = byId.get(ref(n, 'k3_musteri') ?? '');
  const holdHere = ie && ie.k3_durum === C(3) && ref(ie, 'k3_holdncr') === n.k3_ncrid;
  const act = (f: () => Promise<unknown>, msg: string) => run(async () => { await f(); await load(); return msg; });
  const setKarar = (k: number) => setA({ ...a, karar: k, musteri: canAskCustomer(k) && needsCustomer({ k3_sinif: a.sinif, k3_karar: k }) });
  const must = capaRequired(n, a.sinif);
  const reinspect = needsReinspection(n.k3_karar);
  const late = d <= C(1) && n.k3_tespit && Date.now() - Date.parse(n.k3_tespit) > mrbHours(n) * 36e5;
  const kv = (k: string, v: React.ReactNode) => v ? <div><dt>{k}</dt><dd>{v}</dd></div> : null;
  return (
    <div className="page wide">
      <div className="page-head"><button className="back" onClick={onBack}>← NCR listesi</button><button className="secondary" onClick={() => setPrint(true)}>FR-QMS-002-F01 yazdır</button></div>
      <div className="card">
        <div className="row-main"><h1 style={{ margin: 0 }}>{n.k3_ncrno}</h1><Badge text={label(NCR_DURUM, d)} tone={ncrTone(d)} /></div>
        <div className="row-sub"><span>{label(NCR_KAYNAK, n.k3_kaynak)}</span>{n.k3_sinif != null && <span>{label(NCR_SINIF, n.k3_sinif)}</span>}{n.k3_kategori != null && <span>{label(NCR_KATEGORI, n.k3_kategori)}</span>}<span>Tespit {fmtDateTime(n.k3_tespit)} · {n.k3_tespiteden}</span></div>
        <ol className="stepper">{STEPS.map((s, i) => (
          <li key={s} className={d === C(6) ? 'off' : i < cur || d === C(5) ? 'done' : i === cur ? 'now' : i === 3 && n.k3_musterionay === C(0) && cur > 3 ? 'skip' : ''}>{s}</li>
        ))}</ol>
        {late && <p className="warn small">MRB kararı süresi aşıldı: {n.k3_sinif === C(0) ? 'Majör (P1) 24 saat' : '72 saat (P2)'} (QP-QMS-005 8.1).</p>}
      </div>

      <section className="card">
        <h2>1–3 · Kimlik, sınıflandırma ve tanım</h2>
        <dl className="kvgrid">
          {kv('İş emri', ie && <button className="link" onClick={() => go({ page: 'isemri', id: ie.k3_isemriid })}>{ie.k3_iseno}</button>)}
          {kv('Ürün ID', n.k3_urunler && <span className="chips">{String(n.k3_urunler).split(/[,\s]+/).filter(Boolean).map(c => <button key={c} onClick={() => go({ page: 'iz', q: c })}>{c}</button>)}</span>)}
          {kv('HM lotu', lot && <button className="link" onClick={() => go({ page: 'iz', q: lot.k3_hmlotno })}>{lot.k3_hmlotno} · {byId.get(ref(lot, 'k3_malzeme') ?? '')?.k3_ad}</button>)}
          {kv('Mal kabul', mk && `${mk.k3_iqcno} · irsaliye ${mk.k3_irsaliyeno ?? ''}`)}
          {kv('Kür çevrimi', cy && `${cy.k3_cyno} · ${cy.k3_recete ?? ''}`)}{kv('Çevrime giren iş emirleri', cy && <CevrimKapsami cy={cy} />)}
          {kv('Tedarikçi', ted?.k3_ad)}{kv('Müşteri', mus?.k3_ad)}
          {kv('Parça no / revizyon', n.k3_parcano)}{kv('Etkilenen miktar', [label(NCR_KAPSAM, n.k3_kapsam), n.k3_miktar != null && fmtNum(n.k3_miktar)].filter(Boolean).join(' · '))}
          {kv('Referans spesifikasyon', n.k3_gereksinim)}{kv('Nesnel kanıt', n.k3_kanit)}
          {kv('Müşteriye sevk edildi mi?', n.k3_sevkedildi ? 'Evet' : 'Hayır')}
        </dl>
        <p className="pre">{n.k3_bulgu}</p>
        {n.k3_sevkedildi && <p className="warn small">Sevk edilmiş ürün: müşteri 24 saat içinde yazılı bilgilendirilmeli; QP-SAL-003 şikâyet kaydı ve CAPA açılır.</p>}
      </section>

      <section className={`card ${cur === 1 ? 'accent' : ''}`}>
        <h2>4–5 · Karantina (hold) ve acil önlem</h2>
        {d === C(0) ? <>
          <Field label="NCR tipi"><Choice options={NCR_SINIF} value={a.sinif} onChange={i => setA({ ...a, sinif: i })} /></Field>
          <p className="muted small">Majör: kullanım amacını veya müşteri güvenliğini tehdit eder, sevkiyatı engeller. Minör: fonksiyonu etkilemeyen, prosedürel veya kozmetik (QP-QMS-005 §3).</p>
          <Field label="Uygunsuzluk kategorisi"><Choice options={NCR_KATEGORI} value={a.kategori} onChange={i => setA({ ...a, kategori: i })} /></Field>
          <label className="check"><input type="checkbox" checked={a.ayirma} onChange={e => setA({ ...a, ayirma: e.target.checked })} /> Hold uygulandı</label>
          {a.ayirma ? <div className="grid2">
            <Field label="Karantina alanı"><input value={a.ayirmayeri} onChange={e => setA({ ...a, ayirmayeri: e.target.value })} /></Field>
            <Field label="Hold etiketi no"><input value={a.etiket} onChange={e => setA({ ...a, etiket: e.target.value })} /></Field>
          </div> : <Field label="Hold uygulanmadı — gerekçe"><input value={a.holdgerekce} onChange={e => setA({ ...a, holdgerekce: e.target.value })} /></Field>}
          <Field label={`Alınan acil önlem (containment)${a.sinif === C(0) ? ' — Majör: zorunlu' : ''}`}><textarea rows={2} value={a.acil} onChange={e => setA({ ...a, acil: e.target.value })} /></Field>
          <div className="grid2">
            <Field label="Acil önlem sorumlusu"><input value={a.acilsor} onChange={e => setA({ ...a, acilsor: e.target.value })} /></Field>
            <Field label="Hedef / tamamlanma tarihi"><input type="date" value={a.aciltar} onChange={e => setA({ ...a, aciltar: e.target.value })} /></Field>
          </div>
          <div className="actions"><button className="primary" disabled={busy} onClick={() => act(() => startMrb(n, { sinif: a.sinif, kategori: a.kategori, ayirma: a.ayirma, ayirmayeri: a.ayirmayeri, holdetiket: a.etiket, holdgerekce: a.holdgerekce, acilonlem: a.acil, acilsorumlu: a.acilsor, aciltermin: a.aciltar }), "MRB'ye gönderildi")}>MRB değerlendirmesine gönder</button></div>
        </> : <dl className="kvgrid">
          {kv('Hold', n.k3_ayirma ? ['Evet', n.k3_ayirmayeri, n.k3_holdetiket && `etiket ${n.k3_holdetiket}`].filter(Boolean).join(' · ') : `Hayır — ${n.k3_holdgerekce ?? ''}`)}
          {kv('Lot durumu', lot && (lot.k3_kalitedurumu === C(2) ? 'Karantina' : lot.k3_kalitedurumu === C(1) ? 'Kabul' : '—'))}
          {kv('Acil önlem', n.k3_acilonlem)}{kv('Sorumlu / tarih', [n.k3_acilsorumlu, fmtDate(n.k3_aciltermin)].filter(Boolean).join(' · '))}
        </dl>}
      </section>

      <section className={`card ${cur === 2 ? 'accent' : ''}`}>
        <h2>6 · MRB kararı (disposition)</h2>
        {d === C(1) ? <>
          <Field label="Disposition"><Choice options={NCR_KARAR} only={NCR_KARAR_FORM} value={a.karar} onChange={setKarar} /></Field>
          {canAskCustomer(a.karar) && <label className="check"><input type="checkbox" checked={a.musteri} onChange={e => setA({ ...a, musteri: e.target.checked })} /> Müşteri onayı gerekli {a.karar === C(1) ? '(tamir: müşteri onayı kriter)' : ''}</label>}
          {needsReinspection(a.karar) && <p className="muted small">Rework / repair: iş talimatı onaylanmadan işleme başlanmaz; sonrasında yeniden tam muayene zorunludur (QP-QMS-005 §9).</p>}
          <Field label="NCR tipi"><Choice options={NCR_SINIF} value={a.sinif} onChange={i => setA({ ...a, sinif: i })} /></Field>
          <Field label="MRB karar gerekçesi / teknik değerlendirme"><textarea rows={3} value={a.aciklama} onChange={e => setA({ ...a, aciklama: e.target.value })} /></Field>
          <Field label={`MRB üyeleri${a.sinif === C(0) ? ' (Majör: zorunlu)' : ''}`} hint="Kalite Müdürü (başkan), Malzeme ve Proses Müh., Operasyonlar Sorumlusu, gerekirse müşteri temsilcisi"><input value={a.uyeler} onChange={e => setA({ ...a, uyeler: e.target.value })} /></Field>
          <Field label="CAPA açılması"><div className="chips"><button className={a.capa ? 'on' : ''} onClick={() => setA({ ...a, capa: true })}>Evet</button><button className={!a.capa ? 'on' : ''} disabled={!!must} onClick={() => setA({ ...a, capa: false })}>Hayır</button></div></Field>
          {must && <p className="muted small">CAPA zorunlu: {must}.</p>}
          {a.capa ? <Field label="Mevcut CAPA'ya bağla (isteğe bağlı)" hint="Boş bırakılırsa karar kaydedilince yeni CAPA (FR-QMS-002-F02) otomatik açılır: Majör veya sevk edilmiş → P1, diğer → P2."><input value={a.caparef} onChange={e => setA({ ...a, caparef: e.target.value })} placeholder="CAPA-2026-001" /></Field>
            : <Field label="CAPA açılmama gerekçesi"><input value={a.capagerekce} onChange={e => setA({ ...a, capagerekce: e.target.value })} /></Field>}
          <Field label="Kök neden kategorisi (ön değerlendirme, raporlama için — isteğe bağlı)"><Choice options={KOK_KATEGORI} value={a.kok} onChange={i => setA({ ...a, kok: i })} /></Field>
          {n.k3_tespiteden === me && <p className="warn small">Bu NCR'yi siz açtınız. Disposition onayı Kalite Müdürü'ndedir (QP-QMS-005 §4); verirseniz kayda not düşülür.</p>}
          <div className="actions"><button className="primary" disabled={busy || a.karar == null || a.sinif == null} onClick={() => run(async () => { const no = await decideNcr(n, { karar: a.karar!, aciklama: a.aciklama, sinif: a.sinif!, musteri: a.musteri, uyeler: a.uyeler, capa: a.capa, caparef: a.caparef, capagerekce: a.capagerekce, kok: a.kok }, me); await load(); return (canAskCustomer(a.karar) && a.musteri ? 'Karar kaydedildi; müşteri onayı bekleniyor' : 'Karar kaydedildi ve uygulandı') + (no ? ` · ${no} açıldı` : ''); })}>Kararı kaydet</button></div>
        </> : n.k3_karar != null ? <dl className="kvgrid">
          {kv('Disposition', label(NCR_KARAR, n.k3_karar))}{kv('Müşteri onayı gerekli', canAskCustomer(n.k3_karar) ? (n.k3_musterionay && n.k3_musterionay !== C(0) ? 'Evet' : 'Hayır') : '')}
          {kv('MRB başkanı / tarih', `${n.k3_kararveren} · ${fmtDateTime(n.k3_karartarihi)}`)}{kv('MRB üyeleri', n.k3_mrbuyeleri)}
          {kv('Gerekçe', n.k3_kararaciklama)}{kv('CAPA', n.k3_dof ? (ref(n, 'k3_capa') ? <button className="link" onClick={() => go({ page: 'capa', id: ref(n, 'k3_capa') })}>{n.k3_dofref} →</button> : n.k3_dofref) : n.k3_capagerekce ? `Hayır — ${n.k3_capagerekce}` : '')}{kv('SCAR', ref(n, 'k3_scar') && <button className="link" onClick={() => go({ page: 'scar', id: ref(n, 'k3_scar') })}>SCAR kaydı →</button>)}{kv('Kök neden kategorisi', label(KOK_KATEGORI, n.k3_kokkategori))}
        </dl> : <p className="muted small">Karantina ve acil önlem tamamlanınca karar verilir.</p>}
        {n.k3_karar != null && ref(n, 'k3_tedarikci') && !ref(n, 'k3_scar') && d !== C(6) && <div className="actions"><button className="secondary" onClick={() => go({ page: 'scar', q: `new?ncr=${n.k3_ncrid}` })}>Tedarikçiye SCAR aç (FR-QMS-002-F04)</button></div>}
      </section>

      {(n.k3_musterionay != null && n.k3_musterionay !== C(0)) && (
        <section className={`card ${cur === 3 ? 'accent' : ''}`}>
          <h2>Müşteri onayı</h2>
          {d === C(2) ? <>
            <Field label="Müşteri onay / ret yazısı referansı"><input value={a.mref} onChange={e => setA({ ...a, mref: e.target.value })} placeholder="ör. müşteri e-postası / SDR no" /></Field>
            <div className="actions">
              <button className="primary" disabled={busy} onClick={() => act(() => customerAnswer(n, true, a.mref, me), 'Müşteri onayı kaydedildi, karar uygulandı')}>Müşteri onayladı</button>
              <button className="secondary" disabled={busy} onClick={() => act(() => customerAnswer(n, false, a.mref, me), 'Müşteri reddetti; yeni MRB kararı gerekli')}>Müşteri reddetti</button>
            </div>
          </> : <p className="small">{label(MUSTERI_ONAY, n.k3_musterionay)} · {n.k3_musterionayref}</p>}
        </section>
      )}

      {holdHere && (
        <section className="card err">
          <h2>İş emri HOLD</h2>
          <p className="small">{ie!.k3_iseno} bu NCR nedeniyle beklemede. {decided(n) ? 'MRB kararı uygulandı; üretime devam izni verilebilir.' : 'MRB kararı (ve gerekiyorsa müşteri onayı) olmadan kaldırılamaz.'}</p>
          <button className="primary" disabled={busy || !decided(n)} onClick={() => act(() => releaseHold(ie!, `${n.k3_ncrno}: ${label(NCR_KARAR, n.k3_karar)}`, me), 'HOLD kaldırıldı; iş emri üretimde')}>HOLD'u kaldır</button>
        </section>
      )}

      <section className={`card ${cur === 4 ? 'accent' : ''}`}>
        <h2>7 · Karar uygulaması{reinspect ? ' ve yeniden muayene' : ''}</h2>
        {d === C(3) ? <>
          <Field label="Uygulama kaydı (hurda kaydı, iade irsaliyesi / tedarikçi bildirimi, rework iş talimatı, kullanım izni)"><textarea rows={2} value={a.uygulama} onChange={e => setA({ ...a, uygulama: e.target.value })} /></Field>
          {reinspect && <>
            <Field label="Yeniden muayene sonucu (QP-QUA-003 kapsamında tam muayene)"><Choice options={YM_SONUC} value={a.ym} onChange={i => setA({ ...a, ym: i })} /></Field>
            <Field label="Yeniden muayene sonucu / notu"><input value={a.ymnot} onChange={e => setA({ ...a, ymnot: e.target.value })} /></Field>
            {a.ym === C(1) && <p className="warn small">Red: NCR yeniden MRB'ye döner, ürün beklemede kalır.</p>}
            <p className="muted small">Rework / repair yapılan ürün yolculuk kartında ve CoC'ta belirtilir.</p>
          </>}
          <div className="actions"><button className="primary" disabled={busy} onClick={() => act(() => ncrImplement(n, { uygulama: a.uygulama, ym: a.ym, ymnot: a.ymnot }, me), a.ym === C(1) ? 'Yeniden muayene red; MRB’ye döndü' : 'Kaydedildi; kapanış onayı bekleniyor')}>Kaydet</button></div>
        </> : n.k3_uygulama ? <dl className="kvgrid">{kv('Uygulama', n.k3_uygulama)}{kv('Yeniden muayene', n.k3_ymsonuc != null && `${label(YM_SONUC, n.k3_ymsonuc)} · ${n.k3_ymyapan ?? ''} · ${fmtDateTime(n.k3_ymtarih)}`)}{kv('Not', n.k3_ymnot)}</dl>
          : n.k3_kokneden ? <dl className="kvgrid">{kv('Kök neden (eski kayıt)', n.k3_kokneden)}{kv('Düzeltici faaliyet', n.k3_duzeltici)}</dl> : <p className="muted small">Karar uygulanınca.</p>}
      </section>

      <section className={`card ${cur === 5 ? 'accent' : ''}`}>
        <h2>8 · NCR kapanış</h2>
        {d === C(4) ? <>
          <p className="small">Kapanış durumu: <b>{n.k3_dof ? `CAPA'ya devredildi (${n.k3_dofref}) — kök neden ve etkinlik doğrulaması CAPA formunda` : 'Kapalı — tüm aksiyonlar tamamlandı'}</b></p>
          <Field label="Kapanış notu"><input value={a.kapanis} onChange={e => setA({ ...a, kapanis: e.target.value })} /></Field>
          {n.k3_tespiteden === me && <p className="warn small">Kapanış onayı Kalite Müdürü'ndedir; NCR'yi açan olarak kapatırsanız kayda not düşülür.</p>}
          <div className="actions"><button className="primary" disabled={busy} onClick={() => act(() => closeNcr(n, a.kapanis, me), 'NCR kapandı')}>Kalite Müdürü onayı ile kapat</button></div>
        </> : d === C(5) ? <dl className="kvgrid">{kv('Kapanış durumu', n.k3_dof ? `CAPA'ya devredildi · ${n.k3_dofref}` : 'Kapalı')}{kv('Kalite Müdürü onayı', `${n.k3_kapatan} · ${fmtDateTime(n.k3_kapanis)}`)}{kv('Not', n.k3_dogrulama)}{kv('Süre', `${days(n.k3_tespit, n.k3_kapanis)} gün`)}</dl> : <p className="muted small">Karar uygulandıktan sonra.</p>}
      </section>

      {d < C(3) && (
        <details className="card"><summary>NCR'yi iptal et</summary>
          <Field label="İptal gerekçesi (ör. yanlış açılmış, mükerrer)"><input value={a.iptal} onChange={e => setA({ ...a, iptal: e.target.value })} /></Field>
          <button className="secondary" disabled={busy} onClick={() => act(() => cancelNcr(n, a.iptal, me), 'NCR iptal edildi')}>İptal et</button>
        </details>
      )}

      {print && <PrintArea><NcrForm n={n} ie={ie} lot={lot} ted={ted} mus={mus} /></PrintArea>}
    </div>
  );
}

function NcrForm({ n, ie, lot, ted, mus }: { n: Rec; ie: Rec | null; lot: Rec | null; ted?: Rec; mus?: Rec }) {
  const row = (k: string, v?: React.ReactNode) => <tr><th>{k}</th><td>{v ?? ''}</td></tr>;
  const h = (t: string) => <tr><th colSpan={2} style={{ background: '#eef1f5' }}>{t}</th></tr>;
  const sig = (t: string, who?: string, when?: string) => <td style={{ height: 56, verticalAlign: 'top' }}><b>{t}</b><div>Ad – Soyad: {who ?? ''}</div><div>İmza:</div><div>Tarih: {when ? fmtDate(when.slice(0, 10)) : ''}</div></td>;
  return (
    <div className="traveler">
      <div className="tr-head"><div><b>K3 Teknoloji</b><div>Uygunsuzluk raporu (NCR)</div></div><div style={{ textAlign: 'right' }}><b>{n.k3_ncrno}</b><div>FR-QMS-002-F01</div></div></div>
      <table className="tr-grid"><tbody>
        {h('1. NCR kimlik bilgileri')}
        {row('NCR no / tarih', `${n.k3_ncrno} · ${fmtDateTime(n.k3_tespit)}`)}
        {row('İş emri no / lot no', [ie?.k3_iseno, n.k3_urunler, lot?.k3_hmlotno].filter(Boolean).join(' · '))}
        {row('Parça no / revizyon', n.k3_parcano)}{row('Açan kişi', n.k3_tespiteden)}{row('Tedarikçi / müşteri', [ted?.k3_ad, mus?.k3_ad].filter(Boolean).join(' · '))}
        {h('2. Uygunsuzluk sınıflandırması')}
        {row('NCR tipi', label(NCR_SINIF, n.k3_sinif))}{row('Tespit aşaması', label(NCR_KAYNAK, n.k3_kaynak))}{row('Uygunsuzluk kategorisi', label(NCR_KATEGORI, n.k3_kategori))}
        {row('Etkilenen miktar', [label(NCR_KAPSAM, n.k3_kapsam), n.k3_miktar != null && `Miktar: ${fmtNum(n.k3_miktar)}`].filter(Boolean).join(' — '))}
        {h('3. Uygunsuzluk tanımı')}
        {row('Tanım', n.k3_bulgu)}{row('Nesnel kanıt', n.k3_kanit)}{row('Referans spesifikasyon', n.k3_gereksinim)}{row('Müşteriye sevk edildi mi?', n.k3_sevkedildi ? 'Evet' : 'Hayır')}
        {h('4. Karantina (hold)')}
        {row('Hold uygulandı mı?', n.k3_ayirma ? 'Evet' : `Hayır — ${n.k3_holdgerekce ?? ''}`)}{row('Karantina alanı / etiket no', [n.k3_ayirmayeri, n.k3_holdetiket].filter(Boolean).join(' · '))}
        {h('5. Acil önlem (containment)')}
        {row('Alınan acil önlem', n.k3_acilonlem)}{row('Sorumlu / hedef tarih', [n.k3_acilsorumlu, fmtDate(n.k3_aciltermin)].filter(Boolean).join(' · '))}
        {h('6. MRB kararı')}
        {row('Disposition', `${label(NCR_KARAR, n.k3_karar)}${canAskCustomer(n.k3_karar) ? ` — müşteri onayı gerekli mi? ${n.k3_musterionay && n.k3_musterionay !== C(0) ? `Evet (${label(MUSTERI_ONAY, n.k3_musterionay)} ${n.k3_musterionayref ?? ''})` : 'Hayır'}` : ''}`)}
        {row('Gerekçe / teknik değerlendirme', n.k3_kararaciklama)}{row('MRB karar tarihi / üyeleri', `${fmtDateTime(n.k3_karartarihi)} · ${n.k3_mrbuyeleri ?? n.k3_kararveren ?? ''}`)}
        {row('CAPA açılması', n.k3_dof ? `Evet → CAPA no: ${n.k3_dofref}` : n.k3_capagerekce ? `Hayır — ${n.k3_capagerekce}` : '')}
        {h('7. Yeniden muayene (rework / repair sonrası)')}
        {row('Uygulama kaydı', n.k3_uygulama)}{row('Yeniden muayene', n.k3_ymsonuc != null ? `${label(YM_SONUC, n.k3_ymsonuc)} · ${n.k3_ymyapan ?? ''} · ${fmtDateTime(n.k3_ymtarih)}` : 'Uygulanamaz')}{row('Not', n.k3_ymnot)}
        {h('8. NCR kapanış')}
        {row('Kapanış durumu', n.k3_durum === C(5) ? (n.k3_dof ? "CAPA'ya devredildi" : 'Kapalı — tüm aksiyonlar tamamlandı') : `Açık — ${label(NCR_DURUM, n.k3_durum)}`)}
        {row('Kapanış tarihi / Kalite Müdürü onayı', `${fmtDateTime(n.k3_kapanis)} · ${n.k3_kapatan ?? ''}`)}
      </tbody></table>
      <table className="tr-grid" style={{ marginTop: 8 }}><tbody><tr>
        {sig('NCR açan (Kalite Müh.)', n.k3_tespiteden, n.k3_tespit)}{sig('MRB Başkanı (Kalite Müd.)', n.k3_kararveren, n.k3_karartarihi)}{sig('Üretim Sorumlusu')}
      </tr></tbody></table>
      <p className="tr-foot">Durum: {label(NCR_DURUM, n.k3_durum)} · Yazdırma: {new Date().toLocaleString('tr-TR')}</p>
    </div>
  );
}
