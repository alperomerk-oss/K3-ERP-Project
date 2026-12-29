// Kalıplar (ana veri): kart, bakım takibi ve iş emrinde ürün başına kalıp no. Kurallar kalipkural.ts / bakim.ts.
import { useCallback, useEffect, useState } from 'react';
import { C, fmtDate, get, list, SET, today, type Rec } from './data';
import { Ara, Badge, Field, useAction, useMe, Yukleniyor } from './ui';
import { DataGrid, FollowUp, StatusSplit, SummaryCards, type Col, type FollowRow, type Tone } from './grid';
import { useNav } from './App';
import type { BakimDurumu } from './bakim';
import { bakimKaydet, bosKalip, durumOf, kalipFormu, kaliplar, kalipPasif, saveKalip, urunKalipKaydet, type KalipForm } from './kalipkural';

const DURUMLAR: BakimDurumu[] = ['Bakımı geçti', 'Bakımı yaklaşıyor', 'Uygun', 'Bakım tarihi yok', 'Kullanım dışı'];
const tone = (d: BakimDurumu): Tone => (d === 'Bakımı geçti' ? 'red' : d === 'Bakımı yaklaşıyor' ? 'amber' : d === 'Uygun' ? 'green' : 'grey');
type View = { v: 'list' } | { v: 'edit'; id?: string } | { v: 'kart'; id: string };

export default function Kaliplar({ initialId }: { initialId?: string }) {
  const [view, setView] = useState<View>(initialId ? { v: 'kart', id: initialId } : { v: 'list' });
  if (view.v === 'edit') return <Duzenle id={view.id} onDone={id => setView(id ? { v: 'kart', id } : { v: 'list' })} />;
  if (view.v === 'kart') return <Kart id={view.id} go={setView} />;
  return <Liste go={setView} />;
}

function Liste({ go }: { go: (v: View) => void }) {
  const [rows, setRows] = useState<Rec[] | null>(null);
  const [st, setSt] = useState<string | number | null>(null);
  const [err, setErr] = useState('');
  useEffect(() => { kaliplar().then(setRows).catch(e => setErr((e as Error).message)); }, []);
  const all = rows ?? [], say = (d: BakimDurumu) => all.filter(k => durumOf(k) === d).length;
  const follow: FollowRow[] = all.filter(k => ['Bakımı geçti', 'Bakımı yaklaşıyor'].includes(durumOf(k))).map(k => ({ key: k.k3_kalipid, tarih: k.k3_sonrakibakim, title: k.k3_kalipno, sub: k.k3_ad, mid: k.k3_parcano ?? '', midSub: k.k3_konum ?? '', right: fmtDate(k.k3_sonrakibakim), badge: { text: durumOf(k), tone: tone(durumOf(k)) }, onClick: () => go({ v: 'kart', id: k.k3_kalipid }) }));
  const cols: Col<Rec>[] = [
    { key: 'no', title: 'Kalıp', value: r => `${r.k3_kalipno} ${r.k3_ad}`, filter: 'text', hideMobileLabel: true, render: r => <><b>{r.k3_kalipno}</b><div className="muted small">{r.k3_ad}</div></> },
    { key: 'p', title: 'Parça no', value: r => r.k3_parcano ?? '', filter: 'text' },
    { key: 'k', title: 'Konum', value: r => r.k3_konum ?? '', filter: 'select' },
    { key: 's', title: 'Son bakım', value: r => r.k3_sonbakim ?? '', nowrap: true, render: r => fmtDate(r.k3_sonbakim) },
    { key: 'n', title: 'Sonraki bakım', value: r => r.k3_sonrakibakim ?? '', nowrap: true, render: r => <>{fmtDate(r.k3_sonrakibakim)}{r.k3_bakimgun && <div className="muted small">{r.k3_bakimgun} günde bir</div>}</> },
    { key: 'd', title: 'Durum', value: r => durumOf(r), filter: 'select', render: r => <Badge text={durumOf(r)} tone={tone(durumOf(r))} /> },
  ];
  return (
    <div className="page wide">
      <div className="page-head"><div><h1>Kalıplar</h1><p className="muted small">Kalıp kartları ve bakım takibi · kalıp no, iş emrinde ürün başına kaydedilir</p></div><button className="primary" onClick={() => go({ v: 'edit' })}>+ Yeni kalıp</button></div>
      {err && <div className="card err">{err}</div>}
      {!rows && !err && <div className="loading">Yükleniyor…</div>}
      {rows && <>
        <SummaryCards items={[
          { label: 'Kullanımdaki kalıp', value: String(all.filter(k => !k.k3_pasif).length), sub: `${all.length} kart`, tone: 'blue', onClick: () => setSt(null) },
          { label: 'Bakımı geçen', value: String(say('Bakımı geçti')), sub: 'Kullanılırsa kayda uyarı düşer', tone: say('Bakımı geçti') ? 'red' : 'green', onClick: () => setSt('Bakımı geçti') },
          { label: 'Bakımı yaklaşan', value: String(say('Bakımı yaklaşıyor')), sub: '14 gün içinde', tone: 'amber', onClick: () => setSt('Bakımı yaklaşıyor') },
        ]} />
        <div className="dash2">
          <FollowUp rows={follow} head={['Kalıp', 'Parça / konum', 'Bakım']} empty="Bakım bekleyen kalıp yok." />
          <StatusSplit rows={DURUMLAR.map(d => ({ key: d, label: d, tone: tone(d), count: say(d) }))} active={st} onPick={setSt} />
        </div>
        <DataGrid rows={all} cols={cols} rowKey={r => r.k3_kalipid} onRow={r => go({ v: 'kart', id: r.k3_kalipid })} file="kaliplar" search="Kalıp no, ad, parça ara…" pre={r => !st || durumOf(r) === st} />
      </>}
    </div>
  );
}

function Duzenle({ id, onDone }: { id?: string; onDone: (id?: string) => void }) {
  const me = useMe();
  const { busy, run } = useAction();
  const [rec, setRec] = useState<Rec>();
  const [f, setF] = useState<KalipForm | null>(id ? null : bosKalip());
  useEffect(() => { if (id) get(SET.kalip, id).then(k => { setRec(k); setF(kalipFormu(k)); }); }, [id]);
  if (!f) return <Yukleniyor />;
  const set = (p: Partial<KalipForm>) => setF({ ...f, ...p });
  return (
    <div className="page">
      <div className="page-head"><button className="back" onClick={() => onDone(id)}>‹ Geri</button><h1>{rec ? `${rec.k3_kalipno} düzenle` : 'Yeni kalıp'}</h1></div>
      <section className="card">
        <div className="grid2">
          <Field label="Kalıp no *"><input maxLength={50} value={f.no} onChange={e => set({ no: e.target.value })} /></Field>
          <Field label="Kalıp adı *"><input maxLength={200} value={f.ad} onChange={e => set({ ad: e.target.value })} /></Field>
          <Field label="Parça no" hint="Birden çoksa virgülle ayırın"><input maxLength={200} value={f.parcano} onChange={e => set({ parcano: e.target.value })} /></Field>
          <Field label="Konum"><input maxLength={100} value={f.konum} onChange={e => set({ konum: e.target.value })} /></Field>
          <Field label="Son bakım"><input type="date" max={today()} value={f.son} onChange={e => set({ son: e.target.value })} /></Field>
          <Field label="Bakım aralığı (gün)" hint="Sonraki bakım bundan hesaplanır"><input inputMode="numeric" value={f.gun} onChange={e => set({ gun: e.target.value })} /></Field>
        </div>
        <Field label="Notlar"><textarea rows={2} value={f.notlar} onChange={e => set({ notlar: e.target.value })} /></Field>
      </section>
      <div className="actions"><button className="primary" disabled={busy} onClick={() => run(async () => { onDone(await saveKalip(rec, f, me)); return 'Kalıp kaydedildi'; })}>Kaydet</button></div>
    </div>
  );
}

function Kart({ id, go }: { id: string; go: (v: View) => void }) {
  const me = useMe(), nav = useNav();
  const { busy, run } = useAction();
  const [k, setK] = useState<Rec | null>(null);
  const [us, setUs] = useState<Rec[]>([]);
  const [tarih, setTarih] = useState(today());
  const [not, setNot] = useState('');
  const [neden, setNeden] = useState('');
  const load = useCallback(async () => {
    const r = await get(SET.kalip, id); setK(r);
    setUs(await list(SET.urun, { filter: `k3_kalipno eq '${String(r.k3_kalipno).replace(/'/g, "''")}'`, select: ['k3_urunid', 'k3_urunkodu'], orderBy: ['modifiedon desc'], top: 200 }));
  }, [id]);
  useEffect(() => { load(); }, [load]);
  if (!k) return <Yukleniyor />;
  const d = durumOf(k);
  return (
    <div className="page">
      <div className="page-head"><button className="back" onClick={() => go({ v: 'list' })}>‹ Kalıplar</button><button className="secondary" onClick={() => go({ v: 'edit', id })}>Düzenle</button></div>
      <section className="card">
        <div className="row-main"><h1 style={{ margin: 0 }}>{k.k3_kalipno}</h1><Badge text={d} tone={tone(d)} /></div>
        <div className="kv"><span>Ad</span><b>{k.k3_ad}</b></div>
        {([['Parça no', k.k3_parcano], ['Konum', k.k3_konum], ['Son bakım', fmtDate(k.k3_sonbakim)], ['Bakım aralığı', k.k3_bakimgun && `${k.k3_bakimgun} gün`], ['Sonraki bakım', fmtDate(k.k3_sonrakibakim)], ['Notlar', k.k3_notlar]] as const).filter(x => x[1]).map(([a, b]) => <div key={a} className="kv"><span>{a}</span><b className="pre">{b}</b></div>)}
      </section>
      {!k.k3_pasif && <section className="card"><h2>Bakım kaydı</h2>
        <div className="grid2"><Field label="Bakım tarihi"><input type="date" max={today()} value={tarih} onChange={e => setTarih(e.target.value)} /></Field>
          <Field label="Yapılan işlem"><input value={not} onChange={e => setNot(e.target.value)} /></Field></div>
        <button className="primary" disabled={busy} onClick={() => run(async () => { await bakimKaydet(id, tarih, not, me); setNot(''); await load(); return 'Bakım kaydedildi'; })}>Bakımı kaydet</button></section>}
      <section className="card"><h2>Bu kalıpta üretilen ürünler</h2>
        {us.length ? <div className="chips">{us.map(u => <button key={u.k3_urunid} onClick={() => nav({ page: 'iz', q: u.k3_urunkodu })}>{u.k3_urunkodu}</button>)}</div> : <p className="muted small">Kayıt yok.</p>}</section>
      <details className="card"><summary>{k.k3_pasif ? 'Yeniden kullanıma al' : 'Kullanım dışı bırak'}</summary>
        <Field label="Gerekçe"><input value={neden} onChange={e => setNeden(e.target.value)} /></Field>
        <button className="secondary" disabled={busy} onClick={() => run(async () => { await kalipPasif(id, !k.k3_pasif, neden, me); setNeden(''); await load(); return 'Kaydedildi'; })}>Kaydet</button></details>
      {k.k3_gecmis && <details className="card"><summary>Geçmiş</summary><p className="small pre">{k.k3_gecmis}</p></details>}
    </div>
  );
}

/** İş emrindeki ürünlerin kalıp numaraları: planlama ve operatör ekranlarında ortak. */
export function UrunKalip({ ie, urun, onDone }: { ie: Rec; urun: Rec[]; onDone: () => Promise<void> }) {
  const me = useMe();
  const { busy, run } = useAction();
  const [ks, setKs] = useState<Rec[] | null>(null);
  const [sec, setSec] = useState<Record<string, string>>({});
  const [hepsi, setHepsi] = useState('');
  useEffect(() => { kaliplar().then(setKs).catch(() => setKs([])); }, []);
  if (!urun.length || !ks) return null;
  const parca = String(ie.k3_parcano ?? '').trim(), bu = (k: Rec) => !!parca && String(k.k3_parcano ?? '').split(',').some(p => p.trim() === parca);
  const secenek = ks.filter(k => !k.k3_pasif).sort((a, b) => Number(bu(b)) - Number(bu(a))).map(k => ({ id: k.k3_kalipno as string, ad: `${k.k3_kalipno} · ${k.k3_ad}`, alt: [bu(k) && 'bu parçanın kalıbı', durumOf(k) === 'Bakımı geçti' && 'BAKIMI GEÇTİ'].filter(Boolean).join(' · ') || undefined }));
  const deger = (u: Rec) => sec[u.k3_urunid] ?? u.k3_kalipno ?? '';
  const acik = urun.filter(u => u.k3_durum !== C(6)), kilit = ie.k3_durum === C(6);
  const uyari = [...new Set(urun.map(deger).filter(Boolean))].filter(no => { const k = ks.find(x => x.k3_kalipno === no); return k && durumOf(k) === 'Bakımı geçti'; });
  return (
    <details className="card"><summary>Kalıp no ({urun.filter(u => u.k3_kalipno).length} / {urun.length} üründe yazılı)</summary>
      {!secenek.length ? <p className="muted small">Kalıp kartı yok. "Ana veri → Kalıplar" ekranından ekleyin.</p> : <>
        {!kilit && acik.length > 1 && <Field label="Bütün ürünlere aynı kalıp"><Ara value={hepsi} onChange={v => { setHepsi(v); if (v) setSec(Object.fromEntries(acik.map(u => [u.k3_urunid, v]))); }} secenekler={secenek} /></Field>}
        <div className="grid2">{urun.map(u => <Field key={u.k3_urunid} label={u.k3_urunkodu}><Ara value={deger(u)} disabled={kilit || u.k3_durum === C(6)} onChange={v => setSec({ ...sec, [u.k3_urunid]: v })}
          secenekler={secenek.some(s => s.id === deger(u)) || !deger(u) ? secenek : [...secenek, { id: deger(u), ad: deger(u), alt: 'kullanım dışı', kapali: true }]} /></Field>)}</div>
        {uyari.length > 0 && <p className="warn small">Bakımı geçmiş kalıp: {uyari.join(', ')}. Kaydedilirse iş emri geçmişine uyarı düşer.</p>}
        {!kilit && <button className="secondary" disabled={busy || !Object.keys(sec).length} onClick={() => run(async () => { const m = await urunKalipKaydet(ie.k3_isemriid, urun, sec, ks, me); setSec({}); setHepsi(''); await onDone(); return m; })}>Kalıp no kaydet</button>}
      </>}
    </details>
  );
}
