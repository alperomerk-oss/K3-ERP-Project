// Work-order quality panel: G3 (FAI), final inspection records and NCRs, with shortcuts to open them.
import { useEffect, useState } from 'react';
import { C, FAI_DURUM, FQC_DURUM, FQC_SONUC, fmtDate, get, label, list, NCR_DURUM, NCR_KARAR, ref, SET, type Rec } from './data';
import { Badge, useAction, useMe } from './ui';
import { useNav } from './App';
import { ncrTone } from './Ncr';
import { faiTone } from './Fai';
import { startFqc } from './kalite';
import { g3Kontrol } from './partikural';

export default function KaliteIe({ ie }: { ie: Rec }) {
  const go = useNav();
  const me = useMe();
  const { busy, run } = useAction();
  const [x, setX] = useState<{ fai?: Rec; fqc: Rec[]; ncr: Rec[]; g3?: string } | null>(null);
  useEffect(() => {
    const id = ie.k3_isemriid;
    Promise.all([
      ref(ie, 'k3_fai') ? get(SET.fai, ref(ie, 'k3_fai')!, ['k3_faiid', 'k3_faino', 'k3_durum', 'k3_onayzamani']) : Promise.resolve(undefined),
      list(SET.muayene, { filter: `_k3_isemri_value eq ${id}`, orderBy: ['createdon desc'] }),
      list(SET.ncr, { filter: `_k3_isemri_value eq ${id}`, orderBy: ['createdon desc'] }),
      ie.k3_faigerekli && !ref(ie, 'k3_fai') ? g3Kontrol(ie) : Promise.resolve(undefined),
    ]).then(([fai, fqc, ncr, g3]) => setX({ fai, fqc, ncr, g3: g3?.hata })).catch(() => setX({ fqc: [], ncr: [] }));
  }, [ie]);
  if (!x) return null;
  const openNcr = x.ncr.filter(n => n.k3_durum < C(5));
  const g3ok = !ie.k3_faigerekli || x.fai?.k3_durum === C(3);
  const canFqc = [C(2), C(4)].includes(ie.k3_durum);
  return (
    <section className="card">
      <h2>Kalite · G3 / FQC / NCR</h2>
      <div className="q-grid">
        <div className={`q-box ${g3ok ? 'ok' : 'bad'}`}>
          <b>G3 · İlk parça (FAI)</b>
          {!ie.k3_faigerekli && !x.fai ? <span className="small">Bu parça / revizyon için geçerli FAI var veya gerekmiyor.</span>
            : x.fai ? <span className="small"><button className="link" onClick={() => go({ page: 'fai', id: x.fai!.k3_faiid })}>{x.fai.k3_faino}</button> <Badge text={label(FAI_DURUM, x.fai.k3_durum)} tone={faiTone(x.fai.k3_durum)} /></span>
            : x.g3 ? <span className="small">{x.g3}</span>
            : <span className="small">FAI gerekli, henüz başlatılmadı. Onaylanmadan ürün serbest bırakılamaz.</span>}
          {ie.k3_faigerekli && !x.g3 && (!x.fai || [C(4), C(5)].includes(x.fai.k3_durum)) && <button className="secondary" onClick={() => go({ page: 'fai', q: `new?ie=${ie.k3_isemriid}` })}>FAI başlat</button>}
        </div>
        <div className={`q-box ${x.fqc.some(m => m.k3_durum === C(1)) ? 'ok' : ''}`}>
          <b>Final muayene (FQC)</b>
          {x.fqc.length ? x.fqc.map(m => <span key={m.k3_muayeneid} className="small"><button className="link" onClick={() => go({ page: 'fqc', id: m.k3_muayeneid })}>{m.k3_muayeneno}</button> {m.k3_durum === C(1) ? label(FQC_SONUC, m.k3_sonuc) : label(FQC_DURUM, m.k3_durum)}</span>) : <span className="small muted">Muayene yok.</span>}
          {canFqc && !x.fqc.some(m => m.k3_durum === C(0)) && <button className="secondary" disabled={busy} onClick={() => run(async () => { const id = await startFqc(ie, me); go({ page: 'fqc', id }); })}>Muayene başlat</button>}
        </div>
        <div className={`q-box ${openNcr.length ? 'bad' : 'ok'}`}>
          <b>Uygunsuzluk (NCR)</b>
          {x.ncr.length ? x.ncr.map(n => <span key={n.k3_ncrid} className="small"><button className="link" onClick={() => go({ page: 'ncr', id: n.k3_ncrid })}>{n.k3_ncrno}</button> <Badge text={label(NCR_DURUM, n.k3_durum)} tone={ncrTone(n.k3_durum)} />{n.k3_karar != null && ` ${label(NCR_KARAR, n.k3_karar)}`}<span className="muted"> · {n.k3_urunler ?? ''} {fmtDate(n.k3_tespit?.slice(0, 10))}</span></span>) : <span className="small muted">NCR yok.</span>}
          {ie.k3_durum < C(5) && <button className="secondary" onClick={() => go({ page: 'ncr', q: `new?ie=${ie.k3_isemriid}` })}>NCR aç</button>}
        </div>
      </div>
    </section>
  );
}
