// Bir sipariş kaleminin partileri (iş emirleri), başlamamış partiyi bölme formu ve bir kür çevrimine giren iş emirleri.
import { useEffect, useState } from 'react';
import { ISEMRI_DURUM, label, type Rec } from './data';
import { Field, useAction, useMasters, useMe } from './ui';
import { useNav } from './App';
import { boluIsEmri, kalemPartileri, type KalemPartileri } from './partikural';
import { cevrimKapsami } from './cevrim';
import { sayiOku } from './ihtiyac';
import { partiOf, partiOzeti } from './planlama';

export const partiAdi = (ie: Rec) => (ie.k3_partino ? `Parti ${ie.k3_partino}` : '');

/** "10 adet: 6 üretimde, 4 iş emri açılmadı" ve her parti için bir düğme. */
export function PartiListe({ skId, miktar, aktif }: { skId: string; miktar: number; aktif?: string }) {
  const go = useNav();
  const [kp, setKp] = useState<KalemPartileri | null>(null);
  const [err, setErr] = useState('');
  useEffect(() => { kalemPartileri(skId).then(setKp).catch(e => setErr((e as Error).message)); }, [skId]);
  if (err) return <p className="warn small">Partiler okunamadı: {err}</p>;
  if (!kp) return <p className="muted small">Partiler okunuyor…</p>;
  return <>
    <p className="small">{partiOzeti(miktar, kp.partiler)}</p>
    {kp.ies.length > 0 && <div className="chips">{kp.ies.map(i => (
      <button key={i.k3_isemriid} className={i.k3_isemriid === aktif ? 'on' : ''} disabled={i.k3_isemriid === aktif} onClick={() => go({ page: 'isemri', id: i.k3_isemriid })}>
        Parti {partiOf(i).no} · {i.k3_iseno} · {i.k3_planlanan} adet · {label(ISEMRI_DURUM, i.k3_durum)}</button>))}</div>}
  </>;
}

/** Üretimi başlamamış iş emrini iki partiye böler. */
export function PartiBol({ ie, urun, onDone }: { ie: Rec; urun: Rec[]; onDone: (yeniId: string) => void }) {
  const { byId } = useMasters();
  const me = useMe();
  const { busy, run } = useAction();
  const [ac, setAc] = useState(false);
  const [f, setF] = useState({ adet: '', ilk: '', plabas: ie.k3_plabas ?? '', plabit: ie.k3_plabit ?? '', gerekce: '' });
  const n = Number(f.adet), gecerli = Number.isInteger(n) && n >= 1 && n < urun.length;
  const bas = f.ilk ? urun.findIndex(u => u.k3_urunkodu === f.ilk) : urun.length - n;
  const giden = gecerli ? urun.slice(bas, bas + n) : [];
  if (!ac) return <button className="secondary" onClick={() => setAc(true)}>Partiyi böl</button>;
  return (
    <div className="consume">
      <b>Partiyi böl</b>
      <p className="muted small">Seçilen adet yeni bir iş emrine geçer; ürün ID'leri değişmez. İki partinin malzeme listesi yeni adetlere göre yeniden hesaplanır ve her parti kendi G2 onayını alır.</p>
      {ie.k3_g2onay && <p className="warn small">Bu iş emrinin G2 onayı var. Bölününce onay geri alınır, ayrılan malzeme serbest kalır ve iki parti için yeniden verilir.</p>}
      <div className="grid2">
        <Field label={`Yeni partinin adedi (1–${urun.length - 1})`}><input inputMode="numeric" value={f.adet} onChange={e => setF({ ...f, adet: e.target.value.trim(), ilk: '' })} /></Field>
        <Field label="Yeni partinin ilk ürün ID'si"><select value={f.ilk} disabled={!gecerli} onChange={e => setF({ ...f, ilk: e.target.value })}>
          <option value="">Son {gecerli ? n : ''} ürün</option>{gecerli && urun.slice(0, urun.length - n + 1).map(u => <option key={u.k3_urunid}>{u.k3_urunkodu}</option>)}</select></Field>
        <Field label="Planlanan başlangıç"><input type="date" value={f.plabas} onChange={e => setF({ ...f, plabas: e.target.value })} /></Field>
        <Field label="Planlanan bitiş"><input type="date" value={f.plabit} onChange={e => setF({ ...f, plabit: e.target.value })} /></Field>
      </div>
      <Field label={`Gerekçe${ie.k3_g2onay ? ' *' : ''}`}><input value={f.gerekce} onChange={e => setF({ ...f, gerekce: e.target.value })} /></Field>
      {giden.length > 0 && <p className="small">Yeni partiye geçecek: {giden[0].k3_urunkodu} – {giden[giden.length - 1].k3_urunkodu} ({n} adet). Bu iş emrinde kalacak: {urun.length - n} adet.</p>}
      <div className="actions">
        <button className="primary" disabled={busy || !f.adet} onClick={() => run(async () => { onDone(await boluIsEmri(ie.k3_isemriid, { ...f, adet: sayiOku(f.adet, 'Yeni partinin adedi') ?? NaN, ilkUrun: f.ilk || undefined }, me, byId)); return 'Parti bölündü. İki iş emri de G2 bekliyor.'; })}>{busy ? 'Bölünüyor…' : 'Böl'}</button>
        <button className="link" disabled={busy} onClick={() => setAc(false)}>Vazgeç</button>
      </div>
    </div>
  );
}

/** Kür çevrimine giren iş emirleri ve ürünleri. */
export function CevrimKapsami({ cy }: { cy: Rec }) {
  const go = useNav();
  const [k, setK] = useState<Awaited<ReturnType<typeof cevrimKapsami>> | null>(null);
  const [err, setErr] = useState('');
  useEffect(() => { cevrimKapsami(cy).then(setK).catch(e => setErr((e as Error).message)); }, [cy]);
  if (err) return <span className="warn small">Çevrime giren ürünler okunamadı: {err}</span>;
  return <>{(k ?? []).map(x => <div key={x.ie.k3_isemriid} className="small"><button className="link" onClick={() => go({ page: 'isemri', id: x.ie.k3_isemriid })}>{x.ie.k3_iseno}</button>{x.ana && k!.length > 1 ? ' (ana kayıt)' : ''}: {x.urunler.map(u => u.k3_urunkodu).join(', ')}</div>)}</>;
}
