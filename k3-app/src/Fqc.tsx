// Final inspection (FR-QMS-007): one record per work order, characteristics × product IDs, visual checklist.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { C, fmtDate, fmtDateTime, fmtNum, FQC_DURUM, FQC_SONUC, label, list, OLCUM_SONUC, ref, SET, today, update, URUN_DURUM, type Rec } from './data';
import { AdminOnay, Badge, Field, Picker, useAction, useMasters, useMe, Yukleniyor } from './ui';
import { adminNotu, useAdmin, useUser } from './onay';
import { useNav } from './App';
import { DataGrid, FollowUp, StatusSplit, SummaryCards, type Col, type FollowRow, type Tone } from './grid';
import { addChar, approveFqc, completeFqc, fqcAdmin, fqcChecklist, fqcListe, fqcPrecheck, fqcResults, loadFqc, saveValue, shipApproveFqc, startFqc, type CheckAns, type Char } from './kalite';
import { PrintArea } from './Labels';

const fqcTone = (r: Rec): Tone => (r.k3_durum === C(0) ? 'amber' : r.k3_durum === C(2) ? 'grey' : r.k3_sonuc !== C(0) ? 'red' : r.k3_onaylayan ? 'green' : 'blue');
const fqcText = (r: Rec) => (r.k3_durum !== C(1) ? label(FQC_DURUM, r.k3_durum) : r.k3_sonuc !== C(0) ? 'Red' : r.k3_onaylayan ? 'Kabul · onaylı' : 'Kabul · onay bekliyor');

export default function Fqc({ initialId, q }: { initialId?: string; q?: string }) {
  const [view, setView] = useState<{ v: 'list' } | { v: 'new' } | { v: 'detail'; id: string }>(initialId ? { v: 'detail', id: initialId } : q === 'new' ? { v: 'new' } : { v: 'list' });
  if (view.v === 'new') return <NewFqc onDone={id => setView(id ? { v: 'detail', id } : { v: 'list' })} />;
  if (view.v === 'detail') return <Detail id={view.id} onBack={() => setView({ v: 'list' })} />;
  return <FqcList onOpen={id => setView({ v: 'detail', id })} onNew={() => setView({ v: 'new' })} />;
}

function FqcList({ onOpen, onNew }: { onOpen: (id: string) => void; onNew: () => void }) {
  const { byId } = useMasters();
  const [rows, setRows] = useState<Rec[] | null>(null);
  const [ies, setIes] = useState<Rec[]>([]);
  const [st, setSt] = useState<string | number | null>(null);
  const [err, setErr] = useState('');
  useEffect(() => {
    Promise.all([
      list(SET.muayene, { orderBy: ['createdon desc'], top: 1000 }),
      list(SET.isemri, { filter: `k3_durum ne ${C(6)}`, select: ['k3_isemriid', 'k3_iseno', 'k3_durum', 'k3_parcano', 'k3_parcaadi', '_k3_musteri_value', 'k3_plabit'] }),
    ]).then(([a, b]) => { setRows(a); setIes(b); }).catch(e => setErr(e.message));
  }, []);
  const all = rows ?? [];
  const ie = (r: Rec) => ies.find(i => i.k3_isemriid === ref(r, 'k3_isemri'));
  const done = all.filter(r => r.k3_durum === C(1));
  const recent = done.filter(r => r.k3_bitis && Date.now() - Date.parse(r.k3_bitis) < 30 * 864e5);
  const fpy = done.length ? (done.filter(r => r.k3_sonuc === C(0)).length / done.length) * 100 : null;
  const waiting = ies.filter(i => i.k3_durum === C(4) && !all.some(r => ref(r, 'k3_isemri') === i.k3_isemriid && r.k3_durum !== C(2)));
  const follow: FollowRow[] = [
    ...waiting.map(i => ({ key: i.k3_isemriid, tarih: i.k3_plabit, title: i.k3_iseno, sub: byId.get(ref(i, 'k3_musteri') ?? '')?.k3_ad, mid: `${i.k3_parcano ?? ''} ${i.k3_parcaadi ?? ''}`, right: fmtDate(i.k3_plabit), badge: { text: 'Üretim bitti, FQC açılmadı', tone: 'red' as Tone }, onClick: onNew })),
    ...all.filter(r => r.k3_durum === C(0)).map(r => ({ key: r.k3_muayeneid, tarih: ie(r)?.k3_plabit, title: r.k3_muayeneno, sub: ie(r)?.k3_iseno, mid: `${r.k3_parcano ?? ''} ${r.k3_parcarev ?? ''}`, midSub: r.k3_muayeneci, right: fmtDate(r.k3_baslangic?.slice(0, 10)), badge: { text: 'Muayene sürüyor', tone: 'amber' as Tone }, onClick: () => onOpen(r.k3_muayeneid) })),
  ];
  const cols: Col<Rec>[] = [
    { key: 'no', title: 'FQC', value: r => r.k3_muayeneno, filter: 'text', hideMobileLabel: true, render: r => <><b>{r.k3_muayeneno}</b><div className="muted small">{fmtDate(r.k3_baslangic?.slice(0, 10))}</div></> },
    { key: 'ie', title: 'İş emri', value: r => ie(r)?.k3_iseno ?? '', filter: 'text', render: r => <>{ie(r)?.k3_iseno}<div className="muted small">{byId.get(ref(ie(r) ?? {}, 'k3_musteri') ?? '')?.k3_ad}</div></> },
    { key: 'p', title: 'Parça / rev.', value: r => `${r.k3_parcano ?? ''} ${r.k3_parcarev ?? ''}`, filter: 'text' },
    { key: 'kp', title: 'Kontrol planı', value: r => r.k3_kontrolplani ?? '' },
    { key: 'm', title: 'Muayeneci', value: r => r.k3_muayeneci ?? '', filter: 'select' },
    { key: 'd', title: 'Sonuç', value: r => fqcText(r), filter: 'select', render: r => <Badge text={fqcText(r)} tone={fqcTone(r)} /> },
  ];
  const split = ['Devam ediyor', 'Kabul · onay bekliyor', 'Kabul · onaylı', 'Red', 'İptal'];
  return (
    <div className="page wide">
      <div className="page-head"><div><h1>Final muayene (FQC)</h1><p className="muted small">FR-QMS-007 final muayene / sevkiyat onayı · QP-QUA-003 · G5 serbest bırakma</p></div><button className="primary" onClick={onNew}>+ Muayene başlat</button></div>
      {err && <div className="card err">{err}</div>}
      {!rows && !err && <div className="loading">Yükleniyor…</div>}
      {rows && <>
        <SummaryCards items={[
          { label: 'Muayene bekleyen iş emri', value: String(waiting.length), sub: 'Üretim tamamlandı', tone: waiting.length ? 'red' : 'green' },
          { label: 'Devam eden muayene', value: String(all.filter(r => r.k3_durum === C(0)).length), tone: 'amber', onClick: () => setSt('Devam ediyor') },
          { label: 'İlk geçiş onay oranı', value: fpy == null ? '—' : `%${fmtNum(fpy, 1)}`, sub: `hedef ≥ %95 · ${done.length} muayene`, tone: fpy != null && fpy < 95 ? 'red' : 'blue' },
          { label: 'Son 30 gün', value: String(recent.length), sub: `${recent.filter(r => r.k3_sonuc !== C(0)).length} uygunsuz`, tone: 'purple' },
        ]} />
        <div className="dash2">
          <FollowUp rows={follow} head={['Kayıt', 'Parça', 'Tarih']} empty="Bekleyen muayene yok." />
          <StatusSplit rows={split.map(s => ({ key: s, label: s, tone: s === 'Kabul · onaylı' ? 'green' : s === 'Red' ? 'red' : s === 'İptal' ? 'grey' : s === 'Devam ediyor' ? 'amber' : 'blue', count: all.filter(r => fqcText(r) === s).length }))} active={st} onPick={setSt} />
        </div>
        <DataGrid rows={all} cols={cols} rowKey={r => r.k3_muayeneid} onRow={r => onOpen(r.k3_muayeneid)} file="final-muayene" search="FQC no, iş emri, parça ara…" pre={r => !st || fqcText(r) === st} />
      </>}
    </div>
  );
}

function NewFqc({ onDone }: { onDone: (id?: string) => void }) {
  const { byId } = useMasters();
  const me = useMe();
  const { busy, run } = useAction();
  const [ies, setIes] = useState<Rec[]>([]);
  useEffect(() => { list(SET.isemri, { filter: `k3_durum eq ${C(2)} or k3_durum eq ${C(4)}`, orderBy: ['k3_plabit asc'] }).then(setIes); }, []);
  return (
    <div className="page">
      <button className="back" onClick={() => onDone()}>← Final muayene</button>
      <h1>Final muayene başlat</h1>
      <p className="muted small">Üretimdeki veya üretimi tamamlanmış iş emri seçin. Parçanın onaylı FAI'si varsa karakteristikler oradan kopyalanır.</p>
      <section className="card">
        {busy ? <div className="loading">Başlatılıyor…</div> :
          <Picker items={ies} placeholder="İş emri no veya parça ara" text={i => i.k3_iseno} sub={i => `${i.k3_parcano ?? ''} ${i.k3_parcarev ?? ''} ${i.k3_parcaadi ?? ''} · ${byId.get(ref(i, 'k3_musteri') ?? '')?.k3_ad ?? ''} · ${label(['', '', 'Üretimde', '', 'Üretim tamamlandı'], i.k3_durum)}`}
            onPick={i => run(async () => { const id = await startFqc(i, me); onDone(id); return 'Muayene açıldı'; })} />}
      </section>
    </div>
  );
}

type D = Awaited<ReturnType<typeof loadFqc>>;
const blank = { ad: '', nominal: '', alt: '', ust: '', birim: 'mm', cihaz: '', kritik: false, nitel: false, bolge: '' };
const n = (s: string) => (s.trim() === '' ? undefined : Number(s.replace(',', '.')));
const ANS: Record<string, string> = { E: 'Evet', H: 'Hayır', UD: 'Uygulanamaz' };

function Detail({ id, onBack }: { id: string; onBack: () => void }) {
  const go = useNav();
  const me = useMe();
  const { byId } = useMasters();
  const u = useUser(), admin = useAdmin(u);
  const { busy, run } = useAction();
  const [d, setD] = useState<D | null>(null);
  const [ist, setIst] = useState<Rec[]>([]);
  const [cur, setCur] = useState('');
  const [c, setC] = useState(blank);
  const [pre, setPre] = useState<{ ad: string; ok: boolean; not: string }[] | null>(null);
  const [ap, setAp] = useState({ degisiklik: 'Değişiklik yok', gecicizin: '' });
  const [print, setPrint] = useState(false);
  const load = useCallback(async () => { const x = await loadFqc(id); setD(x); setCur(u => u || x.urun.find(r => [C(0), C(1), C(2)].includes(r.k3_durum))?.k3_urunid || x.urun[0]?.k3_urunid || ''); }, [id]);
  useEffect(() => { load(); list(SET.istasyon, { filter: `k3_tur eq ${C(8)} or k3_tur eq ${C(9)}`, select: ['k3_istasyonid', 'k3_kod', 'k3_ad', 'k3_kalibrasyonbitis'] }).then(setIst); }, [load]);
  const im = useMemo(() => new Map(ist.map(i => [i.k3_istasyonid, i])), [ist]);
  useEffect(() => { if (d) fqcPrecheck(d.ie, d.defs, im).then(setPre).catch(() => setPre(null)); }, [d, im]);
  useEffect(() => { if (!print) return; const t = setTimeout(() => { window.print(); setPrint(false); }, 300); return () => clearTimeout(t); }, [print]);
  if (!d) return <Yukleniyor />;
  const open = d.m.k3_durum === C(0);
  const res = fqcResults(d);
  const chk = fqcChecklist(d);
  const li = fqcListe(d.m);
  const urunSec = d.urun.find(x => x.k3_urunid === cur);
  const val = (def: Rec) => d.vals.find(v => ref(v, 'k3_urun') === cur && v.k3_ad === def.k3_ad);
  const setAns = (k: string, p: CheckAns) => run(async () => {
    const next = { v: 2, items: { ...li.items, [k]: { ...(li.items[k] ?? {}), ...p } } };
    await update(SET.muayene, d.m.k3_muayeneid, { k3_gorsel: JSON.stringify(next) }); await load();
  });
  const save = (def: Rec, s: string) => run(async () => { await saveValue(def, cur, d.vals, s, im); await load(); });
  const add = () => run(async () => {
    const ch: Char = { ad: c.ad, nominal: n(c.nominal), alt: n(c.alt), ust: n(c.ust), birim: c.birim, cihaz: c.cihaz || undefined, kritik: c.kritik, nitel: c.nitel, bolge: c.bolge, balon: d.defs.length + 1 };
    await addChar({ muayene: d.m.k3_muayeneid }, ch, im); setC(blank); await load(); return 'Karakteristik eklendi';
  });
  const r = res.find(x => x.u.k3_urunid === cur);
  const mus = byId.get(ref(d.ie, 'k3_musteri') ?? '');
  const act = (f: () => Promise<unknown>, msg: string) => run(async () => { await f(); await load(); return msg; });
  return (
    <div className="page wide">
      <div className="page-head"><button className="back" onClick={onBack}>← Final muayene</button><button className="secondary" onClick={() => setPrint(true)}>FR-QMS-007 yazdır</button></div>
      <div className="card">
        <div className="row-main"><h1 style={{ margin: 0 }}>{d.m.k3_muayeneno}</h1><Badge text={fqcText(d.m)} tone={fqcTone(d.m)} /></div>
        <div className="row-sub">
          <button className="link" onClick={() => go({ page: 'isemri', id: d.ie.k3_isemriid })}>{d.ie.k3_iseno}</button>
          <span>{mus?.k3_ad}</span><span>{d.ie.k3_parcano} rev. {d.ie.k3_parcarev} {d.ie.k3_parcaadi}</span><span>{d.urun.length} ürün</span><span>{d.m.k3_muayeneci} · {fmtDateTime(d.m.k3_baslangic)}</span>
          {d.m.k3_kontrolplani && <span>{d.m.k3_kontrolplani}</span>}
        </div>
      </div>

      {pre && <section className="card">
        <h2>Ön koşullar <span className="muted small">QP-QUA-003 §6</span></h2>
        <div className="table-wrap"><table className="fit"><tbody>{pre.map(p => (
          <tr key={p.ad}><td style={{ width: 'auto', whiteSpace: 'normal' }}>{p.ad}</td><td><Badge text={p.ok ? 'Tamam' : 'Kontrol et'} tone={p.ok ? 'green' : 'amber'} /></td><td className="muted small">{p.not}</td></tr>))}</tbody></table></div>
      </section>}

      <section className="card">
        <h2>Ürün ID durumu</h2>
        <div className="table-wrap"><table className="fit">
          <thead><tr><th>Ürün ID</th><th>Ürün durumu</th><th>Eksik</th><th>Sonuç</th></tr></thead>
          <tbody>{res.map(x => (
            <tr key={x.u.k3_urunid} className={x.u.k3_urunid === cur ? 'sel' : ''} onClick={() => setCur(x.u.k3_urunid)} style={{ cursor: 'pointer' }}>
              <td><b>{x.u.k3_urunkodu}</b></td><td data-l="Durum: ">{label(URUN_DURUM, x.u.k3_durum)}</td>
              <td data-l="Eksik: ">{x.missing || '—'}</td>
              <td data-l="Sonuç: ">{[C(5), C(6)].includes(x.u.k3_durum) && !x.fails.length ? <Badge text="Kapsam dışı" tone="grey" /> : x.missing ? <Badge text="Ölçülüyor" tone="amber" /> : x.fails.length ? <Badge text={`Uygun değil (${x.fails.length})`} tone="red" /> : <Badge text="Uygun" tone="green" />}</td>
            </tr>))}</tbody>
        </table></div>
      </section>

      {urunSec && <section className="card">
        <h2>Boyutsal ve görsel muayene · {urunSec.k3_urunkodu}</h2>
        <div className="chips">{d.urun.map(x => <button key={x.k3_urunid} className={x.k3_urunid === cur ? 'on' : ''} onClick={() => setCur(x.k3_urunid)}>{x.k3_urunkodu}</button>)}</div>
        {!d.defs.length && <p className="warn small">Karakteristik tanımlı değil. Aşağıdan kontrol planındaki ölçüleri ekleyin.</p>}
        {d.defs.length > 0 && <div className="table-wrap"><table className="fit">
          <thead><tr><th>#</th><th>Karakteristik</th><th>Nominal / tolerans</th><th>Cihaz</th><th>Ölçülen</th><th>Sonuç</th></tr></thead>
          <tbody>{d.defs.map(def => { const v = val(def); const nitel = def.k3_birim === 'OK/NOK'; const g = im.get(ref(def, 'k3_cihaz') ?? '');
            return (
              <tr key={def.k3_olcumid + cur}>
                <td>{def.k3_balon}</td>
                <td data-l="Karakteristik: ">{def.k3_ad}{def.k3_kritik && <> <Badge text="KUK" tone="red" /></>}{def.k3_bolge && <div className="muted small">{def.k3_bolge}</div>}</td>
                <td data-l="Tolerans: ">{nitel ? 'OK / NOK' : `${fmtNum(def.k3_nominal, 4)} (${def.k3_alt != null ? fmtNum(def.k3_alt, 4) : '—'} … ${def.k3_ust != null ? fmtNum(def.k3_ust, 4) : '—'}) ${def.k3_birim ?? ''}`}</td>
                <td data-l="Cihaz: ">{g ? <>{g.k3_kod}{g.k3_kalibrasyonbitis && g.k3_kalibrasyonbitis < today() && <div className="warn small">kalibrasyon geçmiş</div>}</> : '—'}</td>
                <td data-l="Ölçülen: ">{!open ? (nitel ? v?.k3_niteliksel : fmtNum(v?.k3_olcum, 4)) || '—' : nitel
                  ? <div className="chips"><button className={v?.k3_niteliksel === 'OK' ? 'on' : ''} disabled={busy} onClick={() => save(def, 'OK')}>OK</button><button className={v?.k3_niteliksel === 'NOK' ? 'on' : ''} disabled={busy} onClick={() => save(def, 'NOK')}>NOK</button></div>
                  : <input className="num" data-nokta inputMode="decimal" defaultValue={v?.k3_olcum ?? ''} disabled={busy} onBlur={e => { if (e.target.value !== String(v?.k3_olcum ?? '')) save(def, e.target.value); }} onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }} />}</td>
                <td data-l="Sonuç: ">{v?.k3_sonuc != null ? <Badge text={label(OLCUM_SONUC, v.k3_sonuc)} tone={v.k3_sonuc === C(0) ? 'green' : 'red'} /> : <span className="muted">—</span>}</td>
              </tr>);
          })}</tbody>
        </table></div>}
        {r && r.fails.length > 0 && <p className="warn small">Uygunsuz: {r.fails.join('; ')}. Muayene tamamlanınca bu ürün için NCR açılır (QP-QUA-003 7.2).</p>}
      </section>}

      {open && <details className="card">
        <summary>Karakteristik ekle (kontrol planı / çizim)</summary>
        <div className="grid3">
          <Field label="Karakteristik"><input value={c.ad} onChange={e => setC({ ...c, ad: e.target.value })} placeholder="ör. Toplam kalınlık" /></Field>
          <Field label="Bölge / konum"><input value={c.bolge} onChange={e => setC({ ...c, bolge: e.target.value })} placeholder="ör. Flanş A" /></Field>
          <Field label="Ölçüm cihazı"><select value={c.cihaz} onChange={e => setC({ ...c, cihaz: e.target.value })}><option value="">—</option>{ist.map(i => <option key={i.k3_istasyonid} value={i.k3_istasyonid}>{i.k3_kod} · {i.k3_ad}</option>)}</select></Field>
        </div>
        <label className="check"><input type="checkbox" checked={c.nitel} onChange={e => setC({ ...c, nitel: e.target.checked })} /> Niteliksel (OK / NOK)</label>
        {!c.nitel && <div className="grid3">
          <Field label="Nominal"><input data-nokta inputMode="decimal" value={c.nominal} onChange={e => setC({ ...c, nominal: e.target.value })} /></Field>
          <Field label="Alt / üst sınır"><div className="grid2"><input data-nokta inputMode="decimal" placeholder="alt" value={c.alt} onChange={e => setC({ ...c, alt: e.target.value })} /><input data-nokta inputMode="decimal" placeholder="üst" value={c.ust} onChange={e => setC({ ...c, ust: e.target.value })} /></div></Field>
          <Field label="Birim"><input value={c.birim} onChange={e => setC({ ...c, birim: e.target.value })} /></Field>
        </div>}
        <label className="check"><input type="checkbox" checked={c.kritik} onChange={e => setC({ ...c, kritik: e.target.checked })} /> Kritik ürün karakteristiği (KUK — %100 ölçülür)</label>
        <div className="actions"><button className="secondary" disabled={busy} onClick={add}>Ekle</button></div>
      </details>}

      <section className="card">
        <h2>B · Final muayene kontrol listesi <span className="muted small">FR-QMS-007</span></h2>
        {d.m.k3_durum !== C(0) && !Object.keys(li.items).length && <p className="muted small">Bu kayıt kontrol listesinden önce tamamlanmış.</p>}
        <div className="table-wrap"><table className="fit">
          <thead><tr><th>#</th><th>Kontrol maddesi</th><th>Kriter</th><th>Uygun mu?</th><th>Ölçüm / gözlem</th></tr></thead>
          <tbody>{chk.map((x, i) => (
            <tr key={x.it.key}>
              <td>{i + 1}</td><td style={{ whiteSpace: 'normal' }}>{x.it.ad}</td><td data-l="Kriter: " className="muted small">{x.it.kriter}</td>
              <td data-l="Sonuç: ">{x.it.auto ? (x.s ? <Badge text={ANS[x.s]} tone={x.s === 'E' ? 'green' : 'red'} /> : <span className="muted small">{x.it.auto === 'sevk' ? 'sevkiyatta' : 'ölçümden'}</span>)
                : open ? <div className="chips">{(['E', 'H', 'UD'] as const).map(k => <button key={k} className={x.s === k ? 'on' : ''} disabled={busy} onClick={() => setAns(x.it.key, { s: k })}>{ANS[k]}</button>)}</div>
                : x.s ? <Badge text={ANS[x.s]} tone={x.s === 'E' ? 'green' : x.s === 'H' ? 'red' : 'grey'} /> : '—'}</td>
              <td data-l="Gözlem: ">{x.it.auto || !open ? <span className="small">{x.not}</span>
                : <input defaultValue={x.not ?? ''} placeholder={x.s === 'UD' ? 'Gerekçe' : x.s === 'H' ? 'Bulgu' : 'Ölçüm / gözlem'} onBlur={e => e.target.value !== (x.not ?? '') && setAns(x.it.key, { not: e.target.value })} />}</td>
            </tr>))}</tbody>
        </table></div>
      </section>

      {open && <section className="card accent">
        <h2>C · Muayene sonucu</h2>
        <p className="small">Tüm ürünlerde ölçüm ve listedeki maddeler tamamlanmalı. Uygunsuz ürün için ürün başına, listede "Hayır" olan madde için lot için NCR otomatik açılır (sonuç: Red — karantina / yeniden işleme).</p>
        <button className="primary" disabled={busy} onClick={() => run(async () => { const bad = await completeFqc(d, me); await load(); return bad ? `Muayene tamamlandı: RED. ${bad} NCR açıldı.` : 'Muayene tamamlandı: KABUL.'; })}>Muayeneyi tamamla</button>
      </section>}

      {!open && d.m.k3_durum === C(1) && <section className={`card ${!d.m.k3_onaylayan ? 'accent' : ''}`}>
        <h2>D · Onaylar ve serbest bırakma</h2>
        <p className="small">Sonuç: <b>{label(FQC_SONUC, d.m.k3_sonuc)}</b>{d.m.k3_sonuc !== C(0) && <> · uygunsuzluklar <button className="link" onClick={() => go({ page: 'ncr' })}>NCR listesinde</button></>}</p>
        <dl className="kvgrid">
          <div><dt>KK teknisyeni (muayene yapan)</dt><dd>{d.m.k3_muayeneci} · {fmtDateTime(d.m.k3_bitis)}</dd></div>
          {d.m.k3_onaylayan && <div><dt>Kalite mühendisi (onaylayan)</dt><dd>{d.m.k3_onaylayan} · {fmtDateTime(d.m.k3_onayzamani)}</dd></div>}
          {d.m.k3_degisiklik && <div><dt>Değişiklik kontrolü</dt><dd>{d.m.k3_degisiklik}</dd></div>}
          {d.m.k3_gecicizin && <div><dt>Geçici izin</dt><dd>{d.m.k3_gecicizin}</dd></div>}
          {d.m.k3_sevkonay && <div><dt>Lojistik / sevkiyat onayı</dt><dd>{d.m.k3_sevkonay} · {fmtDateTime(d.m.k3_sevkonayzamani)}</dd></div>}
        </dl>
        {!d.m.k3_onaylayan && <>
          <Field label="Değişiklik kontrolü — QP-QMS-009 ECR/ECO no, FR-QMS-021 doğrulama no; değişiklik yoksa belirtin"><input value={ap.degisiklik} onChange={e => setAp({ ...ap, degisiklik: e.target.value })} /></Field>
          <Field label="Geçici izin (varsa tarih / adet / lot sınırı)"><input value={ap.gecicizin} onChange={e => setAp({ ...ap, gecicizin: e.target.value })} /></Field>
          {d.m.k3_muayeneci === me && <p className="warn small">Muayeneyi siz yaptınız. Onay Kalite Mühendisi / Kalite Müdürü'ndedir; verirseniz kayda not düşülür.</p>}
          <button className="primary" disabled={busy} onClick={() => act(() => approveFqc(d.m, ap, me), d.m.k3_sonuc === C(0) ? 'Kalite onayı verildi (serbest bırakma imzası)' : 'Red kararı onaylandı')}>{d.m.k3_sonuc === C(0) ? 'Kalite onayı ver (serbest bırak)' : 'Red kararını onayla'}</button>
        </>}
        {d.m.k3_onaylayan && !d.m.k3_sevkonay && d.m.k3_sonuc === C(0) && <button className="secondary" disabled={busy} onClick={() => act(() => shipApproveFqc(d.m, me), 'Sevkiyat onayı verildi')}>Lojistik / sevkiyat onayı ver</button>}
        {(!d.m.k3_onaylayan || (!d.m.k3_sevkonay && d.m.k3_sonuc === C(0))) && <AdminOnay admin={admin} busy={busy} ne={d.m.k3_sonuc === C(0) ? 'Bekleyen kalite ve sevkiyat onayları geçilir. Değişiklik kontrolü yine dolu olmalı.' : 'Red kararı onaylanır.'} onGec={g => act(async () => {
          await fqcAdmin(d.m, ap, me, await adminNotu(u, g, 'FQC kalite / sevkiyat onayı beklenmeden geçildi')); }, 'Onaylar admin olarak verildi')} />}
        <p className="muted small">{d.m.k3_sonuc === C(0) ? 'CoC (FR-QMS-013) bu onaydan sonra düzenlenir; açık NCR olan lot için CoC düzenlenmez (QP-QUA-003 §9).' : 'Red: ürünler serbest bırakılmaz ve sevk edilemez; uygunsuz ürünler açılan NCR üzerinden MRB kararına gider.'}</p>
      </section>}
      {d.m.k3_notlar && <p className="muted small pre">{d.m.k3_notlar}</p>}

      {print && <PrintArea><FqcForm d={d} chk={chk} res={res} mus={mus} /></PrintArea>}
    </div>
  );
}

function FqcForm({ d, chk, res, mus }: { d: D; chk: ReturnType<typeof fqcChecklist>; res: ReturnType<typeof fqcResults>; mus?: Rec }) {
  const sig = (t: string, who?: string, when?: string) => <td style={{ height: 56, verticalAlign: 'top' }}><b>{t}</b><div>İsim: {who ?? ''}</div><div>İmza:</div><div>Tarih: {when ? fmtDate(when.slice(0, 10)) : ''}</div></td>;
  const box = (on: boolean, t: string) => <span style={{ marginRight: 14 }}>{on ? '☒' : '☐'} {t}</span>;
  const done = d.m.k3_durum === C(1);
  return (
    <div className="traveler">
      <div className="tr-head"><div><b>K3 Teknoloji</b><div>Final muayene / sevkiyat onay formu</div></div><div style={{ textAlign: 'right' }}><b>{d.m.k3_muayeneno}</b><div>FR-QMS-007</div></div></div>
      <h3>A. Ürün ve sipariş bilgileri</h3>
      <table className="tr-grid"><tbody>
        <tr><th>Müşteri</th><td>{mus?.k3_ad}</td><th>Sipariş no (PO)</th><td>{d.po}</td><th>İş emri no</th><td>{d.ie.k3_iseno}</td></tr>
        <tr><th>Parça no</th><td>{d.ie.k3_parcano}</td><th>Parça adı</th><td>{d.ie.k3_parcaadi}</td><th>Revizyon</th><td>{d.ie.k3_parcarev}</td></tr>
        <tr><th>Lot / seri no</th><td colSpan={3}>{res.map(r => r.u.k3_urunkodu).join(', ')}</td><th>Miktar / tarih</th><td>{res.filter(r => ![C(5), C(6)].includes(r.u.k3_durum)).length} · {fmtDate(d.m.k3_bitis?.slice(0, 10) ?? d.m.k3_baslangic?.slice(0, 10))}</td></tr>
      </tbody></table>
      <h3>B. Final muayene kontrol listesi</h3>
      <table className="tr-grid"><thead><tr><th>#</th><th>Kontrol maddesi</th><th>Spesifikasyon / kriter</th><th>Ölçüm / gözlem</th><th>Uygun mu?</th></tr></thead><tbody>
        {chk.map((x, i) => <tr key={x.it.key}><td>{i + 1}</td><td>{x.it.ad}</td><td>{x.it.kriter}</td><td>{x.not}</td><td>{x.s ? ANS[x.s] : ''}</td></tr>)}
      </tbody></table>
      <h3>Boyutsal ölçüm sonuçları</h3>
      <table className="tr-grid"><thead><tr><th>Karakteristik</th><th>Tolerans</th>{res.map(r => <th key={r.u.k3_urunid}>{r.u.k3_urunkodu}</th>)}</tr></thead><tbody>
        {d.defs.map(def => <tr key={def.k3_olcumid}><td>{def.k3_ad}</td><td>{def.k3_birim === 'OK/NOK' ? 'OK/NOK' : `${fmtNum(def.k3_alt, 4)} – ${fmtNum(def.k3_ust, 4)} ${def.k3_birim ?? ''}`}</td>
          {res.map(r => { const v = d.vals.find(x => ref(x, 'k3_urun') === r.u.k3_urunid && x.k3_ad === def.k3_ad); return <td key={r.u.k3_urunid}>{v ? (v.k3_niteliksel ?? fmtNum(v.k3_olcum, 4)) : ''}</td>; })}</tr>)}
      </tbody></table>
      <h3>C. Muayene sonucu</h3>
      <p>{box(done && d.m.k3_sonuc === C(0), 'KABUL — Sevkiyata uygun')}{box(done && d.m.k3_sonuc === C(2), 'ŞARTLI KABUL — Müşteri onayı bekleniyor')}{box(done && d.m.k3_sonuc === C(1), 'RED — Karantina / yeniden işleme')}</p>
      <p>Değişiklik kontrolü: {d.m.k3_degisiklik ?? ''} {d.m.k3_gecicizin ? `· Geçici izin: ${d.m.k3_gecicizin}` : ''}</p>
      <h3>D. İmzalar</h3>
      <table className="tr-grid"><tbody><tr>{sig('KK Teknisyeni (muayene yapan)', d.m.k3_muayeneci, d.m.k3_bitis)}{sig('Kalite Mühendisi (onaylayan)', d.m.k3_onaylayan, d.m.k3_onayzamani)}{sig('Lojistik / sevkiyat onayı', d.m.k3_sevkonay, d.m.k3_sevkonayzamani)}</tr></tbody></table>
      <p className="tr-foot">Yazdırma: {new Date().toLocaleString('tr-TR')}</p>
    </div>
  );
}
