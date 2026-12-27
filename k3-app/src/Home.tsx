import { useEffect, useState } from 'react';
import { MENU, useNav, type PageId } from './App';
import { Icon } from './icons';
import { StatTile } from './charts';
import { kpis, loadSnapshot } from './kpi';
import { BIRIM, fmtNum, label } from './data';
import { karsiliksizlar, type Karsiliksiz } from './isler';
import { minimumUyarilari } from './malzemekural';
import { Badge, useMasters } from './ui';
import type { MinDurum } from './ihtiyac';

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
  const { malzeme, byId } = useMasters();
  const [min, setMin] = useState<MinDurum[] | null>(null);
  const [minErr, setMinErr] = useState('');
  useEffect(() => { minimumUyarilari(malzeme, byId).then(x => { setMin(x); setMinErr(''); }).catch(e => setMinErr((e as Error).message)); }, [malzeme, byId]);
  const [kar, setKar] = useState<Karsiliksiz[]>([]);
  const [karErr, setKarErr] = useState('');
  useEffect(() => { karsiliksizlar(byId).then(x => { setKar(x); setKarErr(''); }).catch(e => setKarErr((e as Error).message)); }, [byId]);
  const f = (v: number | null | undefined, d = 0) => (v == null ? '—' : v.toLocaleString('tr-TR', { maximumFractionDigits: d }));
  const count: Record<string, string> = k ? {
    teklif: `${k.acikTeklif} açık`, siparis: `${k.acikSiparis} açık`, malkabul: `${k.bekleyenSak} kalem bekliyor`,
    lot: `${k.hmSayisi} lot · ${k.karantina} karantina`, iz: `${k.urunSayisi} ürün ID`, rapor: '', isemri: `${k.acikIe} açık · ${k.geciken} gecikmiş`, uretim: k.hold ? `${k.hold} HOLD` : '', ncr: `${k.acikNcr} açık`, fqc: `${k.fqcN} tamamlandı`, fai: `${k.faiOnay} onaylı · ${k.faiAcik} açık`, capa: `${k.capaAcik} açık${k.capaGecikmis ? ` · ${k.capaGecikmis} gecikmiş` : ''}`, scar: `${k.scarAcik} açık${k.scarGecikmis ? ` · ${k.scarGecikmis} yanıt gecikmiş` : ''}`, sevk: `${k.sevkAcik} açık · OTD ${k.otd == null ? '—' : '%' + Math.round(k.otd)}`,
  } : {};
  return (
    <div className="page wide">
      <div className="hero">
        <div>
          <h1>K3 Teknoloji ERP</h1>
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
      {minErr && <div className="card err">Minimum stok kontrolü yapılamadı: {minErr}</div>}
      {karErr && <div className="card err">Ayrılan malzeme kontrolü yapılamadı: {karErr}</div>}
      {!!kar.length && <section className="card err"><h2>Ayrılan malzeme karşılıksız · {kar.length} kayıt</h2>
        <p className="muted small">Bu iş emirlerine ayrılan malzemenin uygun stoğu kalmadı: lot karantinaya alınmış, süresi iş bitmeden doluyor veya fire yazılmış olabilir.</p>
        <table className="follow"><thead><tr><th>İş emri</th><th>Malzeme</th><th>Karşılıksız miktar</th></tr></thead><tbody>{kar.map(x => { const m = byId.get(x.malzeme); return (
          <tr key={x.is.id + x.malzeme}><td><button className="link" onClick={() => go({ page: 'isemri', id: x.is.id })}>{x.is.ad}</button></td><td>{m?.k3_ad}<div className="muted small">{m?.k3_kod}</div></td><td><Badge text={`${fmtNum(x.miktar, 3)} ${label(BIRIM, m?.k3_birim)}`} tone="red" /></td></tr>); })}</tbody></table>
      </section>}
      {!!min?.length && <section className="card"><h2>Minimum stok uyarısı · {min.length} malzeme</h2>
        <table className="follow"><thead><tr><th>Malzeme</th><th>Kullanılabilir / minimum</th><th></th></tr></thead><tbody>{min.map(x => { const m = byId.get(x.id), b = label(BIRIM, m?.k3_birim); return (
          <tr key={x.id}><td><button className="link" onClick={() => go({ page: 'malzeme', id: x.id })}>{m?.k3_ad}</button><div className="muted small">{m?.k3_kod}</div></td>
            <td>{fmtNum(x.kullanilabilir, 3)} / {fmtNum(x.min, 3)} {b}<div className="muted small">{x.gelecek ? `${fmtNum(x.gelecek, 3)} ${b} yolda / kabulde` : 'Açık talep yok'}</div></td>
            <td>{x.talepGerek ? <button className="secondary" onClick={() => go({ page: 'satinalma', q: `new?malzeme=${x.id}` })}>Talep aç</button> : <Badge text="Yolda" tone="amber" />}</td></tr>); })}</tbody></table>
      </section>}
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
