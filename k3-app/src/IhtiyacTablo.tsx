// Malzeme ihtiyacı tablosu: sipariş ve iş emri ekranlarında ortak. Veri: bomkural.ts siparisIhtiyaci / isemriIhtiyaci.
import { BIRIM, fmtNum, label, type Rec } from './data';
import { Badge, useMasters } from './ui';
import { useNav } from './App';
import type { Ihtiyac } from './bomkural';

export function IhtiyacTablo({ veri, onTalep }: { veri: Ihtiyac; onTalep?: () => void }) {
  const { byId } = useMasters();
  const go = useNav();
  const eksik = veri.satirlar.some(s => s.eksik > 0);
  const bomAc = (k: Rec) => go({ page: 'bom', q: `new?${new URLSearchParams({ musteri: k._musteri ?? '', parca: k.k3_musteriparcano ?? '', rev: k.k3_teknikresimrev ?? '' })}` });
  return (
    <>
      <div className="table-wrap"><table className="fit">
        <thead><tr><th>Malzeme</th><th>İhtiyaç</th><th>Kullanılabilir</th><th>Gelecek</th><th>Eksik</th></tr></thead>
        <tbody>
          {veri.satirlar.map((s, i) => { const m = byId.get(s.malzeme), b = label(BIRIM, m?.k3_birim); return (
            <tr key={`${s.malzeme}-${i}`}>
              <td><b>{m?.k3_ad}</b><div className="muted small">{m?.k3_kod}{s.kritik ? ' · KRİTİK' : ''}{s.alternatif.length ? ` · muadil: ${s.alternatif.map(a => byId.get(a)?.k3_ad).filter(Boolean).join(', ')}` : ''}</div></td>
              <td data-l="İhtiyaç: ">{fmtNum(s.miktar, 3)} {b}</td><td data-l="Kullanılabilir: ">{fmtNum(s.kullanilabilir, 3)}</td><td data-l="Gelecek: ">{fmtNum(s.gelecek, 3)}</td>
              <td data-l="Eksik: ">{s.eksik > 0 ? <Badge text={`${fmtNum(s.eksik, 3)} ${b}`} tone="red" /> : <span className="muted">—</span>}</td>
            </tr>); })}
          {veri.bomsuz.map((k, i) => <tr key={k.k3_sipariskalemiid ?? i}><td colSpan={5}><Badge text="BOM yok" tone="red" /> {k.k3_musteriparcano || 'Parça no yazılmamış'} {k.k3_teknikresimrev} · {fmtNum(k.k3_miktar)} adet — ihtiyacı hesaplanamadı. {k.k3_musteriparcano && <button className="link" onClick={() => bomAc(k)}>BOM hazırla</button>}</td></tr>)}
          {!veri.satirlar.length && !veri.bomsuz.length && <tr><td colSpan={5} className="muted">Açık malzeme ihtiyacı yok.</td></tr>}
        </tbody>
      </table></div>
      <div className="actions"><span className="muted small">Stok siparişe ayrılmaz; miktarlar şirket genelidir. Gelecek: açık talep ve siparişler ile kabul bekleyen lotlar.</span>
        {eksik && onTalep && <button className="secondary" onClick={onTalep}>Eksikler için talep aç</button>}</div>
    </>
  );
}
