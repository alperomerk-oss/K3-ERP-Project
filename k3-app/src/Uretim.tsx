// Shop-floor screen: scan a work order, run its steps, scan raw-material lots (out-time checked), record cure cycles, QC sign-off.
import { useCallback, useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { sayiOku } from './ihtiyac';
import { BIRIM, C, CEVRIM_SONUC, fmtDate, fmtDateTime, fmtNum, ISEMRI_DURUM, ISTASYON_TUR, label, list, OP_DURUM, ref, SET, today, type Rec } from './data';
import { Badge, Choice, Field, useAction, useMasters, useMe, Yukleniyor } from './ui';
import { cevrimAdaylari, type Kapsam } from './cevrim';
import { kurDisi } from './planlama';
import { CevrimKapsami, partiAdi } from './PartiListe';
import { Icon } from './icons';
import { useNav } from './App';
import { durumTone } from './IsEmirleri';
import { DataGrid, FollowUp, StatusSplit, SummaryCards, type Col, type FollowRow } from './grid';
import { bomAdi } from './bomkural';
import { isemriListesi, type IeListe } from './isler';
import { UrunKalip } from './Kaliplar';
import { blockingHold, checkConsume, consume, finishOp, kkApprove, loadWorkOrder, saveCycle, skipOp, startOp, urunlerOf, type ConsumeCheck } from './mfg';

export default function Uretim({ initialId }: { initialId?: string }) {
  const [id, setId] = useState(initialId);
  return id ? <Run id={id} onBack={() => setId(undefined)} /> : <Select onPick={setId} />;
}

function Select({ onPick }: { onPick: (id: string) => void }) {
  const { byId } = useMasters();
  const { busy, run } = useAction();
  const [q, setQ] = useState('');
  const [rows, setRows] = useState<Rec[] | null>(null);
  const [ops, setOps] = useState<Rec[]>([]);
  const [ist, setIst] = useState<Map<string, Rec>>(new Map());
  const [st, setSt] = useState<number | string | null>(null);
  const [err, setErr] = useState('');
  useEffect(() => {
    Promise.all([
      list(SET.isemri, { filter: `k3_durum eq ${C(1)} or k3_durum eq ${C(2)} or k3_durum eq ${C(3)}`, orderBy: ['k3_plabit asc'] }),
      list(SET.isemriop, { select: ['k3_isemriopid', '_k3_isemri_value', '_k3_operasyon_value', '_k3_istasyon_value', 'k3_ad', 'k3_sira', 'k3_durum', 'k3_kkonay', 'k3_baslangic', 'k3_operator'] }),
      list(SET.operasyon, { select: ['k3_operasyonid', 'k3_kkonay'] }),
      list(SET.istasyon, { select: ['k3_istasyonid', 'k3_kod', 'k3_ad'] }),
    ]).then(([a, b, c, d]) => {
      const ids = new Set(a.map(r => r.k3_isemriid));
      const kk = new Set(c.filter(o => o.k3_kkonay).map(o => o.k3_operasyonid));
      setRows(a);
      setOps(b.filter(o => ids.has(ref(o, 'k3_isemri') ?? '')).map((o): Rec => ({ ...o, _needKk: kk.has(ref(o, 'k3_operasyon') ?? '') })).sort((x, y) => x.k3_sira - y.k3_sira));
      setIst(new Map(d.map(s => [s.k3_istasyonid, s])));
    }).catch(e => setErr(e.message));
  }, []);
  const find = () => run(async () => {
    const s = q.trim().toUpperCase(); if (!s) return;
    const r = await list(SET.isemri, { filter: `k3_iseno eq '${s.replace(/'/g, "''")}'`, top: 1, select: ['k3_isemriid'] });
    if (!r.length) throw new Error(`${s} bulunamadı.`);
    onPick(r[0].k3_isemriid);
  });
  const all = rows ?? [];
  const mine = (r: Rec) => ops.filter(o => ref(o, 'k3_isemri') === r.k3_isemriid && o.k3_durum !== C(4));
  const kkWait = (r: Rec) => mine(r).filter(o => o._needKk && o.k3_durum === C(3) && !o.k3_kkonay);
  const current = (r: Rec) => { const m = mine(r); return m.find(o => o.k3_durum === C(1)) ?? m.find(o => o.k3_durum === C(0)); };
  const stName = (o?: Rec) => { const s = o && ist.get(ref(o, 'k3_istasyon') ?? ''); return s ? `${s.k3_kod} ${s.k3_ad}` : ''; };
  const sinceMin = (iso?: string) => (iso ? Math.round((Date.now() - Date.parse(iso)) / 60000) : 0);
  const dur = (m: number) => (m >= 60 ? `${Math.floor(m / 60)} sa ${m % 60} dk` : `${m} dk`);
  const running = ops.filter(o => o.k3_durum === C(1));
  const follow: FollowRow[] = [];
  for (const r of all) {
    const base = { tarih: r.k3_plabit, title: r.k3_iseno, sub: `${r.k3_parcano ?? ''} · ${r.k3_planlanan ?? ''} adet`, onClick: () => onPick(r.k3_isemriid) };
    if (r.k3_durum === C(3)) follow.push({ ...base, key: r.k3_isemriid + 'h', mid: 'Kalite kararı bekleniyor', badge: { text: 'HOLD', tone: 'red' } });
    for (const o of kkWait(r)) follow.push({ ...base, key: o.k3_isemriopid, mid: `${o.k3_sira / 10}. ${o.k3_ad}`, midSub: o.k3_operator, badge: { text: 'KK onayı bekliyor', tone: 'amber' } });
    for (const o of mine(r).filter(o => o.k3_durum === C(1))) follow.push({ ...base, key: o.k3_isemriopid, mid: `${o.k3_sira / 10}. ${o.k3_ad}`, midSub: [stName(o), o.k3_operator].filter(Boolean).join(' · '), right: dur(sinceMin(o.k3_baslangic)), badge: { text: 'Devam ediyor', tone: 'blue' } });
  }
  const cols: Col<Rec>[] = [
    { key: 'no', title: 'İş emri', value: r => r.k3_iseno, filter: 'text', hideMobileLabel: true, render: r => <><b>{r.k3_iseno}</b>{r.k3_tur === C(1) && <> <Badge text="Acil" tone="red" /></>}<div className="muted small">{byId.get(ref(r, 'k3_musteri') ?? '')?.k3_ad}</div></> },
    { key: 'parca', title: 'Parça', value: r => `${r.k3_parcano ?? ''} ${r.k3_parcaadi ?? ''}`, filter: 'text', render: r => <>{r.k3_parcano} · {r.k3_planlanan} adet<div className="muted small">{r.k3_parcaadi}</div></> },
    { key: 'adim', title: 'Şu anki adım', value: r => current(r)?.k3_ad, render: r => { const o = current(r); return o ? <>{o.k3_sira / 10}. {o.k3_ad}<div className="muted small">{o.k3_durum === C(1) ? [stName(o), o.k3_operator, dur(sinceMin(o.k3_baslangic))].filter(Boolean).join(' · ') : 'Başlamadı'}</div></> : 'Tüm adımlar bitti'; } },
    { key: 'ilr', title: 'İlerleme', value: r => { const m = mine(r); return m.length ? m.filter(o => o.k3_durum === C(3)).length / m.length : 0; },
      render: r => { const m = mine(r), d = m.filter(o => o.k3_durum === C(3)).length; return <div style={{ minWidth: 100 }}><div className="pbar"><i style={{ width: `${m.length ? (100 * d) / m.length : 0}%` }} /></div><span className="muted small">{d} / {m.length}{kkWait(r).length ? ` · ${kkWait(r).length} KK bekliyor` : ''}</span></div>; } },
    { key: 'bit', title: 'Plan bitiş', value: r => r.k3_plabit, nowrap: true, render: r => <>{fmtDate(r.k3_plabit)}{r.k3_plabit && r.k3_plabit < today() && <> <Badge text="Gecikti" tone="red" /></>}</> },
    { key: 'dur', title: 'Durum', value: r => label(ISEMRI_DURUM, r.k3_durum), filter: 'select', render: r => <Badge text={label(ISEMRI_DURUM, r.k3_durum)} tone={durumTone(r.k3_durum)} /> },
  ];
  return (
    <div className="page wide">
      <div className="page-head"><div><h1>Operatör ekranı</h1><p className="muted small">Adım başlat / bitir, lot okut, kür çevrimi, KK onayı</p></div></div>
      <div className="search-hero">
        <Icon name="search" />
        <input autoFocus placeholder="İş emri barkodunu okutun" value={q} onChange={e => setQ(e.target.value)} onKeyDown={e => e.key === 'Enter' && find()} />
        <button className="primary" disabled={busy} onClick={find}>Aç</button>
      </div>
      {err && <div className="card err">{err}</div>}
      {!rows && !err && <div className="loading">Yükleniyor…</div>}
      {rows && <>
        <SummaryCards items={[
          { label: 'Atölyedeki iş emri', value: String(all.length), sub: `${all.reduce((a, r) => a + (r.k3_planlanan ?? 0), 0)} adet`, tone: 'blue', onClick: () => setSt(null) },
          { label: 'Devam eden adım', value: String(running.length), sub: [...new Set(running.map(o => stName(o)).filter(Boolean))].join(', ') || 'Şu an çalışan istasyon yok', tone: 'purple' },
          { label: 'KK onayı bekleyen', value: String(all.reduce((a, r) => a + kkWait(r).length, 0)), sub: 'Sonraki adımı kilitler', tone: 'amber' },
          { label: 'HOLD', value: String(all.filter(r => r.k3_durum === C(3)).length), sub: 'NCR / kalite kararı', tone: all.some(r => r.k3_durum === C(3)) ? 'red' : 'green', onClick: () => setSt(label(ISEMRI_DURUM, C(3))) },
        ]} />
        <div className="dash2">
          <FollowUp title="Atölyede şu an" rows={follow} head={['İş emri', 'Adım', 'Süre']} empty="Devam eden adım, KK bekleyen veya HOLD yok." />
          <StatusSplit rows={[1, 2, 3].map(i => ({ key: label(ISEMRI_DURUM, C(i)), label: label(ISEMRI_DURUM, C(i)), tone: durumTone(C(i)), count: all.filter(r => r.k3_durum === C(i)).length }))} active={st} onPick={setSt} />
        </div>
        <DataGrid rows={all} cols={cols} rowKey={r => r.k3_isemriid} onRow={r => onPick(r.k3_isemriid)} file="atolye" search="İş emri, parça, müşteri ara…"
          pre={r => !st || label(ISEMRI_DURUM, r.k3_durum) === st} />
        {!all.length && <p className="muted">Üretime serbest iş emri yok. Planlama G2 izni verince burada görünür.</p>}
      </>}
    </div>
  );
}

function Run({ id, onBack }: { id: string; onBack: () => void }) {
  const go = useNav();
  const me = useMe();
  const [d, setD] = useState<Awaited<ReturnType<typeof loadWorkOrder>> | null>(null);
  const [ist, setIst] = useState<Rec[]>([]);
  const [urun, setUrun] = useState<Rec[]>([]);
  const [open, setOpen] = useState<string | null>(null);
  const load = useCallback(async () => {
    const [w, us] = await Promise.all([loadWorkOrder(id), urunlerOf(id)]); setD(w); setUrun(us);
    const cur = (o: string | null) => w.ops.find(x => x.k3_isemriopid === o);
    setOpen(o => (o && cur(o) && (cur(o)!.k3_durum === C(1) || cur(o)!.k3_durum === C(0) || (cur(o)!._needKk && !cur(o)!.k3_kkonay && cur(o)!.k3_durum === C(3))) ? o : null) ?? (w.ops.find(x => x.k3_durum === C(1)) ?? w.ops.find(x => x.k3_durum === C(0)) ?? w.ops.find(x => x.k3_durum === C(3) && x._needKk && !x.k3_kkonay))?.k3_isemriopid ?? null);
  }, [id]);
  useEffect(() => { load(); list(SET.istasyon, { filter: 'k3_aktif eq true', orderBy: ['k3_kod asc'] }).then(setIst); }, [load]);
  if (!d) return <Yukleniyor />;
  const { ie, ops } = d;
  return (
    <div className="page">
      <div className="page-head"><button className="link" onClick={onBack}>← İş emri seç</button><button className="link" onClick={() => go({ page: 'isemri', id })}>Planlama görünümü</button></div>
      <div className="card">
        <div className="row-main"><h2 style={{ margin: 0 }}>{ie.k3_iseno}</h2><Badge text={label(ISEMRI_DURUM, ie.k3_durum)} tone={durumTone(ie.k3_durum)} /></div>
        <div className="row-sub">{ie.k3_parcano} {ie.k3_parcarev} · {ie.k3_parcaadi} · {ie.k3_planlanan} adet{ie.k3_partino ? ` · ${partiAdi(ie)}` : ''}</div>
        {ie.k3_talimat && <p className="small" style={{ whiteSpace: 'pre-wrap' }}><b>Talimat:</b> {ie.k3_talimat}</p>}
        {ie.k3_durum === C(3) && <p className="warn">HOLD: kalite kararı bekleniyor. Adım başlatılamaz.</p>}
        {!ie.k3_g2onay && <p className="warn">G2 üretime izin verilmemiş.</p>}
      </div>
      <UrunKalip ie={ie} urun={urun} onDone={load} />
      <ol className="trace">
        {ops.map(o => (
          <li key={o.k3_isemriopid} className={o.k3_durum === C(3) || o.k3_durum === C(4) ? 'done' : o.k3_durum === C(1) ? '' : 'pending'}>
            <span className="trace-n">{o.k3_sira / 10}</span>
            <div className="trace-body">
              <button className="op-head" onClick={() => setOpen(open === o.k3_isemriopid ? null : o.k3_isemriopid)}>
                <b>{o.k3_ad}</b>
                <Badge text={o.k3_durum === C(3) && o._needKk && !o.k3_kkonay ? 'KK onayı bekliyor' : label(OP_DURUM, o.k3_durum)} tone={o.k3_durum === C(3) ? (o._needKk && !o.k3_kkonay ? 'amber' : 'green') : o.k3_durum === C(1) ? 'blue' : 'grey'} />
              </button>
              {open === o.k3_isemriopid && <OpPanel ie={ie} op={o} ops={ops} ist={ist} me={me} tk={d.tk.filter(t => ref(t, 'k3_isemriop') === o.k3_isemriopid)} cy={d.cy.filter(c => c._ops.includes(o.k3_isemriopid))} reload={load} />}
            </div>
          </li>
        ))}
      </ol>
    </div>
  );
}

function OpPanel({ ie, op, ops, ist, me, tk, cy, reload }: { ie: Rec; op: Rec; ops: Rec[]; ist: Rec[]; me: string; tk: Rec[]; cy: Rec[]; reload: () => Promise<void> }) {
  const { byId } = useMasters();
  const { busy, run } = useAction();
  const tur = op._def?.k3_istasyonturu;
  const fit = ist.filter(s => s.k3_tur === tur);
  const [st, setSt] = useState<string>(ref(op, 'k3_istasyon') ?? fit[0]?.k3_istasyonid ?? '');
  useEffect(() => { if (!st && fit[0]) setSt(fit[0].k3_istasyonid); }, [st, fit]);
  const [gozlem, setGozlem] = useState(op.k3_gozlem ?? '');
  const [ud, setUd] = useState('');
  const [kkNote, setKkNote] = useState('');
  const [kkSelf, setKkSelf] = useState(false);
  const hold = blockingHold(ops, op);
  const station = ist.find(s => s.k3_istasyonid === st);
  const [taslak, setTaslak] = useState(false); // yazılmış ama kaydedilmemiş lot
  const bitir = () => run(async () => {
    if (taslak) throw new Error('HM lotu yazılmış ama kaydedilmemiş. Önce "Lotu kaydet"e basın ya da alanları temizleyin.');
    await finishOp(op, ops, gozlem, byId); await reload(); return `${op.k3_ad} tamamlandı`;
  });

  return (
    <div className="op-panel">
      <p className="muted small">{op.k3_wi}{op._def?.k3_kkd ? ` · KKD: ${op._def.k3_kkd}` : ''}{op._needKk ? ' · KK onayı gerekli' : ''}</p>
      {op.k3_baslangic && <p className="small">Başladı {fmtDateTime(op.k3_baslangic)} · {op.k3_operator}{op.k3_bitis ? ` · Bitti ${fmtDateTime(op.k3_bitis)} (${op.k3_suredk} dk)` : ''}</p>}

      {op.k3_durum === C(0) && (
        <>
          {hold && <p className="warn small">Adım {hold.k3_sira / 10} ({hold.k3_ad}) KK onayı bekliyor. Bu adım ondan sonra başlatılabilir.</p>}
          <Field label={`İstasyon / ekipman${tur != null ? ` (${label(ISTASYON_TUR, tur)})` : ''}`}>
            <select value={st} onChange={e => setSt(e.target.value)}>
              <option value="">Seçilmedi</option>
              {(fit.length ? fit : ist).map(s => <option key={s.k3_istasyonid} value={s.k3_istasyonid}>{s.k3_kod} · {s.k3_ad}</option>)}
              {fit.length > 0 && <option disabled>──────────</option>}
              {fit.length > 0 && ist.filter(s => s.k3_tur !== tur).map(s => <option key={s.k3_istasyonid} value={s.k3_istasyonid}>{s.k3_kod} · {s.k3_ad}</option>)}
            </select>
          </Field>
          {station && !station.k3_kalibrasyonbitis && [C(0), C(1), C(2), C(8), C(9)].includes(station.k3_tur) && <p className="muted small">{station.k3_kod} için kalibrasyon / doğrulama tarihi sistemde tanımlı değil (FR-QUA-001-01).</p>}
          <div className="actions">
            <button className="primary big" disabled={busy || !!hold} onClick={() => run(async () => { await startOp(ie, op, ops, station, me, byId); await reload(); return `${op.k3_ad} başladı`; })}>Başlat</button>
          </div>
          <details><summary className="muted small">Bu adım uygulanmayacak</summary>
            <Field label="Gerekçe"><input value={ud} onChange={e => setUd(e.target.value)} /></Field>
            <button className="secondary" disabled={busy} onClick={() => run(async () => { await skipOp(op, ud, me); await reload(); return 'Adım uygulanmadı olarak işaretlendi'; })}>Uygulanmadı olarak kaydet</button>
          </details>
        </>
      )}

      {op.k3_durum === C(1) && (
        <>
          {op._mz && <Consume ie={ie} op={op} tk={tk} me={me} reload={reload} onTaslak={setTaslak} />}
          {op._kur && <Cycle ie={ie} op={op} cy={cy} ist={ist} me={me} reload={reload} />}
          {!op._mz && tk.length > 0 && <UsedLots tk={tk} byId={byId} />}
          <Field label="Gözlem / kayıt ref."><textarea rows={2} value={gozlem} onChange={e => setGozlem(e.target.value)} /></Field>
          <button className="primary big" disabled={busy} onClick={bitir}>Bitir</button>
        </>
      )}

      {op.k3_durum === C(3) && (
        <>
          {tk.length > 0 && <UsedLots tk={tk} byId={byId} />}
          {cy.length > 0 && <p className="small">Kür çevrimi: {cy.map(c => `${c.k3_cyno} · ${label(CEVRIM_SONUC, c.k3_sonuc)}`).join(', ')}</p>}
          {op.k3_gozlem && <p className="small">{op.k3_gozlem}</p>}
          {op._needKk && (op.k3_kkonay ? <p className="small"><Badge text="KK onaylı" tone="green" /> {op.k3_kkonaylayan} · {fmtDateTime(op.k3_kkzaman)}</p> : (
            <div className="kk-box">
              <Field label="KK onay notu (ölçüm / rapor ref.)"><input value={kkNote} onChange={e => setKkNote(e.target.value)} /></Field>
              {op.k3_operator === me && !kkSelf ? (
                <>
                  <p className="warn small">Bu adımı siz yaptınız. Kalite onayını bağımsız bir kalite yetkilisi vermelidir.</p>
                  <button className="secondary" onClick={() => setKkSelf(true)}>Yine de onaylayacağım</button>
                </>
              ) : (
                <>
                  {kkSelf && <p className="warn small">Onay, operatörle aynı kişi tarafından verildiği notuyla kaydedilecek.</p>}
                  <button className="primary" disabled={busy} onClick={() => run(async () => { await kkApprove(op, me, kkNote); await reload(); return 'KK onayı verildi'; })}>KK onayı ver</button>
                </>
              )}
            </div>
          ))}
        </>
      )}
      {op._mz && [C(3), C(4)].includes(op.k3_durum) && ie.k3_durum === C(2) && (
        <details><summary className="muted small">Eksik lot kaydı ekle</summary>
          <p className="muted small">Bu adım bitmiş; burada yalnız kullanılmış ama kaydı unutulmuş lotu ekleyin.</p>
          <Consume ie={ie} op={op} tk={tk} me={me} reload={reload} />
        </details>
      )}
    </div>
  );
}

function UsedLots({ tk, byId }: { tk: Rec[]; byId: Map<string, Rec> }) {
  void byId;
  return <p className="small">Kullanılan lotlar: {tk.map(t => `${t.k3_ad.split(' / ')[1]} (${fmtNum(t.k3_miktar, 3)})`).join(', ')}</p>;
}

function Consume({ ie, op, tk, me, reload, onTaslak }: { ie: Rec; op: Rec; tk: Rec[]; me: string; reload: () => Promise<void>; onTaslak?: (v: boolean) => void }) {
  const { byId } = useMasters();
  const { busy, run } = useAction();
  const [lot, setLot] = useState('');
  const [miktar, setMiktar] = useState('');
  const [dk, setDk] = useState('');
  const [chk, setChk] = useState<ConsumeCheck | null>(null);
  const [ger, setGer] = useState('');
  const gerRef = useRef<HTMLInputElement>(null);
  const yazili = !!(lot.trim() || miktar.trim());
  useEffect(() => { onTaslak?.(yazili); }, [yazili, onTaslak]);
  const [liste, setListe] = useState<IeListe | null>(null);
  const adet = () => sayiOku(miktar, 'Kullanılan miktar') ?? NaN, sure = () => sayiOku(dk, 'Dışarıda kalınan süre') ?? 0;
  const check = () => run(async () => { setChk(await checkConsume(ie, op, lot, adet(), sure(), byId)); });
  useEffect(() => { if (ie.k3_bomkontrol) isemriListesi(ie, byId).then(setListe).catch(() => setListe(null)); }, [ie, tk.length, byId]);
  const save = () => run(async () => {
    const c = await checkConsume(ie, op, lot, adet(), sure(), byId); flushSync(() => setChk(c));
    if (ger.trim() && c.gerekceIster.join() !== (chk?.gerekceIster ?? []).join()) { setGer(''); throw new Error('Uyarılar değişti; yeni uyarıları okuyup gerekçeyi yeniden yazın.'); }
    // Gerekçe eksikse bildirim açma: bildirim gerekçe alanını örter. Uyarı kartta görünür, imleç alana gider.
    if (!c.errors.length && c.gerekceIster.length && !ger.trim()) { gerRef.current?.focus(); return; }
    await consume(ie, op, c, adet(), sure(), me, ger);
    setGer(''); setLot(''); setMiktar(''); setDk(''); setChk(null); await reload();
    return `${c.lot.k3_hmlotno} kaydedildi`;
  });
  const birim = chk ? label(BIRIM, chk.malzeme?.k3_birim) : '';
  return (
    <div className="consume">
      <b>Malzeme kullanımı</b>
      {liste?.bom && liste.kopya.length > 0 && <table className="follow small"><thead><tr><th>Malzeme listesi ({bomAdi(liste.bom)})</th><th>Planlanan</th><th>Kullanılan</th><th>Kalan</th></tr></thead>
        <tbody>{liste.kopya.map(s => { const mz = byId.get(s.malzeme), k = liste.kullanilan.get(s.id) ?? 0, br = label(BIRIM, mz?.k3_birim); return (
          <tr key={s.id}><td><b>{mz?.k3_ad}</b><div className="muted small">{mz?.k3_kod}{s.operasyon && s.operasyon !== ref(op, 'k3_operasyon') ? ' · başka operasyon' : ''}{s.alternatif.length ? ` · muadil: ${s.alternatif.map(a => byId.get(a)?.k3_ad).filter(Boolean).join(', ')}` : ''}</div></td>
            <td>{fmtNum(s.planlanan, 3)} {br}</td><td>{fmtNum(k, 3)}</td><td>{fmtNum(Math.max(0, (s.planlanan ?? 0) - k), 3)}</td></tr>); })}</tbody></table>}
      {tk.length > 0 && <ul className="small">{tk.map(t => <li key={t.k3_tuketimid}>{t.k3_ad.split(' / ')[1]} · {fmtNum(t.k3_miktar, 3)} · out-time toplam {t.k3_outtimetoplam} dk · {t.k3_operator}</li>)}</ul>}
      <div className="grid3">
        <Field label="HM lotu (okut)"><input value={lot} onChange={e => { setLot(e.target.value); setChk(null); setGer(''); }} onBlur={() => lot && miktar && check()} placeholder="HM-2026-…" /></Field>
        <Field label={`Kullanılan miktar${birim ? ` (${birim})` : ''}`}><input inputMode="decimal" value={miktar} onChange={e => { setMiktar(e.target.value); setChk(null); setGer(''); }} /></Field>
        <Field label="Dışarıda kalınan süre (dk)" hint="Soğuk depodan çıkıştan prosese kadar"><input inputMode="numeric" value={dk} onChange={e => { setDk(e.target.value); setChk(null); setGer(''); }} /></Field>
      </div>
      {chk && (
        <div className={`card ${chk.errors.length ? 'err' : 'ok'}`}>
          <b>{chk.lot.k3_hmlotno}</b> · {chk.malzeme?.k3_ad} · stok {fmtNum(chk.stok, 3)} {birim}{chk.lot.k3_skt ? ` · SKT ${chk.lot.k3_skt}${chk.lot.k3_skt < today() ? ' (geçmiş)' : ''}` : ''}
          {chk.limitDk > 0 && <div className="small">Out-time: {chk.toplamDk} / {chk.limitDk} dk</div>}
          {chk.errors.map(e => <div key={e} className="small">✕ {e}</div>)}
          {[...chk.warnings, ...chk.gerekceIster].map(e => <div key={e} className="small">! {e}</div>)}
        </div>
      )}
      {chk && !chk.errors.length && chk.gerekceIster.length > 0 && <Field label="Gerekçe (zorunlu)"><input ref={gerRef} value={ger} onChange={e => setGer(e.target.value)} /></Field>}
      <div className="actions">
        <button className="secondary" disabled={busy || !lot} onClick={check}>Kontrol et</button>
        <button className="primary" disabled={busy || !lot || !miktar || (chk?.errors.length ?? 0) > 0} onClick={save}>Lotu kaydet</button>
      </div>
    </div>
  );
}

function Cycle({ ie, op, cy, ist, me, reload }: { ie: Rec; op: Rec; cy: Rec[]; ist: Rec[]; me: string; reload: () => Promise<void> }) {
  const { busy, run } = useAction();
  const kur = ist.filter(s => [C(0), C(1), C(2)].includes(s.k3_tur));
  const daq = ist.filter(s => s.k3_tur === C(8));
  const [v, setV] = useState<Rec>({ ekipman: ref(op, 'k3_istasyon') ?? kur[0]?.k3_istasyonid ?? '', daq: daq[0]?.k3_istasyonid ?? '', recete: '', kalip: '', sh: '', sa: '', su: '', sure: '', basinc: '', vakum: '', bas: '', bit: '', daqdosya: '', sonuc: C(0), sapma: '' });
  // İlk eleman bu iş emri; diğerleri kür adımı süren iş emirleri. Bu iş emrinin çevrime girmemiş ürünleri işaretli gelir.
  const [adaylar, setAdaylar] = useState<Kapsam[] | null>(null);
  const [sec, setSec] = useState<Set<string>>(new Set());
  const [aErr, setAErr] = useState('');
  const [tazele, setTazele] = useState(0);
  useEffect(() => {
    Promise.all([urunlerOf(ie.k3_isemriid), cevrimAdaylari(ie.k3_isemriid)]).then(([us, diger]) => {
      const my = us.filter(u => u.k3_durum !== C(5)), dis = new Set(kurDisi(my.map(u => ({ id: u.k3_urunid, kod: u.k3_urunkodu, hurda: false })), cy.map(c => ({ urunler: c._urunler }))));
      setAdaylar([{ ie, op, urunler: my }, ...diger]); setSec(new Set(my.filter(u => dis.has(u.k3_urunkodu)).map(u => u.k3_urunid))); setAErr('');
    }).catch(e => setAErr((e as Error).message));
    // yalnız yeni çevrim kaydedilince veya istenince yenilenir: hatalı kayıttan sonra yapılan seçim kaybolmamalı
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ie.k3_isemriid, op.k3_isemriopid, cy.map(c => c.k3_kurcevrimiid).join(), tazele]);
  const isaretle = (us: Rec[], on: boolean) => setSec(x => { const y = new Set(x); us.forEach(u => (on ? y.add(u.k3_urunid) : y.delete(u.k3_urunid))); return y; });
  const s = (k: string) => (e: { target: { value: string } }) => setV({ ...v, [k]: e.target.value });
  const num = (x: string) => (x === '' ? null : Number(String(x).replace(',', '.')));
  const save = () => run(async () => {
    if (!v.recete) throw new Error('Reçete / talimat / şartname no yazılmalı.');
    if (v.sonuc === C(0)) throw new Error('Çevrim kararı seçilmeli.');
    const t = (x: string) => (x ? new Date(x).toISOString() : '');
    if (!adaylar) throw new Error('Çevrime girecek ürünler henüz okunmadı.');
    const kapsam = adaylar.map((k, i) => ({ ...k, ana: !i, urunler: k.urunler.filter(u => sec.has(u.k3_urunid)) })).filter(k => k.ana || k.urunler.length);
    try { await saveCycle({ ...v, sh: num(v.sh), sa: num(v.sa), su: num(v.su), sure: num(v.sure), bas: t(v.bas), bit: t(v.bit) }, me, kapsam); setV(x => ({ ...x, bas: '', bit: '', daqdosya: '', sonuc: C(0), sapma: '' })); }
    finally { await reload(); }
    return v.sonuc === C(1) ? 'Kür çevrimi kaydedildi' : kapsam.length > 1 ? `Kür çevrimi kaydedildi. ${kapsam.length} iş emrine NCR açıldı ve hepsi HOLD durumuna alındı.` : 'Kür çevrimi kaydedildi. NCR açıldı, iş emri HOLD durumuna alındı.';
  });
  const outOfLimit = v.sh !== '' && ((v.sa !== '' && num(v.sh)! < num(v.sa)!) || (v.su !== '' && num(v.sh)! > num(v.su)!));
  return (
    <div className="consume">
      <b>C1–C2 · Kür çevrimi</b>
      {cy.length > 0 && <div className="small">{cy.map(c => <div key={c.k3_kurcevrimiid} style={{ margin: '6px 0' }}>{c.k3_cyno} · {label(CEVRIM_SONUC, c.k3_sonuc)}{c._ana ? '' : ' · ortak çevrim'}<CevrimKapsami cy={c} /></div>)}</div>}
      <p className="small" style={{ margin: '10px 0 4px' }}><b>Çevrime giren iş emirleri ve ürünler</b></p>
      <p className="muted small">Aynı anda kürlenen bütün iş emirlerini ve ürünleri işaretleyin; ölçümler bir kez girilir. Aradığınız iş emri yoksa önce onun kür adımını başlatın, sonra <button className="link" onClick={() => setTazele(x => x + 1)}>listeyi yenileyin</button>.</p>
      {aErr && <p className="warn small">Ürünler okunamadı: {aErr}</p>}
      {(adaylar ?? []).map((k, i) => { const n = k.urunler.filter(u => sec.has(u.k3_urunid)).length; return (
        <div key={k.op.k3_isemriopid} className="small" style={{ margin: '6px 0' }}>
          <label className="check"><input type="checkbox" checked={n > 0 && n === k.urunler.length} onChange={e => isaretle(k.urunler, e.target.checked)} /> <b>{k.ie.k3_iseno}</b>{k.ie.k3_partino ? ` · ${partiAdi(k.ie)}` : ''} · {k.ie.k3_parcano}{i ? '' : ' (bu iş emri)'} · {n} / {k.urunler.length} ürün</label>
          <details><summary className="muted small">Ürünleri tek tek seç</summary>{k.urunler.map(u => <label key={u.k3_urunid} className="check"><input type="checkbox" checked={sec.has(u.k3_urunid)} onChange={e => isaretle([u], e.target.checked)} /> {u.k3_urunkodu}</label>)}</details>
        </div>); })}
      <div className="grid3">
        <Field label="Kür ekipmanı"><select value={v.ekipman} onChange={s('ekipman')}>{kur.map(x => <option key={x.k3_istasyonid} value={x.k3_istasyonid}>{x.k3_kod} · {x.k3_ad}</option>)}</select></Field>
        <Field label="DAQ"><select value={v.daq} onChange={s('daq')}><option value="">Manuel okuma</option>{daq.map(x => <option key={x.k3_istasyonid} value={x.k3_istasyonid}>{x.k3_kod} · {x.k3_ad}</option>)}</select></Field>
        <Field label="Reçete / şartname ve rev."><input value={v.recete} onChange={s('recete')} /></Field>
        <Field label="Kalıp"><input value={v.kalip} onChange={s('kalip')} /></Field>
        <Field label="Sıcaklık hedef (°C)" hint={v.sonuc === C(1) ? '"Parametreler uygun" için hedef, limitler, süre ve saatler zorunlu' : undefined}><input data-nokta inputMode="decimal" value={v.sh} onChange={s('sh')} /></Field>
        <Field label="Alt / üst limit (°C)"><div className="grid2"><input data-nokta inputMode="decimal" placeholder="alt" value={v.sa} onChange={s('sa')} /><input data-nokta inputMode="decimal" placeholder="üst" value={v.su} onChange={s('su')} /></div></Field>
        <Field label="Kürleme süresi (dk)"><input inputMode="numeric" value={v.sure} onChange={s('sure')} /></Field>
        <Field label="Basınç / pres kuvveti (birimiyle)"><input value={v.basinc} onChange={s('basinc')} placeholder="ör. 6 bar mutlak / 80 ton" /></Field>
        <Field label="Vakum (birim ve referans)"><input value={v.vakum} onChange={s('vakum')} placeholder="ör. -0,95 bar manometrik" /></Field>
        <Field label="Çevrim başlangıcı"><input type="datetime-local" value={v.bas} onChange={s('bas')} /></Field>
        <Field label="Çevrim bitişi"><input type="datetime-local" value={v.bit} onChange={s('bit')} /></Field>
        <Field label="DAQ dosyası / kanal listesi"><input value={v.daqdosya} onChange={s('daqdosya')} /></Field>
      </div>
      {outOfLimit && <p className="warn small">Hedef sıcaklık girilen limitlerin dışında.</p>}
      <Field label="Çevrim kararı"><Choice options={CEVRIM_SONUC.slice(1)} value={v.sonuc === C(0) ? undefined : v.sonuc - 1} onChange={x => setV({ ...v, sonuc: x + 1 })} /></Field>
      {[C(2), C(3)].includes(v.sonuc) && <Field label="Sapma açıklaması (kaydedince çevrime giren her iş emrine NCR açılır ve iş emri HOLD olur)"><textarea rows={2} value={v.sapma} onChange={s('sapma')} /></Field>}
      <button className="primary" disabled={busy} onClick={save}>Çevrimi kaydet</button>
    </div>
  );
}
