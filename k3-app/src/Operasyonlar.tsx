// Operasyon bakım ekranı (ana veri): iş emri adımlarının tanımları. Kurallar operasyonkural.ts.
import { useCallback, useEffect, useState } from 'react';
import { ISTASYON_TUR, label, list, SET, type Rec } from './data';
import { Badge, Choice, Field, useAction, YesNo } from './ui';
import { DataGrid, type Col } from './grid';
import { acikIsEmri, bosOp, isaretDegisti, opFormu, saveOp, type OpForm } from './operasyonkural';

export default function Operasyonlar() {
  const [rows, setRows] = useState<Rec[] | null>(null);
  const [sec, setSec] = useState<Rec | 'yeni' | null>(null);
  const [err, setErr] = useState('');
  const load = useCallback(() => list(SET.operasyon, { orderBy: ['k3_sira asc'] }).then(setRows).catch(e => setErr((e as Error).message)), []);
  useEffect(() => { load(); }, [load]);
  if (sec) return <Duzenle rec={sec === 'yeni' ? undefined : sec} sira={Math.min(999, Math.max(0, ...(rows ?? []).map(o => o.k3_sira ?? 0)) + 10)} onDone={() => { setSec(null); load(); }} />;
  const cols: Col<Rec>[] = [
    { key: 's', title: 'Sıra', value: r => r.k3_sira ?? 0, align: 'right' },
    { key: 'ad', title: 'Operasyon', value: r => r.k3_ad, filter: 'text', hideMobileLabel: true, render: r => <><b>{r.k3_ad}</b><div className="muted small">{r.k3_wi || 'İş talimatı yazılmamış'}</div></> },
    { key: 'i', title: 'İstasyon türü', value: r => label(ISTASYON_TUR, r.k3_istasyonturu), filter: 'select' },
    { key: 'o', title: 'Özellik', value: r => [r.k3_kkonay && 'KK onayı', r.k3_malzeme && 'Malzeme', r.k3_kur && 'Kür'].filter(Boolean).join(', '), render: r => <>{r.k3_kkonay && <Badge text="KK onayı" tone="amber" />} {r.k3_malzeme && <Badge text="Malzeme" tone="blue" />} {r.k3_kur && <Badge text="Kür" tone="red" />}</> },
    { key: 'k', title: 'KKD', value: r => r.k3_kkd ?? '', filter: 'text' },
  ];
  return (
    <div className="page wide">
      <div className="page-head"><div><h1>Operasyonlar</h1><p className="muted small">İş emri açılırken seçilen üretim adımlarının tanımları</p></div><button className="primary" onClick={() => setSec('yeni')}>+ Yeni operasyon</button></div>
      {err && <div className="card err">{err}</div>}
      {!rows && !err && <div className="loading">Yükleniyor…</div>}
      {rows && <DataGrid rows={rows} cols={cols} rowKey={r => r.k3_operasyonid} onRow={setSec} file="operasyonlar" search="Operasyon, iş talimatı ara…" />}
    </div>
  );
}

function Duzenle({ rec, sira, onDone }: { rec?: Rec; sira: number; onDone: () => void }) {
  const { busy, run } = useAction();
  const [f, setF] = useState<OpForm>(rec ? opFormu(rec) : bosOp(sira));
  const [acik, setAcik] = useState(0);
  const [onay, setOnay] = useState(false);
  useEffect(() => { if (rec) acikIsEmri(rec.k3_operasyonid).then(setAcik).catch(() => undefined); }, [rec]);
  const set = (p: Partial<OpForm>) => setF({ ...f, ...p });
  const etki = !!rec && acik > 0 && isaretDegisti(rec, f);
  return (
    <div className="page">
      <div className="page-head"><button className="back" onClick={onDone}>‹ Operasyonlar</button><h1>{rec ? rec.k3_ad : 'Yeni operasyon'}</h1></div>
      <section className="card">
        <Field label="Operasyon adı *"><input maxLength={150} value={f.ad} onChange={e => set({ ad: e.target.value })} /></Field>
        <div className="grid2">
          <Field label="Varsayılan sıra *"><input inputMode="numeric" value={f.sira} onChange={e => set({ sira: e.target.value })} /></Field>
          <Field label="İş talimatı / rev."><input maxLength={100} value={f.wi} onChange={e => set({ wi: e.target.value })} /></Field>
        </div>
        <Field label="İstasyon türü"><Choice options={ISTASYON_TUR} value={f.tur} onChange={v => set({ tur: v })} /></Field>
        <Field label="KKD (kişisel koruyucu donanım)"><input maxLength={200} value={f.kkd} onChange={e => set({ kkd: e.target.value })} /></Field>
        <Field label="Kalite kontrol onayı" hint="Onay verilmeden sonraki adım başlatılamaz"><YesNo value={f.kkonay} onChange={v => set({ kkonay: v })} yes="Gerekli" no="Gerekmez" /></Field>
        <Field label="Malzeme kullanımı" hint="Adımda HM lotu okutulur"><YesNo value={f.malzeme} onChange={v => set({ malzeme: v })} yes="Var" no="Yok" /></Field>
        <Field label="Kür çevrimi" hint="Adım, kür çevrimi kaydı olmadan bitirilemez"><YesNo value={f.kur} onChange={v => set({ kur: v })} yes="Var" no="Yok" /></Field>
        {rec && <p className="muted small">Ad, sıra ve iş talimatı değişikliği yalnız yeni iş emirlerine yansır.</p>}
        {etki && <><p className="warn small">Kalite onayı, malzeme ve kür ayarları {acik} açık iş emrini hemen etkiler.</p><label className="check"><input type="checkbox" checked={onay} onChange={e => setOnay(e.target.checked)} /> Etkiyi biliyorum, kaydet</label></>}
      </section>
      <div className="actions"><button className="primary" disabled={busy || (etki && !onay)} onClick={() => run(async () => { await saveOp(rec, f, onay); onDone(); return 'Operasyon kaydedildi'; })}>Kaydet</button></div>
    </div>
  );
}
