// Plan değişikliği ve aktarma bileşenleri: etkilenen işler, iş emri tarihleri, başka partinin ayrılmış malzemesini alma (tasarım §5.5).
import { useEffect, useState } from 'react';
import { BIRIM, fmtDate, fmtNum, label, type Rec } from './data';
import { Field, useAction, useMasters, useMe } from './ui';
import { aktar, aktarmaAdaylari, type AktarmaAdayi } from './ayirma';
import { planEtkisi, type YeniPlan } from './isler';
import { planDegistir } from './mfg';
import type { Etki } from './planlama';

/** Eksiği artan işler. `bu`: değiştirilen işin kendisi. */
export function EtkiListesi({ etki, bu, baslik = 'Eksiğe düşen işler' }: { etki: Etki[]; bu?: string; baslik?: string }) {
  const { byId } = useMasters();
  if (!etki.length) return <p className="small">Hiçbir iş yeni eksiğe düşmüyor.</p>;
  return <>
    <p className="warn small"><b>{baslik}</b></p>
    <table className="follow small"><thead><tr><th>İş</th><th>Malzeme</th><th>Eksik (önce → sonra)</th></tr></thead><tbody>{etki.map(e => { const m = byId.get(e.malzeme); return (
      <tr key={e.is.id + e.malzeme}><td><b>{e.is.id === bu ? 'Bu iş' : e.is.ad}</b><div className="muted small">{e.is.id !== bu && `Başlangıç ${e.is.bas.startsWith('9999') ? 'girilmedi' : fmtDate(e.is.bas)} · `}P{e.is.oncelik + 1}{e.is.termin ? ` · termin ${fmtDate(e.is.termin)}` : ''}</div></td>
        <td>{m?.k3_ad}<div className="muted small">{m?.k3_kod}</div></td><td>{fmtNum(e.once, 3)} → <b>{fmtNum(e.sonra, 3)}</b> {label(BIRIM, m?.k3_birim)}</td></tr>); })}</tbody></table>
  </>;
}

/** Yazılan planın etkisini hesaplar; tarih yazılırken her tuşta okumamak için kısa bekler. */
export function usePlanEtkisi(p: { siparis?: string; ekle?: boolean; yeni: YeniPlan } | null): { etki: Etki[] | null; hata: string } {
  const { byId } = useMasters();
  const [r, setR] = useState<{ k: string; etki: Etki[] | null; hata: string }>({ k: '', etki: null, hata: '' });
  const k = p ? JSON.stringify(p) : '';
  useEffect(() => {
    if (!k) return;
    let iptal = false;
    const t = setTimeout(() => planEtkisi(byId, JSON.parse(k)).then(etki => { if (!iptal) setR({ k, etki, hata: '' }); }).catch(e => { if (!iptal) setR({ k, etki: null, hata: (e as Error).message }); }), 500);
    return () => { iptal = true; clearTimeout(t); };
  }, [k, byId]);
  return r.k === k ? { etki: r.etki, hata: r.hata } : { etki: null, hata: '' };
}
export function EtkiDurumu({ d, bu }: { d: { etki: Etki[] | null; hata: string }; bu?: string }) {
  return d.hata ? <p className="warn small">Etki hesaplanamadı: {d.hata}</p> : !d.etki ? <p className="muted small">Diğer işlere etkisi hesaplanıyor…</p> : <EtkiListesi etki={d.etki} bu={bu} />;
}

const tarihMi = (s: string) => !s || /^20\d\d-\d\d-\d\d$/.test(s);
/** Üretimi başlamamış iş emrinin başlangıç ve bitişini değiştirir; kaydetmeden önce etkisini gösterir. */
export function PlanTarih({ ie, onDone }: { ie: Rec; onDone: () => void }) {
  const me = useMe();
  const { busy, run } = useAction();
  const [ac, setAc] = useState(false);
  const [f, setF] = useState({ plabas: ie.k3_plabas ?? '', plabit: ie.k3_plabit ?? '', gerekce: '' });
  const degisti = f.plabas !== (ie.k3_plabas ?? '') || f.plabit !== (ie.k3_plabit ?? '');
  const etki = usePlanEtkisi(ac && degisti && f.plabas && tarihMi(f.plabas) && tarihMi(f.plabit) ? { siparis: ie._k3_siparis_value, yeni: { [ie.k3_isemriid]: { bas: f.plabas, bit: f.plabit } } } : null);
  if (!ac) return <button className="secondary" onClick={() => setAc(true)}>Plan tarihini değiştir</button>;
  return (
    <div className="consume">
      <b>Plan tarihini değiştir</b>
      <p className="muted small">Başlangıç tarihi malzeme sırasını belirler: erken başlayan iş stoğu önce alır.</p>
      <div className="grid2">
        <Field label="Planlanan başlangıç"><input type="date" value={f.plabas} onChange={e => setF({ ...f, plabas: e.target.value })} /></Field>
        <Field label="Planlanan bitiş"><input type="date" value={f.plabit} onChange={e => setF({ ...f, plabit: e.target.value })} /></Field>
      </div>
      {degisti && f.plabas && <EtkiDurumu d={etki} bu={ie.k3_isemriid} />}
      <Field label="Gerekçe *"><input value={f.gerekce} onChange={e => setF({ ...f, gerekce: e.target.value })} /></Field>
      <div className="actions">
        <button className="primary" disabled={busy || !degisti || !etki.etki || !f.gerekce.trim()} onClick={() => run(async () => { await planDegistir(ie.k3_isemriid, f, f.gerekce, me); setAc(false); onDone(); return 'Plan tarihi değişti'; })}>Kaydet</button>
        <button className="link" disabled={busy} onClick={() => setAc(false)}>Vazgeç</button>
      </div>
    </div>
  );
}

/** Eksik malzemeyi, üretimi başlamamış başka partinin ayırmasından alır. */
export function Aktarma({ ie, malzemeler, onDone }: { ie: Rec; malzemeler: string[]; onDone: () => void }) {
  const { byId } = useMasters();
  const me = useMe();
  const { busy, run } = useAction();
  const [ad, setAd] = useState<AktarmaAdayi[]>([]);
  const [sec, setSec] = useState<AktarmaAdayi | null>(null);
  const [ger, setGer] = useState('');
  const k = malzemeler.join();
  useEffect(() => { aktarmaAdaylari(ie.k3_isemriid, k.split(',')).then(setAd).catch(() => setAd([])); }, [ie, k]);
  if (!ad.length) return null;
  return (
    <div className="consume">
      <b>Eksik malzeme başka partiye ayrılmış</b>
      <p className="muted small">Üretimi başlamamış partinin malzemesi bu iş emri için serbest bırakılabilir. O partinin G2 onayı geri alınır ve ayrılan bütün malzemesi serbest kalır.</p>
      <div className="chips">{ad.map(a => { const m = byId.get(a.malzeme); return <button key={a.ie.k3_isemriid + a.malzeme} className={sec === a ? 'on' : ''} onClick={() => setSec(a)}>{a.ie.k3_iseno} · {m?.k3_ad} · {fmtNum(a.miktar, 3)} {label(BIRIM, m?.k3_birim)} · başlangıç {fmtDate(a.ie.k3_plabas)}</button>; })}</div>
      {sec && <>
        <p className="warn small">{sec.ie.k3_iseno} yeniden G2 bekleyecek. Bu iş emri malzemeyi kendi G2 onayında ayırır.</p>
        <Field label="Gerekçe *"><input value={ger} onChange={e => setGer(e.target.value)} /></Field>
        <div className="actions"><button className="primary" disabled={busy || !ger.trim()} onClick={() => run(async () => { await aktar(sec.ie.k3_isemriid, ie.k3_isemriid, ger, me); setSec(null); setGer(''); onDone(); return `${sec.ie.k3_iseno} malzemesi serbest bırakıldı`; })}>Malzemeyi serbest bırak</button>
          <button className="link" disabled={busy} onClick={() => setSec(null)}>Vazgeç</button></div>
      </>}
    </div>
  );
}
