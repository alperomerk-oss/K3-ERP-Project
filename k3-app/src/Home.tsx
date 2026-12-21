import { useEffect, useState } from 'react';
import { MENU, useNav, type PageId } from './App';
import { Icon } from './icons';
import { StatTile } from './charts';
import { kpis, loadSnapshot } from './kpi';

const DESC: Record<string, string> = {
  teklif: 'RFQ, teklif, revizyon ve kabul', siparis: 'Müşteri siparişleri, lotlar, ürün ID ve G1',
  malkabul: 'PO eşleşme, giriş kontrolü, HM lotu ve etiket', lot: 'Lot durumu, karantina, SKT, hareketler',
  iz: 'Ürün ID veya lottan zincirin tamamı', rapor: 'KPI\'lar, grafikler ve trendler',
  isemri: 'Siparişten iş emri, G2 kapısı, rota, yolculuk kartı', uretim: 'Adım başlat/bitir, lot okut, out-time, kür çevrimi, KK onayı', ncr: 'FR-QMS-002: karantina, acil önlem, MRB, CAPA kararı, yeniden muayene', fqc: 'FR-QMS-007: ölçüm, 10 maddelik liste, serbest bırakma ve sevk onayı', fai: 'FR-QMS-009 / AS9102, G3 ilk üretim kabulü', capa: 'FR-QMS-002-F02 / 8D: kök neden, plan, etkinlik doğrulaması', scar: 'FR-QMS-002-F04: tedarikçi yanıtı, doğrulama, ASL',
  sevk: 'FR-LOG-005/006, CoC (FR-QMS-013), koli etiketi, irsaliye', makine: 'Ekipman, DAQ, kalibrasyon takibi',
};

export default function Home() {
  const go = useNav();
  const [k, setK] = useState<ReturnType<typeof kpis> | null>(null);
  useEffect(() => { loadSnapshot().then(s => setK(kpis(s))).catch(() => setK(null)); }, []);
  const f = (v: number | null | undefined, d = 0) => (v == null ? '—' : v.toLocaleString('tr-TR', { maximumFractionDigits: d }));
  const count: Record<string, string> = k ? {
    teklif: `${k.acikTeklif} açık`, siparis: `${k.acikSiparis} açık`, malkabul: `${k.bekleyenSak} kalem bekliyor`,
    lot: `${k.hmSayisi} lot · ${k.karantina} karantina`, iz: `${k.urunSayisi} ürün ID`, rapor: '', isemri: `${k.acikIe} açık · ${k.geciken} gecikmiş`, uretim: k.hold ? `${k.hold} HOLD` : '', ncr: `${k.acikNcr} açık`, fqc: `${k.fqcN} tamamlandı`, fai: `${k.faiOnay} onaylı · ${k.faiAcik} açık`, capa: `${k.capaAcik} açık${k.capaGecikmis ? ` · ${k.capaGecikmis} gecikmiş` : ''}`, scar: `${k.scarAcik} açık${k.scarGecikmis ? ` · ${k.scarGecikmis} yanıt gecikmiş` : ''}`, sevk: `${k.sevkAcik} açık · OTD ${k.otd == null ? '—' : '%' + Math.round(k.otd)}`,
  } : {};
  return (
    <div className="page wide">
      <div className="hero">
        <div>
          <h1>K3 İzlenebilirlik</h1>
          <p>Talepten sevkiyata 11 adımlık zincir. Her kayıt kim, ne zaman bilgisiyle saklanır.</p>
        </div>
        <button className="primary" onClick={() => go({ page: 'iz' })}><Icon name="search" size={18} /> Ürün veya lot sorgula</button>
      </div>
      <div className="stat-row">
        <StatTile label="Açık teklif" value={f(k?.acikTeklif)} sub={k ? `Kazanma ${f(k.kazanma)}%` : undefined} onClick={() => go({ page: 'teklif' })} />
        <StatTile label="G1 bekleyen sipariş" value={f(k?.g1Bekleyen)} sub={k ? `${k.acikSiparis} açık sipariş` : undefined} onClick={() => go({ page: 'siparis' })} />
        <StatTile label="Karantinadaki lot" value={f(k?.karantina)} sub={k ? `${k.hmSayisi} HM lotu` : undefined} onClick={() => go({ page: 'lot' })} />
        <StatTile label="İz zinciri eksiksizliği" value={f(k?.izZinciri, 1)} unit="%" target="%100" onClick={() => go({ page: 'rapor' })} />
      </div>
      {MENU.slice(1).map(g => (
        <section key={g.title} className="tile-group">
          <h2>{g.title}</h2>
          <div className="tiles">
            {g.items.map(i => (
              <button key={i.id} className={`tile ${i.soon ? 'soon' : ''}`} disabled={i.soon} onClick={() => go({ page: i.id as PageId })}>
                <span className="tile-icon"><Icon name={i.icon} size={26} /></span>
                <span className="tile-text"><b>{i.label}</b><span>{DESC[i.id]}</span></span>
                <span className="tile-meta">{i.soon ? 'Yakında' : count[i.id]}</span>
              </button>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}
