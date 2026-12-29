// Teklif (offer) module: list, create/edit draft, send, revise, reject, accept → order + product IDs.
import { useCallback, useEffect, useState } from 'react';
import { bind, C, create, fmtDate, fmtNum, isDuplicate, label, list, PARA, ref, remove, SET, SIPARIS_DURUM, TEKLIF_DURUM, today, update, type Rec } from './data';
import { nextIcNo, teklifNo } from './numbering';
import { siparisIhtiyaci, type Ihtiyac } from './isler';
import { sayi, sayiOku, sayiYaz } from './ihtiyac';
import { IhtiyacTablo } from './IhtiyacTablo';
import { PartiListe } from './PartiListe';
import { SiparisG1 } from './SiparisG1';
import { createOrder, loadOrder, type PoInfo } from './orders';
import { anaTutar, genelToplam, gerekliKurlar, kurMetni, kurOku, topla, toplamOku, tutarMetni, type Kur } from './para';
import { guncelKur } from './kur';
import { adetHatasi, tarihHatalari, teklifFarki, type Ozet } from './teklifkural';
import { log } from './onay';
import { kalemPara, kalemTutari, teklifKuru, teklifTutari } from './teklifonaykural';
import { Ara, Badge, Choice, Field, OdemeSarti, useAction, useMasters, useMe, Yukleniyor } from './ui';
import { DataGrid, FollowUp, StatusSplit, SummaryCards, type Col, type FollowRow } from './grid';
import { useNav } from './App';
import TeklifOnay from './TeklifOnay';

type View = { kind: 'list' } | { kind: 'edit'; id?: string; musteri?: string } | { kind: 'detail'; id: string };
type Line = { id?: string; satir: number; musteriparcano: string; miktar: string; birimfiyat: string; parabirimi: number; termin: string };

const durumTone = (v?: number) => (['grey', 'amber', 'blue', 'green', 'red', 'grey', 'red', 'blue'] as const)[(v ?? C(0)) - C(0)] ?? 'grey';
const num = (s: string) => sayi(s) || 0;
const ELLE = 'elle girildi';
/** Kur alanı: nokta da virgül de ondalıktır (kurda binlik ayırıcı beklenmez). */
const kurSayi = (s: string) => { const n = Number(s.replace(',', '.')); return Number.isFinite(n) ? n : 0; };
const kurAdi = (p: number) => `1 ${label(PARA, p)} kaç TL`;
const addDays = (n: number) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);

/** Geçmişe yazılacak fark için formun okunur özeti. */
const ozetOf = (h: Rec, ls: Line[], kur: Kur | null): Ozet => ({
  bas: { 'geçerlilik': fmtDate(h.gecerlilik), 'ana para birimi': label(PARA, h.parabirimi), 'ödeme şartı': h.odemesarti ?? '', 'sevkiyat şartı': h.sevksarti ?? '', kur: kurMetni(kur) },
  kalemler: ls.map(l => ({ satir: l.satir, alan: { 'parça no': l.musteriparcano.trim(), miktar: l.miktar, 'birim fiyat': `${l.birimfiyat} ${label(PARA, l.parabirimi)}`, termin: fmtDate(l.termin) } })),
});

export default function Teklif({ initialId, q }: { initialId?: string; q?: string }) {
  // q = 'new?musteri=<id>': müşteri kartından / yeni müşteri kaydından teklife geliş
  const [view, setView] = useState<View>(initialId ? { kind: 'detail', id: initialId }
    : q?.startsWith('new') ? { kind: 'edit', musteri: new URLSearchParams(q.split('?')[1] ?? '').get('musteri') ?? undefined } : { kind: 'list' });
  if (view.kind === 'edit') return <TeklifEdit id={view.id} musteri={view.musteri} onDone={id => setView(id ? { kind: 'detail', id } : { kind: 'list' })} />;
  if (view.kind === 'detail') return <TeklifDetail id={view.id} go={setView} />;
  return <TeklifList go={setView} />;
}

function TeklifList({ go }: { go: (v: View) => void }) {
  const { byId } = useMasters();
  const [rows, setRows] = useState<Rec[] | null>(null);
  const [filter, setFilter] = useState<'acik' | 'hepsi'>('hepsi');
  const [st, setSt] = useState<number | string | null>(null);
  const [err, setErr] = useState('');
  useEffect(() => {
    list(SET.teklif, { select: ['k3_teklifid', 'k3_teklifno', 'k3_durum', 'k3_toplam', 'k3_parabirimi', 'k3_gecerlilik', '_k3_musteri_value', 'createdon'], orderBy: ['createdon desc'], top: 500 })
      .then(setRows).catch(e => setErr(e.message));
  }, []);
  const all = rows ?? [];
  const isOpen = (r: Rec) => [C(0), C(1), C(2), C(7)].includes(r.k3_durum);
  const cust = (r: Rec) => { const m = byId.get(ref(r, 'k3_musteri') ?? ''); return m ? `${m.k3_kod} ${m.k3_ad}` : ''; };
  const money = teklifTutari;
  // toplamlar ana para birimine göre ayrı; tekliflerin kurları farklı günlere ait olduğu için birbirine eklenmez
  const sum = (rs: Rec[]) => tutarMetni(topla(rs.map(toplamOku)).filter(x => x.tutar).sort((a, z) => a.para - z.para)) || '—';
  const kabul = all.filter(r => r.k3_durum === C(3)), ret = all.filter(r => r.k3_durum === C(4)), acik = all.filter(isOpen);
  const days = (d: string) => Math.round((Date.parse(d) - Date.parse(today())) / 864e5);
  const follow: FollowRow[] = [];
  for (const r of acik) {
    const base = { tarih: r.k3_gecerlilik, title: r.k3_teklifno, sub: fmtDate(r.createdon?.slice(0, 10)), mid: cust(r), midSub: label(TEKLIF_DURUM, r.k3_durum), right: money(r), onClick: () => go({ kind: 'detail', id: r.k3_teklifid }) };
    if (r.k3_durum === C(1)) follow.push({ ...base, key: r.k3_teklifid + 'o', badge: { text: 'İç onay bekliyor', tone: 'amber' } });
    if (r.k3_durum === C(0)) follow.push({ ...base, key: r.k3_teklifid + 't', badge: { text: 'Taslak, gönderilmedi', tone: 'grey' } });
    if (r.k3_durum === C(7)) follow.push({ ...base, key: r.k3_teklifid + 'a', badge: { text: 'Onaylandı, müşteriye gönderilmedi', tone: 'blue' } });
    if (r.k3_gecerlilik) {
      const d = days(r.k3_gecerlilik);
      if (d < 0) follow.push({ ...base, key: r.k3_teklifid + 'g', badge: { text: 'Süresi doldu', tone: 'red' } });
      else if (r.k3_durum === C(2) && d <= 7) follow.push({ ...base, key: r.k3_teklifid + 'g', badge: { text: d ? `${d} gün sonra sona eriyor` : 'Bugün sona eriyor', tone: 'amber' } });
      else if (r.k3_durum === C(2)) follow.push({ ...base, key: r.k3_teklifid + 'g', badge: { text: 'Müşteri yanıtı bekleniyor', tone: 'blue' } });
    }
  }
  const cols: Col<Rec>[] = [
    { key: 'no', title: 'Teklif no', value: r => r.k3_teklifno, filter: 'text', hideMobileLabel: true, render: r => <><b>{r.k3_teklifno}</b><div className="muted small">{fmtDate(r.createdon?.slice(0, 10))}</div></> },
    { key: 'mus', title: 'Müşteri', value: cust, filter: 'select' },
    { key: 'tut', title: 'Tutar', value: r => r.k3_toplam, align: 'right', render: money, nowrap: true },
    { key: 'gec', title: 'Geçerlilik', value: r => r.k3_gecerlilik, nowrap: true, render: r => <>{fmtDate(r.k3_gecerlilik)}{isOpen(r) && r.k3_gecerlilik && days(r.k3_gecerlilik) < 0 && <> <Badge text="Doldu" tone="red" /></>}</> },
    { key: 'dur', title: 'Durum', value: r => label(TEKLIF_DURUM, r.k3_durum), filter: 'select', render: r => <Badge text={label(TEKLIF_DURUM, r.k3_durum)} tone={durumTone(r.k3_durum)} /> },
  ];
  return (
    <div className="page wide">
      <div className="page-head">
        <div><h1>Teklif ve satış takibi</h1><p className="muted small">RFQ, teklif, revizyon ve kabul</p></div>
        <button className="primary" onClick={() => go({ kind: 'edit' })}>+ Yeni teklif</button>
      </div>
      {err && <div className="card err">{err}</div>}
      {!rows && !err && <div className="loading">Yükleniyor…</div>}
      {rows && <>
        <SummaryCards items={[
          { label: 'Teklif sayısı', value: String(all.length), sub: sum(all), tone: 'blue', onClick: () => { setSt(null); setFilter('hepsi'); } },
          { label: 'Kabul edilen', value: String(kabul.length), sub: sum(kabul), tone: 'green', onClick: () => setSt(TEKLIF_DURUM[3]) },
          { label: 'Dönüşüm oranı', value: kabul.length + ret.length ? `%${Math.round((100 * kabul.length) / (kabul.length + ret.length))}` : '—', sub: `kabul / (kabul + ret) · ${kabul.length + ret.length} sonuçlanan`, tone: 'purple' },
          { label: 'Bekleyen teklifler', value: String(acik.length), sub: sum(acik), tone: 'amber', onClick: () => { setSt(null); setFilter('acik'); } },
        ]} />
        <div className="dash2">
          <FollowUp rows={follow} head={['Belge', 'Müşteri', 'Tutar']} />
          <StatusSplit rows={TEKLIF_DURUM.map((t, i) => {
            const rs = all.filter(r => r.k3_durum === C(i));
            return { key: t, label: t, tone: durumTone(C(i)), count: rs.length, extra: rs.length ? sum(rs) : undefined };
          })} active={st} onPick={k => { setSt(k); if (k) setFilter('hepsi'); }} />
        </div>
        <DataGrid rows={all} cols={cols} rowKey={r => r.k3_teklifid} onRow={r => go({ kind: 'detail', id: r.k3_teklifid })} file="teklifler" search="Teklif no veya müşteri ara…"
          pre={r => (filter === 'hepsi' || isOpen(r)) && (!st || label(TEKLIF_DURUM, r.k3_durum) === st)}
          extra={<div className="chips"><button className={filter === 'acik' ? 'on' : ''} onClick={() => setFilter('acik')}>Açık</button><button className={filter === 'hepsi' ? 'on' : ''} onClick={() => setFilter('hepsi')}>Hepsi</button></div>} />
      </>}
    </div>
  );
}

function TeklifEdit({ id, musteri: preMusteri, onDone }: { id?: string; musteri?: string; onDone: (id?: string) => void }) {
  const { musteri, byId } = useMasters();
  const nav = useNav();
  const { busy, run } = useAction();
  // müşteri seçilince ödeme şartı ve ana para birimi müşteri kartından gelir
  const withCustomer = (h: Rec, mid: string): Rec => { const c = byId.get(mid); return { ...h, musteriId: mid, parabirimi: c?.k3_parabirimi ?? h.parabirimi, odemesarti: h.odemesarti || (c?.k3_odemesarti ?? '') }; };
  const [head, setHead] = useState<Rec | null>(id ? null : (() => { const h = { gecerlilik: addDays(30), parabirimi: C(1), odemesarti: '' }; return preMusteri && byId.has(preMusteri) ? withCustomer(h, preMusteri) : h; })());
  const me = useMe();
  const [lines, setLines] = useState<Line[]>([]);
  const [ilk, setIlk] = useState<Ozet | null>(null); // düzenlemede kaydın ilk hali: geçmişe fark yazılır
  const [removed, setRemoved] = useState<string[]>([]);
  // kurlar "1 döviz = ? TL"; elle yazılan kur, güncel kurla kendiliğinden değiştirilmez
  const [kur, setKur] = useState<{ tarih: string; kaynak: string; tl: Record<number, string> } | null>(null);
  const [kurHata, setKurHata] = useState(false);
  const kurAl = useCallback(async (yenile = false) => {
    try { const g = await guncelKur(yenile); setKur(k => (k?.kaynak === ELLE && !yenile ? k : { ...g, tl: Object.fromEntries(Object.entries(g.tl).map(([p, v]) => [p, String(v).replace('.', ',')])) })); setKurHata(false); }
    catch { setKurHata(true); }
  }, []);
  useEffect(() => { if (!id) kurAl(); }, [id, kurAl]);
  useEffect(() => {
    if (!id) return;
    (async () => {
      const t = (await list(SET.teklif, { filter: `k3_teklifid eq ${id}` }))[0];
      const ks = await list(SET.teklifkalemi, { filter: `_k3_teklif_value eq ${id}`, orderBy: ['k3_satir asc'] });
      setHead({ rec: t, musteriId: ref(t, 'k3_musteri'), gecerlilik: t.k3_gecerlilik, parabirimi: t.k3_parabirimi ?? C(0), odemesarti: t.k3_odemesarti ?? '', sevksarti: t.k3_sevksarti ?? '' });
      const eski = kurOku(t);
      if (eski) setKur({ ...eski, tl: Object.fromEntries(Object.entries(eski.tl).map(([p, v]) => [p, String(v).replace('.', ',')])) });
      if (eski?.kaynak !== ELLE) kurAl();
      const ls = ks.map(k => ({ id: k.k3_teklifkalemiid, satir: k.k3_satir, musteriparcano: k.k3_musteriparcano ?? '', parabirimi: k.k3_parabirimi ?? t.k3_parabirimi ?? C(0), miktar: sayiYaz(k.k3_miktar), birimfiyat: sayiYaz(k.k3_birimfiyat), termin: k.k3_termin ?? '' }));
      setLines(ls); setIlk(ozetOf({ gecerlilik: t.k3_gecerlilik, parabirimi: t.k3_parabirimi ?? C(0), odemesarti: t.k3_odemesarti, sevksarti: t.k3_sevksarti }, ls, eski));
    })();
  }, [id, kurAl]);
  if (!head) return <Yukleniyor />;
  const m = byId.get(head.musteriId ?? '');
  const ana: number = head.parabirimi;
  const tl: Record<number, number> = Object.fromEntries(Object.entries(kur?.tl ?? {}).map(([p, v]) => [p, kurSayi(v)]));
  const tutar = (l: Line) => ({ para: l.parabirimi, tutar: num(l.miktar) * num(l.birimfiyat) });
  const gerekli = gerekliKurlar(lines.map(l => l.parabirimi), ana);
  const { toplam, eksik } = genelToplam(lines.map(tutar), ana, tl);
  const kurYaz = (p: number, v: string) => setKur(k => ({ tarih: today(), kaynak: ELLE, tl: { ...k?.tl, [p]: v.replace(/[^\d.,]/g, '') } }));
  const setLine = (i: number, p: Partial<Line>) => setLines(ls => ls.map((l, k) => (k === i ? { ...l, ...p } : l)));
  const addLine = () => setLines(ls => [...ls, { satir: (ls.at(-1)?.satir ?? 0) + 10, musteriparcano: '', miktar: '', birimfiyat: '', parabirimi: ls.at(-1)?.parabirimi ?? ana, termin: '' }]);

  const save = () => run(async () => {
    if (!m) throw new Error('Müşteri zorunlu: listeden seçin.');
    if (!lines.length) throw new Error('En az bir kalem ekleyin');
    lines.forEach(l => { sayiOku(l.birimfiyat, `Satır ${l.satir} birim fiyatı`); });
    const eksik = lines.flatMap(l => [!l.musteriparcano.trim() && 'müşteri parça no', ].filter(Boolean).map(x => `Satır ${l.satir}: ${x} zorunlu`).concat(adetHatasi(l.miktar, l.satir) ?? []))
      .concat(tarihHatalari(head.gecerlilik, lines, today()));
    if (eksik.length) throw new Error(eksik.join('; '));
    const kursuz = lines.flatMap(l => gerekliKurlar([l.parabirimi], ana).filter(p => !(tl[p] > 0)).map(p => `Satır ${l.satir}: ${kurAdi(p)} zorunlu`));
    if (kursuz.length) throw new Error(kursuz.join('; '));
    const gecerli = Object.fromEntries(Object.entries(tl).filter(([, v]) => v > 0));
    const kurlar: Kur | null = kur && Object.keys(gecerli).length && (gerekli.length || ana !== C(0)) ? { tarih: kur.tarih, kaynak: kur.kaynak, tl: gecerli, cevrim: gerekli } : null;
    const body = { k3_gecerlilik: head.gecerlilik || undefined, k3_parabirimi: ana, k3_toplam: toplam, k3_toplamlar: null, k3_kurlar: kurlar && JSON.stringify(kurlar), k3_odemesarti: head.odemesarti || null, k3_sevksarti: head.sevksarti?.trim() || null };
    const fark = ilk && teklifFarki(ilk, ozetOf(head, lines, kurlar));
    let tid: string, tno: string;
    if (head.rec) {
      tid = head.rec.k3_teklifid; tno = head.rec.k3_teklifno;
      await update(SET.teklif, tid, { ...body, ...(fark ? { k3_gecmis: log(head.rec, me, `Teklif düzenlendi: ${fark.slice(0, 1500)}.`) } : {}) });
    } else {
      let created: Rec | null = null;
      for (let attempt = 0; !created; attempt++) {
        const ic = await nextIcNo(m.k3_kod, attempt);
        try {
          created = await create(SET.teklif, { ...body, k3_teklifno: teklifNo(ic, 0), k3_anano: ic, k3_revizyon: 0, k3_durum: C(0), 'k3_musteri@odata.bind': bind(SET.musteri, m.k3_musteriid), k3_gecmis: log(undefined, me, `Teklif oluşturuldu (${lines.length} kalem).`) });
          if (!created?.k3_teklifid) created = (await list(SET.teklif, { filter: `k3_teklifno eq '${teklifNo(ic, 0)}'` }))[0];
        } catch (e) { if (!isDuplicate(e) || attempt > 4) throw e; }
      }
      tid = created.k3_teklifid; tno = created.k3_teklifno;
    }
    for (const rid of removed) await remove(SET.teklifkalemi, rid);
    for (const l of lines) {
      const b = { k3_ad: `${tno} / ${l.satir}`, k3_satir: l.satir, k3_musteriparcano: l.musteriparcano.trim(), k3_miktar: num(l.miktar), k3_birimfiyat: num(l.birimfiyat), k3_parabirimi: l.parabirimi, k3_termin: l.termin || undefined };
      if (l.id) await update(SET.teklifkalemi, l.id, b);
      else await create(SET.teklifkalemi, { ...b, 'k3_teklif@odata.bind': bind(SET.teklif, tid) });
    }
    onDone(tid);
    return `${tno} kaydedildi`;
  });

  return (
    <div className="page">
      <div className="page-head"><button className="back" onClick={() => onDone(head.rec?.k3_teklifid)}>‹ Geri</button><h1>{head.rec ? head.rec.k3_teklifno : 'Yeni teklif'}</h1></div>
      <div className="card">
        <Field label="Müşteri" hint={head.rec ? 'Teklif numarası müşteri koduna bağlı olduğu için değişmez' : undefined}><Ara value={head.musteriId ?? ''} disabled={!!head.rec} placeholder="Müşteri adı veya kodu yazın" onChange={v => setHead(v ? withCustomer(head, v) : { ...head, musteriId: undefined })}
          secenekler={musteri.filter(x => x.k3_durum !== C(3) || x.k3_musteriid === head.musteriId).map(x => ({ id: x.k3_musteriid, ad: `${x.k3_kod} · ${x.k3_ad}` }))} /></Field>
        {!head.rec && !m && <div className="actions"><button className="secondary" onClick={() => nav({ page: 'musteri', q: 'new?from=teklif' })}>+ Yeni müşteri</button><span className="muted small">Listede yoksa önce müşteri kaydını açın; pasif müşteriler listelenmez.</span></div>}
        <Field label="Geçerlilik tarihi"><input type="date" min={today()} value={head.gecerlilik ?? ''} onChange={e => setHead({ ...head, gecerlilik: e.target.value })} /></Field>
        <Field label="Ana para birimi" hint="Teklifin toplamı bu birimdedir; başka birimdeki kalemler güncel kurla buna çevrilir"><Choice options={PARA} value={ana} onChange={v => setHead({ ...head, parabirimi: v })} /></Field>
        <Field label="Ödeme şartı"><OdemeSarti value={head.odemesarti} onChange={v => setHead({ ...head, odemesarti: v })} /></Field>
        <Field label="Sevkiyat şartı" hint="Teslim yeri, nakliyenin kime ait olduğu gibi (Shipment terms); teklif formunda görünür"><input maxLength={300} value={head.sevksarti ?? ''} onChange={e => setHead({ ...head, sevksarti: e.target.value })} /></Field>
      </div>
      <h2>Kalemler</h2>
      {lines.map((l, i) => (
        <div className="card line" key={i} data-satir={l.satir}>
          <div className="line-head"><b>Satır {l.satir}</b>
            <button className="link danger" onClick={() => { if (l.id) setRemoved(r => [...r, l.id!]); setLines(ls => ls.filter((_, k) => k !== i)); }}>Kaldır</button></div>
          <div className="grid2">
            <Field label="Müşteri parça no"><input value={l.musteriparcano} onChange={e => setLine(i, { musteriparcano: e.target.value })} /></Field>
            <Field label="Miktar (adet)"><input inputMode="numeric" value={l.miktar} onChange={e => setLine(i, { miktar: e.target.value.replace(/[^\d.,]/g, '') })} /></Field>
            <Field label="Para birimi"><Choice options={PARA} value={l.parabirimi} onChange={v => setLine(i, { parabirimi: v })} /></Field>
            <div>
              <div className="yan">
                <Field label={`Birim fiyat (${label(PARA, l.parabirimi)})`}><input inputMode="decimal" value={l.birimfiyat} onChange={e => setLine(i, { birimfiyat: e.target.value.replace(/[^\d.,]/g, '') })} /></Field>
                {gerekliKurlar([l.parabirimi], ana).map(p => <Field key={p} label={kurAdi(p)}><input inputMode="decimal" value={kur?.tl[p] ?? ''} onChange={e => kurYaz(p, e.target.value)} /></Field>)}
              </div>
              {l.parabirimi !== ana && <p className="muted small kur-not">{kur ? `${kur.kaynak} · ${fmtDate(kur.tarih)}` : kurHata ? 'Güncel kur okunamadı, elle yazın' : 'Kur alınıyor…'} <button className="link" disabled={busy} title="Aynı para birimindeki bütün kalemlerde geçerlidir" onClick={() => kurAl(true)}>Güncel kuru al</button>{kur && kurHata && ' Güncel kur okunamadı.'}</p>}
            </div>
            <Field label="Sevkiyat termini"><input type="date" min={today()} value={l.termin} onChange={e => setLine(i, { termin: e.target.value })} /></Field>
            <div className="kv total"><span>Tutar</span><b>{fmtNum(tutar(l).tutar)} {label(PARA, l.parabirimi)}{l.parabirimi !== ana && <small className="muted"> = {anaTutar(tutar(l), ana, tl) == null ? 'kur bekleniyor' : tutarMetni([{ para: ana, tutar: anaTutar(tutar(l), ana, tl)! }])}</small>}</b></div>
          </div>
        </div>
      ))}
      <button className="secondary wide" onClick={addLine}>+ Kalem ekle</button>
      <div className="sticky-bar">
        <div><small>Toplam</small><b>{tutarMetni([{ para: ana, tutar: toplam }])}{eksik && <small className="warn"> + kuru eksik kalem</small>}</b></div>
        <button className="primary" disabled={busy} onClick={save}>{busy ? 'Kaydediliyor…' : 'Kaydet'}</button>
      </div>
    </div>
  );
}

function TeklifDetail({ id, go }: { id: string; go: (v: View) => void }) {
  const { byId, reload } = useMasters();
  const { busy, run } = useAction();
  const [t, setT] = useState<Rec | null>(null);
  const [ks, setKs] = useState<Rec[]>([]);
  const [order, setOrder] = useState<Awaited<ReturnType<typeof loadOrder>>>(null);
  const [po, setPo] = useState<PoInfo | null>(null);
  const [progress, setProgress] = useState('');
  const me = useMe();
  const load = useCallback(async () => {
    const r = (await list(SET.teklif, { filter: `k3_teklifid eq ${id}` }))[0];
    setT(r);
    setKs(await list(SET.teklifkalemi, { filter: `_k3_teklif_value eq ${id}`, orderBy: ['k3_satir asc'] }));
    setOrder(r.k3_durum === C(3) ? await loadOrder(id) : null);
  }, [id]);
  useEffect(() => { load(); }, [load]);
  if (!t) return <Yukleniyor />;
  const m = byId.get(ref(t, 'k3_musteri') ?? '');
  const setDurum = (v: number, msg: string, not: string) => run(async () => { await update(SET.teklif, id, { k3_durum: v, k3_gecmis: log(t, me, not) }); await load(); return msg; });
  const revize = () => run(async () => {
    const rev = (t.k3_revizyon ?? 0) + 1;
    const no = teklifNo(t.k3_anano, rev);
    const n = await create(SET.teklif, {
      k3_teklifno: no, k3_anano: t.k3_anano, k3_revizyon: rev, k3_durum: C(0), 'k3_musteri@odata.bind': bind(SET.musteri, ref(t, 'k3_musteri')!),
      'k3_oncekirevizyon@odata.bind': bind(SET.teklif, id), k3_gecerlilik: t.k3_gecerlilik, k3_parabirimi: t.k3_parabirimi, k3_toplam: t.k3_toplam, k3_kurlar: t.k3_kurlar, k3_odemesarti: t.k3_odemesarti, k3_sevksarti: t.k3_sevksarti,
      k3_gecmis: log(undefined, me, `${t.k3_teklifno} teklifinin revizyonu olarak oluşturuldu.`),
    });
    const nid = n?.k3_teklifid ?? (await list(SET.teklif, { filter: `k3_teklifno eq '${no}'` }))[0].k3_teklifid;
    for (const k of ks) await create(SET.teklifkalemi, { k3_ad: `${no} / ${k.k3_satir}`, 'k3_teklif@odata.bind': bind(SET.teklif, nid), k3_satir: k.k3_satir, k3_musteriparcano: k.k3_musteriparcano, k3_teknikresimrev: k.k3_teknikresimrev, k3_miktar: k.k3_miktar, k3_birimfiyat: k.k3_birimfiyat, k3_parabirimi: k.k3_parabirimi, k3_termin: k.k3_termin });
    await update(SET.teklif, id, { k3_durum: C(5), k3_gecmis: log(t, me, `Revize edildi: yerine ${no} açıldı.`) });
    go({ kind: 'edit', id: nid });
    return `${no} oluşturuldu`;
  });
  const accept = () => run(async () => {
    const no = await createOrder(t, ks, po!, setProgress);
    await update(SET.teklif, id, { k3_gecmis: log(t, me, `Müşteri kabul etti (PO ${po!.no.trim()}); sipariş ${no} oluşturuldu.`) });
    setProgress(''); setPo(null); reload(); await load();
    return `Sipariş ${no} oluşturuldu, parça numaraları verildi`;
  }).finally(() => setProgress(''));
  const d = t.k3_durum;

  return (
    <div className="page">
      <div className="page-head"><button className="back" onClick={() => go({ kind: 'list' })}>‹ Teklifler</button><h1>{t.k3_teklifno}</h1></div>
      <div className="card">
        <div className="kv"><span>Durum</span><Badge text={label(TEKLIF_DURUM, d)} tone={durumTone(d)} /></div>
        <div className="kv"><span>Müşteri</span><b>{m?.k3_kod} · {m?.k3_ad}</b></div>
        <div className="kv"><span>Toplam</span><b>{teklifTutari(t)}</b></div>
        {teklifKuru(t) && <div className="kv"><span>Kur</span><b>{teklifKuru(t)}</b></div>}
        <div className="kv"><span>Geçerlilik</span><b>{fmtDate(t.k3_gecerlilik)}</b></div>
        {t.k3_odemesarti && <div className="kv"><span>Ödeme şartı</span><b>{t.k3_odemesarti}</b></div>}
        {t.k3_sevksarti && <div className="kv"><span>Sevkiyat şartı</span><b>{t.k3_sevksarti}</b></div>}
      </div>
      <h2>Kalemler</h2>
      <div className="table-wrap"><table>
        <thead><tr><th>Satır</th><th>Parça no</th><th>Miktar</th><th>Birim fiyat</th><th>Tutar</th><th>Sevkiyat termini</th></tr></thead>
        <tbody>{ks.map(k => <tr key={k.k3_teklifkalemiid}><td>{k.k3_satir}</td><td>{k.k3_musteriparcano}</td><td>{fmtNum(k.k3_miktar)}</td><td>{fmtNum(k.k3_birimfiyat)} {kalemPara(k, t)}</td><td>{kalemTutari(k, t).metin}{kalemTutari(k, t).ana && <div className="muted small">= {kalemTutari(k, t).ana}</div>}</td><td>{fmtDate(k.k3_termin)}</td></tr>)}</tbody>
      </table></div>

      {d === C(0) && <div className="actions">
        <button className="secondary" onClick={() => go({ kind: 'edit', id })}>Düzenle</button>
        <button className="link danger" disabled={busy} onClick={() => setDurum(C(6), 'Teklif iptal edildi', 'Teklif iptal edildi.')}>İptal et</button>
      </div>}
      <TeklifOnay t={t} ks={ks} m={m} onChanged={load} />
      {d === C(2) && !po && <div className="actions">
        <button className="primary" onClick={() => setPo({ no: '', rev: '', tarih: today(), kalemNo: {} })}>Kabul edildi → sipariş oluştur</button>
        <button className="secondary" disabled={busy} onClick={revize}>Revize et (r{String((t.k3_revizyon ?? 0) + 1).padStart(2, '0')})</button>
        <button className="link danger" disabled={busy} onClick={() => setDurum(C(4), 'Reddedildi olarak işaretlendi', 'Müşteri teklifi reddetti.')}>Reddedildi</button>
      </div>}
      {po && (
        <div className="card accent">
          <h3>Müşteri siparişi</h3>
          <p className="muted small">Sipariş no {t.k3_anano} olacak. Her parçaya bir ürün ID verilir (QP-MFG-003); numaralar ve etiketleri iş emrinde görünür.</p>
          <Field label="Müşteri PO no *"><input value={po.no} onChange={e => setPo({ ...po, no: e.target.value })} /></Field>
          <div className="grid2">
            <Field label="PO Revizyonu (Müşteriden gelen PO no)"><input value={po.rev} onChange={e => setPo({ ...po, rev: e.target.value })} /></Field>
            <Field label="Sipariş tarihi"><input type="date" value={po.tarih} onChange={e => setPo({ ...po, tarih: e.target.value })} /></Field>
          </div>
          {ks.map(k => (
            <Field key={k.k3_teklifkalemiid} label={`Satır ${k.k3_satir} (${k.k3_musteriparcano}) için müşteri PO kalemi`}>
              <input value={po.kalemNo[k.k3_teklifkalemiid] ?? ''} onChange={e => setPo({ ...po, kalemNo: { ...po.kalemNo, [k.k3_teklifkalemiid]: e.target.value } })} />
            </Field>
          ))}
          {progress && <div className="progress">{progress}</div>}
          <div className="actions">
            <button className="primary" disabled={busy} onClick={accept}>{busy ? 'Oluşturuluyor…' : 'Siparişi oluştur'}</button>
            <button className="link" disabled={busy} onClick={() => setPo(null)}>Vazgeç</button>
          </div>
        </div>
      )}
      {order && (
        <div className="card accent">
          <h3>Sipariş {order.sip.k3_siparisno}</h3>
          <div className="kv"><span>Durum</span><Badge text={label(SIPARIS_DURUM, order.sip.k3_durum)} tone={order.sip.k3_g1onay ? 'green' : 'amber'} /></div>
          <div className="kv"><span>Müşteri PO</span><b>{order.sip.k3_musteripono}{order.sip.k3_musteriporev ? ` rev ${order.sip.k3_musteriporev}` : ''}</b></div>
          {order.kalemler.map(k => (
            <div key={k.k3_sipariskalemiid} className="lot-block">
              <b>Satır {k.k3_k3satir} · {k.k3_musteriparcano} · {k.k3_miktar} adet</b>
              <PartiListe skId={k.k3_sipariskalemiid} miktar={k.k3_miktar ?? 0} />
            </div>
          ))}
          <SiparisIhtiyac sip={order.sip} />
          <SiparisG1 sip={order.sip} kalemler={order.kalemler} onChanged={load} />
        </div>
      )}
      {t._k3_oncekirevizyon_value && <p className="muted small">Önceki revizyon kaydı bağlı.</p>}
    </div>
  );
}

/** Açık siparişin malzeme ihtiyacı (BOM'dan). */
function SiparisIhtiyac({ sip }: { sip: Rec }) {
  const { byId } = useMasters();
  const go = useNav();
  const [v, setV] = useState<Ihtiyac | null>(null);
  const [err, setErr] = useState('');
  const acik = sip.k3_durum !== C(4) && sip.k3_durum !== C(5);
  useEffect(() => { if (acik) siparisIhtiyaci(sip.k3_siparisid, byId).then(setV).catch(e => setErr((e as Error).message)); }, [acik, sip, byId]);
  if (!acik) return null;
  return <><h3>Malzeme durumu</h3>{err ? <p className="warn small">Hesaplanamadı: {err}</p> : v ? <IhtiyacTablo veri={v} onTalep={() => go({ page: 'satinalma', q: `new?siparis=${sip.k3_siparisid}&ihtiyac=1` })} /> : <p className="muted small">Hesaplanıyor…</p>}</>;
}
