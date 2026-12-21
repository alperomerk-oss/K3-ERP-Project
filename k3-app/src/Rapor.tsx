// KPI panosu (K3-SUR-001). Indicators available from today's data; production/quality KPIs arrive with those modules.
import { useEffect, useState } from 'react';
import { C, KALITE, KOK_KATEGORI, label, NCR_KARAR, NCR_KAYNAK, ref, TEKLIF_DURUM, ISEMRI_DURUM } from './data';
import { BarList, ChartCard, SERIES, STATUS, StackedColumns, StatTile } from './charts';
import { kpis, lastMonths, loadSnapshot, type Snapshot } from './kpi';
import { useMasters } from './ui';
import { SoonCard } from './App';

const f = (v: number | null | undefined, d = 0) => (v == null ? '—' : v.toLocaleString('tr-TR', { maximumFractionDigits: d }));

export default function Rapor() {
  const { byId } = useMasters();
  const [s, setS] = useState<Snapshot | null>(null);
  const [err, setErr] = useState('');
  const [months, setMonths] = useState(6);
  useEffect(() => { loadSnapshot().then(setS).catch(e => setErr(e.message)); }, []);
  if (err) return <div className="page wide"><div className="card err">{err}</div></div>;
  if (!s) return <div className="page wide"><div className="loading">Rapor hazırlanıyor…</div></div>;
  const k = kpis(s);

  // Offer funnel by status
  const funnel = TEKLIF_DURUM.map((t, i) => ({ label: t, value: s.teklif.filter(x => x.k3_durum === C(i)).length })).filter(r => r.value > 0);
  // Receipt lots per month: accepted vs rejected
  const ms = lastMonths(months);
  const mkById = new Map(s.mk.map(m => [m.k3_malkabulid, m]));
  const monthOf = (r: { createdon?: string }) => r.createdon?.slice(0, 7);
  const kabulM = ms.map(m => s.mkk.filter(x => monthOf(x) === m.key && x.k3_karar !== C(3)).length);
  const retM = ms.map(m => s.mkk.filter(x => monthOf(x) === m.key && x.k3_karar === C(3)).length);
  // Reject rate per supplier
  const bySup = new Map<string, { n: number; ret: number }>();
  for (const x of s.mkk) {
    const sup = ref(mkById.get(ref(x, 'k3_malkabul')) ?? {}, 'k3_tedarikci'); if (!sup) continue;
    const e = bySup.get(sup) ?? { n: 0, ret: 0 }; e.n++; if (x.k3_karar === C(3)) e.ret++; bySup.set(sup, e);
  }
  const supRows = [...bySup.entries()].map(([id, e]) => ({ label: byId.get(id)?.k3_ad ?? '—', value: (100 * e.ret) / e.n, note: `${e.ret}/${e.n} lot` })).sort((a, b) => b.value - a.value);
  // HM lot quality status (status colours always shown with their label)
  const tone = [STATUS.warning, STATUS.good, STATUS.critical, STATUS.serious];
  const lotRows = KALITE.map((t, i) => ({ label: t, value: s.hm.filter(h => h.k3_kalitedurumu === C(i)).length, color: tone[i] }));
  // Product IDs per customer
  const byCust = new Map<string, number>();
  for (const u of s.urun) { const c = ref(u, 'k3_musteri'); if (c) byCust.set(c, (byCust.get(c) ?? 0) + 1); }
  const custRows = [...byCust.entries()].map(([id, n]) => ({ label: `${byId.get(id)?.k3_kod} ${byId.get(id)?.k3_ad}`, value: n })).sort((a, b) => b.value - a.value).slice(0, 8);

  // Production
  const ieTone = [STATUS.warning, SERIES[0], SERIES[0], STATUS.critical, STATUS.good, STATUS.good, '#9aa5b1'];
  const nc = s.ncr.filter(n => n.k3_durum !== C(6));
  const cnt = (arr: string[], fld: string) => arr.map((t, i) => ({ label: t, value: nc.filter(n => n[fld] === C(i)).length })).filter(x => x.value > 0).sort((a, b) => b.value - a.value);
  const ncrKay = cnt(NCR_KAYNAK, 'k3_kaynak'), ncrKok = cnt(KOK_KATEGORI, 'k3_kokkategori'), ncrKar = cnt(NCR_KARAR, 'k3_karar');
  const ieRows = ISEMRI_DURUM.map((t, i) => ({ label: t, value: s.ie.filter(x => x.k3_durum === C(i)).length, color: ieTone[i] })).filter(x => x.value > 0);
  const byOp = new Map<string, number[]>();
  for (const o of s.ops) if (o.k3_durum === C(3) && o.k3_suredk != null) byOp.set(o.k3_ad, [...(byOp.get(o.k3_ad) ?? []), o.k3_suredk]);
  const opRows = [...byOp.entries()].map(([ad, v]) => ({ label: ad, value: v.reduce((a, b) => a + b, 0) / v.length, note: `${v.length} kayıt` })).sort((a, b) => b.value - a.value).slice(0, 8);
  const otRows = s.hm.map(h => { const mz = byId.get(ref(h, 'k3_malzeme') ?? ''); const lim = (mz?.k3_outtimelimitsaat ?? 0) * 60; return lim && h.k3_kalitedurumu === C(1) ? { label: `${h.k3_hmlotno} · ${mz?.k3_ad}`, value: (100 * (h.k3_outtimedakika ?? 0)) / lim, note: `${h.k3_outtimedakika ?? 0} / ${lim} dk` } : null; })
    .filter((x): x is { label: string; value: number; note: string } => !!x).sort((a, b) => b.value - a.value).slice(0, 8)
    .map(x => ({ ...x, color: x.value >= 100 ? STATUS.critical : x.value >= 80 ? STATUS.warning : STATUS.good }));

  return (
    <div className="page wide">
      <div className="page-head"><h1>KPI panosu</h1>
        <div className="chips">{[3, 6, 12].map(n => <button key={n} className={months === n ? 'on' : ''} onClick={() => setMonths(n)}>Son {n} ay</button>)}</div>
      </div>
      <div className="stat-row">
        <StatTile label="İz zinciri eksiksizliği" value={f(k.izZinciri, 1)} unit="%" sub={`${k.izN} kayıt`} target="%100" />
        <StatTile label="Teklif kazanma oranı" value={f(k.kazanma)} unit="%" sub={`${k.kabul} kabul · ${k.ret} ret`} />
        <StatTile label="Tedarikçi lot ret oranı" value={f(k.lotRet, 1)} unit="%" sub={`${k.lotN} lot kontrol edildi`} />
        <StatTile label="PO eşleşme uygunluğu" value={f(k.eslesme)} unit="%" sub={`${k.teyitEksik} SA'da teyit eksik`} />
      </div>
      <h2>Kalite</h2>
      <div className="stat-row">
        <StatTile label="Açık NCR" value={f(k.acikNcr)} sub={`${k.majorNcr} majör · ${k.mrbBekleyen} MRB / müşteri kararı bekliyor`} />
        <StatTile label="NCR ortalama kapanış" value={f(k.ncrKapanis, 1)} unit="gün" sub={`${k.ncrKapaliN} kapanan NCR`} target="≤ 10 iş günü" />
        <StatTile label="Rework / hurda kararı oranı" value={f(k.ncrRwHurda, 1)} unit="%" sub="Karar verilmiş NCR içinde (QP-QMS-005)" target="≤ %3" />
        <StatTile label="Müşteriye ulaşan uygunsuzluk" value={f(k.ncrMusteri)} sub="Müşteri iadesi / sevk edilmiş ürün NCR" target="0" />
        <StatTile label="Final muayene ilk geçiş onay oranı" value={f(k.fqcFpy, 1)} unit="%" sub={`${k.fqcN} tamamlanan muayene (QP-QUA-003)`} target="≥ %95" />
        <StatTile label="Onaylı FAI" value={f(k.faiOnay)} sub={`${k.faiAcik} FAI hazırlanıyor / onayda`} />
      </div>
      <h2>CAPA ve tedarikçi (QP-QMS-004 §11)</h2>
      <div className="stat-row">
        <StatTile label="Açık CAPA" value={f(k.capaAcik)} sub={`${k.capaP1} P1 · ${k.capaN} toplam`} />
        <StatTile label="Süresi geçmiş açık CAPA" value={f(k.capaGecikmis)} sub="Hedef kapatma tarihi geçmiş" target="0" />
        <StatTile label="Zamanında kapatma oranı" value={f(k.capaZamaninda)} unit="%" sub={`${k.capaKapaliN} kapanan CAPA`} target="≥ %85" />
        <StatTile label="Ortalama kapatma (P1 / P2)" value={`${f(k.capaP1Gun)} / ${f(k.capaP2Gun)}`} unit="gün" sub="Açılıştan kapanışa" target="P1 ≤ 30 · P2 ≤ 45" />
        <StatTile label="Tekrarlayan uygunsuzluk" value={f(k.capaTekrar)} sub="Aynı kök neden, 6 ay içinde" target="0" />
        <StatTile label="Açık SCAR" value={f(k.scarAcik)} sub={`${k.scarGecikmis} yanıt gecikmiş · ${k.scarEtkinDegil} etkin değil`} />
      </div>
      <div className="chart-grid">
        <ChartCard title="NCR tespit yeri" sub="İptal edilenler hariç, tüm NCR'ler" table={{ head: ['Tespit yeri', 'NCR'], rows: ncrKay.map(x => [x.label, x.value]) }}>
          {ncrKay.length ? <BarList rows={ncrKay.map(x => ({ ...x, color: SERIES[0] }))} /> : <p className="muted">Henüz NCR yok.</p>}
        </ChartCard>
        <ChartCard title="NCR kök neden kategorisi" sub="MRB ön değerlendirmesi; ayrıntılı analiz CAPA formunda" table={{ head: ['Kategori', 'NCR'], rows: ncrKok.map(x => [x.label, x.value]) }}>
          {ncrKok.length ? <BarList rows={ncrKok.map(x => ({ ...x, color: SERIES[1] }))} /> : <p className="muted">Henüz kök neden analizi yok.</p>}
        </ChartCard>
        <ChartCard title="MRB kararları" sub="Karar verilmiş NCR'ler" table={{ head: ['Karar', 'NCR'], rows: ncrKar.map(x => [x.label, x.value]) }}>
          {ncrKar.length ? <BarList rows={ncrKar.map(x => ({ ...x, color: SERIES[2] }))} /> : <p className="muted">Henüz MRB kararı yok.</p>}
        </ChartCard>
      </div>
      <h2>Üretim</h2>
      <div className="stat-row">
        <StatTile label="İlk seferde doğru (FPY)" value={f(k.fpy, 1)} unit="%" sub={`${k.uretilen} ürün · ${k.bitenIe} iş emri`} />
        <StatTile label="Hurda oranı" value={f(k.hurda, 1)} unit="%" sub={`${k.uretilen} üretilen ürün ID`} />
        <StatTile label="Açık iş emri" value={f(k.acikIe)} sub={`${k.geciken} gecikmiş`} />
        <StatTile label="HOLD'daki iş emri" value={f(k.hold)} sub="Kalite kararı bekliyor" />
      </div>
      <div className="chart-grid">
        <ChartCard title="İş emri durumu" sub="Tüm iş emirleri" table={{ head: ['Durum', 'Adet'], rows: ieRows.map(x => [x.label, x.value]) }}>
          {ieRows.length ? <BarList rows={ieRows} /> : <p className="muted">Henüz iş emri yok.</p>}
        </ChartCard>
        <ChartCard title="Out-time kullanımı" sub="Kabul durumundaki lotlar, limitin yüzdesi" table={{ head: ['Lot', '%', 'Süre'], rows: otRows.map(x => [x.label, f(x.value, 1), x.note]) }}>
          {otRows.length ? <BarList rows={otRows} max={100} fmt={v => `${f(v, 0)}%`} /> : <p className="muted">Out-time limiti tanımlı lot yok.</p>}
        </ChartCard>
        <ChartCard title="Ortalama operasyon süresi" sub="Tamamlanan adımlar, dakika" table={{ head: ['Operasyon', 'Ort. dk', 'Kayıt'], rows: opRows.map(x => [x.label, f(x.value, 0), x.note]) }}>
          {opRows.length ? <BarList rows={opRows.map(x => ({ ...x, color: SERIES[0] }))} fmt={v => `${f(v, 0)} dk`} /> : <p className="muted">Henüz tamamlanmış adım yok.</p>}
        </ChartCard>
      </div>
      <h2>Sevkiyat (QP-LOG-002)</h2>
      <div className="stat-row">
        <StatTile label="Zamanında teslimat (OTD)" value={f(k.otd)} unit="%" sub={`${k.otdN} vadesi gelen sipariş kalemi`} target="≥ %95" />
        <StatTile label="Sevke hazır, sevk edilmemiş" value={f(k.sevkeHazir)} sub="Serbest bırakılmış ürün ID" />
        <StatTile label="Açık sevkiyat" value={f(k.sevkAcik)} sub={`${k.sevkEdilen} sevk edildi`} />
      </div>
      <h2>Satış, tedarik ve izlenebilirlik</h2>
      <div className="chart-grid">
        <ChartCard title="Mal kabul lotları" sub={`Aylara göre kabul ve ret, son ${months} ay`}
          table={{ head: ['Ay', 'Kabul', 'Ret'], rows: ms.map((m, i) => [m.label, kabulM[i], retM[i]]) }}>
          <StackedColumns cats={ms.map(m => m.label)} series={[{ name: 'Kabul', color: SERIES[0], values: kabulM }, { name: 'Ret (karantina)', color: SERIES[1], values: retM }]} />
        </ChartCard>
        <ChartCard title="Teklif durumu" sub="Tüm teklifler, duruma göre" table={{ head: ['Durum', 'Adet'], rows: funnel.map(r => [r.label, r.value]) }}>
          <BarList rows={funnel} />
        </ChartCard>
        <ChartCard title="Tedarikçiye göre lot ret oranı" sub="Ret edilen lot / kontrol edilen lot" table={{ head: ['Tedarikçi', 'Ret %', 'Lot'], rows: supRows.map(r => [r.label, f(r.value, 1), r.note]) }}>
          <BarList rows={supRows} max={100} fmt={v => `%${f(v, 1)}`} />
        </ChartCard>
        <ChartCard title="Hammadde lotlarının kalite durumu" sub="Renk her zaman durum adıyla birlikte" table={{ head: ['Durum', 'Lot'], rows: lotRows.map(r => [r.label, r.value]) }}>
          <BarList rows={lotRows} />
        </ChartCard>
        <ChartCard title="Müşteriye göre tahsis edilen ürün ID" sub="İlk 8 müşteri" table={{ head: ['Müşteri', 'Ürün ID'], rows: custRows.map(r => [r.label, r.value]) }}>
          <BarList rows={custRows} />
        </ChartCard>
        <section className="chart-card">
          <header><div><h3>Sıradaki göstergeler</h3><p>K3-SUR-001'deki diğer göstergeler, ilgili modüller kurulunca dolacak</p></div></header>
          <div className="soon-list">
            <SoonCard title="Ekipman kullanılabilirliği (OEE)">Makineler modülüyle: duruş ve bakım kayıtları.</SoonCard>
          </div>
        </section>
      </div>
      <p className="muted small">Kaynak: Dataverse, sayfa açıldığı andaki veriler. Teklif ret/kabul oranı yalnız sonuçlanmış teklifleri kapsar. Üretimde yalnız "{label(KALITE, C(1))}" durumundaki, SKT'si ve out-time'ı geçmemiş lotlar kullanılabilir. FPY = kabul edilen ürün ID / üretilen (tamamlanan iş emirleri).</p>
    </div>
  );
}
