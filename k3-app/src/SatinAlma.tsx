// Satın alma: Talepler (SAT) ve Siparişler (SA). QP-PUR-002 r05 §6–§8, FR-PUR-002-01. Kurallar satinalmakural.ts / onay.ts.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BIRIM, C, fmtDate, fmtDateTime, fmtNum, get, label, list, PARA, ref, SA_DURUM, SA_DURUM_SIRA, SAT_DURUM, SAT_KAYNAK, SET, SIPARIS_DURUM, today, type Rec } from './data';
import { AdminOnay, Ara, Badge, Choice, Field, kodluSecenek, OdemeSarti, useAction, useMasters, Yukleniyor } from './ui';
import { useNav } from './App';
import { PrintArea } from './Labels';
import { DataGrid, FollowUp, StatusSplit, SummaryCards, type Col, type FollowRow, type Tone } from './grid';
import { notifyApprovers } from './bildirim';
import { appLink, BT, chainText, check, current, mailto, MAIL_RE, nextMails, openMail, parseChain, splitMails, useAdmin, useUser, type Adim } from './onay';
import {
  approveSa, approveSat, cancelSa, cancelSat, checkSat, checkSaReady, createSaFromLines, eksikSatirlari, emptySat, flowFor, gecTerminler, flowText, FLOW_ROWS, loadSa, loadSat, markSent, kalaniKapat, newLine, num, oneriTalebi, openSatLines,
  PD, remaining, satEksik, satTeklif, returnSa, returnSat, saMailBody, saTotal, saveSa, saveSat, SD, submitSa, submitSat, toSaHead, toSaLines, toSatForm, type SaHead, type SaLineEdit, type SatForm, type SatLine,
} from './satinalmakural';
import { isemriIhtiyaci, planOku, siparisIhtiyaci } from './isler';
import { saKalan, sayiOku, sayiYaz } from './ihtiyac';

const satTone = (v?: number): Tone => (v === SD.onayli ? 'green' : v === SD.onayda ? 'amber' : v === SD.ret || v === SD.iptal ? 'red' : v === SD.kismi ? 'blue' : v === SD.tam ? 'green' : 'grey');
const saTone = (v?: number): Tone => (v === PD.tamam ? 'green' : v === PD.iptal ? 'red' : v === PD.onayda ? 'amber' : v === PD.onayli ? 'blue' : v === PD.gonderildi ? 'amber' : v === PD.taslak ? 'grey' : 'blue');
/** Yeni talebin başka ekrandan gelen başlangıcı: sipariş/iş emri eksikleri veya malzeme planı önerisi (malzeme kimlikleri). */
type Dolu = { siparis?: string; ihtiyac?: boolean; isemri?: string; plan?: string[] };
type View = { v: 'list'; tab: 'sat' | 'sa' } | { v: 'satEdit'; id?: string; dolu?: Dolu } | { v: 'sat'; id: string } | { v: 'saNew' } | { v: 'sa'; id: string };

export default function SatinAlma({ initialId, q }: { initialId?: string; q?: string }) {
  const p = new URLSearchParams(q?.split('?')[1] ?? '');
  const [view, setView] = useState<View>(initialId ? (q?.startsWith('sa') ? { v: 'sa', id: initialId } : { v: 'sat', id: initialId })
    : q?.startsWith('new') ? { v: 'satEdit', dolu: { siparis: p.get('siparis') ?? undefined, ihtiyac: p.get('ihtiyac') === '1', isemri: p.get('isemri') ?? undefined, plan: p.get('plan')?.split(',') } } : { v: 'list', tab: q?.startsWith('sa') ? 'sa' : 'sat' });
  switch (view.v) {
    case 'satEdit': return <SatEdit id={view.id} dolu={view.dolu} onDone={id => setView(id ? { v: 'sat', id } : { v: 'list', tab: 'sat' })} />;
    case 'sat': return <SatDetail id={view.id} go={setView} />;
    case 'saNew': return <SaCreate go={setView} />;
    case 'sa': return <SaDetail id={view.id} go={setView} />;
    default: return <Lists tab={view.tab} go={setView} />;
  }
}

/* ================================================================ lists */
function Lists({ tab, go }: { tab: 'sat' | 'sa'; go: (v: View) => void }) {
  const { byId } = useMasters();
  const [d, setD] = useState<{ sat: Rec[]; satk: Rec[]; sa: Rec[]; sak: Rec[] } | null>(null);
  const [st, setSt] = useState<number | string | null>(null);
  const [err, setErr] = useState('');
  useEffect(() => {
    Promise.all([
      list(SET.sat, { orderBy: ['createdon desc'], top: 2000 }),
      list(SET.satkalemi, { select: ['k3_satkalemiid', '_k3_sat_value', 'k3_miktar', 'k3_saedilen', 'k3_ihtiyactarihi'], top: 5000 }),
      list(SET.satinalma, { orderBy: ['createdon desc'], top: 2000 }),
      list(SET.satinalmakalemi, { select: ['k3_satinalmakalemiid', '_k3_satinalma_value', 'k3_termin'], filter: 'k3_termin ne null', top: 5000 }),
    ]).then(([sat, satk, sa, sak]) => setD({ sat, satk, sa, sak })).catch(e => setErr(e.message));
  }, []);
  const ks = useMemo(() => { const m = new Map<string, Rec[]>(); (d?.satk ?? []).filter(k => (k.k3_miktar ?? 0) > 0).forEach(k => { const id = ref(k, 'k3_sat') ?? ''; m.set(id, [...(m.get(id) ?? []), k]); }); return m; }, [d]);
  const head = (
    <div className="page-head">
      <div><h1>Satın alma</h1><p className="muted small">QP-PUR-002 r05 · talep (§6) → sipariş (§7, FR-PUR-002-01) · onay eşikleri (§8) · mal kabul yalnız gönderilmiş SA'yı teslim alır</p></div>
      <div className="actions">{tab === 'sat' ? <button className="primary" onClick={() => go({ v: 'satEdit' })}>+ Yeni talep (SAT)</button> : <button className="primary" onClick={() => go({ v: 'saNew' })}>+ Onaylı taleplerden SA oluştur</button>}</div>
    </div>
  );
  const tabs = <div className="chips"><button className={tab === 'sat' ? 'on' : ''} onClick={() => go({ v: 'list', tab: 'sat' })}>Talepler (SAT)</button><button className={tab === 'sa' ? 'on' : ''} onClick={() => go({ v: 'list', tab: 'sa' })}>Siparişler (SA)</button></div>;
  if (!d) return <div className="page wide">{head}{tabs}{err ? <div className="card err">{err}</div> : <div className="loading">Yükleniyor…</div>}</div>;

  if (tab === 'sat') {
    const all = d.sat;
    const open = (s: Rec) => [SD.taslak, SD.onayda, SD.onayli, SD.kismi].includes(s.k3_durum);
    const kalan = (s: Rec) => (ks.get(s.k3_satid) ?? []).filter(k => remaining(k) > 0).length;
    const follow: FollowRow[] = [];
    for (const s of all.filter(open)) {
      const base = { tarih: (ks.get(s.k3_satid) ?? []).filter(k => remaining(k) > 0).map(k => k.k3_ihtiyactarihi).filter(Boolean).sort()[0] as string | undefined, title: s.k3_satno, sub: `${s.k3_talepeden ?? ''} · ${s.k3_birim ?? ''}`, mid: label(SAT_KAYNAK, s.k3_kaynak), midSub: s.k3_gerekce?.slice(0, 80), onClick: () => go({ v: 'sat', id: s.k3_satid }) };
      if (s.k3_durum === SD.onayda) follow.push({ ...base, key: s.k3_satid + 'o', badge: { text: `Onay bekliyor · ${current(parseChain(s.k3_onayzinciri))?.rol ?? ''}`, tone: 'amber' } });
      if ((s.k3_durum === SD.onayli || s.k3_durum === SD.kismi) && kalan(s)) follow.push({ ...base, key: s.k3_satid + 's', badge: { text: `${kalan(s)} kalem SA bekliyor`, tone: 'blue' } });
      if (s.k3_acil && open(s)) follow.push({ ...base, key: s.k3_satid + 'a', badge: { text: 'Acil alım', tone: 'red' } });
    }
    const cols: Col<Rec>[] = [
      { key: 'no', title: 'SAT', value: r => r.k3_satno, filter: 'text', hideMobileLabel: true, render: r => <><b>{r.k3_satno}</b>{r.k3_acil && <> <Badge text="Acil" tone="red" /></>}<div className="muted small">{fmtDate(r.k3_tarih)}</div></> },
      { key: 'kim', title: 'Talep eden', value: r => `${r.k3_talepeden ?? ''} ${r.k3_birim ?? ''}`, filter: 'text', render: r => <>{r.k3_talepeden}<div className="muted small">{r.k3_birim}</div></> },
      { key: 'kay', title: 'Kaynak', value: r => label(SAT_KAYNAK, r.k3_kaynak), filter: 'select', render: r => <>{label(SAT_KAYNAK, r.k3_kaynak)}<div className="muted small">{String(r.k3_gerekce ?? '').slice(0, 60)}</div></> },
      { key: 'kal', title: 'Kalem / SA bekleyen', value: r => (ks.get(r.k3_satid) ?? []).length, align: 'right', render: r => <>{(ks.get(r.k3_satid) ?? []).length}<div className="muted small">{kalan(r)} açık</div></> },
      { key: 'dur', title: 'Durum', value: r => label(SAT_DURUM, r.k3_durum), filter: 'select', render: r => <Badge text={label(SAT_DURUM, r.k3_durum)} tone={satTone(r.k3_durum)} /> },
    ];
    return (
      <div className="page wide">{head}{tabs}
        <SummaryCards items={[
          { label: 'Açık talep', value: String(all.filter(open).length), sub: `${all.length} toplam`, tone: 'blue', onClick: () => setSt(null) },
          { label: 'Onay bekleyen', value: String(all.filter(s => s.k3_durum === SD.onayda).length), sub: 'QP-PUR-002 §6 talep onayı', tone: 'amber', onClick: () => setSt(SAT_DURUM[1]) },
          { label: 'SA bekleyen kalem', value: String(all.filter(s => s.k3_durum === SD.onayli || s.k3_durum === SD.kismi).reduce((a, s) => a + kalan(s), 0)), sub: 'Onaylı, siparişe dönüşmemiş', tone: 'purple', onClick: () => go({ v: 'saNew' }) },
          { label: 'Acil alım', value: String(all.filter(s => s.k3_acil && open(s)).length), sub: 'QP-PUR-002 §11', tone: all.some(s => s.k3_acil && open(s)) ? 'red' : 'green' },
        ]} />
        <div className="dash2">
          <FollowUp rows={follow} head={['Talep', 'Kaynak']} empty="Bekleyen talep işlemi yok." />
          <StatusSplit rows={SAT_DURUM.map((t, i) => ({ key: t, label: t, tone: satTone(C(i)), count: all.filter(s => s.k3_durum === C(i)).length }))} active={st} onPick={setSt} />
        </div>
        <DataGrid rows={all} cols={cols} rowKey={r => r.k3_satid} onRow={r => go({ v: 'sat', id: r.k3_satid })} file="satin-alma-talepleri" search="SAT no, talep eden, gerekçe ara…" pre={r => !st || label(SAT_DURUM, r.k3_durum) === st} />
      </div>
    );
  }

  const all = d.sa;
  const ted = (r: Rec) => byId.get(ref(r, 'k3_tedarikci') ?? '')?.k3_ad ?? '';
  const follow: FollowRow[] = [];
  const terminler = new Map<string, string>();
  for (const k of d.sak) { const id = ref(k, 'k3_satinalma') ?? '', t = terminler.get(id); if (!t || k.k3_termin < t) terminler.set(id, k.k3_termin); }
  for (const s of all) {
    const base = { tarih: terminler.get(s.k3_satinalmaid), title: s.k3_sano, sub: ted(s), mid: `${fmtNum(s.k3_toplam)} ${label(PARA, s.k3_parabirimi)}`, midSub: chainText(parseChain(s.k3_onayzinciri)), onClick: () => go({ v: 'sa', id: s.k3_satinalmaid }) };
    if (s.k3_durum === PD.taslak) follow.push({ ...base, key: s.k3_satinalmaid + 't', badge: { text: 'Taslak — fiyat / şartları tamamla', tone: 'grey' } });
    if (s.k3_durum === PD.onayda) follow.push({ ...base, key: s.k3_satinalmaid + 'o', badge: { text: `Onay bekliyor · ${current(parseChain(s.k3_onayzinciri))?.rol ?? ''}`, tone: 'amber' } });
    if (s.k3_durum === PD.onayli) follow.push({ ...base, key: s.k3_satinalmaid + 'g', badge: { text: 'Onaylandı — tedarikçiye gönder', tone: 'blue' } });
    if (s.k3_durum === PD.gonderildi && s.k3_eslesme === C(0)) follow.push({ ...base, key: s.k3_satinalmaid + 'y', badge: { text: 'Tedarikçi teyidi bekleniyor', tone: 'amber' } });
  }
  const cols: Col<Rec>[] = [
    { key: 'no', title: 'SA', value: r => r.k3_sano, filter: 'text', hideMobileLabel: true, render: r => <><b>{r.k3_sano}</b>{r.k3_acil && <> <Badge text="Acil" tone="red" /></>}<div className="muted small">{fmtDate(r.k3_tarih)}</div></> },
    { key: 'ted', title: 'Tedarikçi', value: ted, filter: 'select', render: r => <>{ted(r)}<div className="muted small">{r.k3_tedarikcisiparisno ?? ''}</div></> },
    { key: 'tut', title: 'Tutar', value: r => r.k3_toplam ?? 0, align: 'right', nowrap: true, render: r => r.k3_toplam ? `${fmtNum(r.k3_toplam)} ${label(PARA, r.k3_parabirimi)}` : <span className="muted">—</span> },
    { key: 'on', title: 'Onay', value: r => chainText(parseChain(r.k3_onayzinciri)), render: r => <span className="small">{chainText(parseChain(r.k3_onayzinciri)) || <span className="muted">—</span>}</span> },
    { key: 'dur', title: 'Durum', value: r => label(SA_DURUM, r.k3_durum), filter: 'select', render: r => <Badge text={label(SA_DURUM, r.k3_durum)} tone={saTone(r.k3_durum)} /> },
  ];
  return (
    <div className="page wide">{head}{tabs}
      <SummaryCards items={[
        { label: 'Taslak SA', value: String(all.filter(s => s.k3_durum === PD.taslak).length), sub: 'Fiyat ve şartlar bekleniyor', tone: 'grey', onClick: () => setSt(SA_DURUM[0]) },
        { label: 'Onay bekleyen', value: String(all.filter(s => s.k3_durum === PD.onayda).length), sub: 'QP-PUR-002 §8 eşikleri', tone: 'amber', onClick: () => setSt(SA_DURUM[6]) },
        { label: 'Gönderilecek', value: String(all.filter(s => s.k3_durum === PD.onayli).length), sub: 'Onaylı, tedarikçiye gitmedi', tone: 'blue', onClick: () => setSt(SA_DURUM[7]) },
        { label: 'Teyit eksik', value: String(all.filter(s => s.k3_durum === PD.gonderildi && s.k3_eslesme === C(0)).length), sub: 'Gönderilmiş, teyit yok', tone: 'purple', onClick: () => setSt(SA_DURUM[1]) },
      ]} />
      <div className="dash2">
        <FollowUp rows={follow} head={['SA', 'Tutar']} empty="Bekleyen SA işlemi yok." />
        <StatusSplit title="SA durumu" rows={SA_DURUM_SIRA.map(v => ({ key: label(SA_DURUM, v), label: label(SA_DURUM, v), tone: saTone(v), count: all.filter(s => s.k3_durum === v).length }))} active={st} onPick={setSt} />
      </div>
      <DataGrid rows={all} cols={cols} rowKey={r => r.k3_satinalmaid} onRow={r => go({ v: 'sa', id: r.k3_satinalmaid })} file="satin-alma-siparisleri" search="SA no, tedarikçi ara…" pre={r => !st || label(SA_DURUM, r.k3_durum) === st} />
    </div>
  );
}

/* ================================================================ SAT edit */
const BIRIMLER = ['Üretim', 'Kalite', 'Satın alma', 'Depo / Lojistik', 'Mühendislik', 'Satış', 'Bakım', 'İdari işler'];
function SatEdit({ id, dolu, onDone }: { id?: string; dolu?: Dolu; onDone: (id?: string) => void }) {
  const { malzeme, tedarikci, byId } = useMasters();
  const u = useUser();
  const { busy, run } = useAction();
  const [rec, setRec] = useState<Rec | undefined>();
  const [f, setF] = useState<SatForm | null>(id ? null : null);
  const [removed, setRemoved] = useState<string[]>([]);
  const [sips, setSips] = useState<Rec[]>([]);
  const [sipKs, setSipKs] = useState<Rec[]>([]);
  const [ies, setIes] = useState<Rec[]>([]);
  const [bilgi, setBilgi] = useState('');
  const oneri = useRef(new Map<string, number>()); // form açılırken önerilen miktarlar
  const basladi = useRef(false);
  useEffect(() => { list(SET.isemri, { select: ['k3_isemriid', 'k3_iseno', 'k3_parcano', 'k3_parcaadi', 'k3_durum'], filter: `k3_durum lt ${C(4)}`, orderBy: ['createdon desc'], top: 300 }).then(setIes).catch(() => setIes([])); }, []);
  useEffect(() => { list(SET.siparis, { select: ['k3_siparisid', 'k3_siparisno', 'k3_musteripono', 'k3_durum', 'k3_g1onay', '_k3_musteri_value'], orderBy: ['createdon desc'], top: 300 }).then(setSips).catch(() => setSips([])); }, []);
  useEffect(() => {
    if (id) loadSat(id).then(({ s, ks }) => { setRec(s); setF(toSatForm(s, ks)); });
    else if (u.name && !basladi.current) { basladi.current = true;
      doldur(dolu, u.name, malzeme, byId).then(r => { setF(r.f); setBilgi(r.bilgi); oneri.current = r.oneri ?? oneri.current; }).catch(e => { setF(emptySat(u.name)); setBilgi(`Eksikler hesaplanamadı: ${(e as Error).message}`); }); }
  }, [id, u.name, dolu, malzeme, byId]);
  useEffect(() => {
    if (!f?.siparis) { setSipKs([]); return; }
    list(SET.sipariskalemi, { select: ['k3_sipariskalemiid', 'k3_k3satir', 'k3_musteriparcano', 'k3_miktar'], filter: `_k3_siparis_value eq ${f.siparis}`, orderBy: ['k3_k3satir asc'] }).then(setSipKs).catch(() => setSipKs([]));
  }, [f?.siparis]);
  if (!f) return <Yukleniyor />;
  const set = (p: Partial<SatForm>) => setF({ ...f, ...p });
  const setLine = (i: number, p: Partial<SatLine>) => setF({ ...f, lines: f.lines.map((l, k) => (k === i ? { ...l, ...p } : l)) });
  const otl = tedarikci.filter(t => f.acil || t.k3_onaydurumu === C(0));
  const save = (gonder: boolean) => run(async () => {
    if (gonder) checkSat(f, byId);
    if (oneri.current.size) { // form açıkken başkası aynı eksik için talep açmış olabilir
      const eski = oneri.current, simdi = new Map((await planOku(malzeme, byId)).satirlar.map(s => [s.malzeme, s.oneri]));
      const dusen = f.lines.filter(l => (simdi.get(l.malzeme) ?? 0) < (eski.get(l.malzeme) ?? 0));
      oneri.current = new Map([...eski.keys()].map(k => [k, simdi.get(k) ?? 0]));
      if (dusen.length) throw new Error(`Öneri değişti, talep kaydedilmedi: ${dusen.map(l => `${byId.get(l.malzeme)?.k3_ad} ${fmtNum(eski.get(l.malzeme), 3)} → ${fmtNum(simdi.get(l.malzeme) ?? 0, 3)}`).join(', ')}. Başka bir talep açılmış veya malzeme gelmiş olabilir. Miktarı kontrol edip yeniden kaydedin.`);
    }
    const r = await saveSat(rec, f, removed, u.name);
    if (!gonder) { onDone(r.id); return `${r.no} taslak olarak kaydedildi`; }
    try {
      const { s, ks } = await loadSat(r.id);
      return [`${r.no} onaya gönderildi`, await satBildir(s, ks, await submitSat(s, ks, byId, u), u.name)].filter(Boolean).join('. ');
    } finally { onDone(r.id); } // gönderim hata verse de taslak kayıtlıdır
  });
  return (
    <div className="page">
      <div className="page-head"><button className="back" onClick={() => onDone(rec?.k3_satid)}>‹ Geri</button><h1>{rec ? `${rec.k3_satno} düzenle` : 'Yeni satın alma talebi'}</h1></div>
      {bilgi && <div className="card accent">{bilgi}</div>}
      <section className="card">
        <h2>Talep</h2>
        <div className="grid3">
          <Field label="Talep eden"><input value={f.talepeden} onChange={e => set({ talepeden: e.target.value })} /></Field>
          <Field label="Talep eden birim"><input list="sat-birim" value={f.birim} placeholder="Listeden seçin veya yazın" onChange={e => set({ birim: e.target.value })} /><datalist id="sat-birim">{BIRIMLER.map(b => <option key={b} value={b} />)}</datalist></Field>
          <Field label="Talep tarihi"><input type="date" value={f.tarih} onChange={e => set({ tarih: e.target.value })} /></Field>
        </div>
        <Field label="Talep kaynağı (QP-PUR-002 §6)"><Choice options={SAT_KAYNAK} value={f.kaynak} onChange={v => set({ kaynak: v })} /></Field>
        {f.kaynak === C(0) && <Field label="İlgili müşteri siparişi"><Ara value={f.siparis} onChange={v => set({ siparis: v, lines: f.lines.map(l => ({ ...l, sipariskalemi: '' })) })}
          secenekler={sips.map(s => ({ id: s.k3_siparisid, kapali: !s.k3_g1onay && s.k3_siparisid !== f.siparis, ad: `${s.k3_siparisno} · ${byId.get(ref(s, 'k3_musteri') ?? '')?.k3_ad ?? ''}`, alt: `PO ${s.k3_musteripono ?? ''} · ${label(SIPARIS_DURUM, s.k3_durum)}${s.k3_g1onay ? '' : ' · G1 bekliyor, seçilemez'}` }))} /></Field>}
        {f.kaynak === C(1) && <Field label="İlgili iş emri"><Ara value={f.isemri} onChange={v => set({ isemri: v })} secenekler={ies.map(i => ({ id: i.k3_isemriid, ad: i.k3_iseno, alt: `${i.k3_parcano ?? ''} ${i.k3_parcaadi ?? ''}` }))} /></Field>}
        <Field label="Gerekçe / açıklama"><textarea rows={Math.min(10, Math.max(2, f.gerekce.split("\n").length + 1))} value={f.gerekce} onChange={e => set({ gerekce: e.target.value })} /></Field>
        <label className="check"><input type="checkbox" checked={f.acil} onChange={e => set({ acil: e.target.checked })} /> Acil alım (üretim durması riski — QP-PUR-002 §11; OTL dışı tedarikçi önerilebilir, ek onay gerekir)</label>
      </section>

      <h2>Kalemler</h2>
      {f.lines.map((l, i) => {
        const mz = byId.get(l.malzeme);
        return (
          <section key={l.id ?? `n${i}`} className="card" data-satir={l.satir}>
            <div className="row-main"><b>Satır {l.satir}</b>{(l.saedilen ?? 0) > 0 ? <span className="muted small">{fmtNum(l.saedilen)} SA'ya aktarıldı</span> : f.lines.length > 1 && <button className="link danger" onClick={() => { if (l.id) setRemoved([...removed, l.id]); setF({ ...f, lines: f.lines.filter((_, k) => k !== i) }); }}>Kaldır</button>}</div>
            <div className="grid2">
              <Field label="Malzeme"><Ara value={l.malzeme} onChange={v => { const m = byId.get(v); setLine(i, { malzeme: v, birimi: m?.k3_birim ?? l.birimi, tanim: m?.k3_ad ?? '', flow: flowFor(m) }); }}
                secenekler={kodluSecenek(malzeme.filter(m => !m.k3_pasif || m.k3_malzemeid === l.malzeme), 'k3_malzemeid')} /></Field>
              <Field label="Şartname / spesifikasyon rev."><input value={l.sartname} placeholder="ör. BMS 8-256 Rev K" onChange={e => setLine(i, { sartname: e.target.value })} /></Field>
            </div>
            <div className="grid3">
              <Field label="Miktar"><input inputMode="decimal" value={l.miktar} onChange={e => setLine(i, { miktar: e.target.value })} /></Field>
              <Field label="Birim"><select value={l.birimi ?? ''} onChange={e => setLine(i, { birimi: e.target.value ? Number(e.target.value) : undefined })}><option value="">—</option>{BIRIM.map((b, k) => <option key={b} value={C(k)}>{b}</option>)}</select></Field>
              <Field label="İhtiyaç tarihi"><input type="date" value={l.ihtiyac} min={today()} onChange={e => setLine(i, { ihtiyac: e.target.value })} /></Field>
            </div>
            <label className="check"><input type="checkbox" checked={l.tedVar ?? !!l.tedarikci} onChange={e => setLine(i, e.target.checked ? { tedVar: true } : { tedVar: false, tedarikci: '', tedteklif: '', tedtekliftarih: '' })} /> Önerilen tedarikçi var</label>
            <div className="grid2">
              {(l.tedVar ?? !!l.tedarikci) && <><Field label="Önerilen tedarikçi" hint={f.acil ? 'Acil: OTL dışı tedarikçi de listelenir' : 'Yalnız OTL\'de onaylı tedarikçiler'}><Ara value={l.tedarikci} onChange={v => setLine(i, { tedarikci: v })} secenekler={otl.map(t => ({ id: t.k3_tedarikciid, ad: `${t.k3_ad}${t.k3_onaydurumu !== C(0) ? ' (OTL dışı)' : ''}`, alt: t.k3_kod }))} /></Field>
              <Field label="Tedarikçi teklif no" hint="Tedarikçiden teklif aldıysanız yazın; onaylı talepten SA'ya otomatik gelir"><input value={l.tedteklif} maxLength={60} onChange={e => setLine(i, { tedteklif: e.target.value })} /></Field>
              <Field label="Tedarikçi teklif tarihi"><input type="date" value={l.tedtekliftarih} onChange={e => setLine(i, { tedtekliftarih: e.target.value })} /></Field></>}
              {f.siparis && <Field label="İlgili sipariş kalemi"><select value={l.sipariskalemi} onChange={e => setLine(i, { sipariskalemi: e.target.value })}>
                <option value="">—</option>{sipKs.map(k => <option key={k.k3_sipariskalemiid} value={k.k3_sipariskalemiid}>Satır {k.k3_k3satir} · {k.k3_musteriparcano} · {fmtNum(k.k3_miktar)} adet</option>)}</select></Field>}
            </div>
            <Field label="Flowdown şartları (tedarikçiye aktarılacak)">
              <div className="chips">
                <button type="button" className={l.flow.coc ? 'on' : ''} onClick={() => setLine(i, { flow: { ...l.flow, coc: !l.flow.coc } })}>CoC</button>
                <button type="button" className={l.flow.coa ? 'on' : ''} onClick={() => setLine(i, { flow: { ...l.flow, coa: !l.flow.coa } })}>CoA</button>
                <button type="button" className={l.flow.sds ? 'on' : ''} onClick={() => setLine(i, { flow: { ...l.flow, sds: !l.flow.sds } })}>SDS</button>
                <button type="button" className={l.kritik ? 'on' : ''} onClick={() => setLine(i, { kritik: !l.kritik })}>Kritik / güvenlik kritik</button>
              </div>
            </Field>
            <div className="grid2">
              <Field label="Asgari kalan raf ömrü" hint={mz?.k3_rafomruzorunlu ? 'Raf ömrü takipli malzeme: zorunlu' : undefined}><input value={l.flow.rafomru} onChange={e => setLine(i, { flow: { ...l.flow, rafomru: e.target.value } })} /></Field>
              <Field label="Özel şart (taşıma, depolama, müşteri şartı)"><input value={l.flow.ozel} onChange={e => setLine(i, { flow: { ...l.flow, ozel: e.target.value } })} /></Field>
            </div>
          </section>
        );
      })}
      <div className="actions">
        <button className="secondary" onClick={() => setF({ ...f, lines: [...f.lines, newLine(f.lines.at(-1))] })}>+ Kalem ekle</button>
        <span className="muted small">Yeni kalem önceki kalemin değerleriyle gelir; satır no 10'ar artar.</span>
      </div>
      <div className="actions"><button className="primary" disabled={busy} onClick={() => save(true)}>Kaydet ve onaya gönder</button><button className="secondary" disabled={busy} onClick={() => save(false)}>Taslak kaydet</button><span className="muted small">Taslak eksik bilgiyle kaydedilebilir; zorunlu alanlar onaya gönderirken kontrol edilir.</span></div>
    </div>
  );
}

/** Talep onay bildirimi (Outlook bağlantısı). */
const satBildir = (s: Rec, ks: Rec[], c: Adim[], who: string, hatirlatma = false) => notifyApprovers({ set: SET.sat, id: s.k3_satid, page: 'satinalma', belge: `Satın alma talebi ${s.k3_satno}`, chain: c, belgetipi: BT.sat, who, hatirlatma,
  ozet: [['Talep eden', s.k3_talepeden ?? ''], ['Kalem', String(ks.length)], ['Acil', s.k3_acil ? 'Evet' : ''], ['Gerekçe', s.k3_gerekce ?? '']] }).then(n => n.text);

/** Yeni talebin ilk hali: kaynak ve eksik malzemeler doldurulur. */
async function doldur(d: Dolu | undefined, who: string, malzeme: Rec[], byId: Map<string, Rec>): Promise<{ f: SatForm; bilgi: string; oneri?: Map<string, number> }> {
  const f = emptySat(who);
  const ile = (lines: SatLine[]) => (lines.length ? { lines } : {});
  const metin = (n: number, bomsuz = 0) => [n ? `${n} eksik malzeme eklendi; miktar ve şartları kontrol edin.` : 'Eksik malzeme yok.', bomsuz ? `${bomsuz} kalemin BOM'u olmadığı için ihtiyacı hesaplanamadı.` : ''].filter(Boolean).join(' ');
  if (d?.isemri) {
    const ie = await get(SET.isemri, d.isemri), v = await isemriIhtiyaci(ie, byId), ls = eksikSatirlari(v.satirlar, v.tarih, byId);
    return { f: { ...f, kaynak: C(1), isemri: d.isemri, gerekce: `${ie.k3_iseno} malzeme ihtiyacı`, ...ile(ls) }, bilgi: metin(ls.length, v.bomsuz.length) };
  }
  if (d?.siparis) {
    if (!d.ihtiyac) return { f: { ...f, kaynak: C(0), siparis: d.siparis }, bilgi: '' };
    const v = await siparisIhtiyaci(d.siparis, byId), ls = eksikSatirlari(v.satirlar, v.tarih, byId);
    return { f: { ...f, kaynak: C(0), siparis: d.siparis, gerekce: 'Sipariş malzeme ihtiyacı', ...ile(ls) }, bilgi: metin(ls.length, v.bomsuz.length) };
  }
  if (d?.plan?.length) {
    const sec = (await planOku(malzeme, byId)).satirlar.filter(x => d.plan!.includes(x.malzeme) && x.oneri > 0);
    if (sec.length) return { f: { ...f, ...oneriTalebi(sec, byId) }, bilgi: `${sec.length} malzeme öneriyle geldi. Miktarı, ihtiyaç tarihini ve şartları kontrol edin; tedarikçinin en az sipariş miktarı hesaba katılmaz.`, oneri: new Map(sec.map(x => [x.malzeme, x.oneri])) };
    return { f: { ...f, kaynak: C(2), lines: d.plan.map((id, i) => { const m = byId.get(id); return { ...newLine(), satir: (i + 1) * 10, malzeme: id, tanim: m?.k3_ad ?? '', sartname: m?.k3_sartname ?? '', birimi: m?.k3_birim ?? undefined, flow: flowFor(m) }; }) }, bilgi: 'Bu malzeme için öneri yok; miktarı siz yazın.' };
  }
  return { f, bilgi: '' };
}

/* ================================================================ approval block (SAT + SA) */
export function ApprovalCard({ chain, belgetipi, hazirlayan, busy, onApprove, onReturn, onReject, onRemind, title, link }: {
  chain: Adim[]; belgetipi: number; hazirlayan?: string; busy: boolean; onApprove: (adminGerekce?: string) => void; onRemind: () => void; onReturn: (note: string) => void; onReject?: (note: string) => void; title: string; link: () => Promise<string>;
}) {
  const u = useUser(), admin = useAdmin(u);
  const { run } = useAction();
  const [note, setNote] = useState('');
  const cur = current(chain);
  const chk = u.name && cur ? check(chain, u, hazirlayan) : {};
  const remind = () => run(async () => { const [l, to] = await Promise.all([link(), nextMails(chain, belgetipi)]); openMail(mailto(to, [], `Onay talebi: ${title}`, [`Merhaba,`, '', `${title} onayınızı bekliyor${cur ? ` (seviye ${cur.seviye} — ${cur.rol})` : ''}.`, '', l ? `Uygulamada aç: ${l}` : '', '', u.name].join('\n'))); });
  return (
    <section className="card accent">
      <h3>Onay — seviye {cur?.seviye} · {cur?.rol}</h3>
      <ChainTable chain={chain} />
      {'err' in chk && chk.err && <p className="warn small">{chk.err}</p>}
      {'warn' in chk && chk.warn && <p className="warn small">{chk.warn}</p>}
      <Field label="Gerekçe (iade / ret için zorunlu)"><input value={note} onChange={e => setNote(e.target.value)} /></Field>
      <div className="actions">
        <button className="primary" disabled={busy || !!('err' in chk && chk.err)} onClick={() => onApprove()}>Onayla</button>
        <button className="secondary" disabled={busy} onClick={() => onReturn(note)}>Düzeltmeye iade et</button>
        {onReject && <button className="link danger" disabled={busy} onClick={() => onReject(note)}>Reddet</button>}
        <button className="link" disabled={busy} onClick={onRemind}>Onaylayıcıya hatırlat</button>
        <button className="link" onClick={remind}>E-posta taslağı aç</button>
      </div>
      <AdminOnay admin={admin} busy={busy} ne="Bekleyen bütün onay seviyeleri geçilir." onGec={onApprove} />
    </section>
  );
}
export function ChainTable({ chain }: { chain: Adim[] }) {
  const cur = current(chain);
  if (!chain.length) return null;
  return (
    <table className="follow"><tbody>{chain.map(a => (
      <tr key={a.seviye}>
        <td><b>S{a.seviye} · {a.rol}</b><div className="muted small">{a.kosullar.join(' · ')}</div></td>
        <td>{a.adaylar.length ? a.adaylar.map(x => x.ad || x.eposta).join(', ') : <span className="muted small">Matriste kişi yok</span>}</td>
        <td>{a.onaylayan ? <><Badge text={`✓ ${a.onaylayan}`} tone="green" /><div className="muted small">{fmtDateTime(a.zaman)}</div>{a.uyari && <div className="warn small">{a.uyari}</div>}</> : <Badge text="Bekliyor" tone={a === cur ? 'amber' : 'grey'} />}</td>
      </tr>))}</tbody></table>
  );
}

/* ================================================================ SAT detail */
function SatDetail({ id, go }: { id: string; go: (v: View) => void }) {
  const { byId } = useMasters();
  const nav = useNav();
  const u = useUser();
  const { busy, run } = useAction();
  const [x, setX] = useState<Awaited<ReturnType<typeof loadSat>> | null>(null);
  const [saks, setSaks] = useState<Rec[]>([]);
  const [note, setNote] = useState('');
  const load = useCallback(async () => {
    const r = await loadSat(id); setX(r);
    setSaks(r.ks.length ? await list(SET.satinalmakalemi, { select: ['k3_satinalmakalemiid', '_k3_satkalemi_value', '_k3_satinalma_value', 'k3_ad', 'k3_miktar'], filter: r.ks.map(k => `_k3_satkalemi_value eq ${k.k3_satkalemiid}`).join(' or ') }) : []);
  }, [id]);
  useEffect(() => { load(); }, [load]);
  if (!x) return <Yukleniyor />;
  const { s, ks } = x;
  const d = s.k3_durum;
  const chain = parseChain(s.k3_onayzinciri);
  const act = (f: () => Promise<unknown>, msg: string) => run(async () => { const r = await f(); await load(); return [msg, typeof r === 'string' ? r : ''].filter(Boolean).join('. '); });
  const bild = (c: Adim[], hatirlatma = false) => satBildir(s, ks, c, u.name, hatirlatma);
  const eksik = d === SD.taslak ? satEksik(toSatForm(s, ks), byId).eksik : [];
  return (
    <div className="page wide">
      <div className="page-head"><button className="back" onClick={() => go({ v: 'list', tab: 'sat' })}>‹ Talepler</button>
        {(d === SD.onayli || d === SD.kismi) && <button className="primary" onClick={() => go({ v: 'saNew' })}>SA'ya aktar →</button>}</div>
      <div className="card">
        <div className="row-main"><h1 style={{ margin: 0 }}>{s.k3_satno}</h1><div>{s.k3_acil && <Badge text="Acil alım" tone="red" />} <Badge text={label(SAT_DURUM, d)} tone={satTone(d)} /></div></div>
        <div className="row-sub"><span>{s.k3_talepeden} · {s.k3_birim}</span><span>{fmtDate(s.k3_tarih)}</span><span>{label(SAT_KAYNAK, s.k3_kaynak)}</span>
          {ref(s, 'k3_siparis') && <button className="link" onClick={() => nav({ page: 'siparis' })}>Müşteri siparişi →</button>}
          {ref(s, 'k3_isemri') && <button className="link" onClick={() => nav({ page: 'isemri', id: ref(s, 'k3_isemri') })}>İş emri →</button>}
          {s.k3_onaylayan && <span>Onay: {s.k3_onaylayan} · {fmtDateTime(s.k3_onayzamani)}</span>}</div>
        {s.k3_gerekce && <p className="small pre">{s.k3_gerekce}</p>}
        {eksik.length > 0 && <p className="warn small">Onaya göndermek için eksik: {eksik.join(' · ')}</p>}
      </div>
      <section className="card">
        <h2>Kalemler</h2>
        <table className="follow">
          <thead><tr><th>Satır / malzeme</th><th>Miktar · ihtiyaç</th><th>Tedarikçi · flowdown</th><th>SA</th></tr></thead>
          <tbody>{ks.map(k => { const mz = byId.get(ref(k, 'k3_malzeme') ?? ''); const sa = saks.filter(a => ref(a, 'k3_satkalemi') === k.k3_satkalemiid); return (
            <tr key={k.k3_satkalemiid}>
              <td><b>{k.k3_satir} · {mz?.k3_kod} {mz?.k3_ad}</b><div className="muted small">{k.k3_sartname}{k.k3_kritik ? ' · KRİTİK' : ''}</div></td>
              <td>{k.k3_miktar == null ? '—' : fmtNum(k.k3_miktar)} {label(BIRIM, k.k3_birimi)}<div className="muted small">{fmtDate(k.k3_ihtiyactarihi)}</div></td>
              <td>{byId.get(ref(k, 'k3_onerilentedarikci') ?? '')?.k3_ad ?? '—'}{satTeklif(k) && <div className="small">Teklif {satTeklif(k)}</div>}<div className="muted small">{flowText(JSON.parse(k.k3_flowdown || '{}'))}</div></td>
              <td>{sa.length ? sa.map(a => <div key={a.k3_satinalmakalemiid}><button className="link" onClick={() => go({ v: 'sa', id: ref(a, 'k3_satinalma')! })}>{a.k3_ad}</button> <span className="muted small">{fmtNum(a.k3_miktar)}</span></div>) : <span className="muted small">{remaining(k) > 0 ? `${fmtNum(remaining(k))} açık` : '—'}</span>}</td>
            </tr>); })}</tbody>
        </table>
      </section>
      {chain.length > 0 && d !== SD.onayda && <section className="card"><h3>Onay zinciri</h3><ChainTable chain={chain} /></section>}
      {d === SD.taslak && <div className="actions">
        <button className="secondary" onClick={() => go({ v: 'satEdit', id })}>Düzenle</button>
        <button className="primary" disabled={busy || eksik.length > 0} onClick={() => act(async () => bild(await submitSat(s, ks, byId, u)), 'Talep onaya gönderildi')}>Onaya gönder</button>
      </div>}
      {d === SD.onayda && <ApprovalCard chain={chain} belgetipi={BT.sat} hazirlayan={s.k3_talepeden} busy={busy} title={`Satın alma talebi ${s.k3_satno}`} link={() => appLink('satinalma', id)}
        onRemind={() => act(() => bild(chain, true), '')}
        onApprove={g => act(async () => { const r = await approveSat(s, u, g); return r.tamam ? 'Talep onaylandı' : bild(r.chain); }, 'Onay verildi')} onReturn={n => act(() => returnSat(s, n, false, u.name), 'Talep düzeltmeye iade edildi')} onReject={n => act(() => returnSat(s, n, true, u.name), 'Talep reddedildi')} />}
      {[SD.taslak, SD.onayda, SD.onayli].includes(d) && <details className="card"><summary>Talebi iptal et</summary>
        <Field label="İptal gerekçesi"><input value={note} onChange={e => setNote(e.target.value)} /></Field>
        <button className="secondary" disabled={busy} onClick={() => act(() => cancelSat(s, ks, note, u.name), 'Talep iptal edildi')}>İptal et</button></details>}
      {s.k3_gecmis && <details className="card"><summary>Geçmiş</summary><p className="small pre">{s.k3_gecmis}</p></details>}
    </div>
  );
}

/* ================================================================ SAT → SA */
function SaCreate({ go }: { go: (v: View) => void }) {
  const { byId, tedarikci } = useMasters();
  const u = useUser();
  const { busy, run } = useAction();
  const [d, setD] = useState<Awaited<ReturnType<typeof openSatLines>> | null>(null);
  const [sel, setSel] = useState<Record<string, { on: boolean; ted: string; miktar: string }>>({});
  useEffect(() => {
    openSatLines().then(r => { setD(r); setSel(Object.fromEntries(r.lines.map(k => [k.k3_satkalemiid, { on: false, ted: ref(k, 'k3_onerilentedarikci') ?? '', miktar: sayiYaz(remaining(k)) }]))); });
  }, []);
  if (!d) return <Yukleniyor />;
  const chosen = d.lines.filter(k => sel[k.k3_satkalemiid]?.on);
  const groups = new Set(chosen.map(k => sel[k.k3_satkalemiid].ted).filter(Boolean)).size;
  const create = () => run(async () => {
    const out = await createSaFromLines(chosen.map(k => ({ k, ted: sel[k.k3_satkalemiid].ted, miktar: sayiOku(sel[k.k3_satkalemiid].miktar, `${k.k3_ad} miktarı`) ?? 0 })), d.sats, byId, u.name);
    go(out.length === 1 ? { v: 'sa', id: out[0].k3_satinalmaid } : { v: 'list', tab: 'sa' });
    return `${out.map(s => s.k3_sano).join(', ')} taslak olarak açıldı; fiyat ve şartları tamamlayıp onaya gönderin.`;
  });
  return (
    <div className="page wide">
      <div className="page-head"><button className="back" onClick={() => go({ v: 'list', tab: 'sa' })}>‹ Siparişler</button><h1>Onaylı taleplerden SA oluştur</h1></div>
      <p className="muted small">Kalemleri seçin; aynı tedarikçinin kalemleri tek SA'da toplanır. Kısmi miktar girilebilir; kalan miktar talepte açık kalır. Talepte onaylanan tedarikçi burada değişmez; başka tedarikçi için talebi iptal edip yenisini açın.</p>
      {!d.lines.length ? <div className="card"><p className="muted">SA'ya aktarılacak onaylı talep kalemi yok.</p></div> : (
        <section className="card">
          <table className="follow">
            <thead><tr><th /><th>Talep / malzeme</th><th>Kalan · ihtiyaç</th><th>Tedarikçi</th><th>SA miktarı</th></tr></thead>
            <tbody>{d.lines.map(k => {
              const s = d.sats.get(ref(k, 'k3_sat') ?? ''); const mz = byId.get(ref(k, 'k3_malzeme') ?? ''); const v = sel[k.k3_satkalemiid];
              const set = (p: Partial<typeof v>) => setSel({ ...sel, [k.k3_satkalemiid]: { ...v, ...p } });
              return (
                <tr key={k.k3_satkalemiid}>
                  <td><input type="checkbox" checked={v.on} onChange={e => set({ on: e.target.checked })} aria-label="Seç" /></td>
                  <td><b>{s?.k3_satno} / {k.k3_satir}</b>{s?.k3_acil && <> <Badge text="Acil" tone="red" /></>}<div className="muted small">{mz?.k3_kod} {mz?.k3_ad} · {k.k3_sartname}</div></td>
                  <td>{fmtNum(remaining(k))} {label(BIRIM, k.k3_birimi)}<div className="muted small">{fmtDate(k.k3_ihtiyactarihi)}</div></td>
                  <td>{ref(k, 'k3_onerilentedarikci') ? <>{byId.get(v.ted)?.k3_ad}<div className="muted small">{satTeklif(k) ? `Teklif ${satTeklif(k)}` : 'Talepte onaylandı'}</div></>
                    : <><Ara value={v.ted} onChange={t => set({ ted: t })} secenekler={tedarikci.filter(t => s?.k3_acil || t.k3_onaydurumu === C(0)).map(t => ({ id: t.k3_tedarikciid, ad: `${t.k3_ad}${t.k3_onaydurumu !== C(0) ? ' (OTL dışı)' : ''}`, alt: t.k3_kod }))} /><div className="muted small">Talepte tedarikçi yazılmamış</div></>}</td>
                  <td><input inputMode="decimal" style={{ maxWidth: 110 }} value={v.miktar} onChange={e => set({ miktar: e.target.value })} /></td>
                </tr>);
            })}</tbody>
          </table>
          <div className="actions"><button className="primary" disabled={busy || !chosen.length} onClick={create}>{chosen.length ? `${chosen.length} kalemle ${groups || 1} SA oluştur` : 'Kalem seçin'}</button></div>
        </section>
      )}
    </div>
  );
}

/* ================================================================ SA detail */
function SaDetail({ id, go }: { id: string; go: (v: View) => void }) {
  const { byId } = useMasters();
  const nav = useNav();
  const u = useUser();
  const { busy, run } = useAction();
  const [x, setX] = useState<Awaited<ReturnType<typeof loadSa>> | null>(null);
  const [h, setH] = useState<SaHead | null>(null);
  const [ls, setLs] = useState<SaLineEdit[]>([]);
  const [note, setNote] = useState('');
  const [print, setPrint] = useState(false);
  const load = useCallback(async () => { const r = await loadSa(id); setX(r); setH(toSaHead(r.sa)); setLs(toSaLines(r.ks)); }, [id]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { if (!print) return; const t = setTimeout(() => { window.print(); setPrint(false); }, 300); return () => clearTimeout(t); }, [print]);
  if (!x || !h) return <Yukleniyor />;
  const { sa, ks } = x;
  const d = sa.k3_durum;
  const ted = byId.get(ref(sa, 'k3_tedarikci') ?? '');
  const chain = parseChain(sa.k3_onayzinciri);
  const edit = d === PD.taslak;
  const dirty = edit && (JSON.stringify(h) !== JSON.stringify(toSaHead(sa)) || JSON.stringify(ls) !== JSON.stringify(toSaLines(ks)));
  const miss = edit ? checkSaReady(sa, ks) : [];
  const act = (f: () => Promise<unknown>, msg: string) => run(async () => { const r = await f(); await load(); return [msg, typeof r === 'string' ? r : ''].filter(Boolean).join('. '); });
  const para = label(PARA, h.parabirimi ?? C(0));
  const bild = (c: Adim[], hatirlatma = false) => notifyApprovers({ set: SET.satinalma, id, page: 'satinalma', q: 'sa', belge: `Satın alma siparişi ${sa.k3_sano}`, chain: c, belgetipi: BT.sa, who: u.name, hatirlatma,
    ozet: [['Tedarikçi', `${ted?.k3_kod ?? ''} ${ted?.k3_ad ?? ''}`.trim()], ['Tutar', `${fmtNum(sa.k3_toplam)} ${label(PARA, sa.k3_parabirimi)}${sa.k3_tlkarsiligi ? ` (≈ ${fmtNum(sa.k3_tlkarsiligi)} TL)` : ''}`], ['Hazırlayan', sa.k3_hazirlayan ?? u.name], ['Acil / kritik', [sa.k3_acil && 'Acil', sa.k3_kritik && 'Kritik'].filter(Boolean).join(', ')]] }).then(n => n.text);
  const send = () => act(async () => {
    const to = splitMails(sa.k3_ilgilikisi ?? '').filter(x => MAIL_RE.test(x)); // alanda kişi adı da olabilir
    openMail(mailto(to, [], `Satın alma siparişi ${sa.k3_sano} — K3 Kompozit`, saMailBody(sa, ks, byId, u.name)));
    await markSent(sa, u.name, to.join(', '));
  }, 'E-posta taslağı açıldı; SA "Gönderildi" olarak kaydedildi. Teyit mal kabul ekranından girilir.');
  const setLine = (i: number, p: Partial<SaLineEdit>) => setLs(ls.map((l, k) => (k === i ? { ...l, ...p } : l)));
  return (
    <div className="page wide">
      <div className="page-head"><button className="back" onClick={() => go({ v: 'list', tab: 'sa' })}>‹ Siparişler</button>
        <div className="actions"><button className="secondary" onClick={() => setPrint(true)}>FR-PUR-002-01 yazdır</button>
          {[PD.gonderildi, PD.teyit, PD.kismi].includes(d) && <button className="secondary" onClick={() => nav({ page: 'malkabul' })}>Mal kabul →</button>}</div></div>
      <div className="card">
        <div className="row-main"><h1 style={{ margin: 0 }}>{sa.k3_sano}</h1><div>{sa.k3_acil && <Badge text="Acil" tone="red" />} {sa.k3_kritik && <Badge text="Kritik" tone="amber" />} <Badge text={label(SA_DURUM, d)} tone={saTone(d)} /></div></div>
        <div className="row-sub"><span>{ted?.k3_ad}{ted && ted.k3_onaydurumu !== C(0) ? ' (OTL dışı)' : ''}</span><span>{fmtDate(sa.k3_tarih)}</span><span>Hazırlayan: {sa.k3_hazirlayan ?? '—'}</span>
          <span>{fmtNum(edit ? saTotal(ls) : sa.k3_toplam)} {para}</span>{sa.k3_gonderimzamani && <span>Gönderim: {fmtDateTime(sa.k3_gonderimzamani)}</span>}</div>
        {edit && miss.length > 0 && <p className="warn small">Onaya göndermek için eksik (QP-PUR-002 §7.1): {miss.join(', ')}{dirty ? ' — önce kaydedin' : ''}</p>}
      </div>

      <section className="card">
        <h2>Satın alma siparişi (FR-PUR-002-01)</h2>
        {edit ? <>
          <Field label="Para birimi"><Choice options={PARA} value={h.parabirimi} onChange={v => setH({ ...h, parabirimi: v })} /></Field>
          <div className="grid3">
            {(h.parabirimi ?? C(0)) !== C(0) && <Field label="TL karşılığı" hint="Onay eşiği (TL) için; kur çevrimi yapılmaz"><input inputMode="decimal" value={h.tlkarsiligi} onChange={e => setH({ ...h, tlkarsiligi: e.target.value })} /></Field>}
            <Field label="Ödeme şartı"><OdemeSarti value={h.odemesarti} onChange={v => setH({ ...h, odemesarti: v })} /></Field>
            <Field label="Teslim yeri / şekli"><input value={h.teslimyeri} onChange={e => setH({ ...h, teslimyeri: e.target.value })} /></Field>
            <Field label="Tedarikçi teklif no / tarih" hint="Onaylı talepten gelir"><input value={h.tedarikciteklifno} onChange={e => setH({ ...h, tedarikciteklifno: e.target.value })} /></Field>
            <Field label="Tedarikçi ilgili kişi / e-posta"><input value={h.ilgilikisi} onChange={e => setH({ ...h, ilgilikisi: e.target.value })} /></Field>
          </div>
        </> : <dl className="kvgrid">
          {[['Ödeme / para birimi', `${sa.k3_odemesarti ?? ''} · ${label(PARA, sa.k3_parabirimi)}`], ['TL karşılığı', sa.k3_tlkarsiligi ? `${fmtNum(sa.k3_tlkarsiligi)} TL` : ''], ['Teslim yeri / şekli', sa.k3_teslimyeri], ['Tedarikçi teklif no', sa.k3_tedarikciteklifno], ['İlgili kişi / e-posta', sa.k3_ilgilikisi], ['Tedarikçi sipariş no / teyit', [sa.k3_tedarikcisiparisno, sa.k3_teyittekisano && `teyit ${sa.k3_teyittekisano} · ${fmtDate(sa.k3_teyittarihi)}`].filter(Boolean).join(' · ')]]
            .filter(([, v]) => v).map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>}
        <table className="follow">
          <thead><tr><th>Satır / malzeme</th><th>Miktar</th><th>Birim fiyat ({para})</th><th>Termin</th><th>Şartname</th><th className="num">Tutar</th></tr></thead>
          <tbody>{ks.map((k, i) => { const mz = byId.get(ref(k, 'k3_malzeme') ?? ''); const l = ls[i]; return (
            <tr key={k.k3_satinalmakalemiid} data-satir={k.k3_satir}>
              <td><b>{k.k3_satir} · {mz?.k3_kod}</b><div className="muted small">{mz?.k3_ad}</div></td>
              <td data-alan="Miktar">{edit ? <input inputMode="decimal" style={{ maxWidth: 90 }} value={l.miktar} onChange={e => setLine(i, { miktar: e.target.value })} /> : fmtNum(k.k3_miktar, 3)} <span className="muted small">{label(BIRIM, mz?.k3_birim)}</span>{!edit && (k.k3_teslimalinan ?? 0) > 0 && <div className="muted small">{fmtNum(k.k3_teslimalinan, 3)} teslim alındı</div>}{(k.k3_kapananmiktar ?? 0) > 0 && <div className="muted small">{fmtNum(k.k3_kapananmiktar, 3)} kapatıldı: {k.k3_kapamanedeni}</div>}</td>
              <td data-alan="Birim fiyat">{edit ? <input inputMode="decimal" style={{ maxWidth: 110 }} value={l.birimfiyat} onChange={e => setLine(i, { birimfiyat: e.target.value })} /> : fmtNum(k.k3_birimfiyat)}</td>
              <td data-alan="Termin">{edit ? <input type="date" min={today()} value={l.termin} onChange={e => setLine(i, { termin: e.target.value })} /> : fmtDate(k.k3_termin)}{k._ihtiyac && ((edit ? l.termin : k.k3_termin) ?? '') > k._ihtiyac && <div className="warn small">İhtiyaç {fmtDate(k._ihtiyac)}: geç kalıyor</div>}</td>
              <td data-alan="Şartname">{edit ? <input value={l.sartname} onChange={e => setLine(i, { sartname: e.target.value })} /> : k.k3_sartname}</td>
              <td className="num">{fmtNum(edit ? num(l.miktar) * num(l.birimfiyat) : (k.k3_miktar ?? 0) * (k.k3_birimfiyat ?? 0))}</td>
            </tr>); })}
            <tr><td colSpan={5} style={{ textAlign: 'right' }}><b>Genel toplam</b></td><td className="num"><b>{fmtNum(edit ? saTotal(ls) : sa.k3_toplam)} {para}</b></td></tr></tbody>
        </table>
      </section>

      <section className="card">
        <h2>Teknik şartlar ve flowdown</h2>
        {FLOW_ROWS.map((r, i) => edit
          ? <Field key={r} label={r}><textarea rows={2} value={h.flow[i]} onChange={e => setH({ ...h, flow: h.flow.map((x, k) => (k === i ? e.target.value : x)) })} /></Field>
          : h.flow[i] ? <div key={r} className="kv"><span>{r}</span><b className="pre">{h.flow[i]}</b></div> : null)}
      </section>

      {[PD.gonderildi, PD.teyit, PD.kismi, PD.tamam, PD.iptal].includes(d) && <Kalan ks={ks} acik={![PD.tamam, PD.iptal].includes(d)} byId={byId} busy={busy} onKapat={(k, neden, geri) => act(() => kalaniKapat(id, k, neden, u.name, geri), geri ? 'Miktar yeniden bekleniyor' : 'Kalan miktar kapatıldı')} />}

      {edit && <div className="actions">
        <button className="primary" disabled={busy || !dirty} onClick={() => act(() => saveSa(sa, ks, h, ls, u.name), 'SA kaydedildi')}>Kaydet</button>
        <button className="primary" disabled={busy || dirty} onClick={() => act(async () => bild(await submitSa(sa, ks, ted, u)), 'SA onaya gönderildi')}>Onaya gönder</button>
      </div>}
      {chain.length > 0 && d !== PD.onayda && <section className="card"><h3>Onay zinciri (QP-PUR-002 §8)</h3><ChainTable chain={chain} /></section>}
      {d === PD.onayda && gecTerminler(ks).length > 0 && <p className="warn small">Termin ihtiyaç tarihinden geç: {gecTerminler(ks).join('; ')}.</p>}
      {d === PD.onayda && <ApprovalCard chain={chain} belgetipi={BT.sa} hazirlayan={sa.k3_hazirlayan} busy={busy} title={`Satın alma siparişi ${sa.k3_sano} (${fmtNum(sa.k3_toplam)} ${label(PARA, sa.k3_parabirimi)})`} link={() => appLink('satinalma', id).then(l => l && `${l}&q=sa`)}
        onRemind={() => act(() => bild(chain, true), '')}
        onApprove={g => act(async () => { const r = await approveSa(sa, u, g); return r.tamam ? 'Onay zinciri tamamlandı' : bild(r.chain); }, 'Onay verildi')} onReturn={n => act(() => returnSa(sa, n, u.name), 'SA düzeltmeye iade edildi')} />}
      {d === PD.onayli && <section className="card accent">
        <h3>Tedarikçiye gönder</h3>
        <p className="small">Alıcı: {sa.k3_ilgilikisi || '—'}. E-posta istemcinizde FR-PUR-002-01 içeriğiyle taslak açılır; isterseniz "yazdır" ile PDF alıp ekleyin. Gönderimden sonra mal kabul bu SA'yı teslim almaya açılır.</p>
        <div className="actions"><button className="primary" disabled={busy} onClick={send}>E-posta taslağını aç ve gönderildi kaydet</button>
          <button className="link" disabled={busy} onClick={() => act(() => returnSa(sa, note || 'Gönderim öncesi düzeltme', u.name), 'Taslağa alındı')}>Taslağa geri al</button></div>
      </section>}
      {[PD.taslak, PD.onayda, PD.onayli].includes(d) && <details className="card"><summary>SA'yı iptal et</summary>
        <p className="muted small">Talep kalemlerindeki miktar talebe geri döner.</p>
        <Field label="Gerekçe"><input value={note} onChange={e => setNote(e.target.value)} /></Field>
        <button className="secondary" disabled={busy} onClick={() => act(() => cancelSa(sa, ks, note, u.name), 'SA iptal edildi')}>İptal et</button></details>}
      {sa.k3_gecmis && <details className="card"><summary>Geçmiş</summary><p className="small pre">{sa.k3_gecmis}</p></details>}
      {print && <PrintArea><SaPrint sa={sa} ks={ks} ted={ted} byId={byId} /></PrintArea>}
    </div>
  );
}

/** Gönderilmiş SA'da gelmeyecek miktarı kapatma. */
function Kalan({ ks, acik, byId, busy, onKapat }: { ks: Rec[]; acik: boolean; byId: Map<string, Rec>; busy: boolean; onKapat: (kalemId: string, neden: string, geri: boolean) => void }) {
  const [neden, setNeden] = useState('');
  const xs = ks.filter(k => (acik && saKalan(k) > 0) || (k.k3_kapananmiktar ?? 0) > 0);
  if (!xs.length) return null;
  return (
    <details className="card"><summary>Teslim edilmeyen miktar</summary>
      <p className="muted small">Tedarikçi kalanı göndermeyecekse kapatın. Miktar "yolda" görünmez, eksik yeniden malzeme planına girer. Uygulama tedarikçiye bilgi vermez; iptali tedarikçiye ayrıca yazın.</p>
      <Field label="Gerekçe *"><input value={neden} onChange={e => setNeden(e.target.value)} /></Field>
      <table className="follow"><tbody>{xs.map(k => { const m = byId.get(ref(k, 'k3_malzeme') ?? ''), b = label(BIRIM, m?.k3_birim), kalan = saKalan(k), kap = k.k3_kapananmiktar ?? 0, is = (geri: boolean) => { onKapat(k.k3_satinalmakalemiid, neden, geri); }; return (
        <tr key={k.k3_satinalmakalemiid}><td><b>{k.k3_satir} · {m?.k3_ad}</b><div className="muted small">Sipariş {fmtNum(k.k3_miktar, 3)}, gelen {fmtNum(k.k3_teslimalinan ?? 0, 3)}{kap ? `, kapatılan ${fmtNum(kap, 3)}` : ''} {b}</div></td>
          <td>{acik && kalan > 0 && <button className="secondary" disabled={busy || !neden.trim()} onClick={() => is(false)}>Kalanı kapat ({fmtNum(kalan, 3)} {b})</button>}
            {kap > 0 && <button className="link" disabled={busy || !neden.trim()} onClick={() => is(true)}>Kapatmayı geri al</button>}</td></tr>); })}</tbody></table>
    </details>
  );
}

function SaPrint({ sa, ks, ted, byId }: { sa: Rec; ks: Rec[]; ted?: Rec; byId: Map<string, Rec> }) {
  const para = label(PARA, sa.k3_parabirimi);
  const flow = toSaHead(sa).flow;
  const chain = parseChain(sa.k3_onayzinciri);
  return (
    <div className="traveler">
      <div className="tr-head"><div><b>K3 Kompozit</b><div>Satın alma sipariş formu</div></div><div style={{ textAlign: 'right' }}><b>{sa.k3_sano}</b><div>FR-PUR-002-01</div></div></div>
      <table className="tr-grid"><tbody>
        <tr><th>Satın alma no / tarih</th><td>{sa.k3_sano} · {fmtDate(sa.k3_tarih)}</td><th>Tedarikçi kodu / unvanı</th><td>{ted?.k3_kod} · {ted?.k3_ad}</td></tr>
        <tr><th>Teslim yeri / şekli</th><td>{sa.k3_teslimyeri}</td><th>İlgili kişi / e-posta</th><td>{sa.k3_ilgilikisi}</td></tr>
        <tr><th>Ödeme / para birimi</th><td>{sa.k3_odemesarti} · {para}</td><th>Tedarikçi teklif no</th><td>{sa.k3_tedarikciteklifno}</td></tr>
        <tr><th>Tedarikçi sipariş no / teyit</th><td colSpan={3}>{sa.k3_tedarikcisiparisno ?? ''} {sa.k3_teyittarihi ? `· ${fmtDate(sa.k3_teyittarihi)}` : ''}</td></tr>
      </tbody></table>
      <table className="tr-grid">
        <thead><tr><th>SA satır</th><th>K3 malzeme kodu / tanım</th><th>Üretici ürün kodu</th><th>Şartname / rev.</th><th>Miktar</th><th>Birim</th><th>Birim fiyat</th><th>Tutar / termin</th></tr></thead>
        <tbody>{ks.map(k => { const mz = byId.get(ref(k, 'k3_malzeme') ?? ''); return (
          <tr key={k.k3_satinalmakalemiid}><td>{k.k3_satir}</td><td>{mz?.k3_kod} {mz?.k3_ad}</td><td>{mz?.k3_ureticiurunkodu ?? ''}</td><td>{k.k3_sartname}</td><td>{fmtNum(k.k3_miktar, 3)}</td><td>{label(BIRIM, mz?.k3_birim)}</td><td>{fmtNum(k.k3_birimfiyat)}</td><td>{fmtNum((k.k3_miktar ?? 0) * (k.k3_birimfiyat ?? 0))} · {fmtDate(k.k3_termin)}</td></tr>); })}
          <tr><th colSpan={7} style={{ textAlign: 'right' }}>Genel toplam</th><th>{fmtNum(sa.k3_toplam)} {para}</th></tr></tbody>
      </table>
      <table className="tr-grid"><tbody><tr><th colSpan={2} style={{ background: '#eef1f5' }}>Teknik şartlar ve tedarikçi teyidi</th></tr>
        {FLOW_ROWS.map((r, i) => <tr key={r}><th style={{ width: '38%' }}>{r}</th><td className="pre">{flow[i]}</td></tr>)}</tbody></table>
      <table className="tr-grid"><tbody><tr>
        <td style={{ height: 56, verticalAlign: 'top' }}><b>Hazırlayan</b><div>{sa.k3_hazirlayan}</div><div>{fmtDate(sa.k3_tarih)}</div></td>
        <td style={{ verticalAlign: 'top' }}><b>Yetkili satın alma onayı</b>{chain.filter(a => a.onaylayan).map(a => <div key={a.seviye}>S{a.seviye} {a.rol}: {a.onaylayan} · {fmtDate(a.zaman?.slice(0, 10))}</div>)}</td>
        <td style={{ verticalAlign: 'top' }}><b>Tedarikçi teyidi</b><div>Ad / tarih / teyit referansı:</div></td>
      </tr></tbody></table>
      <p className="tr-foot">QP-PUR-002 · Durum: {label(SA_DURUM, sa.k3_durum)} · Yazdırma: {new Date().toLocaleString('tr-TR')}</p>
    </div>
  );
}
