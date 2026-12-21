// Mal kabul (goods receipt), mobile-first. PO → PO match check → per line: manufacturer lot, qty, expiry, 3 checks
// → IQC record, one HM lot per manufacturer lot, stock entry movement, PO received qty → labels.
import { useEffect, useMemo, useState } from 'react';
import { bind, C, create, DEPO, fmtDate, fmtNum, label, list, nowIso, ref, SA_DURUM, SET, TESLIM_TIPI, today, update, BIRIM, ESLESME, KARAR, fmtDateTime, type Rec } from './data';
import { DataGrid, FollowUp, StatusSplit, SummaryCards, type Col, type FollowRow, type Tone } from './grid';
import { Icon } from './icons';
import { useNav } from './App';
import { Badge, Choice, Field, YesNo, useAction, useMasters, useMe } from './ui';
import { openNcr } from './kalite';
import { LotLabelView, PrintArea, type LotLabel } from './Labels';

type Row = { key: number; sak: Rec; include: boolean; ureticilotu: string; miktar: string; skt: string; cocref: string; belge?: boolean; fiziksel?: boolean; teknik?: boolean };
const num = (s: string) => Number(String(s).replace(',', '.')) || 0;
let seq = 0;

export default function MalKabul() {
  const [sa, setSa] = useState<Rec | null>(null);
  const [labels, setLabels] = useState<LotLabel[] | null>(null);
  if (labels) return <Done labels={labels} onNew={() => { setLabels(null); setSa(null); }} />;
  if (sa) return <Receive sa={sa} onBack={() => setSa(null)} onDone={setLabels} />;
  return <PickPo onPick={setSa} />;
}

function PickPo({ onPick }: { onPick: (sa: Rec) => void }) {
  const { byId } = useMasters();
  const go = useNav();
  const { busy, run } = useAction();
  const [q, setQ] = useState('');
  const [sas, setSas] = useState<Rec[] | null>(null);
  const [sak, setSak] = useState<Rec[]>([]);
  const [mks, setMks] = useState<Rec[]>([]);
  const [st, setSt] = useState<number | string | null>(null);
  const [err, setErr] = useState('');
  useEffect(() => {
    Promise.all([
      list(SET.satinalma, { orderBy: ['k3_sano desc'], top: 500 }),
      list(SET.satinalmakalemi, { select: ['_k3_satinalma_value', '_k3_malzeme_value', 'k3_miktar', 'k3_teslimalinan', 'k3_termin'] }),
      list(SET.malkabul, { orderBy: ['createdon desc'], top: 500 }),
    ]).then(([a, b, c]) => { setSas(a); setSak(b); setMks(c); }).catch(e => setErr(e.message));
  }, []);
  const all = sas ?? [];
  const isOpen = (r: Rec) => [C(1), C(2), C(3)].includes(r.k3_durum);
  const ted = (r: Rec) => byId.get(ref(r, 'k3_tedarikci') ?? '')?.k3_ad ?? '';
  const info = useMemo(() => new Map(all.map(r => {
    const ks = sak.filter(k => ref(k, 'k3_satinalma') === r.k3_satinalmaid);
    const kalan = ks.filter(k => (k.k3_teslimalinan ?? 0) < (k.k3_miktar ?? 0));
    return [r.k3_satinalmaid, { ks, kalan, termin: kalan.map(k => k.k3_termin).filter(Boolean).sort()[0] as string | undefined,
      mz: [...new Set(ks.map(k => byId.get(ref(k, 'k3_malzeme') ?? '')?.k3_ad).filter(Boolean))].join(', ') }];
  })), [all, sak, byId]);
  const days = (d: string) => Math.round((Date.parse(d) - Date.parse(today())) / 864e5);
  const scan = () => run(async () => {
    const v = q.trim().toUpperCase(); if (!v) return;
    const r = all.find(x => String(x.k3_sano).toUpperCase() === v);
    if (!r) throw new Error(`${v} bulunamadı.`);
    if (!isOpen(r)) throw new Error(`${v} teslim almaya açık değil (${label(SA_DURUM, r.k3_durum)}).`);
    onPick(r);
  });
  const open = all.filter(isOpen);
  const follow: FollowRow[] = [];
  for (const r of open) {
    const i = info.get(r.k3_satinalmaid)!;
    const base = { title: r.k3_sano, sub: fmtDate(r.k3_tarih), mid: ted(r), midSub: i.mz, right: i.termin ? fmtDate(i.termin) : '', onClick: () => onPick(r) };
    if (r.k3_eslesme === C(2)) follow.push({ ...base, key: r.k3_satinalmaid + 'u', badge: { text: 'PO eşleşmesi uyumsuz', tone: 'red' } });
    else if (r.k3_eslesme !== C(1)) follow.push({ ...base, key: r.k3_satinalmaid + 'e', badge: { text: 'Tedarikçi teyidi eksik', tone: 'amber' } });
    if (i.termin) {
      const d = days(i.termin);
      if (d < 0) follow.push({ ...base, key: r.k3_satinalmaid + 't', badge: { text: `Teslim ${-d} gün gecikti`, tone: 'red' } });
      else if (d <= 3) follow.push({ ...base, key: r.k3_satinalmaid + 't', badge: { text: d ? `${d} gün içinde gelecek` : 'Bugün gelecek', tone: 'blue' } });
    }
  }
  const late = open.filter(r => { const t = info.get(r.k3_satinalmaid)!.termin; return t && days(t) < 0; }).length;
  const son30 = mks.filter(m => m.k3_kabulzamani && days(m.k3_kabulzamani.slice(0, 10)) >= -30);
  const tam = son30.filter(m => m.k3_karar === C(1)).length;
  const cols: Col<Rec>[] = [
    { key: 'no', title: 'SA no', value: r => r.k3_sano, filter: 'text', hideMobileLabel: true, render: r => <><b>{r.k3_sano}</b><div className="muted small">{fmtDate(r.k3_tarih)}</div></> },
    { key: 'ted', title: 'Tedarikçi', value: ted, filter: 'select' },
    { key: 'mz', title: 'Malzeme', value: r => info.get(r.k3_satinalmaid)!.mz, filter: 'text' },
    { key: 'kal', title: 'Bekleyen kalem', value: r => info.get(r.k3_satinalmaid)!.kalan.length, align: 'right', render: r => { const i = info.get(r.k3_satinalmaid)!; return `${i.kalan.length} / ${i.ks.length}`; } },
    { key: 'ter', title: 'Termin', value: r => info.get(r.k3_satinalmaid)!.termin, nowrap: true, render: r => {
      const t = info.get(r.k3_satinalmaid)!.termin; return <>{fmtDate(t)}{t && isOpen(r) && days(t) < 0 && <> <Badge text="Gecikti" tone="red" /></>}</>;
    } },
    { key: 'es', title: 'PO eşleşme', value: r => label(ESLESME, r.k3_eslesme ?? C(0)), filter: 'select', render: r => <Badge text={label(ESLESME, r.k3_eslesme ?? C(0))} tone={r.k3_eslesme === C(1) ? 'green' : r.k3_eslesme === C(2) ? 'red' : 'amber'} /> },
    { key: 'dur', title: 'Durum', value: r => label(SA_DURUM, r.k3_durum), filter: 'select', render: r => <Badge text={label(SA_DURUM, r.k3_durum)} tone={saTone(r.k3_durum)} /> },
  ];
  const mkCols: Col<Rec>[] = [
    { key: 'iqc', title: 'IQC no', value: r => r.k3_iqcno, filter: 'text', hideMobileLabel: true, render: r => <><b>{r.k3_iqcno}</b><div className="muted small">{fmtDateTime(r.k3_kabulzamani)}</div></> },
    { key: 'sa', title: 'SA no', value: r => all.find(x => x.k3_satinalmaid === ref(r, 'k3_satinalma'))?.k3_sano, filter: 'text' },
    { key: 'ted', title: 'Tedarikçi', value: r => byId.get(ref(r, 'k3_tedarikci') ?? '')?.k3_ad, filter: 'select' },
    { key: 'irs', title: 'İrsaliye', value: r => r.k3_irsaliyeno, filter: 'text' },
    { key: 'tip', title: 'Teslim tipi', value: r => label(TESLIM_TIPI, r.k3_teslimtipi), filter: 'select' },
    { key: 'kar', title: 'Karar', value: r => label(KARAR, r.k3_karar), filter: 'select', render: r => <Badge text={label(KARAR, r.k3_karar)} tone={r.k3_karar === C(1) ? 'green' : r.k3_karar === C(2) ? 'amber' : r.k3_karar === C(3) ? 'red' : 'grey'} /> },
  ];
  return (
    <div className="page wide">
      <div className="page-head"><div><h1>Mal kabul</h1><p className="muted small">PO eşleşme, giriş kontrolü (IQC), HM lotu ve etiket</p></div></div>
      <div className="search-hero">
        <Icon name="search" />
        <input autoFocus placeholder="SA numarasını okutun veya yazın" value={q} onChange={e => setQ(e.target.value)} onKeyDown={e => e.key === 'Enter' && scan()} />
        <button className="primary" disabled={busy || !sas} onClick={scan}>Teslim al</button>
      </div>
      {err && <div className="card err">{err}</div>}
      {!sas && !err && <div className="loading">Yükleniyor…</div>}
      {sas && <>
        <SummaryCards items={[
          { label: 'Teslim bekleyen SA', value: String(open.length), sub: `${open.reduce((a, r) => a + info.get(r.k3_satinalmaid)!.kalan.length, 0)} kalem`, tone: 'blue', onClick: () => setSt(null) },
          { label: 'Geciken teslimat', value: String(late), sub: 'Termini geçmiş, gelmemiş', tone: late ? 'red' : 'green' },
          { label: 'Son 30 gün mal kabul', value: String(son30.length), sub: son30.length ? `%${Math.round((100 * tam) / son30.length)} tam kabul` : 'Kayıt yok', tone: 'purple' },
          { label: 'Ret / şartlı (30 gün)', value: String(son30.filter(m => m.k3_karar === C(2) || m.k3_karar === C(3)).length), sub: 'Tedarikçi performansı', tone: 'amber' },
        ]} />
        <div className="dash2">
          <FollowUp rows={follow} head={['SA', 'Tedarikçi / malzeme', 'Termin']} />
          <StatusSplit title="Satın alma durumu" rows={SA_DURUM.map((t, i) => ({ key: t, label: t, tone: saTone(C(i)), count: all.filter(r => r.k3_durum === C(i)).length }))} active={st} onPick={setSt} />
        </div>
        <h2>Satın alma siparişleri</h2>
        <DataGrid rows={all} cols={cols} rowKey={r => r.k3_satinalmaid} onRow={r => isOpen(r) && onPick(r)} file="satin-alma" search="SA no, tedarikçi, malzeme ara…"
          pre={r => (st ? label(SA_DURUM, r.k3_durum) === st : isOpen(r))} />
        <h2>Mal kabul kayıtları (IQC)</h2>
        <DataGrid rows={mks} cols={mkCols} rowKey={r => r.k3_malkabulid} onRow={r => go({ page: 'iz', q: r.k3_iqcno })} file="mal-kabul" search="IQC, SA, irsaliye, tedarikçi ara…" />
      </>}
    </div>
  );
}

const saTone = (v?: number): Tone => (v === C(4) ? 'green' : v === C(5) ? 'red' : v === C(3) ? 'blue' : v === C(2) ? 'blue' : v === C(1) ? 'amber' : 'grey');

function Receive({ sa, onBack, onDone }: { sa: Rec; onBack: () => void; onDone: (l: LotLabel[]) => void }) {
  const me = useMe();
  const { byId } = useMasters();
  const { busy, run } = useAction();
  const ted = byId.get(ref(sa, 'k3_tedarikci') ?? '');
  const [eslesme, setEslesme] = useState<number>(sa.k3_eslesme ?? C(0));
  const [teyitNo, setTeyitNo] = useState('');
  const [teyitsiz, setTeyitsiz] = useState(false);
  const [irsaliye, setIrsaliye] = useState('');
  const [tip, setTip] = useState(C(0));
  const [rows, setRows] = useState<Row[] | null>(null);
  useEffect(() => {
    list(SET.satinalmakalemi, { filter: `_k3_satinalma_value eq ${sa.k3_satinalmaid}`, orderBy: ['k3_satir asc'] }).then(ks =>
      setRows(ks.filter(k => (k.k3_teslimalinan ?? 0) < (k.k3_miktar ?? 0)).map(k => ({
        key: ++seq, sak: k, include: true, ureticilotu: '', miktar: String((k.k3_miktar ?? 0) - (k.k3_teslimalinan ?? 0)), skt: '', cocref: '',
      }))));
  }, [sa]);

  const matched = eslesme === C(1);
  const checkTeyit = () => run(async () => {
    const ok = teyitNo.trim().toUpperCase() === String(sa.k3_sano).toUpperCase();
    const v = ok ? C(1) : C(2);
    await update(SET.satinalma, sa.k3_satinalmaid, { k3_teyittekisano: teyitNo.trim(), k3_teyittarihi: today(), k3_eslesme: v, ...(ok && sa.k3_durum === C(1) ? { k3_durum: C(2) } : {}) });
    setEslesme(v);
    if (!ok) throw new Error(`Uyumsuz: teyitte ${teyitNo.trim()}, sipariş ${sa.k3_sano}. Satın almaya bildirin.`);
    return 'PO eşleşmesi uygun';
  });

  const setRow = (key: number, p: Partial<Row>) => setRows(rs => rs!.map(r => (r.key === key ? { ...r, ...p } : r)));
  const splitRow = (r: Row) => setRows(rs => { const i = rs!.indexOf(r); const n = [...rs!]; n.splice(i + 1, 0, { ...r, key: ++seq, ureticilotu: '', miktar: '', skt: '', cocref: '', belge: undefined, fiziksel: undefined, teknik: undefined }); return n; });
  const decision = (r: Row) => (r.belge && r.fiziksel && r.teknik ? 'Kabul' : r.belge === false || r.fiziksel === false || r.teknik === false ? 'Ret' : null);
  const active = (rows ?? []).filter(r => r.include);

  const save = () => run(async () => {
    if (!matched && !teyitsiz) throw new Error('Önce PO eşleşme kontrolünü yapın');
    if (!irsaliye.trim()) throw new Error('İrsaliye no zorunlu');
    if (!active.length) throw new Error('Gelen kalem seçilmedi');
    for (const r of active) {
      const mz = byId.get(ref(r.sak, 'k3_malzeme') ?? '');
      if (!r.ureticilotu.trim()) throw new Error(`${mz?.k3_ad}: üretici lotu zorunlu`);
      if (num(r.miktar) <= 0) throw new Error(`${mz?.k3_ad}: miktar girin`);
      if (mz?.k3_rafomruzorunlu && !r.skt) throw new Error(`${mz?.k3_ad}: son kullanma tarihi zorunlu`);
      if (!decision(r)) throw new Error(`${mz?.k3_ad} / ${r.ureticilotu}: üç kontrolü de işaretleyin`);
    }
    const kabulSay = active.filter(r => decision(r) === 'Kabul').length;
    const karar = teyitsiz ? C(0) : kabulSay === active.length ? C(1) : kabulSay === 0 ? C(3) : C(2);
    const mk = await create(SET.malkabul, {
      'k3_satinalma@odata.bind': bind(SET.satinalma, sa.k3_satinalmaid), 'k3_tedarikci@odata.bind': bind(SET.tedarikci, ref(sa, 'k3_tedarikci')!),
      k3_irsaliyeno: irsaliye.trim(), k3_kabulzamani: nowIso(), k3_teslimtipi: tip, k3_karar: karar,
      k3_aciklama: teyitsiz ? 'Tedarikçi teyidi olmadan kabul edildi; lotlar karantinada.' : undefined,
    });
    const mkRec = mk?.k3_malkabulid ? mk : (await list(SET.malkabul, { filter: `_k3_satinalma_value eq ${sa.k3_satinalmaid}`, orderBy: ['createdon desc'], top: 1 }))[0];
    const iqc: string = mkRec.k3_iqcno;
    const out: LotLabel[] = []; const recv = new Map<string, number>();
    let satir = 0;
    for (const r of active) {
      satir += 10;
      const mzId = ref(r.sak, 'k3_malzeme')!; const mz = byId.get(mzId)!;
      const kabul = decision(r) === 'Kabul';
      const expired = !!r.skt && r.skt < today();
      const kalite = !kabul || teyitsiz ? C(2) : expired ? C(3) : C(1);
      const mkk = await create(SET.malkabulkalemi, {
        k3_ad: `${iqc} / ${satir}`, 'k3_malkabul@odata.bind': bind(SET.malkabul, mkRec.k3_malkabulid), 'k3_satinalmakalemi@odata.bind': bind(SET.satinalmakalemi, r.sak.k3_satinalmakalemiid),
        'k3_malzeme@odata.bind': bind(SET.malzeme, mzId), k3_satir: satir, k3_ureticilotu: r.ureticilotu.trim(), k3_miktar: num(r.miktar), k3_skt: r.skt || undefined,
        k3_cocref: r.cocref.trim() || undefined, k3_belgeuygun: !!r.belge, k3_fizikseluygun: !!r.fiziksel, k3_teknikuygun: !!r.teknik, k3_karar: kabul ? C(1) : C(3),
      });
      const mkkId = mkk?.k3_malkabulkalemiid ?? (await list(SET.malkabulkalemi, { filter: `_k3_malkabul_value eq ${mkRec.k3_malkabulid} and k3_satir eq ${satir}` }))[0].k3_malkabulkalemiid;
      const hm = await create(SET.hmlot, {
        'k3_malzeme@odata.bind': bind(SET.malzeme, mzId), 'k3_malkabulkalemi@odata.bind': bind(SET.malkabulkalemi, mkkId), k3_ureticilotu: r.ureticilotu.trim(),
        k3_cocref: r.cocref.trim() || undefined, k3_skt: r.skt || undefined, k3_kalitedurumu: kalite, k3_konum: label(DEPO, mz.k3_depolamasarti) || undefined,
        k3_giris: num(r.miktar), k3_outtimedakika: 0, k3_disarida: false,
      });
      const hmRec = hm?.k3_hmlotid ? hm : (await list(SET.hmlot, { filter: `_k3_malkabulkalemi_value eq ${mkkId}` }))[0];
      await create(SET.hmhareket, { 'k3_hmlot@odata.bind': bind(SET.hmlot, hmRec.k3_hmlotid), k3_tur: C(0), k3_miktar: num(r.miktar), k3_zaman: nowIso(), k3_aciklama: `${iqc} mal kabul` });
      if (!kabul) {
        const neden = [r.belge === false && 'belge / CoC uygun değil', r.fiziksel === false && 'fiziksel kontrol uygun değil', r.teknik === false && 'teknik / şartname uygun değil'].filter(Boolean).join(', ');
        await openNcr({ kaynak: C(0), kategori: r.belge === false ? C(3) : C(2), kapsam: C(2), holdetiket: iqc, hmlotId: hmRec.k3_hmlotid, malkabulId: mkRec.k3_malkabulid, tedarikciId: ref(sa, 'k3_tedarikci'), miktar: num(r.miktar),
          parcano: `${mz.k3_ad} · ${hmRec.k3_hmlotno}`, gereksinim: mz.k3_sartname || 'Satınalma şartları', ayirma: true, ayirmayeri: 'Karantina',
          bulgu: `${iqc} giriş kontrolünde ret: ${neden}. Üretici lotu ${r.ureticilotu.trim()}, irsaliye ${irsaliye.trim()}.` }, me);
      }
      if (kabul) recv.set(r.sak.k3_satinalmakalemiid, (recv.get(r.sak.k3_satinalmakalemiid) ?? 0) + num(r.miktar));
      out.push({ hmNo: hmRec.k3_hmlotno, malzeme: mz.k3_ad, ureticiLotu: r.ureticilotu.trim(), skt: r.skt, iqcNo: iqc, saNo: sa.k3_sano,
        durum: kalite === C(1) ? 'Kabul' : 'Karantina', miktar: `${fmtNum(num(r.miktar))} ${label(BIRIM, mz.k3_birim)}`, tarih: new Date().toLocaleDateString('tr-TR') });
    }
    const all = await list(SET.satinalmakalemi, { filter: `_k3_satinalma_value eq ${sa.k3_satinalmaid}` });
    let complete = true;
    for (const k of all) {
      const t = (k.k3_teslimalinan ?? 0) + (recv.get(k.k3_satinalmakalemiid) ?? 0);
      if (recv.has(k.k3_satinalmakalemiid)) await update(SET.satinalmakalemi, k.k3_satinalmakalemiid, { k3_teslimalinan: t });
      if (t < (k.k3_miktar ?? 0)) complete = false;
    }
    await update(SET.satinalma, sa.k3_satinalmaid, { k3_durum: complete ? C(4) : C(3) });
    onDone(out);
    const ret = active.filter(r => decision(r) === 'Ret').length;
    return `${iqc} kaydedildi, ${out.length} HM lotu oluşturuldu${ret ? `; ${ret} ret için NCR açıldı` : ''}`;
  });

  return (
    <div className="page">
      <div className="page-head"><button className="back" onClick={onBack}>‹ Geri</button><h1>{sa.k3_sano}</h1></div>
      <div className="card">
        <div className="kv"><span>Tedarikçi</span><b>{ted?.k3_ad}</b></div>
        <div className="kv"><span>Tedarikçi sipariş no</span><b>{sa.k3_tedarikcisiparisno || '—'}</b></div>
        {sa.k3_sartlar && <div className="kv"><span>Şartlar</span><b>{sa.k3_sartlar}</b></div>}
      </div>

      <div className={`card ${matched ? 'ok' : eslesme === C(2) ? 'err' : 'warn'}`}>
        <h3>1 · PO eşleşme kontrolü <Badge text={label(ESLESME, eslesme)} tone={matched ? 'green' : eslesme === C(2) ? 'red' : 'amber'} /></h3>
        {matched ? <p className="small">Tedarikçi teyidindeki K3 SA no siparişle aynı ({sa.k3_teyittekisano || teyitNo}).</p> : <>
          <Field label="Tedarikçi teyidinde yazan K3 SA no" hint="Teyit belgesindeki numarayı okutun ya da yazın">
            <input value={teyitNo} onChange={e => setTeyitNo(e.target.value)} onKeyDown={e => e.key === 'Enter' && checkTeyit()} />
          </Field>
          <div className="actions">
            <button className="primary" disabled={busy || !teyitNo.trim()} onClick={checkTeyit}>Kontrol et</button>
            <label className="check"><input type="checkbox" checked={teyitsiz} onChange={e => setTeyitsiz(e.target.checked)} /> Teyit yok: lotları karantinaya alarak devam et</label>
          </div>
        </>}
      </div>

      <div className="card">
        <h3>2 · Teslimat</h3>
        <Field label="İrsaliye no *"><input value={irsaliye} onChange={e => setIrsaliye(e.target.value)} /></Field>
        <Field label="Teslimat tipi"><Choice options={TESLIM_TIPI} value={tip} onChange={setTip} /></Field>
        <p className="muted small">Kabul zamanı kayıtta otomatik alınır.</p>
      </div>

      <h2>3 · Gelen kalemler</h2>
      {!rows && <div className="loading">Yükleniyor…</div>}
      {rows && !rows.length && <div className="card">Bu siparişte teslim bekleyen kalem yok.</div>}
      {rows?.map(r => {
        const mz = byId.get(ref(r.sak, 'k3_malzeme') ?? '');
        const kalan = (r.sak.k3_miktar ?? 0) - (r.sak.k3_teslimalinan ?? 0);
        const dec = decision(r);
        const over = rows.filter(x => x.include && x.sak === r.sak).reduce((a, x) => a + num(x.miktar), 0) > kalan;
        return (
          <div key={r.key} className={`card line ${!r.include ? 'off' : dec === 'Kabul' ? 'ok' : dec === 'Ret' ? 'err' : ''}`}>
            <div className="line-head">
              <div><b>{mz?.k3_ad}</b><div className="muted small">{mz?.k3_kod} · SA satır {r.sak.k3_satir} · bekleyen {fmtNum(kalan)} {label(BIRIM, mz?.k3_birim)} · {label(DEPO, mz?.k3_depolamasarti)}</div></div>
              <label className="check"><input type="checkbox" checked={r.include} onChange={e => setRow(r.key, { include: e.target.checked })} /> Geldi</label>
            </div>
            {r.include && <>
              <div className="grid2">
                <Field label="Üretici lotu *"><input value={r.ureticilotu} onChange={e => setRow(r.key, { ureticilotu: e.target.value })} /></Field>
                <Field label={`Miktar (${label(BIRIM, mz?.k3_birim)}) *`} hint={over ? 'Bekleyen miktarı aşıyor' : undefined}><input inputMode="decimal" value={r.miktar} onChange={e => setRow(r.key, { miktar: e.target.value.replace(/[^\d.,]/g, '') })} /></Field>
                <Field label={`Son kullanma tarihi${mz?.k3_rafomruzorunlu ? ' *' : ''}`} hint={r.skt && r.skt < today() ? 'Tarihi geçmiş: lot "Tarihi geçmiş" olarak açılır' : undefined}><input type="date" value={r.skt} onChange={e => setRow(r.key, { skt: e.target.value })} /></Field>
                <Field label="CoC / CoA no"><input value={r.cocref} onChange={e => setRow(r.key, { cocref: e.target.value })} /></Field>
              </div>
              <Field label="Belgeler (CoC / CoA / SDS)"><YesNo value={r.belge} onChange={v => setRow(r.key, { belge: v })} /></Field>
              <Field label="Ambalaj ve fiziksel durum"><YesNo value={r.fiziksel} onChange={v => setRow(r.key, { fiziksel: v })} /></Field>
              <Field label="Şartnameye uygunluk"><YesNo value={r.teknik} onChange={v => setRow(r.key, { teknik: v })} /></Field>
              <div className="line-foot">
                {dec && <Badge text={dec === 'Kabul' ? 'Kabul: lot yeşil etiket' : 'Ret: lot karantinaya'} tone={dec === 'Kabul' ? 'green' : 'red'} />}
                <button className="link" onClick={() => splitRow(r)}>+ Aynı malzemeden başka üretici lotu</button>
              </div>
            </>}
          </div>
        );
      })}
      <div className="sticky-bar">
        <div><small>{active.length} lot</small><b>{active.filter(r => decision(r) === 'Kabul').length} kabul · {active.filter(r => decision(r) === 'Ret').length} ret</b></div>
        <button className="primary" disabled={busy || !rows?.length} onClick={save}>{busy ? 'Kaydediliyor…' : 'Kabulü kaydet'}</button>
      </div>
    </div>
  );
}

function Done({ labels, onNew }: { labels: LotLabel[]; onNew: () => void }) {
  const [print, setPrint] = useState(false);
  useEffect(() => { if (print) { const t = setTimeout(() => { window.print(); setPrint(false); }, 300); return () => clearTimeout(t); } }, [print]);
  return (
    <div className="page">
      <div className="page-head"><h1>Kabul tamamlandı</h1></div>
      <p className="muted">{labels[0]?.iqcNo} · {labels[0]?.saNo}. Her üretici lotu için bir K3 HM lotu açıldı. Etiketleri yazdırıp ambalajlara yapıştırın.</p>
      <div className="cards">
        {labels.map(l => (
          <div key={l.hmNo} className={`card ${l.durum === 'Kabul' ? 'ok' : 'err'}`}>
            <div className="row-main"><b>{l.hmNo}</b><Badge text={l.durum} tone={l.durum === 'Kabul' ? 'green' : 'red'} /></div>
            <div className="row-sub"><span>{l.malzeme}</span><span>Üretici lotu {l.ureticiLotu}</span><span>{l.miktar}</span>{l.skt && <span>SKT {fmtDate(l.skt)}</span>}</div>
          </div>
        ))}
      </div>
      <div className="actions">
        <button className="primary" onClick={() => setPrint(true)}>Etiketleri yazdır ({labels.length})</button>
        <button className="secondary" onClick={onNew}>Yeni mal kabul</button>
      </div>
      {print && <PrintArea>{labels.map(l => <LotLabelView key={l.hmNo} l={l} />)}</PrintArea>}
    </div>
  );
}
