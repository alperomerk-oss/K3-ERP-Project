// Malzeme kartları (ana veri): liste, kart, stok ve minimum stok takibi. Kurallar malzemekural.ts.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { BIRIM, BOM_DURUM, C, DEPO, fmtDate, fmtDateTime, fmtNum, get, label, list, SET, today, type Rec } from './data';
import { Badge, Choice, Field, useAction, useMasters, useMe, YesNo, Yukleniyor } from './ui';
import { useNav } from './App';
import { DataGrid, FollowUp, StatusSplit, SummaryCards, type Col, type FollowRow } from './grid';
import { ihtiyacHesapla, uygunLot, type Lot } from './ihtiyac';
import { emptyMalzeme, HAREKET_MALZEME, loadStok, malzemeKullanimi, minimumDurumu, saveMalzeme, setPasif, toMalzemeForm, type MalzemeForm, type Stok } from './malzemekural';

type View = { v: 'list' } | { v: 'edit'; id?: string } | { v: 'kart'; id: string };
const KDURUM: Record<Lot['durum'], string> = { kabul: 'Kabul', bekle: 'Beklemede', diger: 'Kullanılamaz' };

export default function Malzemeler({ initialId }: { initialId?: string }) {
  const [view, setView] = useState<View>(initialId ? { v: 'kart', id: initialId } : { v: 'list' });
  if (view.v === 'edit') return <Edit id={view.id} onDone={id => setView(id ? { v: 'kart', id } : { v: 'list' })} />;
  if (view.v === 'kart') return <Kart id={view.id} go={setView} />;
  return <Liste go={setView} />;
}

/** Malzemenin kullanılabilir ve gelecek miktarı. */
const ozet = (id: string, s: Stok) => ihtiyacHesapla([{ malzeme: id, alternatif: [], miktar: 0, kritik: false }], s.lotlar.filter(l => l.malzeme === id), s.gelecek, today())[0];

function Liste({ go }: { go: (v: View) => void }) {
  const { malzeme, byId } = useMasters();
  const nav = useNav();
  const [stok, setStok] = useState<Stok | null>(null);
  const [st, setSt] = useState<number | string | null>(null);
  const [err, setErr] = useState('');
  useEffect(() => { loadStok(malzeme.map(m => m.k3_malzemeid), byId).then(setStok).catch(e => setErr((e as Error).message)); }, [malzeme, byId]);
  const oz = useMemo(() => new Map(stok ? malzeme.map(m => [m.k3_malzemeid, ozet(m.k3_malzemeid, stok)]) : []), [stok, malzeme]);
  const kul = (r: Rec) => oz.get(r.k3_malzemeid)?.kullanilabilir ?? 0;
  const minD = useMemo(() => new Map((stok ? minimumDurumu(malzeme, stok) : []).map(x => [x.id, x])), [stok, malzeme]);
  const alt = (r: Rec) => minD.has(r.k3_malzemeid);
  const durum = (r: Rec) => (r.k3_pasif ? 'Pasif' : alt(r) ? 'Minimum altı' : 'Aktif');
  const tone = (d: string) => (d === 'Pasif' ? 'grey' as const : d === 'Aktif' ? 'green' as const : 'red' as const);
  const follow: FollowRow[] = malzeme.filter(alt).map(r => {
    const g = oz.get(r.k3_malzemeid)?.gelecek ?? 0;
    return { key: r.k3_malzemeid, title: r.k3_ad, sub: r.k3_kod, mid: `${fmtNum(kul(r), 3)} / ${fmtNum(r.k3_minstok, 3)} ${label(BIRIM, r.k3_birim)}`, midSub: g ? `${fmtNum(g, 3)} yolda / kabulde` : 'Açık talep yok',
      badge: { text: minD.get(r.k3_malzemeid)?.talepGerek ? 'Talep aç' : 'Minimum altı', tone: 'red' }, onClick: () => (minD.get(r.k3_malzemeid)?.talepGerek ? nav({ page: 'satinalma', q: `new?malzeme=${r.k3_malzemeid}` }) : go({ v: 'kart', id: r.k3_malzemeid })) };
  });
  const cols: Col<Rec>[] = [
    { key: 'ad', title: 'Malzeme', value: r => `${r.k3_ad} ${r.k3_kod}`, filter: 'text', hideMobileLabel: true, render: r => <><b>{r.k3_ad}</b><div className="muted small">{r.k3_kod}</div></> },
    { key: 'ur', title: 'Üretici', value: r => r.k3_uretici ?? '', filter: 'text', render: r => <>{r.k3_uretici}<div className="muted small">{r.k3_ureticiurunkodu}</div></> },
    { key: 'dep', title: 'Depolama', value: r => label(DEPO, r.k3_depolamasarti), filter: 'select' },
    { key: 'kul', title: 'Kullanılabilir', value: kul, align: 'right', nowrap: true, render: r => <>{fmtNum(kul(r), 3)} {label(BIRIM, r.k3_birim)}</> },
    { key: 'min', title: 'Minimum', value: r => r.k3_minstok ?? 0, align: 'right', render: r => (r.k3_minstok ? fmtNum(r.k3_minstok, 3) : <span className="muted">—</span>) },
    { key: 'dur', title: 'Durum', value: durum, filter: 'select', render: r => <Badge text={durum(r)} tone={tone(durum(r))} /> },
  ];
  return (
    <div className="page wide">
      <div className="page-head"><div><h1>Malzemeler</h1><p className="muted small">Malzeme kartları · stok yalnız kabul edilmiş ve kullanılabilir lotlardan hesaplanır</p></div>
        <button className="primary" onClick={() => go({ v: 'edit' })}>+ Yeni malzeme</button></div>
      {err && <div className="card err">{err}</div>}
      {!stok && !err && <div className="loading">Yükleniyor…</div>}
      {stok && <>
        <SummaryCards items={[
          { label: 'Aktif malzeme', value: String(malzeme.filter(m => !m.k3_pasif).length), sub: `${malzeme.length} kart`, tone: 'blue', onClick: () => setSt(null) },
          { label: 'Minimum altı', value: String(malzeme.filter(alt).length), sub: 'Satın alma talebi gerekebilir', tone: malzeme.some(alt) ? 'red' : 'green', onClick: () => setSt('Minimum altı') },
          { label: 'Yolda / kabulde', value: String(malzeme.filter(m => (oz.get(m.k3_malzemeid)?.gelecek ?? 0) > 0).length), sub: 'Açık talep, sipariş veya bekleyen lot', tone: 'purple' },
        ]} />
        <div className="dash2">
          <FollowUp rows={follow} head={['Malzeme', 'Stok / minimum']} empty="Minimum stoğun altında malzeme yok." />
          <StatusSplit rows={['Aktif', 'Minimum altı', 'Pasif'].map(t => ({ key: t, label: t, tone: tone(t), count: malzeme.filter(m => durum(m) === t).length }))} active={st} onPick={setSt} />
        </div>
        <DataGrid rows={malzeme} cols={cols} rowKey={r => r.k3_malzemeid} onRow={r => go({ v: 'kart', id: r.k3_malzemeid })} file="malzemeler" search="Ad, kod, üretici ara…" pre={r => !st || durum(r) === st} />
      </>}
    </div>
  );
}

function Edit({ id, onDone }: { id?: string; onDone: (id?: string) => void }) {
  const { malzeme, reload } = useMasters();
  const me = useMe();
  const { busy, run } = useAction();
  const [rec, setRec] = useState<Rec>();
  const [f, setF] = useState<MalzemeForm | null>(id ? null : emptyMalzeme());
  useEffect(() => { if (id) get(SET.malzeme, id).then(m => { setRec(m); setF(toMalzemeForm(m)); }); }, [id]);
  if (!f) return <Yukleniyor />;
  const set = (p: Partial<MalzemeForm>) => setF({ ...f, ...p });
  const save = () => run(async () => {
    const r = await saveMalzeme(rec, f, malzeme, me);
    reload(); onDone(r.id);
    return ['Malzeme kaydedildi.', ...r.warn].join(' ');
  });
  return (
    <div className="page">
      <div className="page-head"><button className="back" onClick={() => onDone(id)}>‹ Geri</button><h1>{rec ? `${rec.k3_kod} düzenle` : 'Yeni malzeme'}</h1></div>
      <section className="card">
        <Field label="Malzeme adı *"><input value={f.ad} onChange={e => set({ ad: e.target.value })} /></Field>
        <div className="grid2">
          <Field label="Üretici / marka"><input value={f.uretici} onChange={e => set({ uretici: e.target.value })} /></Field>
          <Field label="Üretici ürün kodu"><input value={f.ureticiurunkodu} onChange={e => set({ ureticiurunkodu: e.target.value })} /></Field>
        </div>
        <Field label="Şartname / revizyon" hint="Satın alma talebine buradan gelir"><input value={f.sartname} onChange={e => set({ sartname: e.target.value })} /></Field>
        <Field label="Temel birim *" hint="Stok, BOM ve satın alma bu birimle tutulur; kullanıldıktan sonra değişmez"><Choice options={BIRIM} value={f.birim} onChange={v => set({ birim: v })} /></Field>
        <Field label="Depolama şartı"><Choice options={DEPO} value={f.depolama} onChange={v => set({ depolama: v })} /></Field>
        <Field label="Raf ömrü takibi"><YesNo value={f.rafomru} onChange={v => set({ rafomru: v })} yes="Var" no="Yok" /></Field>
        <div className="grid2">
          <Field label="Out-time limiti (saat)" hint="Boş: sınır yok"><input inputMode="decimal" value={f.outtime} onChange={e => set({ outtime: e.target.value })} /></Field>
          <Field label="Minimum stok" hint="Kullanılabilir stok bunun altına düşerse ana sayfada uyarı çıkar. Boş: takip edilmez"><input inputMode="decimal" value={f.minstok} onChange={e => set({ minstok: e.target.value })} /></Field>
        </div>
      </section>
      <div className="actions"><button className="primary" disabled={busy} onClick={save}>Kaydet</button></div>
    </div>
  );
}

function Kart({ id, go }: { id: string; go: (v: View) => void }) {
  const { byId, reload } = useMasters();
  const nav = useNav();
  const me = useMe();
  const { busy, run } = useAction();
  const [d, setD] = useState<{ m: Rec; stok: Stok; k: Awaited<ReturnType<typeof malzemeKullanimi>>; hr: Rec[] } | null>(null);
  const load = useCallback(async () => {
    const [m, stok, k, hr] = await Promise.all([get(SET.malzeme, id), loadStok([id], byId), malzemeKullanimi(id), list(SET.hmhareket, { filter: `${HAREKET_MALZEME} eq ${id}`, orderBy: ['k3_zaman desc'], top: 10 })]);
    setD({ m, stok, k, hr });
  }, [id, byId]);
  useEffect(() => { load(); }, [load]);
  if (!d) return <Yukleniyor />;
  const { m, stok, k, hr } = d;
  const oz = ozet(id, stok), br = label(BIRIM, m.k3_birim);
  const lots = stok.lotlar.filter(l => l.stok > 0).sort((a, b) => a.kabul.localeCompare(b.kabul));
  return (
    <div className="page wide">
      <div className="page-head"><button className="back" onClick={() => go({ v: 'list' })}>‹ Malzemeler</button>
        <div className="actions"><button className="secondary" onClick={() => go({ v: 'edit', id })}>Düzenle</button>
          <button className="secondary" onClick={() => nav({ page: 'satinalma', q: `new?malzeme=${id}` })}>Talep aç</button></div></div>
      <div className="card">
        <div className="row-main"><h1 style={{ margin: 0 }}>{m.k3_ad}</h1><Badge text={m.k3_pasif ? 'Pasif' : 'Aktif'} tone={m.k3_pasif ? 'grey' : 'green'} /></div>
        <div className="row-sub"><span>{m.k3_kod}</span><span>{[m.k3_uretici, m.k3_ureticiurunkodu].filter(Boolean).join(' · ')}</span><span>{m.k3_sartname}</span><span>{label(DEPO, m.k3_depolamasarti)}</span></div>
      </div>
      <div className="stat-row">
        <div className="stat"><span className="stat-label">Kullanılabilir</span><b>{fmtNum(oz.kullanilabilir, 3)} {br}</b></div>
        <div className="stat"><span className="stat-label">Yolda / kabulde</span><b>{fmtNum(oz.gelecek, 3)} {br}</b></div>
        <div className="stat"><span className="stat-label">Minimum stok</span><b>{m.k3_minstok ? `${fmtNum(m.k3_minstok, 3)} ${br}` : '—'}</b></div>
        <div className="stat"><span className="stat-label">Out-time limiti</span><b>{m.k3_outtimelimitsaat ? `${fmtNum(m.k3_outtimelimitsaat, 3)} saat` : 'Sınır yok'}</b></div>
      </div>
      <section className="card"><h2>Stoktaki lotlar</h2>
        {lots.length ? <table className="follow"><thead><tr><th>HM lotu</th><th>Kalan</th><th>SKT</th><th>Durum</th></tr></thead><tbody>{lots.map(l => { const uy = uygunLot(l, today()); return (
          <tr key={l.id}><td><button className="link" onClick={() => nav({ page: 'iz', q: l.no })}>{l.no}</button><div className="muted small">Kabul {fmtDate(l.kabul.slice(0, 10))}</div></td><td>{fmtNum(l.stok, 3)} {br}</td><td>{fmtDate(l.skt)}</td>
            <td><Badge text={uy ? 'Kullanılabilir' : l.durum === 'kabul' ? 'Süresi / out-time dolmuş' : KDURUM[l.durum]} tone={uy ? 'green' : l.durum === 'bekle' ? 'amber' : 'red'} /></td></tr>); })}</tbody></table>
          : <p className="muted">Stokta lot yok.</p>}
      </section>
      <section className="card"><h2>Son hareketler</h2>
        {hr.length ? <table className="follow"><tbody>{hr.map(h => <tr key={h.k3_hmhareketid}><td>{fmtDateTime(h.k3_zaman)}</td><td>{fmtNum(h.k3_miktar, 3)} {br}</td><td className="small">{h.k3_aciklama}</td></tr>)}</tbody></table> : <p className="muted">Hareket yok.</p>}
      </section>
      <section className="card"><h2>Kullanıldığı malzeme listeleri (BOM)</h2>
        {k.bom.length ? <table className="follow"><tbody>{k.bom.map(b => <tr key={b.k3_bomid}><td><button className="link" onClick={() => nav({ page: 'bom', id: b.k3_bomid })}>{b.k3_bomno}</button></td><td>{b.k3_parcano} {b.k3_parcarev} · v{b.k3_versiyon}</td>
          <td><Badge text={label(BOM_DURUM, b.k3_durum)} tone={b.k3_durum === C(2) ? 'green' : 'grey'} /></td></tr>)}</tbody></table> : <p className="muted">Hiçbir BOM'da kullanılmıyor.</p>}
      </section>
      <div className="actions"><button className="link" disabled={busy} onClick={() => run(async () => { await setPasif(m, !m.k3_pasif, me); reload(); await load(); return m.k3_pasif ? 'Malzeme yeniden aktif' : 'Malzeme pasife alındı'; })}>{m.k3_pasif ? 'Yeniden aktif et' : 'Pasife al'}</button></div>
      {m.k3_gecmis && <details className="card"><summary>Geçmiş</summary><p className="small pre">{m.k3_gecmis}</p></details>}
    </div>
  );
}
