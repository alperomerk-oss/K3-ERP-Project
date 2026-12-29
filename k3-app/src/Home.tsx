import { useEffect, useState } from 'react';
import { MENU, useNav, type PageId } from './App';
import { Icon } from './icons';
import { StatTile } from './charts';
import { kpis, loadSnapshot } from './kpi';
import { BIRIM, fmtDate, fmtNum, label } from './data';
import { planOku, type Plan } from './isler';
import { Badge, useMasters } from './ui';

const DESC: Record<string, string> = {
  operasyon: 'Üretim adımları: iş talimatı, KK onayı, malzeme, kür, KKD', kalip: 'Kalıp kartları ve bakım takibi',
  plan: 'Açık işlerin malzeme eksiği, minimum stok ve talep önerisi',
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
  const [plan, setPlan] = useState<Plan | null>(null);
  const [planErr, setPlanErr] = useState('');
  useEffect(() => { planOku(malzeme, byId).then(x => { setPlan(x); setPlanErr(''); }).catch(e => setPlanErr((e as Error).message)); }, [malzeme, byId]);
  const kar = plan?.karsiliksiz ?? [], uyari = (plan?.satirlar ?? []).filter(s => s.oneri > 0 || s.gec.length || s.minAlti).sort((a, b) => (a.ilkEksik ?? '9').localeCompare(b.ilkEksik ?? '9'));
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
      {planErr && <div className="card err">Malzeme kontrolü yapılamadı: {planErr}</div>}
      {!!kar.length && <section className="card err"><h2>Ayrılan malzeme karşılıksız · {kar.length} kayıt</h2>
        <p className="muted small">Bu iş emirlerine ayrılan malzemenin uygun stoğu kalmadı: lot karantinaya alınmış, süresi iş bitmeden doluyor veya fire yazılmış olabilir.</p>
        <table className="follow"><thead><tr><th>İş emri</th><th>Malzeme</th><th>Karşılıksız miktar</th></tr></thead><tbody>{kar.map(x => { const m = byId.get(x.malzeme); return (
          <tr key={x.is.id + x.malzeme}><td><button className="link" onClick={() => go({ page: 'isemri', id: x.is.id })}>{x.is.ad}</button></td><td>{m?.k3_ad}<div className="muted small">{m?.k3_kod}</div></td><td><Badge text={`${fmtNum(x.miktar, 3)} ${label(BIRIM, m?.k3_birim)}`} tone="red" /></td></tr>); })}</tbody></table>
      </section>}
      {!!uyari.length && <section className="card"><div className="row-main"><h2>Malzeme uyarısı · {uyari.length} malzeme</h2><button className="link" onClick={() => go({ page: 'plan' })}>Malzeme planı →</button></div>
        <table className="follow"><thead><tr><th>Malzeme</th><th>Neden</th><th></th></tr></thead><tbody>{uyari.slice(0, 8).map(s => { const m = byId.get(s.malzeme), b = label(BIRIM, m?.k3_birim); return (
          <tr key={s.malzeme}><td><button className="link" style={{ textAlign: 'left', padding: 0 }} onClick={() => go({ page: 'plan', id: s.malzeme })}>{m?.k3_ad}</button><div className="muted small">{m?.k3_kod}</div></td>
            <td>{[s.eksik > 0 && `Eksik ${fmtNum(s.eksik, 3)} ${b}${s.ilkEksik ? `, başlangıç ${fmtDate(s.ilkEksik)}` : ''}`, s.minAlti && `Minimum stok: işlerden kalan ${fmtNum(s.minKalan, 3)} / ${fmtNum(s.min, 3)} ${b}`].filter(Boolean).join(' · ')}
              {s.gec.map((g, n) => <div key={n} className="warn small">{fmtNum(g.miktar, 3)} {b} {g.tarih ? `geç geliyor: ${fmtDate(g.tarih)}` : 'için geliş tarihi yok'} · {g.no}</div>)}</td>
            <td>{s.oneri > 0 && !s.pasif ? <button className="secondary" onClick={() => go({ page: 'satinalma', q: `new?plan=${s.malzeme}` })}>{fmtNum(s.oneri, 3)} {b} talep aç</button> : <Badge text={s.pasif ? 'Pasif malzeme' : s.gec.length ? 'Geç geliyor' : s.yolda ? 'Yolda' : 'Talep açılmış'} tone="amber" />}</td></tr>); })}</tbody></table>
        {uyari.length > 8 && <p className="muted small">{uyari.length - 8} malzeme daha malzeme planında.</p>}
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
