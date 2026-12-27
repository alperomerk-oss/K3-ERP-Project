// Teklif (offer) module: list, create/edit draft, send, revise, reject, accept → order + product IDs.
import { useCallback, useEffect, useState } from 'react';
import { bind, C, create, fmtDate, fmtNum, isDuplicate, label, list, PARA, ref, remove, SET, SIPARIS_DURUM, TEKLIF_DURUM, today, update, type Rec } from './data';
import { nextIcNo, teklifNo } from './numbering';
import { siparisIhtiyaci, type Ihtiyac } from './bomkural';
import { sayi, sayiOku, sayiYaz } from './ihtiyac';
import { IhtiyacTablo } from './IhtiyacTablo';
import { createOrder, loadOrder, type PoInfo } from './orders';
import { Badge, Choice, Field, Picker, useAction, useMasters, Yukleniyor } from './ui';
import { PrintArea, ProductLabelView } from './Labels';
import { DataGrid, FollowUp, StatusSplit, SummaryCards, type Col, type FollowRow } from './grid';
import { useNav } from './App';
import TeklifOnay from './TeklifOnay';

type View = { kind: 'list' } | { kind: 'edit'; id?: string; musteri?: string } | { kind: 'detail'; id: string };
type Line = { id?: string; satir: number; musteriparcano: string; teknikresimrev: string; miktar: string; birimfiyat: string; termin: string };

const durumTone = (v?: number) => (['grey', 'amber', 'blue', 'green', 'red', 'grey', 'red', 'blue'] as const)[(v ?? C(0)) - C(0)] ?? 'grey';
const num = (s: string) => sayi(s) || 0;
const addDays = (n: number) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);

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
  const money = (r: Rec) => `${fmtNum(r.k3_toplam)} ${label(PARA, r.k3_parabirimi)}`;
  // totals per currency, never summed across currencies
  const sum = (rs: Rec[]) => PARA.map((p, i) => [p, rs.filter(r => (r.k3_parabirimi ?? C(0)) === C(i)).reduce((a, r) => a + (r.k3_toplam ?? 0), 0)] as const).filter(([, v]) => v).map(([p, v]) => `${fmtNum(v)} ${p}`).join(' · ') || '—';
  const kabul = all.filter(r => r.k3_durum === C(3)), ret = all.filter(r => r.k3_durum === C(4)), acik = all.filter(isOpen);
  const days = (d: string) => Math.round((Date.parse(d) - Date.parse(today())) / 864e5);
  const follow: FollowRow[] = [];
  for (const r of acik) {
    const base = { title: r.k3_teklifno, sub: fmtDate(r.createdon?.slice(0, 10)), mid: cust(r), midSub: label(TEKLIF_DURUM, r.k3_durum), right: money(r), onClick: () => go({ kind: 'detail', id: r.k3_teklifid }) };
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
  // müşteri seçilince varsayılan para birimi ve ödeme şartı müşteri kartından gelir
  const withCustomer = (h: Rec, mid: string): Rec => { const c = byId.get(mid); return { ...h, musteriId: mid, parabirimi: c?.k3_parabirimi ?? h.parabirimi, odemesarti: h.odemesarti || (c?.k3_odemesarti ?? '') }; };
  const [head, setHead] = useState<Rec | null>(id ? null : (() => { const h = { gecerlilik: addDays(30), parabirimi: C(1), odemesarti: '' }; return preMusteri && byId.has(preMusteri) ? withCustomer(h, preMusteri) : h; })());
  const [lines, setLines] = useState<Line[]>([]);
  const [removed, setRemoved] = useState<string[]>([]);
  useEffect(() => {
    if (!id) return;
    (async () => {
      const t = (await list(SET.teklif, { filter: `k3_teklifid eq ${id}` }))[0];
      const ks = await list(SET.teklifkalemi, { filter: `_k3_teklif_value eq ${id}`, orderBy: ['k3_satir asc'] });
      setHead({ rec: t, musteriId: ref(t, 'k3_musteri'), gecerlilik: t.k3_gecerlilik, parabirimi: t.k3_parabirimi, odemesarti: t.k3_odemesarti ?? '' });
      setLines(ks.map(k => ({ id: k.k3_teklifkalemiid, satir: k.k3_satir, musteriparcano: k.k3_musteriparcano ?? '', teknikresimrev: k.k3_teknikresimrev ?? '', miktar: sayiYaz(k.k3_miktar), birimfiyat: sayiYaz(k.k3_birimfiyat), termin: k.k3_termin ?? '' })));
    })();
  }, [id]);
  if (!head) return <Yukleniyor />;
  if (!head.musteriId) {
    return (
      <div className="page">
        <div className="page-head"><button className="back" onClick={() => onDone()}>‹ Geri</button><h1>Yeni teklif — müşteri</h1></div>
        <Picker items={musteri.filter(m => m.k3_durum !== C(3))} placeholder="Müşteri adı veya kodu" text={m => m.k3_ad}
          sub={m => m.k3_kod + (m.k3_durum === C(0) || m.k3_durum === C(1) ? ' · onaylanmamış' : '')} onPick={m => setHead(withCustomer(head, m.k3_musteriid))} />
        <div className="actions"><button className="secondary" onClick={() => nav({ page: 'musteri', q: 'new?from=teklif' })}>+ Yeni müşteri</button><span className="muted small">Listede yoksa önce müşteri kaydını açın; pasif müşteriler listelenmez.</span></div>
      </div>
    );
  }
  const m = byId.get(head.musteriId)!;
  const toplam = lines.reduce((a, l) => a + num(l.miktar) * num(l.birimfiyat), 0);
  const setLine = (i: number, p: Partial<Line>) => setLines(ls => ls.map((l, k) => (k === i ? { ...l, ...p } : l)));
  const addLine = () => setLines(ls => [...ls, { satir: (ls.at(-1)?.satir ?? 0) + 10, musteriparcano: '', teknikresimrev: '', miktar: '', birimfiyat: '', termin: '' }]);

  const save = () => run(async () => {
    if (!lines.length) throw new Error('En az bir kalem ekleyin');
    lines.forEach(l => { sayiOku(l.miktar, `Satır ${l.satir} miktarı`); sayiOku(l.birimfiyat, `Satır ${l.satir} birim fiyatı`); if (!l.musteriparcano.trim() || num(l.miktar) <= 0) throw new Error(`Satır ${l.satir}: parça no ve miktar zorunlu`); });
    const body = { k3_gecerlilik: head.gecerlilik || undefined, k3_parabirimi: head.parabirimi, k3_toplam: toplam, k3_odemesarti: head.odemesarti || undefined };
    let tid: string, tno: string;
    if (head.rec) {
      tid = head.rec.k3_teklifid; tno = head.rec.k3_teklifno;
      await update(SET.teklif, tid, body);
    } else {
      let created: Rec | null = null;
      for (let attempt = 0; !created; attempt++) {
        const ic = await nextIcNo(m.k3_kod, attempt);
        try {
          created = await create(SET.teklif, { ...body, k3_teklifno: teklifNo(ic, 0), k3_anano: ic, k3_revizyon: 0, k3_durum: C(0), 'k3_musteri@odata.bind': bind(SET.musteri, m.k3_musteriid) });
          if (!created?.k3_teklifid) created = (await list(SET.teklif, { filter: `k3_teklifno eq '${teklifNo(ic, 0)}'` }))[0];
        } catch (e) { if (!isDuplicate(e) || attempt > 4) throw e; }
      }
      tid = created.k3_teklifid; tno = created.k3_teklifno;
    }
    for (const rid of removed) await remove(SET.teklifkalemi, rid);
    for (const l of lines) {
      const b = { k3_ad: `${tno} / ${l.satir}`, k3_satir: l.satir, k3_musteriparcano: l.musteriparcano.trim(), k3_teknikresimrev: l.teknikresimrev.trim() || undefined, k3_miktar: num(l.miktar), k3_birimfiyat: num(l.birimfiyat), k3_termin: l.termin || undefined };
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
        <div className="kv"><span>Müşteri</span><b>{m.k3_kod} · {m.k3_ad}</b></div>
        {(m.k3_durum === C(0) || m.k3_durum === C(1)) && <p className="warn small">Müşteri henüz onaylanmadı (yeni müşteri — QP-SAL-001 §7.2 üst yönetim onayı). Sipariş kabulünden önce onaylanmalı.</p>}
        {!head.rec && <p className="muted small">Teklif no kayıtta verilir: TKL-{m.k3_kod}{new Date().toISOString().slice(2, 10).replace(/-/g, '')}SS-r00</p>}
        <Field label="Para birimi"><Choice options={PARA} value={head.parabirimi} onChange={v => setHead({ ...head, parabirimi: v })} /></Field>
        <Field label="Geçerlilik tarihi"><input type="date" value={head.gecerlilik ?? ''} onChange={e => setHead({ ...head, gecerlilik: e.target.value })} /></Field>
        <Field label="Ödeme / teslim şartları"><textarea rows={2} value={head.odemesarti} onChange={e => setHead({ ...head, odemesarti: e.target.value })} /></Field>
      </div>
      <h2>Kalemler</h2>
      {lines.map((l, i) => (
        <div className="card line" key={i}>
          <div className="line-head"><b>Satır {l.satir}</b>
            <button className="link danger" onClick={() => { if (l.id) setRemoved(r => [...r, l.id!]); setLines(ls => ls.filter((_, k) => k !== i)); }}>Kaldır</button></div>
          <div className="grid2">
            <Field label="Müşteri parça no"><input value={l.musteriparcano} onChange={e => setLine(i, { musteriparcano: e.target.value })} /></Field>
            <Field label="Teknik resim / model rev."><input value={l.teknikresimrev} onChange={e => setLine(i, { teknikresimrev: e.target.value })} /></Field>
            <Field label="Miktar (adet)"><input inputMode="numeric" value={l.miktar} onChange={e => setLine(i, { miktar: e.target.value.replace(/[^\d]/g, '') })} /></Field>
            <Field label={`Birim fiyat (${label(PARA, head.parabirimi)})`}><input inputMode="decimal" value={l.birimfiyat} onChange={e => setLine(i, { birimfiyat: e.target.value.replace(/[^\d.,]/g, '') })} /></Field>
            <Field label="Termin"><input type="date" value={l.termin} onChange={e => setLine(i, { termin: e.target.value })} /></Field>
            <div className="kv total"><span>Tutar</span><b>{fmtNum(num(l.miktar) * num(l.birimfiyat))}</b></div>
          </div>
        </div>
      ))}
      <button className="secondary wide" onClick={addLine}>+ Kalem ekle</button>
      <div className="sticky-bar">
        <div><small>Toplam</small><b>{fmtNum(toplam)} {label(PARA, head.parabirimi)}</b></div>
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
  const [print, setPrint] = useState(false);
  const load = useCallback(async () => {
    const r = (await list(SET.teklif, { filter: `k3_teklifid eq ${id}` }))[0];
    setT(r);
    setKs(await list(SET.teklifkalemi, { filter: `_k3_teklif_value eq ${id}`, orderBy: ['k3_satir asc'] }));
    setOrder(r.k3_durum === C(3) ? await loadOrder(id) : null);
  }, [id]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { if (print) { const t = setTimeout(() => { window.print(); setPrint(false); }, 300); return () => clearTimeout(t); } }, [print]);
  if (!t) return <Yukleniyor />;
  const m = byId.get(ref(t, 'k3_musteri') ?? '');
  const setDurum = (v: number, msg: string) => run(async () => { await update(SET.teklif, id, { k3_durum: v }); await load(); return msg; });
  const revize = () => run(async () => {
    const rev = (t.k3_revizyon ?? 0) + 1;
    const no = teklifNo(t.k3_anano, rev);
    const n = await create(SET.teklif, {
      k3_teklifno: no, k3_anano: t.k3_anano, k3_revizyon: rev, k3_durum: C(0), 'k3_musteri@odata.bind': bind(SET.musteri, ref(t, 'k3_musteri')!),
      'k3_oncekirevizyon@odata.bind': bind(SET.teklif, id), k3_gecerlilik: t.k3_gecerlilik, k3_parabirimi: t.k3_parabirimi, k3_toplam: t.k3_toplam, k3_odemesarti: t.k3_odemesarti,
    });
    const nid = n?.k3_teklifid ?? (await list(SET.teklif, { filter: `k3_teklifno eq '${no}'` }))[0].k3_teklifid;
    for (const k of ks) await create(SET.teklifkalemi, { k3_ad: `${no} / ${k.k3_satir}`, 'k3_teklif@odata.bind': bind(SET.teklif, nid), k3_satir: k.k3_satir, k3_musteriparcano: k.k3_musteriparcano, k3_teknikresimrev: k.k3_teknikresimrev, k3_miktar: k.k3_miktar, k3_birimfiyat: k.k3_birimfiyat, k3_termin: k.k3_termin });
    await update(SET.teklif, id, { k3_durum: C(5) });
    go({ kind: 'edit', id: nid });
    return `${no} oluşturuldu`;
  });
  const accept = () => run(async () => {
    const no = await createOrder(t, ks, po!, setProgress);
    setProgress(''); setPo(null); reload(); await load();
    return `Sipariş ${no} oluşturuldu, ürün ID'leri tahsis edildi`;
  }).finally(() => setProgress(''));
  const g1 = () => run(async () => { await update(SET.siparis, order!.sip.k3_siparisid, { k3_g1onay: true, k3_durum: C(1) }); await load(); return 'G1 sözleşme onayı verildi'; });
  const d = t.k3_durum;

  return (
    <div className="page">
      <div className="page-head"><button className="back" onClick={() => go({ kind: 'list' })}>‹ Teklifler</button><h1>{t.k3_teklifno}</h1></div>
      <div className="card">
        <div className="kv"><span>Durum</span><Badge text={label(TEKLIF_DURUM, d)} tone={durumTone(d)} /></div>
        <div className="kv"><span>Müşteri</span><b>{m?.k3_kod} · {m?.k3_ad}</b></div>
        <div className="kv"><span>Toplam</span><b>{fmtNum(t.k3_toplam)} {label(PARA, t.k3_parabirimi)}</b></div>
        <div className="kv"><span>Geçerlilik</span><b>{fmtDate(t.k3_gecerlilik)}</b></div>
        {t.k3_odemesarti && <div className="kv"><span>Şartlar</span><b>{t.k3_odemesarti}</b></div>}
      </div>
      <h2>Kalemler</h2>
      <div className="table-wrap"><table>
        <thead><tr><th>Satır</th><th>Parça no</th><th>Rev.</th><th>Miktar</th><th>Birim fiyat</th><th>Termin</th></tr></thead>
        <tbody>{ks.map(k => <tr key={k.k3_teklifkalemiid}><td>{k.k3_satir}</td><td>{k.k3_musteriparcano}</td><td>{k.k3_teknikresimrev}</td><td>{fmtNum(k.k3_miktar)}</td><td>{fmtNum(k.k3_birimfiyat)}</td><td>{fmtDate(k.k3_termin)}</td></tr>)}</tbody>
      </table></div>

      {d === C(0) && <div className="actions">
        <button className="secondary" onClick={() => go({ kind: 'edit', id })}>Düzenle</button>
        <button className="link danger" disabled={busy} onClick={() => setDurum(C(6), 'Teklif iptal edildi')}>İptal et</button>
      </div>}
      <TeklifOnay t={t} ks={ks} m={m} onChanged={load} />
      {d === C(2) && !po && <div className="actions">
        <button className="primary" onClick={() => setPo({ no: '', rev: '', tarih: today(), kalemNo: {} })}>Kabul edildi → sipariş oluştur</button>
        <button className="secondary" disabled={busy} onClick={revize}>Revize et (r{String((t.k3_revizyon ?? 0) + 1).padStart(2, '0')})</button>
        <button className="link danger" disabled={busy} onClick={() => setDurum(C(4), 'Reddedildi olarak işaretlendi')}>Reddedildi</button>
      </div>}
      {po && (
        <div className="card accent">
          <h3>Müşteri siparişi</h3>
          <p className="muted small">Sipariş no {t.k3_anano} olacak. Her kaleme müşteriye özel yeni bir lot (LLL) ve her parçaya ürün ID'si (MMM-LLL-000-AAA) verilecek.</p>
          <Field label="Müşteri PO no *"><input value={po.no} onChange={e => setPo({ ...po, no: e.target.value })} /></Field>
          <div className="grid2">
            <Field label="PO revizyonu"><input value={po.rev} onChange={e => setPo({ ...po, rev: e.target.value })} /></Field>
            <Field label="Sipariş tarihi"><input type="date" value={po.tarih} onChange={e => setPo({ ...po, tarih: e.target.value })} /></Field>
          </div>
          {ks.map(k => (
            <Field key={k.k3_teklifkalemiid} label={`Satır ${k.k3_satir} (${k.k3_musteriparcano}) için müşteri PO kalemi`}>
              <input value={po.kalemNo[k.k3_teklifkalemiid] ?? ''} onChange={e => setPo({ ...po, kalemNo: { ...po.kalemNo, [k.k3_teklifkalemiid]: e.target.value } })} />
            </Field>
          ))}
          {progress && <div className="progress">{progress}</div>}
          <div className="actions">
            <button className="primary" disabled={busy || !po.no.trim()} onClick={accept}>{busy ? 'Oluşturuluyor…' : 'Siparişi oluştur'}</button>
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
              <b>Satır {k.k3_k3satir} · {k.k3_musteriparcano} · Lot {String(k.k3_lot).padStart(3, '0')} · {k.k3_miktar} adet</b>
              <div className="id-list">{order.urunler.filter(u => ref(u, 'k3_sipariskalemi') === k.k3_sipariskalemiid).map(u => <code key={u.k3_urunid}>{u.k3_urunkodu}</code>)}</div>
            </div>
          ))}
          <SiparisIhtiyac sip={order.sip} />
          <div className="actions">
            {!order.sip.k3_g1onay && <button className="primary" disabled={busy} onClick={g1}>G1 sözleşme onayını ver</button>}
            <button className="secondary" onClick={() => setPrint(true)}>Ürün etiketlerini yazdır ({order.urunler.length})</button>
          </div>
          {print && <PrintArea>{order.urunler.map(u => {
            const k = order.kalemler.find(x => x.k3_sipariskalemiid === ref(u, 'k3_sipariskalemi'));
            return <ProductLabelView key={u.k3_urunid} l={{ urunId: u.k3_urunkodu, musteri: `${m?.k3_kod} ${m?.k3_ad}`, musteriParcaNo: k?.k3_musteriparcano, siparisNo: order.sip.k3_siparisno, musteriPo: order.sip.k3_musteripono, lot: u.k3_lot, adet: u.k3_adet }} />;
          })}</PrintArea>}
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
  useEffect(() => { if (acik) siparisIhtiyaci(sip.k3_siparisid, byId).then(setV).catch(e => setErr((e as Error).message)); }, [acik, sip.k3_siparisid, byId]);
  if (!acik) return null;
  return <><h3>Malzeme ihtiyacı</h3>{err ? <p className="warn small">Hesaplanamadı: {err}</p> : v ? <IhtiyacTablo veri={v} onTalep={() => go({ page: 'satinalma', q: `new?siparis=${sip.k3_siparisid}&ihtiyac=1` })} /> : <p className="muted small">Hesaplanıyor…</p>}</>;
}
