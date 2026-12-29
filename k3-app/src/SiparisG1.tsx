// G1 · sipariş ve sözleşme gözden geçirme (FR-SAL-001-01 r03, 17 madde). Kurallar: g1.ts, g1kural.ts.
import { useEffect, useState } from 'react';
import { C, fmtDate, fmtDateTime, fmtNum, ONCELIK, today, type Rec } from './data';
import { AdminOnay, Badge, Field, useAction, useMasters, useMe } from './ui';
import { useAdmin, useUser } from './onay';
import { G1_ITEMS, G1_ROL, G1_ROL_AD, G1_TUR, g1Eksik, g1SiraHatasi, parseG1, type G1, type G1Cevap } from './g1';
import { g1Admin, g1Kapat, g1Kaydet, g1Onayla, g1OnayGeri, g1Ret, kalemPlani, turOnerisi, type KalemPlan } from './g1kural';
import { etkiMetni, kalemIsi } from './isler';
import { EtkiDurumu, usePlanEtkisi } from './PlanEtki';

const CEVAP: [G1Cevap, string][] = [['E', 'Evet'], ['H', 'Hayır'], ['S', 'Şartlı']];
const KARAR: ['K' | 'S' | 'R', string][] = [['K', 'Kabul'], ['S', 'Şartlı kabul'], ['R', 'Ret']];
const planOf = (ks: Rec[]): Record<string, KalemPlan> => Object.fromEntries(ks.map(k => [k.k3_sipariskalemiid, { rev: k.k3_teknikresimrev ?? '', planbas: k.k3_planbas ?? '', oncelik: k.k3_oncelik ?? undefined }]));
/** Termini geçmiş kalemde başlangıç için üst sınır yoktur. */
const sonGun = (k: Rec): string | undefined => (k.k3_termin && k.k3_termin >= today() ? k.k3_termin : undefined);
const TARIH = /^20\d\d-\d\d-\d\d$/;

function Oncelik({ value, onChange, disabled }: { value?: number; onChange: (v: number) => void; disabled?: boolean }) {
  return <select value={value ?? C(2)} disabled={disabled} onChange={e => onChange(Number(e.target.value))}>{ONCELIK.map((o, i) => <option key={o} value={C(i)}>{o}</option>)}</select>;
}

export function SiparisG1({ sip, kalemler, onChanged }: { sip: Rec; kalemler: Rec[]; onChanged: () => Promise<void> }) {
  if (sip.k3_durum === C(5)) { const g = parseG1(sip.k3_g1kontrol); return g.karar === 'R' ? <p className="warn small">Sipariş G1'de reddedildi: {g.kosul}</p> : null; }
  return sip.k3_g1onay ? <G1Ozet sip={sip} kalemler={kalemler} onChanged={onChanged} /> : <G1Form key={sip.k3_g1kontrol ?? ''} sip={sip} kalemler={kalemler} onChanged={onChanged} />;
}

function G1Form({ sip, kalemler, onChanged }: { sip: Rec; kalemler: Rec[]; onChanged: () => Promise<void> }) {
  const { byId } = useMasters();
  const me = useMe();
  const u = useUser(), admin = useAdmin(u);
  const { busy, run } = useAction();
  const kayitli = parseG1(sip.k3_g1kontrol), id = sip.k3_siparisid as string;
  const [g, setG] = useState<G1>(kayitli);
  const [plan, setPlan] = useState(() => planOf(kalemler));
  const [oneri, setOneri] = useState<number | null>(null);
  const [kapanis, setKapanis] = useState('');
  useEffect(() => { turOnerisi(sip, kalemler).then(t => { setOneri(t); setG(x => (x.tur == null ? { ...x, tur: t } : x)); }).catch(() => undefined); }, [sip, kalemler]);
  const kilit = Object.keys(kayitli.onay ?? {}).length > 0;
  const degisti = JSON.stringify([g.tur, g.m, g.karar, g.kosul]) !== JSON.stringify([kayitli.tur, kayitli.m, kayitli.karar, kayitli.kosul]) || JSON.stringify(plan) !== JSON.stringify(planOf(kalemler));
  const eksik = g1Eksik(g, kalemler.map(k => ({ satir: k.k3_k3satir, rev: plan[k.k3_sipariskalemiid]?.rev, planbas: plan[k.k3_sipariskalemiid]?.planbas || undefined, termin: k.k3_termin ?? undefined })), today(), !kilit);
  const tarihTamam = kalemler.every(k => TARIH.test(plan[k.k3_sipariskalemiid]?.planbas ?? ''));
  const etki = usePlanEtkisi(tarihTamam ? { siparis: id, ekle: true, yeni: Object.fromEntries(kalemler.map(k => [kalemIsi(k.k3_sipariskalemiid), { bas: plan[k.k3_sipariskalemiid].planbas, oncelik: (plan[k.k3_sipariskalemiid].oncelik ?? C(2)) - C(0) }])) } : null);
  const madde = (n: number, p: Partial<G1['m'][number]>) => setG({ ...g, m: { ...g.m, [n]: { ...(g.m[n] ?? { a: '' }), ...p } } });
  const roller = G1_ROL[g.tur ?? 0], acikRol = roller.filter(r => !g.onay?.[r]);
  return (
    <section>
      <h3>G1 · Sipariş ve sözleşme gözden geçirme <span className="muted small">FR-SAL-001-01</span></h3>
      <p className="muted small">G1, siparişin kabul kararıdır. Verilince sipariş malzeme sırasına girer ve siparişe bağlı satın alma talebi açılabilir.</p>
      <PlanTablosu kalemler={kalemler} plan={plan} setPlan={setPlan} kilit={kilit} />
      <Field label="Sipariş türü (onaylayanları belirler, QP-SAL-001 §7.2)" hint={oneri != null ? `Öneri: ${G1_TUR[oneri]}. Onay: ${roller.map(r => G1_ROL_AD[r]).join(', ')}` : undefined}>
        <div className="choice">{G1_TUR.map((t, i) => <button type="button" key={t} disabled={kilit} className={g.tur === i ? 'on' : ''} onClick={() => setG({ ...g, tur: i })}>{t}</button>)}</div></Field>
      <p className="muted small">"Hayır" ve "Şartlı" cevaplar açıklama ister. Uygulanmayan maddede "Hayır" seçip "UD" ve gerekçesini yazın.</p>
      <div className="g2">{G1_ITEMS.map(i => { const x = g.m[i.n]; return (
        <div key={i.n} className="g2-row" data-alan={`madde ${i.n}`}>
          <div><b>{i.n}. {i.t}</b>{i.ipucu && <div className="muted small">{i.ipucu}</div>}</div>
          <div className="chips">{CEVAP.map(([d, t]) => <button key={d} disabled={kilit} className={x?.d === d ? 'on' : ''} onClick={() => madde(i.n, { d })}>{t}</button>)}</div>
          <input disabled={kilit} placeholder={x?.d === 'H' || x?.d === 'S' ? 'Açıklama (zorunlu)' : 'Açıklama'} value={x?.a ?? ''} onChange={e => madde(i.n, { a: e.target.value })} />
        </div>); })}</div>
      <Field label="Karar"><div className="choice">{KARAR.map(([k, t]) => <button type="button" key={k} disabled={kilit} className={g.karar === k ? 'on' : ''} onClick={() => setG({ ...g, karar: k })}>{t}</button>)}</div></Field>
      {g.karar && g.karar !== 'K' && <Field label={g.karar === 'S' ? 'Koşul ve sorumlusu *' : 'Ret gerekçesi *'} hint={g.karar === 'S' ? 'Koşul kapanmadan G1 tamamlanmaz' : 'Ret, siparişi iptal eder'}><textarea rows={2} disabled={kilit} value={g.kosul ?? ''} onChange={e => setG({ ...g, kosul: e.target.value })} /></Field>}
      {tarihTamam && <><h3>Diğer işlere etkisi</h3><EtkiDurumu d={etki} /></>}
      {kilit && <p className="small">Verilen onaylar: {roller.filter(r => g.onay?.[r]).map(r => `${G1_ROL_AD[r]}: ${g.onay![r]!.ad} (${fmtDateTime(g.onay![r]!.zaman)})`).join(' · ')}</p>}
      {kilit && g.karar === 'S' && !kayitli.kapanis && <div className="grid2"><Field label="Koşulun kapandığını gösteren kanıt" hint={g.kosul}><input value={kapanis} onChange={e => setKapanis(e.target.value)} /></Field>
        <div className="actions"><button className="secondary" disabled={busy || !kapanis.trim()} onClick={() => run(async () => { const t = await g1Kapat(id, kapanis, me); await onChanged(); return t ? 'Koşul kapandı, G1 verildi' : 'Koşul kapandı'; })}>Koşulu kapat</button></div></div>}
      {g.karar !== 'R' && eksik.length > 0 && <ul className="small muted">{eksik.map(e => <li key={e}>{e}</li>)}</ul>}
      <div className="actions">
        {!kilit && <button className="secondary" disabled={busy || !degisti} onClick={() => run(async () => { await g1Kaydet(id, g, plan); await onChanged(); return 'G1 listesi kaydedildi'; })}>Kaydet</button>}
        {g.karar === 'R' ? <button className="link danger" disabled={busy || degisti || !g.kosul?.trim()} onClick={() => run(async () => { await g1Ret(id, me); await onChanged(); return 'Sipariş reddedildi ve iptal edildi'; })}>Siparişi reddet</button>
          : acikRol.filter(r => !g1SiraHatasi(g, r)).map(r => <button key={r} className="primary" disabled={busy || degisti || (!eksik.length && !etki.etki)} onClick={() => run(async () => { if (eksik.length) throw new Error(eksik.join(' ')); const t = await g1Onayla(id, r, me, etkiMetni(etki.etki!, byId)); await onChanged(); return t ? 'G1 verildi. Sipariş malzeme sırasına girdi.' : `${G1_ROL_AD[r]} onayı kaydedildi`; })}>{G1_ROL_AD[r]} onayını ver</button>)}
        {kilit && <button className="link" disabled={busy} onClick={() => run(async () => { await g1OnayGeri(id, me); await onChanged(); return 'Onaylar geri alındı'; })}>Onayları geri al</button>}
        {degisti && !kilit && <span className="muted small">Onaydan önce kaydedin.</span>}
        {g.karar !== 'R' && acikRol.length > 1 && acikRol.includes('ust') && <span className="muted small">Üst yönetim onayı diğer onaylardan sonra açılır.</span>}
      </div>
      {g.karar !== 'R' && !degisti && acikRol.length > 0 && <AdminOnay admin={admin} busy={busy} ne={`Bekleyen G1 onayları (${acikRol.map(r => G1_ROL_AD[r]).join(', ')}) geçilir. Liste, plan ve karar yine tam olmalı.`}
        onGec={ger => run(async () => { if (eksik.length) throw new Error(eksik.join(' ')); if (!etki.etki) throw new Error('Plan etkisi hesaplanıyor; birkaç saniye sonra yeniden deneyin.'); const t = await g1Admin(id, u, ger, etkiMetni(etki.etki, byId)); await onChanged(); return t ? 'G1 verildi. Sipariş malzeme sırasına girdi.' : 'Onaylar geçildi; koşul kapanınca G1 tamamlanır'; })} />}
    </section>
  );
}

function PlanTablosu({ kalemler, plan, setPlan, kilit }: { kalemler: Rec[]; plan: Record<string, KalemPlan>; setPlan: (p: Record<string, KalemPlan>) => void; kilit: boolean }) {
  return (
    <div className="table-wrap"><table className="fit">
      <thead><tr><th>Satır / parça</th><th>Teknik resim / model rev. *</th><th>Adet</th><th>Termin</th><th>Planlanan üretim başlangıcı *</th><th>Öncelik</th></tr></thead>
      <tbody>{kalemler.map(k => { const s = k.k3_sipariskalemiid, p = plan[s] ?? { rev: '', planbas: '' }; return (
        <tr key={s} data-satir={k.k3_k3satir}><td><b>{k.k3_k3satir} · {k.k3_musteriparcano}</b></td>
          <td data-l="Teknik resim / model rev. *: " data-alan="Teknik resim / model rev."><input disabled={kilit} maxLength={50} style={{ minWidth: 90 }} value={p.rev} onChange={e => setPlan({ ...plan, [s]: { ...p, rev: e.target.value } })} /></td><td data-l="Adet: ">{fmtNum(k.k3_miktar)}</td><td data-l="Termin: ">{fmtDate(k.k3_termin)}</td>
          <td data-l="Üretim başlangıcı *: " data-alan="Planlanan üretim başlangıcı"><input type="date" disabled={kilit} value={p.planbas} min={today()} max={sonGun(k)} onChange={e => setPlan({ ...plan, [s]: { ...p, planbas: e.target.value } })} /></td>
          <td data-l="Öncelik: "><Oncelik value={p.oncelik} disabled={kilit} onChange={v => setPlan({ ...plan, [s]: { ...p, oncelik: v } })} /></td></tr>); })}</tbody>
    </table></div>
  );
}

function G1Ozet({ sip, kalemler, onChanged }: { sip: Rec; kalemler: Rec[]; onChanged: () => Promise<void> }) {
  const g = parseG1(sip.k3_g1kontrol), dolu = Object.keys(g.m).length > 0;
  const [liste, setListe] = useState(false);
  const [sk, setSk] = useState<string | null>(null);
  return (
    <section>
      <h3>G1 · Sipariş kabulü ve üretim planı</h3>
      <p className="small"><Badge text="G1 verildi" tone="green" /> {sip.k3_g1onaylayan ?? ''} {sip.k3_g1zaman ? `· ${fmtDateTime(sip.k3_g1zaman)}` : ''}{!dolu && <span className="muted"> Bu onay kontrol listesinden önce verildi.</span>}
        {dolu && <> · {G1_TUR[g.tur ?? 0]}{g.karar === 'S' ? ` · Şartlı kabul: ${g.kosul}. Kapanış: ${g.kapanis}` : ''} <button className="link" onClick={() => setListe(!liste)}>{liste ? 'Listeyi gizle' : 'Listeyi göster'}</button></>}</p>
      {liste && <ol className="small">{G1_ITEMS.map(i => <li key={i.n}>{i.t} <b>{CEVAP.find(c => c[0] === g.m[i.n]?.d)?.[1] ?? '—'}</b>{g.m[i.n]?.a ? ` · ${g.m[i.n].a}` : ''}</li>)}</ol>}
      <div className="table-wrap"><table className="fit">
        <thead><tr><th>Satır / parça</th><th>Termin</th><th>Üretim başlangıcı</th><th>Öncelik</th><th></th></tr></thead>
        <tbody>{kalemler.map(k => (
          <tr key={k.k3_sipariskalemiid}><td><b>{k.k3_k3satir} · {k.k3_musteriparcano}</b><div className="muted small">{k.k3_teknikresimrev ? `rev ${k.k3_teknikresimrev}` : <span className="warn">Revizyon girilmedi</span>}</div></td><td data-l="Termin: ">{fmtDate(k.k3_termin)}</td>
            <td data-l="Üretim başlangıcı: ">{k.k3_planbas ? fmtDate(k.k3_planbas) : <Badge text="Tarih girilmedi" tone="amber" />}{k.k3_ilkplanbas && k.k3_ilkplanbas !== k.k3_planbas && <div className="muted small">İlk plan {fmtDate(k.k3_ilkplanbas)}</div>}</td>
            <td data-l="Öncelik: ">{ONCELIK[(k.k3_oncelik ?? C(2)) - C(0)]}</td><td>{sip.k3_durum < C(4) && <button className="link" onClick={() => setSk(sk === k.k3_sipariskalemiid ? null : k.k3_sipariskalemiid)}>Değiştir</button>}</td></tr>))}</tbody>
      </table></div>
      {kalemler.filter(k => k.k3_sipariskalemiid === sk).map(k => <KalemPlani key={k.k3_sipariskalemiid} sip={sip} k={k} onDone={async () => { setSk(null); await onChanged(); }} />)}
      {!!g.gecmis?.length && <details><summary className="small">G1 geçmişi</summary><p className="pre small">{g.gecmis.join('\n')}</p></details>}
    </section>
  );
}

function KalemPlani({ sip, k, onDone }: { sip: Rec; k: Rec; onDone: () => Promise<void> }) {
  const me = useMe();
  const { busy, run } = useAction();
  const [p, setP] = useState<KalemPlan>({ rev: k.k3_teknikresimrev ?? '', planbas: k.k3_planbas ?? '', oncelik: k.k3_oncelik ?? undefined });
  const [ger, setGer] = useState('');
  const planDegisti = p.planbas !== (k.k3_planbas ?? '') || (p.oncelik ?? C(2)) !== (k.k3_oncelik ?? C(2)), degisti = planDegisti || p.rev.trim() !== (k.k3_teknikresimrev ?? '');
  const is = kalemIsi(k.k3_sipariskalemiid);
  const etki = usePlanEtkisi(planDegisti && TARIH.test(p.planbas) ? { siparis: sip.k3_siparisid, yeni: { [is]: { bas: p.planbas, oncelik: (p.oncelik ?? C(2)) - C(0) } } } : null);
  return (
    <div className="consume">
      <b>Satır {k.k3_k3satir}: üretim planını değiştir</b>
      <p className="muted small">Bu tarih, iş emri açılmamış adet için geçerlidir. Açılmış iş emrinin tarihi kendi ekranında değişir.</p>
      <div className="grid2"><Field label="Planlanan üretim başlangıcı"><input type="date" value={p.planbas} min={today()} max={sonGun(k)} onChange={e => setP({ ...p, planbas: e.target.value })} /></Field>
        <Field label="Öncelik" hint="Yalnız başlangıçlar eşitse sırayı belirler"><Oncelik value={p.oncelik} onChange={v => setP({ ...p, oncelik: v })} /></Field>
        <Field label="Teknik resim / model rev." hint="Kalemin iş emrine G2 verildikten sonra değişmez"><input value={p.rev} maxLength={50} onChange={e => setP({ ...p, rev: e.target.value })} /></Field></div>
      {planDegisti && p.planbas && <EtkiDurumu d={etki} bu={is} />}
      <Field label="Gerekçe *"><input value={ger} onChange={e => setGer(e.target.value)} /></Field>
      <button className="primary" disabled={busy || !degisti || (planDegisti && !etki.etki)} onClick={() => run(async () => { await kalemPlani(sip.k3_siparisid, k.k3_sipariskalemiid, p, ger, me); await onDone(); return 'Üretim planı değişti'; })}>Kaydet</button>
    </div>
  );
}
