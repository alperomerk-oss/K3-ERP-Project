// Malzeme durumu tablosu: sipariş ve iş emri ekranlarında ortak. Veri: isler.ts siparisIhtiyaci / isemriIhtiyaci.
import { BIRIM, fmtDate, fmtNum, label, type Rec } from './data';
import { Badge, useMasters } from './ui';
import { useNav } from './App';
import type { Ihtiyac } from './isler';
import type { YolNotu } from './planlama';

export const yolMetni = (n: YolNotu, bas?: string) => n.tur === 'kabul' ? 'Kabul bekliyor' : n.tur === 'sa' ? (n.kapsar ? `Yolda, ${fmtDate(n.tarih)}` : n.tarih ? `Geç geliyor, ${fmtDate(n.tarih)}${bas ? ` (başlangıç ${fmtDate(bas)})` : ''}` : 'Yolda, geliş tarihi yok')
  : n.tur === 'saHazir' ? 'Sipariş tedarikçiye gönderilmedi' : n.tur === 'onayli' ? 'Talepte, siparişe dönmedi' : 'Talep hazırlanıyor';

export function IhtiyacTablo({ veri, onTalep }: { veri: Ihtiyac; onTalep?: () => void }) {
  const { byId } = useMasters();
  const go = useNav();
  const alinacak = veri.satirlar.some(s => s.alinacak > 0);
  const bomAc = (k: Rec) => go({ page: 'bom', q: `new?${new URLSearchParams({ musteri: k._musteri ?? '', parca: k.k3_musteriparcano ?? '' })}` });
  return (
    <>
      {veri.g1Yok && <p className="warn small">G1 onayı verilmedi: bu iş malzeme sırasına girmedi. Tablo, onay bugün verilirse oluşacak durumu gösterir.</p>}
      {veri.tarihYok && veri.satirlar.length > 0 && <p className="warn small">Üretim başlangıcı girilmedi; sıralamada termin kullanıldı.</p>}
      <div className="table-wrap"><table className="fit">
        <thead><tr><th>Malzeme</th><th>İhtiyaç</th><th>Ayrılan</th><th>Serbest stoktan</th><th>Yolda</th><th>Eksik</th></tr></thead>
        <tbody>
          {veri.satirlar.map((s, i) => { const m = byId.get(s.malzeme), b = label(BIRIM, m?.k3_birim); const not = (kapsar: boolean) => s.notlar.filter(n => n.kapsar === kapsar).map((n, j) => <div key={j} className="muted small">{fmtNum(n.miktar, 3)} {b}: {yolMetni(n, veri.tarih)}{n.no ? ` · ${n.no}` : ''}</div>); return (
            <tr key={`${s.malzeme}-${i}`}>
              <td><b>{m?.k3_ad}</b><div className="muted small">{m?.k3_kod}{s.kritik ? ' · KRİTİK' : ''}{s.alternatif.length ? ` · muadil: ${s.alternatif.map(a => byId.get(a)?.k3_ad).filter(Boolean).join(', ')}` : ''}</div></td>
              <td data-l="İhtiyaç: ">{fmtNum(s.miktar, 3)} {b}</td><td data-l="Ayrılan: ">{fmtNum(s.ayrilan, 3)}</td><td data-l="Serbest stoktan: ">{fmtNum(s.stok, 3)}</td><td data-l="Yolda: ">{fmtNum(s.yolda, 3)}{not(true)}</td>
              <td data-l="Eksik: ">{s.eksik > 0 ? <Badge text={`${fmtNum(s.eksik, 3)} ${b}`} tone="red" /> : <span className="muted">—</span>}{not(false)}{s.eksik > 0 && s.lotlar.length > 0 && <div className="muted small">Uygun lot var ({s.lotlar.join(', ')}) ama bu işin eksiğini karşılamıyor: miktarı yetersiz, başlangıcı daha erken işlere sayılmış veya son kullanma tarihi iş bitmeden doluyor.</div>}</td>
            </tr>); })}
          {veri.bomsuz.map((k, i) => <tr key={k.k3_sipariskalemiid ?? i}><td colSpan={6}><Badge text="BOM yok" tone="red" /> {k.k3_musteriparcano || 'Parça no yazılmamış'} {k.k3_teknikresimrev} · {fmtNum(k.k3_miktar)} adet — ihtiyacı hesaplanamadı. {k.k3_musteriparcano && <button className="link" onClick={() => bomAc(k)}>BOM hazırla</button>}</td></tr>)}
          {!veri.satirlar.length && !veri.bomsuz.length && <tr><td colSpan={6} className="muted">Açık malzeme ihtiyacı yok.</td></tr>}
        </tbody>
      </table></div>
      <div className="actions"><span className="muted small">Stok, üretimi erken başlayan işe önce verilir; aynı miktar iki işe sayılmaz. G2 verilince miktar bu iş emrine ayrılır. Yolda: başlangıca yetişen miktar.</span>
        {alinacak && onTalep && !veri.g1Yok && <button className="secondary" onClick={onTalep}>Eksikler için talep aç</button>}</div>
    </>
  );
}
