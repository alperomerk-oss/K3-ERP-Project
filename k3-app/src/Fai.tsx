// FAI (AS9100 8.5.1.3 / AS9102): Form 1 part, Form 2 materials & special processes, Form 3 characteristics; G3 gate.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { C, get, FAI_DURUM, FAI_NEDEN, FAI_NEDEN_FORM, FAI_SONUC, FAI_TUR, fmtDate, fmtDateTime, fmtNum, CEVRIM_SONUC, label, list, ref, SET, today, update, type Rec } from './data';
import { AdminOnay, Badge, Choice, Field, Picker, useAction, useMasters, useMe, Yukleniyor } from './ui';
import { adminNotu, useAdmin, useUser } from './onay';
import { useNav } from './App';
import { PrintArea } from './Labels';
import { DataGrid, FollowUp, StatusSplit, SummaryCards, type Col, type FollowRow, type Tone } from './grid';
import { faiSirasi, partiOf } from './planlama';
import { addChar, createFai, customerFai, decideFai, FAI_DOGRULAMA, faiIssues, faiNeed, fullFaiOnly, loadFai, parseJson, refreshForm2, saveForm2, saveValue, signProduction, submitFai, type Char, type FaiTest, type Form2 } from './kalite';

export const faiTone = (v?: number): Tone => (v === C(3) ? 'green' : v === C(4) ? 'red' : v === C(5) ? 'grey' : v === C(0) ? 'blue' : 'amber');

export default function Fai({ initialId, q }: { initialId?: string; q?: string }) {
  const [view, setView] = useState<{ v: 'list' } | { v: 'new'; ie?: string } | { v: 'detail'; id: string }>(
    initialId ? { v: 'detail', id: initialId } : q?.startsWith('new') ? { v: 'new', ie: new URLSearchParams(q.split('?')[1] ?? '').get('ie') ?? undefined } : { v: 'list' });
  if (view.v === 'new') return <NewFai ieId={view.ie} onDone={id => setView(id ? { v: 'detail', id } : { v: 'list' })} />;
  if (view.v === 'detail') return <Detail id={view.id} onBack={() => setView({ v: 'list' })} />;
  return <FaiList onOpen={id => setView({ v: 'detail', id })} onNew={ie => setView({ v: 'new', ie })} />;
}

function FaiList({ onOpen, onNew }: { onOpen: (id: string) => void; onNew: (ie?: string) => void }) {
  const { byId } = useMasters();
  const [rows, setRows] = useState<Rec[] | null>(null);
  const [ies, setIes] = useState<Rec[]>([]);
  const [st, setSt] = useState<string | number | null>(null);
  const [err, setErr] = useState('');
  useEffect(() => {
    Promise.all([
      list(SET.fai, { orderBy: ['createdon desc'], top: 1000 }),
      list(SET.isemri, { filter: `k3_durum lt ${C(5)} and k3_faigerekli eq true`, select: ['k3_isemriid', 'k3_iseno', 'k3_parcano', 'k3_parcarev', 'k3_parcaadi', '_k3_fai_value', '_k3_musteri_value', 'k3_durum', 'k3_partino', '_k3_sipariskalemi_value', 'k3_plabit'] }),
    ]).then(([a, b]) => { setRows(a); setIes(b); }).catch(e => setErr(e.message));
  }, []);
  const all = rows ?? [];
  const faiOf = (i: Rec) => all.find(f => f.k3_faiid === ref(i, 'k3_fai'));
  // FAI ilk partide yapılır; aynı kalemin sonraki partileri burada beklemez
  const sirasiGelen = (i: Rec) => !ref(i, 'k3_sipariskalemi') || !faiSirasi(ies.filter(x => ref(x, 'k3_sipariskalemi') === ref(i, 'k3_sipariskalemi')).map(partiOf), i.k3_isemriid);
  const noFai = ies.filter(sirasiGelen).filter(i => !faiOf(i) || faiOf(i)!.k3_durum === C(4) || faiOf(i)!.k3_durum === C(5));
  const follow: FollowRow[] = [
    ...noFai.map(i => ({ key: i.k3_isemriid, tarih: i.k3_plabit, title: i.k3_iseno, sub: byId.get(ref(i, 'k3_musteri') ?? '')?.k3_ad, mid: `${i.k3_parcano ?? ''} ${i.k3_parcarev ?? ''}`, midSub: i.k3_parcaadi, badge: { text: 'G3: FAI başlatılmadı', tone: 'red' as Tone }, onClick: () => onNew(i.k3_isemriid) })),
    ...all.filter(f => [C(0), C(1), C(2)].includes(f.k3_durum)).map(f => ({ key: f.k3_faiid, tarih: ies.find(i => ref(i, 'k3_fai') === f.k3_faiid)?.k3_plabit, title: f.k3_faino, sub: label(FAI_TUR, f.k3_tur), mid: `${f.k3_parcano} ${f.k3_parcarev ?? ''}`, midSub: label(FAI_NEDEN, f.k3_neden), right: fmtDate(f.createdon?.slice(0, 10)), badge: { text: label(FAI_DURUM, f.k3_durum), tone: faiTone(f.k3_durum) }, onClick: () => onOpen(f.k3_faiid) })),
  ];
  const cols: Col<Rec>[] = [
    { key: 'no', title: 'FAI', value: r => r.k3_faino, filter: 'text', hideMobileLabel: true, render: r => <><b>{r.k3_faino}</b><div className="muted small">{fmtDate(r.createdon?.slice(0, 10))}</div></> },
    { key: 'p', title: 'Parça / rev.', value: r => `${r.k3_parcano} ${r.k3_parcarev ?? ''}`, filter: 'text', render: r => <>{r.k3_parcano} {r.k3_parcarev}<div className="muted small">{r.k3_parcaadi}</div></> },
    { key: 'mus', title: 'Müşteri', value: r => byId.get(ref(r, 'k3_musteri') ?? '')?.k3_ad ?? '', filter: 'select' },
    { key: 'tur', title: 'Tür / neden', value: r => `${label(FAI_TUR, r.k3_tur)} ${label(FAI_NEDEN, r.k3_neden)}`, filter: 'text', render: r => <>{label(FAI_TUR, r.k3_tur)}<div className="muted small">{label(FAI_NEDEN, r.k3_neden)}</div></> },
    { key: 'on', title: 'Onay', value: r => r.k3_onaylayan ?? '', render: r => r.k3_onaylayan ? <>{r.k3_onaylayan}<div className="muted small">{fmtDate(r.k3_onayzamani?.slice(0, 10))}</div></> : '—' },
    { key: 'd', title: 'Durum', value: r => label(FAI_DURUM, r.k3_durum), filter: 'select', render: r => <Badge text={label(FAI_DURUM, r.k3_durum)} tone={faiTone(r.k3_durum)} /> },
  ];
  return (
    <div className="page wide">
      <div className="page-head"><div><h1>İlk parça muayenesi (FAI)</h1><p className="muted small">FR-QMS-009 · QP-QUA-005 §7 (AS9102 Form 1–3) · G3 ilk üretim kabulü: onaylı FAI olmadan seri ürün serbest bırakılmaz</p></div><button className="primary" onClick={() => onNew()}>+ Yeni FAI</button></div>
      {err && <div className="card err">{err}</div>}
      {!rows && !err && <div className="loading">Yükleniyor…</div>}
      {rows && <>
        <SummaryCards items={[
          { label: 'FAI bekleyen iş emri', value: String(noFai.length), sub: 'G3 açık', tone: noFai.length ? 'red' : 'green' },
          { label: 'Hazırlanan / onayda', value: String(all.filter(f => [C(0), C(1), C(2)].includes(f.k3_durum)).length), tone: 'amber' },
          { label: 'Onaylı FAI', value: String(all.filter(f => f.k3_durum === C(3)).length), sub: `${new Set(all.filter(f => f.k3_durum === C(3)).map(f => f.k3_parcano)).size} parça no`, tone: 'blue' },
          { label: 'Reddedilen', value: String(all.filter(f => f.k3_durum === C(4)).length), tone: 'purple' },
        ]} />
        <div className="dash2">
          <FollowUp rows={follow} head={['Kayıt', 'Parça', 'Tarih']} empty="Bekleyen FAI yok." />
          <StatusSplit rows={FAI_DURUM.map((t, i) => ({ key: t, label: t, tone: faiTone(C(i)), count: all.filter(f => f.k3_durum === C(i)).length }))} active={st} onPick={setSt} />
        </div>
        <DataGrid rows={all} cols={cols} rowKey={r => r.k3_faiid} onRow={r => onOpen(r.k3_faiid)} file="fai" search="FAI no, parça, müşteri ara…" pre={r => !st || label(FAI_DURUM, r.k3_durum) === st} />
      </>}
    </div>
  );
}

function NewFai({ ieId, onDone }: { ieId?: string; onDone: (id?: string) => void }) {
  const { byId } = useMasters();
  const me = useMe();
  const { busy, run } = useAction();
  const [ies, setIes] = useState<Rec[]>([]);
  const [ie, setIe] = useState<Rec | null>(null);
  const [urun, setUrun] = useState<Rec[]>([]);
  const [need, setNeed] = useState<{ need: boolean; neden?: number; why: string } | null>(null);
  const [v, setV] = useState({ urun: '', cizim: '', tur: C(0), neden: C(0) });
  useEffect(() => { list(SET.isemri, { filter: `k3_durum lt ${C(5)}`, orderBy: ['createdon desc'] }).then(r => { setIes(r); if (ieId) setIe(r.find(i => i.k3_isemriid === ieId) ?? null); }); }, [ieId]);
  useEffect(() => {
    if (!ie) return;
    list(SET.urun, { filter: `_k3_isemri_value eq ${ie.k3_isemriid}`, orderBy: ['k3_urunkodu asc'], select: ['k3_urunid', 'k3_urunkodu', 'k3_durum'] }).then(us => { setUrun(us); setV(s => ({ ...s, urun: us[0]?.k3_urunid ?? '' })); });
    faiNeed(ie.k3_parcano, ie.k3_parcarev, ref(ie, 'k3_musteri')).then(x => { setNeed(x); if (x.neden != null) setV(s => ({ ...s, neden: x.neden!, tur: fullFaiOnly(x.neden) ? C(0) : s.tur })); });
  }, [ie]);
  return (
    <div className="page">
      <button className="back" onClick={() => onDone()}>← FAI listesi</button>
      <h1>Yeni FAI</h1>
      <section className="card">
        {!ie ? <Picker items={ies} placeholder="İş emri no veya parça ara (ilk üretilen parçanın iş emri)" text={i => i.k3_iseno} sub={i => `${i.k3_parcano ?? ''} ${i.k3_parcarev ?? ''} ${i.k3_parcaadi ?? ''} · ${byId.get(ref(i, 'k3_musteri') ?? '')?.k3_ad ?? ''}`} onPick={setIe} /> : <>
          <div className="kv"><span>İş emri</span><b>{ie.k3_iseno} · {ie.k3_parcano} rev. {ie.k3_parcarev} · {ie.k3_parcaadi}</b><button className="link" onClick={() => setIe(null)}>Değiştir</button></div>
          {need && <p className={need.need ? 'warn small' : 'muted small'}>{need.need ? 'FAI gerekli: ' : 'FAI gerekmiyor olabilir: '}{need.why}</p>}
          <Field label="Lot / seri no (FAI parçasının ürün ID’si)"><select value={v.urun} onChange={e => setV({ ...v, urun: e.target.value })}>{urun.map(u => <option key={u.k3_urunid} value={u.k3_urunid}>{u.k3_urunkodu}</option>)}</select></Field>
          <Field label="Çizim no"><input value={v.cizim} onChange={e => setV({ ...v, cizim: e.target.value })} placeholder={ie.k3_parcano} /></Field>
          <Field label="FAI türü (FR-QMS-009)"><Choice options={FAI_NEDEN} only={FAI_NEDEN_FORM} value={v.neden} onChange={i => setV({ ...v, neden: i, tur: fullFaiOnly(i) ? C(0) : v.tur })} /></Field>
          <Field label="FAI kapsamı (QP-QUA-005 7.1)"><Choice options={FAI_TUR} value={v.tur} onChange={i => setV({ ...v, tur: fullFaiOnly(v.neden) ? C(0) : i })} /></Field>
          <p className="muted small">{fullFaiOnly(v.neden) ? 'Yeni P/N ve 2 yıldan uzun arada tam FAI (Form 1 + 2 + 3) zorunlu.' : v.neden === C(3) ? 'Malzeme değişikliği: Form 2 ve etkilenen karakteristikler için Form 3.' : v.neden === C(2) ? 'Proses değişikliği (tedarikçi, ekipman, yöntem): etkisine göre Form 2 ve Form 3.' : v.neden === C(6) ? 'Müşteri şikâyeti: müşteri onaylı kapsam.' : 'Kısmi FAI’de kapsam gerekçesi notlara yazılır.'}</p>
          <p className="muted small">Form 2 (malzeme lotları, CoC, kür çevrimleri) iş emri kayıtlarından otomatik doldurulur.</p>
          <div className="actions"><button className="primary" disabled={busy} onClick={() => run(async () => {
            const id = await createFai({ ie, urunId: v.urun || undefined, parcano: ie.k3_parcano ?? '', parcarev: ie.k3_parcarev ?? '', parcaadi: ie.k3_parcaadi ?? '', cizimno: v.cizim || ie.k3_parcano || '', tur: v.tur, neden: v.neden }, me);
            onDone(id); return 'FAI oluşturuldu';
          })}>FAI oluştur</button></div>
        </>}
      </section>
    </div>
  );
}

const blank = { balon: '', ad: '', bolge: '', nominal: '', alt: '', ust: '', birim: 'mm', cihaz: '', kritik: false, nitel: false };
const num = (s: string) => (s.trim() === '' ? undefined : Number(s.replace(',', '.')));
const DOG: Record<string, string> = { U: 'Uygun', D: 'Değil', UD: 'Uygulanamaz' };
const blankTest: FaiTest = { ad: '', sartname: '', sonuc: '', kriter: '' };

function Detail({ id, onBack }: { id: string; onBack: () => void }) {
  const { byId } = useMasters();
  const go = useNav();
  const me = useMe();
  const u = useUser(), admin = useAdmin(u);
  const { busy, run } = useAction();
  const [d, setD] = useState<Awaited<ReturnType<typeof loadFai>> | null>(null);
  const [ist, setIst] = useState<Rec[]>([]);
  const [urun, setUrun] = useState<Rec | null>(null);
  const [ie, setIe] = useState<Rec | null>(null);
  const [c, setC] = useState(blank);
  const [t, setT] = useState(blankTest);
  const [dec, setDec] = useState({ musteri: false, not: '', mref: '' });
  const [print, setPrint] = useState(false);
  const load = useCallback(async () => {
    const x = await loadFai(id); setD(x);
    setUrun(ref(x.f, 'k3_urun') ? await get(SET.urun, ref(x.f, 'k3_urun')!, ['k3_urunkodu']) : null);
    setIe(ref(x.f, 'k3_isemri') ? await get(SET.isemri, ref(x.f, 'k3_isemri')!, ['k3_isemriid', 'k3_iseno']) : null);
  }, [id]);
  useEffect(() => { load(); list(SET.istasyon, { filter: `k3_tur eq ${C(8)} or k3_tur eq ${C(9)}`, select: ['k3_istasyonid', 'k3_kod', 'k3_ad', 'k3_kalibrasyonbitis'] }).then(setIst); }, [load]);
  const im = useMemo(() => new Map(ist.map(i => [i.k3_istasyonid, i])), [ist]);
  useEffect(() => { if (!print) return; const tm = setTimeout(() => { window.print(); setPrint(false); }, 300); return () => clearTimeout(tm); }, [print]);
  if (!d) return <Yukleniyor />;
  const { f, defs } = d;
  const edit = f.k3_durum === C(0);
  const f2 = parseJson<Form2>(f.k3_form2, { malzeme: [], proses: [] });
  const tests = f2.testler ?? [];
  const mus = byId.get(ref(f, 'k3_musteri') ?? '');
  const act = (fn: () => Promise<unknown>, msg: string) => run(async () => { await fn(); await load(); return msg; });
  const add = () => act(() => addChar({ fai: f.k3_faiid }, { balon: num(c.balon) ?? defs.length + 1, ad: c.ad, bolge: c.bolge, nominal: num(c.nominal), alt: num(c.alt), ust: num(c.ust), birim: c.birim, cihaz: c.cihaz || undefined, kritik: c.kritik, nitel: c.nitel } as Char, im).then(() => setC({ ...blank, balon: String((num(c.balon) ?? defs.length + 1) + 1) })), 'Karakteristik eklendi');
  const iss = faiIssues(f, defs);
  const decidedOk = [C(2), C(3)].includes(f.k3_durum);
  return (
    <div className="page wide">
      <div className="page-head"><button className="back" onClick={onBack}>← FAI listesi</button><button className="secondary" onClick={() => setPrint(true)}>FR-QMS-009 / AS9102 yazdır</button></div>
      <div className="card">
        <div className="row-main"><h1 style={{ margin: 0 }}>{f.k3_faino}</h1><Badge text={label(FAI_DURUM, f.k3_durum)} tone={faiTone(f.k3_durum)} />{decidedOk && f.k3_sonuc === C(2) && <Badge text="Koşullu onay — takip gerekli" tone="amber" />}</div>
        <div className="row-sub"><span>{label(FAI_NEDEN, f.k3_neden)} · {label(FAI_TUR, f.k3_tur)}</span><span>Muayene yapan {f.k3_hazirlayan}</span>{f.k3_onaylayan && <span>Kalite kararı {f.k3_onaylayan} · {fmtDateTime(f.k3_onayzamani)}</span>}</div>
      </div>

      <section className="card">
        <h2>A · Genel bilgiler <span className="muted small">AS9102 Form 1</span></h2>
        <dl className="kvgrid">
          <div><dt>Müşteri</dt><dd>{mus?.k3_ad ?? '—'}</dd></div><div><dt>Parça no / rev.</dt><dd>{f.k3_parcano} {f.k3_parcarev}</dd></div><div><dt>Parça adı</dt><dd>{f.k3_parcaadi}</dd></div>
          <div><dt>FAI türü</dt><dd>{label(FAI_NEDEN, f.k3_neden)}</dd></div><div><dt>Kapsam</dt><dd>{label(FAI_TUR, f.k3_tur)}</dd></div>
          <div><dt>Lot / seri no</dt><dd>{urun ? <button className="link" onClick={() => go({ page: 'iz', q: urun.k3_urunkodu })}>{urun.k3_urunkodu}</button> : '—'}</dd></div>
          <div><dt>Çizim no</dt><dd>{f.k3_cizimno}</dd></div><div><dt>İş emri</dt><dd>{ie ? <button className="link" onClick={() => go({ page: 'isemri', id: ie.k3_isemriid })}>{ie.k3_iseno}</button> : '—'}</dd></div>
          <div><dt>Muayene yapan</dt><dd>{f.k3_hazirlayan}</dd></div>
        </dl>
      </section>

      <section className="card">
        <h2>B · Boyutsal ölçümler <span className="muted small">AS9102 Form 3 · {defs.length} karakteristik{iss.bad.length ? `, ${defs.filter(x => x.k3_sonuc === C(1)).length} uygun değil` : ''}</span></h2>
        {defs.length > 0 && <div className="table-wrap"><table className="fit">
          <thead><tr><th>#</th><th>Boyut / özellik</th><th>Çizim toleransı</th><th>Ölçüm değeri</th><th>Uygun mu?</th><th>Ölçüm aleti</th><th>Not</th></tr></thead>
          <tbody>{defs.map(x => { const nitel = x.k3_birim === 'OK/NOK'; const g = im.get(ref(x, 'k3_cihaz') ?? ''); return (
            <tr key={x.k3_olcumid}>
              <td><b>{x.k3_balon}</b></td>
              <td data-l="Özellik: ">{x.k3_ad}{x.k3_kritik && <> <Badge text="KUK" tone="red" /></>}{x.k3_bolge && <div className="muted small">{x.k3_bolge}</div>}</td>
              <td data-l="Tolerans: ">{nitel ? 'OK / NOK' : `${fmtNum(x.k3_nominal, 4)} (${x.k3_alt != null ? fmtNum(x.k3_alt, 4) : '—'} … ${x.k3_ust != null ? fmtNum(x.k3_ust, 4) : '—'}) ${x.k3_birim ?? ''}`}</td>
              <td data-l="Ölçüm: ">{!edit ? (nitel ? x.k3_niteliksel : fmtNum(x.k3_olcum, 4)) || '—' : nitel
                ? <div className="chips"><button className={x.k3_niteliksel === 'OK' ? 'on' : ''} disabled={busy} onClick={() => act(() => saveValue(x, undefined, [], 'OK', im), '')}>OK</button><button className={x.k3_niteliksel === 'NOK' ? 'on' : ''} disabled={busy} onClick={() => act(() => saveValue(x, undefined, [], 'NOK', im), '')}>NOK</button></div>
                : <input className="num" data-nokta inputMode="decimal" defaultValue={x.k3_olcum ?? ''} disabled={busy} onBlur={e => { if (e.target.value !== String(x.k3_olcum ?? '')) act(() => saveValue(x, undefined, [], e.target.value, im), ''); }} onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }} />}</td>
              <td data-l="Uygun mu: ">{x.k3_sonuc != null ? <Badge text={x.k3_sonuc === C(0) ? 'Evet' : 'Hayır'} tone={x.k3_sonuc === C(0) ? 'green' : 'red'} /> : '—'}</td>
              <td data-l="Alet: ">{g ? <>{g.k3_kod}{g.k3_kalibrasyonbitis && g.k3_kalibrasyonbitis < today() && <div className="warn small">kalibrasyon geçmiş</div>}</> : '—'}</td>
              <td data-l="Not: ">{edit ? <input defaultValue={x.k3_aciklama ?? ''} onBlur={e => e.target.value !== (x.k3_aciklama ?? '') && act(() => update(SET.olcum, x.k3_olcumid, { k3_aciklama: e.target.value.trim() || null }), '')} /> : <span className="small">{x.k3_aciklama}</span>}</td>
            </tr>); })}</tbody>
        </table></div>}
        {edit && <details>
          <summary>Karakteristik ekle (balon çizimindeki numarayla)</summary>
          <div className="grid3">
            <Field label="Balon no"><input inputMode="numeric" value={c.balon} onChange={e => setC({ ...c, balon: e.target.value })} placeholder={String(defs.length + 1)} /></Field>
            <Field label="Boyut / özellik adı"><input value={c.ad} onChange={e => setC({ ...c, ad: e.target.value })} placeholder="ör. Delik çapı Ø6,35" /></Field>
            <Field label="Bölge / çizim zonu"><input value={c.bolge} onChange={e => setC({ ...c, bolge: e.target.value })} placeholder="ör. B3" /></Field>
          </div>
          <label className="check"><input type="checkbox" checked={c.nitel} onChange={e => setC({ ...c, nitel: e.target.checked })} /> Niteliksel (not, işaretleme, görsel)</label>
          {!c.nitel && <div className="grid3">
            <Field label="Nominal"><input data-nokta inputMode="decimal" value={c.nominal} onChange={e => setC({ ...c, nominal: e.target.value })} /></Field>
            <Field label="Alt / üst sınır"><div className="grid2"><input data-nokta inputMode="decimal" placeholder="alt" value={c.alt} onChange={e => setC({ ...c, alt: e.target.value })} /><input data-nokta inputMode="decimal" placeholder="üst" value={c.ust} onChange={e => setC({ ...c, ust: e.target.value })} /></div></Field>
            <Field label="Birim"><input value={c.birim} onChange={e => setC({ ...c, birim: e.target.value })} /></Field>
          </div>}
          <div className="grid2">
            <Field label="Ölçüm aleti"><select value={c.cihaz} onChange={e => setC({ ...c, cihaz: e.target.value })}><option value="">—</option>{ist.map(i => <option key={i.k3_istasyonid} value={i.k3_istasyonid}>{i.k3_kod} · {i.k3_ad}</option>)}</select></Field>
            <label className="check"><input type="checkbox" checked={c.kritik} onChange={e => setC({ ...c, kritik: e.target.checked })} /> Kritik ürün karakteristiği (KUK)</label>
          </div>
          <div className="actions"><button className="secondary" disabled={busy} onClick={add}>Ekle</button></div>
        </details>}
      </section>

      <section className="card">
        <div className="row-main"><h2>C · Malzeme ve proses doğrulama <span className="muted small">AS9102 Form 2</span></h2>{edit && ie && <button className="secondary" disabled={busy} onClick={() => act(() => refreshForm2(f), 'İş emri kayıtları yenilendi')}>İş emrinden yenile</button>}</div>
        <div className="table-wrap"><table className="fit">
          <thead><tr><th>Kontrol kalemi</th><th>Gereksinim</th><th>Doğrulama belgesi</th><th>Sonuç</th></tr></thead>
          <tbody>{FAI_DOGRULAMA.map(x => { const v = f2.dogrulama?.[x.key]; return (
            <tr key={x.key}><td>{x.ad}</td><td data-l="Gereksinim: " className="small">{x.gereksinim}</td><td data-l="Belge: " className="small">{x.belge}</td>
              <td data-l="Sonuç: ">{edit ? <div className="chips">{(['U', 'D', 'UD'] as const).map(k => <button key={k} className={v === k ? 'on' : ''} disabled={busy} onClick={() => act(() => saveForm2(f, { dogrulama: { ...(f2.dogrulama ?? {}), [x.key]: k } }), '')}>{DOG[k]}</button>)}</div>
                : v ? <Badge text={DOG[v]} tone={v === 'U' ? 'green' : v === 'D' ? 'red' : 'grey'} /> : '—'}</td></tr>); })}</tbody>
        </table></div>
        {!f2.malzeme.length && !f2.proses.length && <p className="muted small">İş emrinde henüz malzeme tüketimi veya kür çevrimi yok.</p>}
        {f2.malzeme.length > 0 && <div className="table-wrap"><table className="fit"><thead><tr><th>Malzeme</th><th>Üretici / şartname</th><th>HM lotu / üretici lotu</th><th>CoC</th><th>SKT</th></tr></thead>
          <tbody>{f2.malzeme.map((m, i) => <tr key={i}><td>{m.malzeme}</td><td data-l="Şartname: ">{m.spes}</td><td data-l="Lot: ">{m.hmlot}<div className="muted small">{m.ureticilotu}</div></td><td data-l="CoC: ">{m.coc ?? '—'}</td><td data-l="SKT: ">{fmtDate(m.skt)}</td></tr>)}</tbody></table></div>}
        {f2.proses.length > 0 && <div className="table-wrap"><table className="fit"><thead><tr><th>Kür çevrimi</th><th>Reçete / şartname</th><th>Ekipman</th><th>Parametre</th><th>Sonuç</th></tr></thead>
          <tbody>{f2.proses.map((p, i) => <tr key={i}><td>{p.cy}</td><td data-l="Reçete: ">{p.recete}</td><td data-l="Ekipman: ">{p.ekipman}</td><td data-l="Parametre: ">{p.parametre}</td><td data-l="Sonuç: ">{label(CEVRIM_SONUC, p.sonuc)}</td></tr>)}</tbody></table></div>}
      </section>

      <section className="card">
        <h2>D · Fonksiyonel test <span className="muted small">varsa</span></h2>
        {!tests.length && <p className="muted small">Fonksiyonel test tanımlı değil.</p>}
        {tests.length > 0 && <div className="table-wrap"><table className="fit">
          <thead><tr><th>Test adı</th><th>Test şartnamesi</th><th>Test sonucu</th><th>Kabul kriteri</th><th>Uygun mu?</th>{edit && <th />}</tr></thead>
          <tbody>{tests.map((x, i) => (
            <tr key={i}><td>{x.ad}</td><td data-l="Şartname: ">{x.sartname}</td><td data-l="Sonuç: ">{x.sonuc}</td><td data-l="Kriter: ">{x.kriter}</td>
              <td data-l="Uygun mu: ">{edit ? <div className="chips"><button className={x.ok === true ? 'on' : ''} onClick={() => act(() => saveForm2(f, { testler: tests.map((y, j) => j === i ? { ...y, ok: true } : y) }), '')}>Evet</button><button className={x.ok === false ? 'on' : ''} onClick={() => act(() => saveForm2(f, { testler: tests.map((y, j) => j === i ? { ...y, ok: false } : y) }), '')}>Hayır</button></div>
                : x.ok == null ? '—' : <Badge text={x.ok ? 'Evet' : 'Hayır'} tone={x.ok ? 'green' : 'red'} />}</td>
              {edit && <td><button className="link" onClick={() => act(() => saveForm2(f, { testler: tests.filter((_, j) => j !== i) }), 'Test silindi')}>Sil</button></td>}</tr>))}</tbody>
        </table></div>}
        {edit && <details><summary>Test ekle</summary>
          <div className="grid2">
            <Field label="Test adı"><input value={t.ad} onChange={e => setT({ ...t, ad: e.target.value })} /></Field>
            <Field label="Test şartnamesi"><input value={t.sartname} onChange={e => setT({ ...t, sartname: e.target.value })} /></Field>
            <Field label="Test sonucu"><input value={t.sonuc} onChange={e => setT({ ...t, sonuc: e.target.value })} /></Field>
            <Field label="Kabul kriteri"><input value={t.kriter} onChange={e => setT({ ...t, kriter: e.target.value })} /></Field>
          </div>
          <div className="actions"><button className="secondary" disabled={busy || !t.ad.trim()} onClick={() => act(() => saveForm2(f, { testler: [...tests, { ...t, ad: t.ad.trim() }] }).then(() => setT(blankTest)), 'Test eklendi')}>Ekle</button></div>
        </details>}
      </section>

      {edit && <section className="card accent">
        <h2>Kalite kararına gönder</h2>
        <p className="small">B, C ve (varsa) D bölümleri tamamlanmalı. Gönderdikten sonra değerler değiştirilemez.</p>
        {iss.missing.length > 0 && <p className="warn small">Eksik: {iss.missing.join(', ')}</p>}
        <button className="primary" disabled={busy} onClick={() => act(() => submitFai(f, defs), 'FAI kalite kararına gönderildi')}>Gönder</button>
      </section>}

      <section className={`card ${f.k3_durum === C(1) ? 'accent' : ''}`}>
        <h2>E · FAI sonuç kararı ve F · İmzalar</h2>
        <dl className="kvgrid">
          <div><dt>Muayene yapan (Kalite Müh.)</dt><dd>{f.k3_hazirlayan}</dd></div>
          <div><dt>Üretim Müdürü</dt><dd>{f.k3_uretimonay ? `${f.k3_uretimonay} · ${fmtDateTime(f.k3_uretimonayzamani)}` : '—'}</dd></div>
          <div><dt>Kalite kararı</dt><dd>{f.k3_onaylayan ? `${label(FAI_SONUC, f.k3_sonuc)} · ${f.k3_onaylayan}` : '—'}</dd></div>
          <div><dt>Müşteri onayı (gerekirse)</dt><dd>{f.k3_musterionayref ?? (f.k3_durum === C(2) ? 'Bekleniyor' : '—')}</dd></div>
        </dl>
        {[C(0), C(1)].includes(f.k3_durum) && !f.k3_uretimonay && <button className="secondary" disabled={busy} onClick={() => act(() => signProduction(f, me), 'Üretim müdürü imzası kaydedildi')}>Üretim müdürü olarak imzala</button>}
        {f.k3_durum === C(1) && <>
          {f.k3_hazirlayan === me && <p className="warn small">Bu FAI'yi siz hazırladınız; onayı Kalite Müdürü vermeli (QP-QUA-005 §4).</p>}
          {iss.bad.length > 0 && <p className="warn small">Uygun olmayan: {iss.bad.join('; ')}. Reddedince üretim durdurulur (iş emri HOLD), NCR + CAPA açılır.</p>}
          <label className="check"><input type="checkbox" checked={dec.musteri} onChange={e => setDec({ ...dec, musteri: e.target.checked })} /> Müşteri onayı gerekiyor</label>
          <Field label="Açıklama / sapma notları (koşullu onay ve redde zorunlu)"><input value={dec.not} onChange={e => setDec({ ...dec, not: e.target.value })} /></Field>
          <div className="actions">
            <button className="primary" disabled={busy || iss.bad.length > 0} onClick={() => act(() => decideFai(f, defs, { karar: 'onay', musteri: dec.musteri, not: dec.not }, me), dec.musteri ? 'Kalite onayı verildi; müşteri onayı bekleniyor' : 'FAI onaylandı: seri üretime geçilebilir (G3).')}>FAI onaylandı</button>
            <button className="secondary" disabled={busy || iss.bad.length > 0} onClick={() => act(() => decideFai(f, defs, { karar: 'kosullu', musteri: dec.musteri, not: dec.not }, me), 'Koşullu onay verildi; takip gerekli')}>Koşullu onay</button>
            <button className="secondary" disabled={busy} onClick={() => act(() => decideFai(f, defs, { karar: 'red', musteri: false, not: dec.not }, me), 'FAI reddedildi; NCR açıldı')}>FAI reddedildi</button>
          </div>
          {!iss.bad.length && <AdminOnay admin={admin} busy={busy} ne="Kalite onayı verilir; hazırlayan ve üretim müdürü imzası şartı geçilir. Müşteri onayı işaretliyse yine beklenir." onGec={g => act(async () => decideFai(f, defs, { karar: 'onay', musteri: dec.musteri, not: dec.not }, `${me} (admin)`, await adminNotu(u, g, 'FAI kalite onayı')), dec.musteri ? 'Kalite onayı verildi; müşteri onayı bekleniyor' : 'FAI onaylandı: seri üretime geçilebilir (G3).')} />}
        </>}
        {f.k3_durum === C(2) && <>
          <Field label="Müşteri onay referansı"><input value={dec.mref} onChange={e => setDec({ ...dec, mref: e.target.value })} /></Field>
          <button className="primary" disabled={busy} onClick={() => act(() => customerFai(f, dec.mref), 'Müşteri onayı kaydedildi. G3 açıldı.')}>Müşteri onayladı</button>
        </>}
      </section>
      {f.k3_notlar && <p className="muted small pre">{f.k3_notlar}</p>}

      {print && <PrintArea><FaiPrint f={f} defs={defs} f2={f2} urun={urun} mus={mus} im={im} /></PrintArea>}
    </div>
  );
}

function FaiPrint({ f, defs, f2, urun, mus, im }: { f: Rec; defs: Rec[]; f2: Form2; urun: Rec | null; mus?: Rec; im: Map<string, Rec> }) {
  const box = (on: boolean, t: string) => <span style={{ marginRight: 12 }}>{on ? '☒' : '☐'} {t}</span>;
  const sig = (t: string, who?: string, when?: string) => <td style={{ height: 56, verticalAlign: 'top' }}><b>{t}</b><div>İsim: {who ?? ''}</div><div>İmza:</div><div>Tarih: {when ? fmtDate(when.slice(0, 10)) : ''}</div></td>;
  const done = [C(2), C(3), C(4)].includes(f.k3_durum);
  return (
    <div className="traveler">
      <div className="tr-head"><div><b>K3 Teknoloji</b><div>FAI — ilk parça muayene formu</div></div><div style={{ textAlign: 'right' }}><b>{f.k3_faino}</b><div>FR-QMS-009</div></div></div>
      <h3>A. Genel bilgiler</h3>
      <table className="tr-grid"><tbody>
        <tr><th>Müşteri</th><td>{mus?.k3_ad}</td><th>Parça no / rev.</th><td>{f.k3_parcano} {f.k3_parcarev}</td><th>Parça adı</th><td>{f.k3_parcaadi}</td></tr>
        <tr><th>FAI türü</th><td>{label(FAI_NEDEN, f.k3_neden)} ({label(FAI_TUR, f.k3_tur)})</td><th>Lot / seri no</th><td>{urun?.k3_urunkodu}</td><th>Muayene yapan</th><td>{f.k3_hazirlayan}</td></tr>
      </tbody></table>
      <h3>B. Boyutsal ölçümler</h3>
      <table className="tr-grid"><thead><tr><th>#</th><th>Boyut / özellik adı</th><th>Çizim toleransı</th><th>Ölçüm değeri</th><th>Uygun mu?</th><th>Ölçüm aleti</th><th>Not</th></tr></thead><tbody>
        {defs.map(x => <tr key={x.k3_olcumid}><td>{x.k3_balon}</td><td>{x.k3_ad}</td><td>{x.k3_birim === 'OK/NOK' ? 'OK/NOK' : `${fmtNum(x.k3_nominal, 4)} (${fmtNum(x.k3_alt, 4)} – ${fmtNum(x.k3_ust, 4)}) ${x.k3_birim ?? ''}`}</td><td>{x.k3_niteliksel ?? fmtNum(x.k3_olcum, 4)}</td><td>{x.k3_sonuc == null ? '' : x.k3_sonuc === C(0) ? 'Evet' : 'Hayır'}</td><td>{im.get(ref(x, 'k3_cihaz') ?? '')?.k3_kod ?? ''}</td><td>{x.k3_aciklama ?? ''}</td></tr>)}
      </tbody></table>
      <h3>C. Malzeme ve proses doğrulama</h3>
      <table className="tr-grid"><thead><tr><th>Kontrol kalemi</th><th>Gereksinim</th><th>Doğrulama belgesi</th><th>Sonuç</th></tr></thead><tbody>
        {FAI_DOGRULAMA.map(x => <tr key={x.key}><td>{x.ad}</td><td>{x.gereksinim}</td><td>{x.belge}</td><td>{f2.dogrulama?.[x.key] ? DOG[f2.dogrulama[x.key]] : ''}</td></tr>)}
        {f2.malzeme.map((m, i) => <tr key={'m' + i}><td>Malzeme: {m.malzeme}</td><td>{m.spes}</td><td>CoC {m.coc ?? '—'} · lot {m.hmlot} / {m.ureticilotu}</td><td /></tr>)}
        {f2.proses.map((p, i) => <tr key={'p' + i}><td>Kür: {p.cy}</td><td>{p.recete} · {p.parametre}</td><td>{p.ekipman}</td><td>{label(CEVRIM_SONUC, p.sonuc)}</td></tr>)}
      </tbody></table>
      <h3>D. Fonksiyonel test (varsa)</h3>
      <table className="tr-grid"><thead><tr><th>Test adı</th><th>Test şartnamesi</th><th>Test sonucu</th><th>Kabul kriteri</th><th>Uygun mu?</th></tr></thead><tbody>
        {(f2.testler ?? []).length ? (f2.testler ?? []).map((x, i) => <tr key={i}><td>{x.ad}</td><td>{x.sartname}</td><td>{x.sonuc}</td><td>{x.kriter}</td><td>{x.ok == null ? '' : x.ok ? 'Evet' : 'Hayır'}</td></tr>) : <tr><td colSpan={5}>Uygulanamaz</td></tr>}
      </tbody></table>
      <h3>E. FAI sonuç kararı</h3>
      <p>{box(done && f.k3_sonuc === C(0), 'FAI ONAYLANDI — Seri üretime geçilebilir')}{box(done && f.k3_sonuc === C(2), 'KOŞULLU ONAY — Takip gerekli')}{box(f.k3_durum === C(4), 'FAI REDDEDİLDİ — Yeniden yapılacak')}</p>
      <p>Açıklama / sapma notları: {f.k3_notlar ?? ''}</p>
      <h3>F. İmzalar</h3>
      <table className="tr-grid"><tbody><tr>{sig('Muayene yapan (Kalite Müh.)', f.k3_hazirlayan, f.createdon)}{sig('Üretim Müdürü', f.k3_uretimonay, f.k3_uretimonayzamani)}{sig('Müşteri onayı (gerekirse)', f.k3_musterionayref)}</tr></tbody></table>
      <p className="tr-foot">Kalite kararı: {f.k3_onaylayan ?? ''} {fmtDateTime(f.k3_onayzamani)} · Yazdırma: {new Date().toLocaleString('tr-TR')}</p>
    </div>
  );
}
