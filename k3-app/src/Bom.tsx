// Malzeme listeleri (BOM): liste, taslak, versiyon ve onay. QP-MFG-004 §7. Kurallar bomkural.ts / ihtiyac.ts.
import { useCallback, useEffect, useState } from 'react';
import { BIRIM, BOM_DURUM, fmtDateTime, fmtNum, label, list, listAll, ref, SET, type Rec } from './data';
import { Ara, Badge, Field, kodluSecenek, useAction, useMasters, Yukleniyor } from './ui';
import { useNav } from './App';
import { DataGrid, FollowUp, StatusSplit, SummaryCards, type Col, type FollowRow, type Tone } from './grid';
import { notifyApprovers } from './bildirim';
import { appLink, BT, parseChain, useUser, type Adim } from './onay';
import { ApprovalCard, ChainTable } from './SatinAlma';
import { acikBom, approveBom, BD, bomAdi, bomsuzKalemler, cancelBom, loadBom, musteriParcalari, returnBom, saveBom, submitBom, toSatir, yeniVersiyon, type BomForm } from './bomkural';
import { sayiOku, sayiYaz } from './ihtiyac';

type Dolu = { musteri: string; parcano: string };
type View = { v: 'list' } | { v: 'edit'; id?: string; dolu?: Dolu } | { v: 'detay'; id: string };
const tone = (v?: number): Tone => (v === BD.yururluk ? 'green' : v === BD.onayda ? 'amber' : v === BD.iptal ? 'red' : v === BD.taslak ? 'blue' : 'grey');

/** q: "new?musteri=…&parca=…" parça bilgisi dolu yeni form açar. */
export default function Bom({ initialId, q }: { initialId?: string; q?: string }) {
  const p = new URLSearchParams(q?.split('?')[1] ?? '');
  const [view, setView] = useState<View>(initialId ? { v: 'detay', id: initialId }
    : q?.startsWith('new') ? { v: 'edit', dolu: { musteri: p.get('musteri') ?? '', parcano: p.get('parca') ?? '' } } : { v: 'list' });
  if (view.v === 'edit') return <Edit key={view.id ?? 'yeni'} id={view.id} dolu={view.dolu} onDone={id => setView(id ? { v: 'detay', id } : { v: 'list' })} />;
  if (view.v === 'detay') return <Detay key={view.id} id={view.id} go={setView} />;
  return <Liste go={setView} />;
}

function Liste({ go }: { go: (v: View) => void }) {
  const { byId } = useMasters();
  const [d, setD] = useState<{ boms: Rec[]; eksik: Awaited<ReturnType<typeof bomsuzKalemler>> } | null>(null);
  const [st, setSt] = useState<number | string | null>(null);
  const [err, setErr] = useState('');
  useEffect(() => { listAll(SET.bom, { orderBy: ['createdon desc'] }).then(async boms => setD({ boms, eksik: await bomsuzKalemler(boms) })).catch(e => setErr((e as Error).message)); }, []);
  const mus = (r: Rec) => { const m = byId.get(ref(r, 'k3_musteri') ?? ''); return m ? `${m.k3_kod} ${m.k3_ad}` : ''; };
  const all = d?.boms ?? [];
  const say = (v: number) => all.filter(b => b.k3_durum === v).length;
  const follow: FollowRow[] = [
    ...all.filter(b => b.k3_durum === BD.onayda).map((b): FollowRow => ({ key: b.k3_bomid, title: bomAdi(b), sub: mus(b), mid: `${b.k3_parcano} ${b.k3_parcarev ?? ''}`, midSub: b.k3_parcaadi, badge: { text: 'Onay bekliyor', tone: 'amber' }, onClick: () => go({ v: 'detay', id: b.k3_bomid }) })),
    ...(d?.eksik ?? []).map(({ sk, sip }): FollowRow => ({ key: sk.k3_sipariskalemiid, title: `Sipariş ${sip.k3_siparisno}`, sub: mus(sip), mid: sk.k3_musteriparcano, midSub: `Satır ${sk.k3_k3satir} · ${sk.k3_miktar} adet`,
      badge: { text: 'BOM yok', tone: 'red' }, onClick: () => go({ v: 'edit', dolu: { musteri: ref(sip, 'k3_musteri') ?? '', parcano: sk.k3_musteriparcano ?? '' } }) })),
  ];
  const cols: Col<Rec>[] = [
    { key: 'no', title: 'BOM', value: r => r.k3_bomno, filter: 'text', hideMobileLabel: true, render: r => <><b>{r.k3_bomno}</b><div className="muted small">Versiyon {r.k3_versiyon}</div></> },
    { key: 'par', title: 'Parça', value: r => `${r.k3_parcano} ${r.k3_parcarev ?? ''} ${r.k3_parcaadi ?? ''}`, filter: 'text', render: r => <>{r.k3_parcano} {r.k3_parcarev && <span className="muted">rev {r.k3_parcarev}</span>}<div className="muted small">{r.k3_parcaadi}</div></> },
    { key: 'mus', title: 'Müşteri', value: mus, filter: 'select' },
    { key: 'haz', title: 'Hazırlayan / onaylayan', value: r => `${r.k3_hazirlayan ?? ''} ${r.k3_onaylayan ?? ''}`, render: r => <>{r.k3_hazirlayan}<div className="muted small">{r.k3_onaylayan && `Onay: ${r.k3_onaylayan}`}</div></> },
    { key: 'dur', title: 'Durum', value: r => label(BOM_DURUM, r.k3_durum), filter: 'select', render: r => <Badge text={label(BOM_DURUM, r.k3_durum)} tone={tone(r.k3_durum)} /> },
  ];
  return (
    <div className="page wide">
      <div className="page-head"><div><h1>Malzeme listeleri (BOM)</h1><p className="muted small">QP-MFG-004 §7 · her parça no için tek onaylı malzeme listesi; üretim yalnız yürürlükteki listeyle yapılır</p></div>
        <button className="primary" onClick={() => go({ v: 'edit' })}>+ Yeni BOM</button></div>
      {err && <div className="card err">{err}</div>}
      {!d && !err && <div className="loading">Yükleniyor…</div>}
      {d && <>
        <SummaryCards items={[
          { label: 'Yürürlükte', value: String(say(BD.yururluk)), sub: `${all.length} versiyon`, tone: 'green', onClick: () => setSt(BOM_DURUM[2]) },
          { label: 'Onay bekleyen', value: String(say(BD.onayda)), tone: 'amber', onClick: () => setSt(BOM_DURUM[1]) },
          { label: 'BOM\'u olmayan kalem', value: String(d.eksik.length), sub: 'Açık siparişlerde', tone: d.eksik.length ? 'red' : 'green' },
        ]} />
        <div className="dash2">
          <FollowUp rows={follow} head={['Kayıt', 'Parça']} empty="Onay bekleyen veya BOM'u eksik kayıt yok." />
          <StatusSplit rows={BOM_DURUM.map((t, i) => ({ key: t, label: t, tone: tone(313000000 + i), count: say(313000000 + i) }))} active={st} onPick={setSt} />
        </div>
        <DataGrid rows={all} cols={cols} rowKey={r => r.k3_bomid} onRow={r => go({ v: 'detay', id: r.k3_bomid })} file="bom" search="BOM no, parça, müşteri ara…" pre={r => !st || label(BOM_DURUM, r.k3_durum) === st} />
      </>}
    </div>
  );
}

type SF = { id: string; satir: number; malzeme: string; miktar: string; fire: string; operasyon: string; kritik: boolean; alternatif: string[]; notlar: string };
const yeniSatir = (n: number): SF => ({ id: '', satir: n, malzeme: '', miktar: '', fire: '0', operasyon: '', kritik: false, alternatif: [], notlar: '' });

function Edit({ id, dolu, onDone }: { id?: string; dolu?: Dolu; onDone: (id?: string) => void }) {
  const { musteri, malzeme, byId } = useMasters();
  const u = useUser();
  const { busy, run } = useAction();
  const [rec, setRec] = useState<Rec>();
  const [ops, setOps] = useState<Rec[]>([]);
  const [h, setH] = useState({ musteri: dolu?.musteri ?? '', parcano: dolu?.parcano ?? '', parcaadi: '', eco: '', aciklama: '' });
  const [ls, setLs] = useState<SF[]>([yeniSatir(10)]);
  const [parcalar, setParcalar] = useState<{ no: string; nerede: string }[]>([]);
  useEffect(() => { let gecerli = true; setParcalar([]); if (h.musteri) musteriParcalari(h.musteri).then(p => { if (gecerli) setParcalar(p); }).catch(() => undefined); return () => { gecerli = false; }; }, [h.musteri]);
  const [hazir, setHazir] = useState(!id && !dolu?.musteri);
  useEffect(() => { list(SET.operasyon, { select: ['k3_operasyonid', 'k3_ad'], orderBy: ['k3_ad asc'] }).then(setOps).catch(() => setOps([])); }, []);
  useEffect(() => {
    if (id) loadBom(id).then(({ bom: b, kalemler }) => {
      setRec(b); setH({ musteri: ref(b, 'k3_musteri') ?? '', parcano: b.k3_parcano ?? '', parcaadi: b.k3_parcaadi ?? '', eco: b.k3_eco ?? '', aciklama: b.k3_aciklama ?? '' });
      setLs(kalemler.map(k => { const s = toSatir(k, new Map()); return { ...s, miktar: sayiYaz(s.miktar), fire: sayiYaz(s.fire), operasyon: s.operasyon ?? '', notlar: s.notlar ?? '' }; })); setHazir(true);
    });
  }, [id]);
  // Sipariş kaleminden gelindi: açık taslak varsa boş form yerine onu aç
  useEffect(() => { if (!id && dolu?.musteri) acikBom(dolu.musteri, dolu.parcano).then(b => (b ? onDone(b.k3_bomid) : setHazir(true))); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  if (!hazir) return <Yukleniyor />;
  const kilit = (rec?.k3_versiyon ?? 1) > 1; // yeni versiyonda parça kimliği değişmez
  const set = (i: number, p: Partial<SF>) => setLs(ls.map((l, k) => (k === i ? { ...l, ...p } : l)));
  const sec = (dahil: string) => malzeme.filter(m => !m.k3_pasif || m.k3_malzemeid === dahil);
  const save = () => run(async () => {
    const f: BomForm = { ...h, satirlar: ls.filter(l => l.malzeme || l.miktar.trim()).map(l => ({ id: l.id, satir: l.satir, malzeme: l.malzeme, miktar: sayiOku(l.miktar, `Satır ${l.satir} parça başına miktar`) ?? NaN, fire: sayiOku(l.fire, `Satır ${l.satir} fire`) ?? 0, adetBirim: false,
      operasyon: l.operasyon || undefined, kritik: l.kritik, alternatif: l.alternatif, notlar: l.notlar })) };
    onDone(await saveBom(rec, f, byId, u.name));
    return 'BOM taslağı kaydedildi';
  });
  return (
    <div className="page">
      <div className="page-head"><button className="back" onClick={() => onDone(id)}>‹ Geri</button><h1>{rec ? `${bomAdi(rec)} düzenle` : 'Yeni malzeme listesi (BOM)'}</h1></div>
      <section className="card">
        <div className="grid2">
          <Field label="Müşteri *"><Ara value={h.musteri} disabled={kilit} onChange={v => setH({ ...h, musteri: v, parcano: v === h.musteri ? h.parcano : '' })} secenekler={kodluSecenek(musteri, 'k3_musteriid')} /></Field>
          <Field label="Müşteri parça no *" hint={!h.musteri ? 'Önce müşteriyi seçin' : 'Müşterinin sipariş ve tekliflerindeki parçalar listelenir; listede yoksa yazabilirsiniz'}><Ara serbest value={h.parcano} disabled={kilit || !h.musteri} placeholder="Listeden seçin veya yazın" onChange={v => setH({ ...h, parcano: v })} secenekler={parcalar.map(p => ({ id: p.no, ad: p.no, alt: p.nerede }))} /></Field>
          <Field label="Parça adı"><input value={h.parcaadi} onChange={e => setH({ ...h, parcaadi: e.target.value })} /></Field>
        </div>
        {kilit && <Field label="ECO / değişiklik no *" hint="QP-MFG-004 §7: BOM revizyonu yalnız onaylı ECO ile değişir"><input value={h.eco} onChange={e => setH({ ...h, eco: e.target.value })} /></Field>}
        <Field label="Açıklama"><textarea rows={2} value={h.aciklama} onChange={e => setH({ ...h, aciklama: e.target.value })} /></Field>
      </section>
      <h2>Malzemeler (1 parça için)</h2>
      {ls.map((l, i) => {
        const mz = byId.get(l.malzeme);
        const muadil = malzeme.filter(m => m.k3_malzemeid !== l.malzeme && m.k3_birim === mz?.k3_birim && (!m.k3_pasif || l.alternatif.includes(m.k3_malzemeid)));
        return (
          <section key={l.id || `n${l.satir}`} className="card" data-satir={l.satir}>
            <div className="row-main"><b>Satır {l.satir}</b><button className="link danger" onClick={() => setLs(ls.filter((_, k) => k !== i))}>Satırı sil</button></div>
            <div className="grid2">
              <Field label="Malzeme *"><Ara value={l.malzeme} onChange={v => set(i, { malzeme: v, alternatif: [] })} secenekler={kodluSecenek(sec(l.malzeme), 'k3_malzemeid')} /></Field>
              <Field label="Operasyon" hint="Boş: herhangi bir operasyonda kullanılabilir"><Ara value={l.operasyon} onChange={v => set(i, { operasyon: v })} placeholder="Hepsi" secenekler={kodluSecenek(ops, 'k3_operasyonid')} /></Field>
              <Field label={`Parça başına miktar${mz ? ` (${label(BIRIM, mz.k3_birim)})` : ''} *`}><input inputMode="decimal" value={l.miktar} onChange={e => set(i, { miktar: e.target.value })} /></Field>
              <Field label="Fire (%)"><input inputMode="decimal" value={l.fire} onChange={e => set(i, { fire: e.target.value })} /></Field>
            </div>
            {mz && muadil.length > 0 && <Field label="Onaylı muadiller" hint="Seçilen malzeme bunun yerine kullanılabilir"><div className="chips">{muadil.map(m => { const on = l.alternatif.includes(m.k3_malzemeid);
              return <button type="button" key={m.k3_malzemeid} className={on ? 'on' : ''} onClick={() => set(i, { alternatif: on ? l.alternatif.filter(a => a !== m.k3_malzemeid) : [...l.alternatif, m.k3_malzemeid] })}>{m.k3_kod} · {m.k3_ad}</button>; })}</div></Field>}
            <Field label="Not"><input value={l.notlar} onChange={e => set(i, { notlar: e.target.value })} /></Field>
            <label className="check"><input type="checkbox" checked={l.kritik} onChange={e => set(i, { kritik: e.target.checked })} /> Kritik / güvenlik kritik malzeme</label>
          </section>
        );
      })}
      <div className="actions"><button className="secondary" onClick={() => setLs([...ls, yeniSatir(Math.max(0, ...ls.map(l => l.satir)) + 10)])}>+ Malzeme ekle</button></div>
      <div className="actions"><button className="primary" disabled={busy} onClick={save}>Taslağı kaydet</button></div>
    </div>
  );
}

function Detay({ id, go }: { id: string; go: (v: View) => void }) {
  const { byId } = useMasters();
  const nav = useNav();
  const u = useUser();
  const { busy, run } = useAction();
  const [x, setX] = useState<Awaited<ReturnType<typeof loadBom>> | null>(null);
  const [ops, setOps] = useState(new Map<string, string>());
  const [eco, setEco] = useState('');
  const [not, setNot] = useState('');
  const load = useCallback(async () => setX(await loadBom(id)), [id]);
  useEffect(() => { load(); list(SET.operasyon, { select: ['k3_operasyonid', 'k3_ad'] }).then(o => setOps(new Map(o.map(y => [y.k3_operasyonid, y.k3_ad])))); }, [load]);
  if (!x) return <Yukleniyor />;
  const { bom: b, kalemler, versiyonlar } = x;
  const d = b.k3_durum, chain = parseChain(b.k3_onayzinciri), m = byId.get(ref(b, 'k3_musteri') ?? '');
  const arsiv = versiyonlar.filter(v => v.k3_durum === BD.yururluk && v.k3_bomid !== id);
  const act = (f: () => Promise<unknown>, msg: string) => run(async () => { const r = await f(); await load(); return [msg, typeof r === 'string' ? r : ''].filter(Boolean).join('. '); });
  const bild = (c: Adim[], hatirlatma = false) => notifyApprovers({ set: SET.bom, id, page: 'bom', belge: `Malzeme listesi ${bomAdi(b)}`, chain: c, belgetipi: BT.bom, who: u.name, hatirlatma,
    ozet: [['Parça', `${b.k3_parcano} ${b.k3_parcarev ?? ''}`.trim()], ['Müşteri', m?.k3_ad ?? ''], ['ECO', b.k3_eco ?? ''], ['Satır', String(kalemler.length)]] }).then(n => n.text);
  return (
    <div className="page wide">
      <div className="page-head"><button className="back" onClick={() => go({ v: 'list' })}>‹ Malzeme listeleri</button></div>
      <div className="card">
        <div className="row-main"><h1 style={{ margin: 0 }}>{b.k3_parcano} {b.k3_parcarev && `rev ${b.k3_parcarev}`}</h1><Badge text={label(BOM_DURUM, d)} tone={tone(d)} /></div>
        <div className="row-sub"><span><b>{bomAdi(b)}</b></span><span>{m?.k3_kod} {m?.k3_ad}</span><span>{b.k3_parcaadi}</span>{b.k3_eco && <span>ECO: {b.k3_eco}</span>}<span>Hazırlayan: {b.k3_hazirlayan}</span>
          {b.k3_onaylayan && <span>Onay: {b.k3_onaylayan} · {fmtDateTime(b.k3_onayzamani)}</span>}</div>
        {b.k3_aciklama && <p className="small pre">{b.k3_aciklama}</p>}
      </div>
      <section className="card">
        <h2>Malzemeler (1 parça için)</h2>
        {kalemler.length ? <table className="follow">
          <thead><tr><th>Malzeme</th><th>Miktar · fire</th><th>Operasyon</th><th>Onaylı muadil</th></tr></thead>
          <tbody>{kalemler.map(k => { const s = toSatir(k, byId), mz = byId.get(s.malzeme); return (
            <tr key={s.id}>
              <td><button className="link" onClick={() => nav({ page: 'malzeme', id: s.malzeme })}>{mz?.k3_ad}</button><div className="muted small">{s.satir} · {mz?.k3_kod}{s.kritik ? ' · KRİTİK' : ''}{s.notlar ? ` · ${s.notlar}` : ''}</div></td>
              <td>{fmtNum(s.miktar, 3)} {label(BIRIM, mz?.k3_birim)}<div className="muted small">Fire %{fmtNum(s.fire)}</div></td>
              <td>{ops.get(s.operasyon ?? '') ?? <span className="muted">Hepsi</span>}</td>
              <td className="small">{s.alternatif.map(a => byId.get(a)?.k3_ad).filter(Boolean).join(', ') || <span className="muted">—</span>}</td>
            </tr>); })}</tbody></table> : <p className="muted">Henüz malzeme eklenmedi.</p>}
      </section>
      {d === BD.taslak && <>
        {b.k3_versiyon > 1 && <p className="warn small">Malzeme veya proses değişikliği: FAI gereğini değerlendirin (QP-QUA-005).</p>}
        <div className="actions"><button className="secondary" onClick={() => go({ v: 'edit', id })}>Düzenle</button>
          <button className="primary" disabled={busy} onClick={() => act(async () => bild(await submitBom(id, u, byId)), 'BOM onaya gönderildi')}>Onaya gönder</button></div>
        <details className="card"><summary>Taslağı iptal et</summary><Field label="İptal gerekçesi"><input value={not} onChange={e => setNot(e.target.value)} /></Field>
          <button className="secondary" disabled={busy} onClick={() => act(() => cancelBom(id, not, u.name), 'BOM iptal edildi')}>İptal et</button></details>
      </>}
      {d === BD.onayda && arsiv.length > 0 && <p className="warn small">Onaylanınca arşivlenecek: {arsiv.map(v => `${bomAdi(v)}${v.k3_parcarev ? ` (rev ${v.k3_parcarev})` : ''}`).join(', ')}. Bu parça için tek liste yürürlükte kalır.</p>}
      {d === BD.onayda && <ApprovalCard chain={chain} belgetipi={BT.bom} hazirlayan={b.k3_hazirlayan} busy={busy} title={`Malzeme listesi ${bomAdi(b)}`} link={() => appLink('bom', id)} onRemind={() => act(() => bild(chain, true), '')}
        onApprove={g => act(async () => { const r = await approveBom(id, u, g); return r.tamam ? 'BOM yürürlükte' : bild(r.chain); }, 'Onay verildi')} onReturn={n => act(() => returnBom(id, n, u.name), 'BOM düzeltmeye iade edildi')} />}
      {chain.length > 0 && d !== BD.onayda && <section className="card"><h3>Onay zinciri</h3><ChainTable chain={chain} /></section>}
      {d === BD.yururluk && <details className="card"><summary>Yeni versiyon aç</summary>
        <p className="muted small">Malzeme değişikliği ve yeni çizim revizyonu için yeni versiyon açın. Onaylanınca bu versiyon arşivlenir; malzemesi iş emrine alınmış iş emirleri etkilenmez.</p>
        <Field label="ECO / değişiklik no" hint="Değişikliğin dayanağı (QP-MFG-004 §7)"><input value={eco} onChange={e => setEco(e.target.value)} /></Field>
        <button className="secondary" disabled={busy} onClick={() => run(async () => { go({ v: 'edit', id: await yeniVersiyon(id, eco, u.name) }); return 'Yeni versiyon taslağı açıldı'; })}>Yeni versiyon aç</button>
      </details>}
      {versiyonlar.length > 1 && <section className="card"><h3>Versiyonlar</h3><table className="follow"><tbody>{versiyonlar.map(v => (
        <tr key={v.k3_bomid}><td>{v.k3_bomid === id ? <b>{bomAdi(v)}</b> : <button className="link" onClick={() => go({ v: 'detay', id: v.k3_bomid })}>{bomAdi(v)}</button>}</td><td className="small">{v.k3_eco && `ECO: ${v.k3_eco}`}</td>
          <td className="small">{v.k3_onaylayan && `${v.k3_onaylayan} · ${fmtDateTime(v.k3_onayzamani)}`}</td><td><Badge text={label(BOM_DURUM, v.k3_durum)} tone={tone(v.k3_durum)} /></td></tr>))}</tbody></table></section>}
      {b.k3_gecmis && <details className="card"><summary>Geçmiş</summary><p className="small pre">{b.k3_gecmis}</p></details>}
    </div>
  );
}
