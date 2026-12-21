// Müşteri ana verisi: liste, yeni kayıt, kart (Genel · Adresler · İletişim kişileri · Ticari · İlişkili kayıtlar).
// Kurallar musterikural.ts'de. QP-SAL-001 r08 §7.2 (yeni müşteri üst yönetim onayı), QP-SAL-002 §6 (iletişim kanalları).
import { useCallback, useEffect, useMemo, useState } from 'react';
import { C, fmtDate, fmtDateTime, fmtNum, INCOTERMS, label, list, MUSTERI_DURUM, NCR_DURUM, PARA, ref, SEKTOR, SET, SIPARIS_DURUM, TEKLIF_DURUM, type Rec } from './data';
import { Badge, Choice, Field, useAction, useMasters, useMe } from './ui';
import { useNav } from './App';
import { DataGrid, FollowUp, StatusSplit, SummaryCards, type Col, type FollowRow, type Tone } from './grid';
import {
  adoptLegacy, approve, createMusteri, D, emptyForm, emptyKisi, isLegacy, listKisiler, nextKod, readiness, recipients, reject, saveKisi, saveMusteri,
  setKisiPassive, setPassive, submitForApproval, toForm, usable, usage, type KisiForm, type MusteriForm,
} from './musterikural';

const durumText = (m: Rec) => (isLegacy(m) ? 'Onay kaydı yok' : label(MUSTERI_DURUM, m.k3_durum));
const durumTone = (m: Rec): Tone => (isLegacy(m) ? 'grey' : m.k3_durum === D.onayli ? 'green' : m.k3_durum === D.bekliyor ? 'amber' : m.k3_durum === D.pasif ? 'red' : 'blue');

export default function Musteri({ initialId, q }: { initialId?: string; q?: string }) {
  const fromTeklif = !!q?.includes('from=teklif');
  const [view, setView] = useState<{ v: 'list' } | { v: 'new' } | { v: 'detail'; id: string }>(
    initialId ? { v: 'detail', id: initialId } : q?.startsWith('new') ? { v: 'new' } : { v: 'list' });
  if (view.v === 'new') return <NewMusteri fromTeklif={fromTeklif} onDone={id => setView(id ? { v: 'detail', id } : { v: 'list' })} />;
  if (view.v === 'detail') return <Detail id={view.id} fromTeklif={fromTeklif} onBack={() => setView({ v: 'list' })} />;
  return <MusteriList onOpen={id => setView({ v: 'detail', id })} onNew={() => setView({ v: 'new' })} />;
}

/* ------------------------------------------------------------------ list */
function MusteriList({ onOpen, onNew }: { onOpen: (id: string) => void; onNew: () => void }) {
  const [data, setData] = useState<{ m: Rec[]; k: Rec[]; t: Rec[]; s: Rec[] } | null>(null);
  const [st, setSt] = useState<number | string | null>(null);
  const [f, setF] = useState<'aktif' | 'hepsi'>('aktif');
  const [err, setErr] = useState('');
  useEffect(() => {
    Promise.all([
      list(SET.musteri, { orderBy: ['k3_kod asc'], top: 5000 }),
      list(SET.musterikisi, { select: ['k3_musterikisiid', '_k3_musteri_value', 'k3_eposta', 'k3_teklifalicisi', 'k3_cc', 'k3_pasif'], top: 5000 }),
      list(SET.teklif, { select: ['k3_teklifid', '_k3_musteri_value', 'k3_durum'], top: 5000 }),
      list(SET.siparis, { select: ['k3_siparisid', '_k3_musteri_value', 'k3_durum'], top: 5000 }),
    ]).then(([m, k, t, s]) => setData({ m, k, t, s })).catch(e => setErr(e.message));
  }, []);
  const all = data?.m ?? [];
  const by = useMemo(() => {
    const g = (rs: Rec[]) => { const x = new Map<string, Rec[]>(); rs.forEach(r => { const id = ref(r, 'k3_musteri') ?? ''; x.set(id, [...(x.get(id) ?? []), r]); }); return x; };
    return { k: g(data?.k ?? []), t: g(data?.t ?? []), s: g(data?.s ?? []) };
  }, [data]);
  const rcp = (m: Rec) => recipients(m, by.k.get(m.k3_musteriid) ?? []);
  const openT = (m: Rec) => (by.t.get(m.k3_musteriid) ?? []).filter(r => [C(0), C(1), C(2)].includes(r.k3_durum)).length;
  const openS = (m: Rec) => (by.s.get(m.k3_musteriid) ?? []).filter(r => r.k3_durum < C(4)).length;
  const active = (m: Rec) => m.k3_durum !== D.pasif;
  const noMail = all.filter(m => active(m) && !rcp(m).to.length);
  const follow: FollowRow[] = [];
  for (const m of all) {
    const base = { title: `${m.k3_kod} ${m.k3_ad}`, sub: m.k3_hazirlayan ?? '', mid: label(SEKTOR, m.k3_sektor), midSub: m.k3_ulke ?? '', onClick: () => onOpen(m.k3_musteriid) };
    if (m.k3_durum === D.bekliyor) follow.push({ ...base, key: m.k3_musteriid + 'o', badge: { text: 'Üst yönetim onayı bekliyor', tone: 'amber' } });
    else if (m.k3_durum === D.taslak) follow.push({ ...base, key: m.k3_musteriid + 't', badge: { text: 'Taslak, onaya gönderilmedi', tone: 'blue' } });
    if (active(m) && !rcp(m).to.length && (openT(m) || openS(m) || !isLegacy(m))) follow.push({ ...base, key: m.k3_musteriid + 'e', badge: { text: 'Teklif alıcısı e-postası yok', tone: 'red' } });
  }
  const cols: Col<Rec>[] = [
    { key: 'kod', title: 'Kod', value: r => r.k3_kod, filter: 'text', nowrap: true, render: r => <b>{r.k3_kod}</b> },
    { key: 'ad', title: 'Müşteri', value: r => `${r.k3_ad} ${r.k3_kisaad ?? ''}`, filter: 'text', hideMobileLabel: true, render: r => <><b>{r.k3_ad}</b><div className="muted small">{[r.k3_kisaad, r.k3_ulke].filter(Boolean).join(' · ')}</div></> },
    { key: 'sek', title: 'Sektör', value: r => label(SEKTOR, r.k3_sektor), filter: 'select' },
    { key: 'to', title: 'Teklif alıcısı', value: r => rcp(r).to.join(', '), filter: 'text', render: r => { const x = rcp(r); return x.to.length ? <>{x.to[0]}{x.to.length > 1 ? ` +${x.to.length - 1}` : ''}{x.cc.length > 0 && <div className="muted small">CC: {x.cc.length} kişi</div>}</> : <span className="muted">—</span>; } },
    { key: 'is', title: 'Açık teklif / sipariş', value: r => openT(r) * 1000 + openS(r), align: 'right', render: r => <>{openT(r)} / {openS(r)}<div className="muted small">{(by.t.get(r.k3_musteriid) ?? []).length} teklif toplam</div></> },
    { key: 'dur', title: 'Durum', value: durumText, filter: 'select', render: r => <Badge text={durumText(r)} tone={durumTone(r)} /> },
  ];
  const splitKeys = [...MUSTERI_DURUM.map((t, i) => ({ key: t, label: t, tone: durumTone({ k3_durum: C(i) }), count: all.filter(m => m.k3_durum === C(i)).length })),
    { key: 'Onay kaydı yok', label: 'Onay kaydı yok (ilk yükleme)', tone: 'grey' as Tone, count: all.filter(isLegacy).length }];
  return (
    <div className="page wide">
      <div className="page-head"><div><h1>Müşteriler</h1><p className="muted small">Ana veri · QP-SAL-001 §7.2 yeni müşteri onayı · QP-SAL-002 iletişim kanalları</p></div><button className="primary" onClick={onNew}>+ Yeni müşteri</button></div>
      {err && <div className="card err">{err}</div>}
      {!data && !err && <div className="loading">Yükleniyor…</div>}
      {data && <>
        <SummaryCards items={[
          { label: 'Aktif müşteri', value: String(all.filter(active).length), sub: `${all.length} toplam`, tone: 'blue', onClick: () => { setF('aktif'); setSt(null); } },
          { label: 'Onay bekleyen', value: String(all.filter(m => m.k3_durum === D.bekliyor).length), sub: 'Üst yönetim onayı (yeni müşteri)', tone: all.some(m => m.k3_durum === D.bekliyor) ? 'amber' : 'green', onClick: () => { setSt(MUSTERI_DURUM[1]); setF('hepsi'); } },
          { label: 'Teklif alıcısı eksik', value: String(noMail.length), sub: 'Aktif müşteride e-posta yok', tone: noMail.length ? 'red' : 'green' },
          { label: 'Pasif', value: String(all.filter(m => m.k3_durum === D.pasif).length), sub: 'Yeni teklif açılmaz', tone: 'purple', onClick: () => { setSt(MUSTERI_DURUM[3]); setF('hepsi'); } },
        ]} />
        <div className="dash2">
          <FollowUp rows={follow} head={['Müşteri', 'Sektör']} empty="Bekleyen müşteri işlemi yok." />
          <StatusSplit rows={splitKeys} active={st} onPick={k => { setSt(k); if (k) setF('hepsi'); }} />
        </div>
        <DataGrid rows={all} cols={cols} rowKey={r => r.k3_musteriid} onRow={r => onOpen(r.k3_musteriid)} file="musteriler" search="Kod, ad, e-posta ara…" sort={{ key: 'kod', dir: 1 }}
          pre={r => (f === 'hepsi' || active(r)) && (!st || durumText(r) === st)}
          extra={<div className="chips"><button className={f === 'aktif' ? 'on' : ''} onClick={() => setF('aktif')}>Aktif</button><button className={f === 'hepsi' ? 'on' : ''} onClick={() => setF('hepsi')}>Hepsi</button></div>} />
      </>}
    </div>
  );
}

/* ------------------------------------------------------------------ shared form sections */
type Sec = 'genel' | 'adres' | 'ticari';
function MusteriFields({ v, set, sec, kodLocked, kodHint }: { v: MusteriForm; set: (p: Partial<MusteriForm>) => void; sec: Sec; kodLocked?: boolean; kodHint?: string }) {
  if (sec === 'genel') return <>
    <div className="grid3">
      <Field label="Müşteri kodu (3 hane)" hint={kodLocked ? 'Kilitli: teklif / sipariş var (iç no ve ürün ID bu koda bağlı)' : kodHint}>
        <input value={v.kod} maxLength={3} inputMode="numeric" disabled={kodLocked} onChange={e => set({ kod: e.target.value.replace(/\D/g, '') })} /></Field>
      <Field label="Kısa ad"><input value={v.kisaad} maxLength={50} onChange={e => set({ kisaad: e.target.value })} /></Field>
      <Field label="Ülke"><input value={v.ulke} onChange={e => set({ ulke: e.target.value })} /></Field>
    </div>
    <Field label="Müşteri adı / ünvan"><input value={v.ad} maxLength={200} onChange={e => set({ ad: e.target.value })} /></Field>
    <Field label="Sektör" hint="Savunma: ITAR/EAR ihracat kontrolü teklif aşamasında · Havacılık: SHGM (QP-SAL-001 §11)"><Choice options={SEKTOR} value={v.sektor} onChange={i => set({ sektor: i })} /></Field>
    <div className="grid3">
      <Field label="Vergi dairesi"><input value={v.vergidairesi} onChange={e => set({ vergidairesi: e.target.value })} /></Field>
      <Field label="Vergi no"><input value={v.vergino} maxLength={20} onChange={e => set({ vergino: e.target.value })} /></Field>
      <Field label="Telefon"><input value={v.telefon} maxLength={30} onChange={e => set({ telefon: e.target.value })} /></Field>
    </div>
    <Field label="Genel e-posta" hint="Teklif alıcısı işaretli kişi yoksa teklif maili buraya gider"><input type="email" value={v.eposta} onChange={e => set({ eposta: e.target.value })} /></Field>
    <Field label="Notlar"><textarea rows={2} value={v.notlar} onChange={e => set({ notlar: e.target.value })} /></Field>
  </>;
  if (sec === 'adres') return <>
    <Field label="Fatura adresi"><textarea rows={3} value={v.faturaadresi} onChange={e => set({ faturaadresi: e.target.value })} /></Field>
    <Field label="Teslim adresi" hint="Sevkiyat (FR-LOG-006) ve CoC bu adresi kullanır"><textarea rows={3} value={v.adres} onChange={e => set({ adres: e.target.value })} /></Field>
    {!v.adres.trim() && v.faturaadresi.trim() && <button type="button" className="link" onClick={() => set({ adres: v.faturaadresi })}>Fatura adresini teslim adresine kopyala</button>}
  </>;
  return <>
    <Field label="Varsayılan para birimi" hint="Yeni teklif bu para birimiyle açılır"><Choice options={PARA} value={v.parabirimi} onChange={i => set({ parabirimi: i })} /></Field>
    <Field label="Ödeme şartı" hint="Yeni teklife varsayılan olarak gelir"><input value={v.odemesarti} maxLength={200} placeholder="ör. Fatura tarihinden itibaren 60 gün" onChange={e => set({ odemesarti: e.target.value })} /></Field>
    <Field label="Incoterms" hint="QP-SAL-002 §7.3 lojistik gereksinimi"><Choice options={INCOTERMS} value={v.incoterms} onChange={i => set({ incoterms: i })} /></Field>
    <label className="check"><input type="checkbox" checked={v.parcaliteslim} onChange={e => set({ parcaliteslim: e.target.checked })} /> Parçalı teslimat kabul ediliyor</label>
  </>;
}

/* ------------------------------------------------------------------ new */
function NewMusteri({ fromTeklif, onDone }: { fromTeklif: boolean; onDone: (id?: string) => void }) {
  const masters = useMasters();
  const me = useMe();
  const { busy, run } = useAction();
  const [all, setAll] = useState<Rec[] | null>(null);
  const [v, setV] = useState<MusteriForm>(emptyForm());
  const [err, setErr] = useState('');
  useEffect(() => {
    list(SET.musteri, { select: ['k3_musteriid', 'k3_kod', 'k3_ad'], top: 5000 })
      .then(rs => { setAll(rs); setV(s => ({ ...s, kod: s.kod || nextKod(rs) })); }).catch(e => setErr(e.message));
  }, []);
  const set = (p: Partial<MusteriForm>) => setV(s => ({ ...s, ...p }));
  const save = () => run(async () => {
    const m = await createMusteri(v, all ?? [], me);
    masters.reload();
    onDone(m.k3_musteriid);
    return `${m.k3_kod} ${m.k3_ad} kaydedildi (taslak). İletişim kişilerini ekleyip onaya gönderin.`;
  });
  return (
    <div className="page">
      <button className="back" onClick={() => onDone()}>← Müşteriler</button>
      <h1>Yeni müşteri</h1>
      <p className="muted small">Kayıt taslak açılır; teklif alıcısı tanımlanınca üst yönetim onayına gönderilir (QP-SAL-001 §7.2).{fromTeklif ? ' Kayıttan sonra teklife dönebilirsiniz.' : ''}</p>
      {err && <div className="card err">{err}</div>}
      {!all && !err ? <div className="loading">Yükleniyor…</div> : <>
        <section className="card"><h2>Genel</h2><MusteriFields v={v} set={set} sec="genel" kodHint="Sıradaki boş kod önerildi; değiştirebilirsiniz. İlk teklif / siparişten sonra kilitlenir." /></section>
        <section className="card"><h2>Adresler</h2><MusteriFields v={v} set={set} sec="adres" /></section>
        <section className="card"><h2>Ticari</h2><MusteriFields v={v} set={set} sec="ticari" />
          <div className="actions"><button className="primary" disabled={busy} onClick={save}>Müşteriyi kaydet</button></div>
        </section>
      </>}
    </div>
  );
}

/* ---------------------------------------------------------------- detail */
type Tab = Sec | 'kisi' | 'iliski';
const TABS: [Tab, string][] = [['genel', 'Genel'], ['adres', 'Adresler'], ['kisi', 'İletişim kişileri'], ['ticari', 'Ticari'], ['iliski', 'İlişkili kayıtlar']];

function Detail({ id, fromTeklif, onBack }: { id: string; fromTeklif: boolean; onBack: () => void }) {
  const masters = useMasters();
  const me = useMe();
  const go = useNav();
  const { busy, run } = useAction();
  const [m, setM] = useState<Rec | null>(null);
  const [kisiler, setKisiler] = useState<Rec[]>([]);
  const [all, setAll] = useState<Rec[]>([]);
  const [use, setUse] = useState<Awaited<ReturnType<typeof usage>> | null>(null);
  const [v, setV] = useState<MusteriForm>(emptyForm());
  const [tab, setTab] = useState<Tab>('genel');
  const [note, setNote] = useState('');
  const load = useCallback(async () => {
    const [x, ks, rs, u] = await Promise.all([
      list(SET.musteri, { filter: `k3_musteriid eq ${id}` }).then(r => r[0]), listKisiler(id),
      list(SET.musteri, { select: ['k3_musteriid', 'k3_kod', 'k3_ad'], top: 5000 }), usage(id),
    ]);
    setM(x); setKisiler(ks); setAll(rs); setUse(u); setV(toForm(x));
  }, [id]);
  useEffect(() => { load(); }, [load]);
  if (!m || !use) return <div className="page"><div className="loading">Yükleniyor…</div></div>;
  const act = (f: () => Promise<unknown>, msg: string) => run(async () => { const r = await f(); await load(); masters.reload(); return typeof r === 'string' ? r : msg; });
  const set = (p: Partial<MusteriForm>) => setV(s => ({ ...s, ...p }));
  const dirty = JSON.stringify(v) !== JSON.stringify(toForm(m));
  const miss = readiness(m, kisiler);
  const r = recipients(m, kisiler);
  const steps = ['Taslak', 'Üst yönetim onayı', 'Onaylı'];
  const cur = isLegacy(m) ? -1 : m.k3_durum === D.pasif ? 3 : m.k3_durum - C(0);
  return (
    <div className="page wide">
      <div className="page-head"><button className="back" onClick={onBack}>← Müşteriler</button>
        {usable(m) && m.k3_durum !== D.pasif && <button className={fromTeklif ? 'primary' : 'secondary'} onClick={() => go({ page: 'teklif', q: `new?musteri=${m.k3_musteriid}` })}>{fromTeklif ? 'Bu müşteriyle teklife dön →' : '+ Teklif aç'}</button>}
      </div>
      <div className="card">
        <div className="row-main"><h1 style={{ margin: 0 }}>{m.k3_kod} · {m.k3_ad}</h1><Badge text={durumText(m)} tone={durumTone(m)} /></div>
        <div className="row-sub">
          {m.k3_kisaad && <span>{m.k3_kisaad}</span>}{m.k3_ulke && <span>{m.k3_ulke}</span>}{m.k3_sektor != null && <span>{label(SEKTOR, m.k3_sektor)}</span>}
          <span>Teklif alıcısı: {r.to.join(', ') || '—'}{r.cc.length ? ` · CC ${r.cc.join(', ')}` : ''}</span>
          {m.k3_onaylayan && <span>Onay: {m.k3_onaylayan} · {fmtDateTime(m.k3_onayzamani)}</span>}
        </div>
        {!isLegacy(m) && m.k3_durum !== D.pasif && <ol className="stepper">{steps.map((t, i) => <li key={t} className={i < cur || m.k3_durum === D.onayli ? 'done' : i === cur ? 'now' : ''}>{t}</li>)}</ol>}
        {m.k3_sektor === C(0) && <p className="warn small">Savunma müşterisi: ITAR/EAR ihracat kontrolü her teklif aşamasında değerlendirilir (QP-SAL-001 §11).</p>}
      </div>

        {m.k3_durum === D.taslak && <div className="card accent">
          {miss.length ? <p className="small">Onaya göndermek için eksik: <b>{miss.join(' · ')}</b></p> : <p className="small">Bilgiler tamam; kayıt üst yönetim onayına gönderilebilir.</p>}
          <div className="actions"><button className="primary" disabled={busy || miss.length > 0 || dirty} onClick={() => act(() => submitForApproval(m, kisiler, me), 'Üst yönetim onayına gönderildi')}>Onaya gönder</button>{dirty && <span className="muted small">Önce değişiklikleri kaydedin.</span>}</div>
        </div>}
        {m.k3_durum === D.bekliyor && <div className="card accent">
          <p className="small">Yeni müşteri — üst yönetim onayı (QP-SAL-001 §7.2, ≤ 10 iş günü). Hazırlayan: {m.k3_hazirlayan ?? '—'}</p>
          {m.k3_hazirlayan === me && <p className="warn small">Kaydı siz hazırladınız; onaylarsanız geçmişe uyarı düşer.</p>}
          <Field label="İade gerekçesi (iade için zorunlu)"><input value={note} onChange={e => setNote(e.target.value)} /></Field>
          <div className="actions">
            <button className="primary" disabled={busy} onClick={() => act(() => approve(m, me), 'Müşteri onaylandı')}>Onayla</button>
            <button className="secondary" disabled={busy} onClick={() => act(() => reject(m, note, me).then(() => setNote('')), 'Taslağa iade edildi')}>İade et</button>
          </div>
        </div>}
        {isLegacy(m) && <div className="card">
          <p className="small">Bu müşteri ilk veri yüklemesiyle geldi; onay kaydı yok. Kullanımda olduğu için teklif açılabilir. Bilgileri kontrol edip onaylı olarak işaretleyebilirsiniz.</p>
          <div className="actions"><button className="secondary" disabled={busy} onClick={() => act(() => adoptLegacy(m, me), 'Onaylı olarak işaretlendi')}>Onaylı olarak işaretle</button></div>
        </div>}

      <div className="chips">{TABS.map(([k, t]) => <button key={k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{t}{k === 'kisi' ? ` (${kisiler.filter(x => !x.k3_pasif).length})` : ''}{dirty && (k === 'genel' || k === 'adres' || k === 'ticari') && tab !== k ? ' •' : ''}</button>)}</div>

      {(tab === 'genel' || tab === 'adres' || tab === 'ticari') && <section className="card">
        <MusteriFields v={v} set={set} sec={tab} kodLocked={use.kodLocked} />
        <div className="actions">
          <button className="primary" disabled={busy || !dirty} onClick={() => act(() => saveMusteri(m, v, all, use.kodLocked, me), 'Müşteri kaydedildi')}>Kaydet</button>
          {dirty && <button className="secondary" disabled={busy} onClick={() => setV(toForm(m))}>Vazgeç</button>}
          {dirty && <span className="muted small">Kaydedilmemiş değişiklik var (Genel, Adresler ve Ticari birlikte kaydedilir).</span>}
        </div>
      </section>}
      {tab === 'kisi' && <Kisiler m={m} kisiler={kisiler} busy={busy} act={act} me={me} />}
      {tab === 'iliski' && <Iliskili use={use} />}

      {!isLegacy(m) && m.k3_durum !== D.bekliyor && (
        <details className="card"><summary>{m.k3_durum === D.pasif ? 'Müşteriyi yeniden aktif et' : 'Müşteriyi pasife al'}</summary>
          <p className="muted small">{m.k3_durum === D.pasif ? 'Müşteri onaylı duruma döner.' : 'Pasif müşteriye yeni teklif açılmaz; mevcut teklif, sipariş ve sevkiyatlar etkilenmez.'}</p>
          <Field label={m.k3_durum === D.pasif ? 'Not (isteğe bağlı)' : 'Gerekçe'}><input value={note} onChange={e => setNote(e.target.value)} /></Field>
          <button className="secondary" disabled={busy} onClick={() => act(() => setPassive(m, m.k3_durum !== D.pasif, note, me).then(() => setNote('')), m.k3_durum === D.pasif ? 'Yeniden aktif edildi' : 'Pasife alındı')}>{m.k3_durum === D.pasif ? 'Aktif et' : 'Pasife al'}</button>
        </details>
      )}
      {m.k3_gecmis && <details className="card"><summary>Geçmiş</summary><p className="small pre">{m.k3_gecmis}</p></details>}
    </div>
  );
}

/* ---------------------------------------------------------------- contacts */
function Kisiler({ m, kisiler, busy, act, me }: { m: Rec; kisiler: Rec[]; busy: boolean; act: (f: () => Promise<unknown>, msg: string) => void; me: string }) {
  const [edit, setEdit] = useState<{ rec?: Rec; v: KisiForm } | null>(null);
  const [showPassive, setShowPassive] = useState(false);
  const shown = kisiler.filter(k => showPassive || !k.k3_pasif);
  const open = (k?: Rec) => setEdit(k ? { rec: k, v: { ad: k.k3_ad ?? '', rol: k.k3_rol ?? '', eposta: k.k3_eposta ?? '', telefon: k.k3_telefon ?? '', teklifalicisi: !!k.k3_teklifalicisi, cc: !!k.k3_cc } } : { v: emptyKisi() });
  const set = (p: Partial<KisiForm>) => setEdit(e => e && { ...e, v: { ...e.v, ...p } });
  return (
    <section className="card">
      <div className="row-main"><h2 style={{ margin: 0 }}>İletişim kişileri</h2><button className="secondary" onClick={() => open()}>+ Kişi ekle</button></div>
      <p className="muted small">Teklif maili: "Alıcı (To)" işaretli kişilere, CC işaretlilere kopya. Alıcı yoksa genel e-postaya ({m.k3_eposta || 'tanımlı değil'}).</p>
      {edit && <div className="card accent">
        <div className="grid2">
          <Field label="Ad soyad"><input value={edit.v.ad} onChange={e => set({ ad: e.target.value })} /></Field>
          <Field label="Rol / ünvan"><input value={edit.v.rol} placeholder="ör. Satın alma, Kalite" onChange={e => set({ rol: e.target.value })} /></Field>
          <Field label="E-posta"><input type="email" value={edit.v.eposta} onChange={e => set({ eposta: e.target.value })} /></Field>
          <Field label="Telefon"><input value={edit.v.telefon} onChange={e => set({ telefon: e.target.value })} /></Field>
        </div>
        <div className="chips">
          <button type="button" className={edit.v.teklifalicisi ? 'on' : ''} onClick={() => set({ teklifalicisi: !edit.v.teklifalicisi, cc: false })}>Teklif alıcısı (To)</button>
          <button type="button" className={edit.v.cc ? 'on' : ''} onClick={() => set({ cc: !edit.v.cc, teklifalicisi: false })}>CC</button>
        </div>
        <div className="actions">
          <button className="primary" disabled={busy} onClick={() => act(() => saveKisi(m, edit.v, me, edit.rec).then(() => setEdit(null)), edit.rec ? 'Kişi güncellendi' : 'Kişi eklendi')}>Kaydet</button>
          <button className="secondary" onClick={() => setEdit(null)}>Vazgeç</button>
        </div>
      </div>}
      {!shown.length ? <p className="muted panel-empty">Kayıtlı kişi yok.</p> : (
        <table className="follow">
          <thead><tr><th>Kişi</th><th>E-posta / telefon</th><th>Teklif maili</th><th /></tr></thead>
          <tbody>{shown.map(k => (
            <tr key={k.k3_musterikisiid} className={k.k3_pasif ? 'muted' : ''}>
              <td><b>{k.k3_ad}</b><div className="muted small">{k.k3_rol}</div></td>
              <td>{k.k3_eposta}<div className="muted small">{k.k3_telefon}</div></td>
              <td>{k.k3_pasif ? <Badge text="Pasif" tone="grey" /> : k.k3_teklifalicisi ? <Badge text="Alıcı (To)" tone="green" /> : k.k3_cc ? <Badge text="CC" tone="blue" /> : <span className="muted small">—</span>}</td>
              <td className="num nowrap-sm">
                {!k.k3_pasif && <button className="link" onClick={() => open(k)}>Düzenle</button>}{' '}
                <button className="link" disabled={busy} onClick={() => act(() => setKisiPassive(m, k, !k.k3_pasif, me), k.k3_pasif ? 'Kişi aktif edildi' : 'Kişi pasife alındı')}>{k.k3_pasif ? 'Aktif et' : 'Pasife al'}</button>
              </td>
            </tr>
          ))}</tbody>
        </table>
      )}
      {kisiler.some(k => k.k3_pasif) && <button className="link" onClick={() => setShowPassive(!showPassive)}>{showPassive ? 'Pasif kişileri gizle' : `Pasif kişileri göster (${kisiler.filter(k => k.k3_pasif).length})`}</button>}
    </section>
  );
}

/* ---------------------------------------------------------------- related */
function Iliskili({ use }: { use: Awaited<ReturnType<typeof usage>> }) {
  const go = useNav();
  const block = (title: string, rows: Rec[], cells: (r: Rec) => [string, string, string, React.ReactNode], open: (r: Rec) => void) => (
    <section className="panel">
      <div className="panel-head"><h3>{title} <span className={`count${rows.length ? '' : ' zero'}`}>{rows.length}{rows.length === 50 ? '+' : ''}</span></h3></div>
      {!rows.length ? <p className="muted panel-empty">Kayıt yok.</p> : (
        <table className="follow"><tbody>{rows.map(r => { const [a, b, c, d] = cells(r); return (
          <tr key={a + c} className="click" onClick={() => open(r)}><td><b>{a}</b><div className="muted small">{b}</div></td><td className="num">{c}</td><td>{d}</td></tr>); })}</tbody></table>
      )}
    </section>
  );
  return (
    <div className="dash2">
      {block('Teklifler', use.teklif, r => [r.k3_teklifno, fmtDate(r.createdon?.slice(0, 10)), `${fmtNum(r.k3_toplam)} ${label(PARA, r.k3_parabirimi)}`, <Badge text={label(TEKLIF_DURUM, r.k3_durum)} />], r => go({ page: 'teklif', id: r.k3_teklifid }))}
      {block('Siparişler', use.siparis, r => [r.k3_siparisno, `PO ${r.k3_musteripono ?? ''}`, fmtDate(r.k3_siparistarihi), <Badge text={label(SIPARIS_DURUM, r.k3_durum)} />], () => go({ page: 'siparis' }))}
      {block('Uygunsuzluklar (NCR)', use.ncr, r => [r.k3_ncrno, r.k3_parcano ?? '', fmtDate(r.createdon?.slice(0, 10)), <Badge text={label(NCR_DURUM, r.k3_durum)} />], r => go({ page: 'ncr', id: r.k3_ncrid }))}
      {use.kodLocked && <p className="muted small">Bu müşteride teklif / sipariş olduğu için müşteri kodu kilitli.</p>}
    </div>
  );
}
