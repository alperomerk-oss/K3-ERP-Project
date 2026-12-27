// Onay matrisi: belge tipi × koşul → sırayla onaylayan kişiler ve admin kullanıcılar. Kurallar onay.ts ve zincir.ts'de.
import { useCallback, useEffect, useState } from 'react';
import { BELGE_TIPI, C, create, fmtNum, label, list, ONAY_KOSUL, remove, SET, update, type Rec } from './data';
import { Badge, Choice, Field, useAction } from './ui';
import { DataGrid, SummaryCards, type Col } from './grid';
import { sayiOku, sayiYaz } from './ihtiyac';
import { BT, DEFAULT_RULES, KOSUL, MAIL_RE, onaylayanlar } from './onay';

type F = { id?: string; ad: string; belgetipi?: number; sira: string; rol: string; sayi: string; kisiler: { ad: string; eposta: string }[]; kosul?: number; esik: string; notlar: string };
const empty = (): F => ({ ad: '', belgetipi: undefined, sira: '1', rol: '', sayi: '1', kisiler: [{ ad: '', eposta: '' }], kosul: KOSUL.herzaman, esik: '', notlar: '' });

export default function OnayMatrisi() {
  const { busy, run } = useAction();
  const [rows, setRows] = useState<Rec[] | null>(null);
  const [edit, setEdit] = useState<F | null>(null);
  const [sil, setSil] = useState<Rec | null>(null);
  const [err, setErr] = useState('');
  const load = useCallback(() => list(SET.onaymatrisi, { orderBy: ['k3_belgetipi asc', 'k3_seviye asc'] }).then(setRows).catch(e => setErr(e.message)), []);
  useEffect(() => { load(); }, [load]);
  const all = rows ?? [];
  const active = all.filter(r => !r.k3_pasif);
  const save = () => run(async () => {
    const f = edit!;
    if (!f.ad.trim()) throw new Error('Kural adı zorunlu.');
    if (f.belgetipi == null) throw new Error('Belge tipi seçin.');
    const admin = f.belgetipi === BT.admin, sv = admin ? 1 : Number(f.sira), n = Number(f.sayi);
    if (!Number.isInteger(n) || n < 1 || n > 9) throw new Error('Onaycı sayısı (seviye) 1–9 arası olmalı.');
    if (!Number.isInteger(sv) || sv < 1 || sv > 9) throw new Error('Kural sırası 1–9 arası olmalı.');
    if (f.kosul === KOSUL.tutar && !((sayiOku(f.esik, 'Tutar eşiği') ?? -1) >= 0)) throw new Error('Tutar eşiği (TL) girin.');
    const ks = f.kisiler.slice(0, n).map(k => ({ ad: k.ad.trim(), eposta: k.eposta.trim() }));
    ks.forEach((k, i) => {
      if (k.eposta && !MAIL_RE.test(k.eposta)) throw new Error(`E-posta / kullanıcı adı ${i + 1} e-posta biçiminde olmalı.`);
      if ((n > 1 || admin) && !k.ad && !k.eposta) throw new Error(`Onaylayan ad soyad ${i + 1} veya e-postası zorunlu.`);
      if (ks.some((o, j) => j < i && ((k.eposta && o.eposta.toLowerCase() === k.eposta.toLowerCase()) || (!k.eposta && !!k.ad && o.ad.toLocaleLowerCase('tr') === k.ad.toLocaleLowerCase('tr'))))) throw new Error(`Onaylayan ad soyad ${i + 1}: aynı kişi iki kez yazılmış.`);
    });
    const dolu = ks.filter(k => k.ad || k.eposta);
    const b = { k3_ad: f.ad.trim(), k3_belgetipi: f.belgetipi, k3_seviye: sv, k3_rol: f.rol.trim() || null, k3_onaylayanad: dolu[0]?.ad || null, k3_onaylayaneposta: dolu[0]?.eposta || null, k3_onaylayanlar: dolu.length > 1 ? JSON.stringify(dolu) : null,
      k3_kosul: admin ? KOSUL.herzaman : f.kosul ?? KOSUL.herzaman, k3_esik: !admin && f.kosul === KOSUL.tutar ? sayiOku(f.esik, 'Tutar eşiği') : null, k3_notlar: f.notlar.trim() || null };
    if (f.id) await update(SET.onaymatrisi, f.id, b); else await create(SET.onaymatrisi, { ...b, k3_pasif: false });
    setEdit(null); await load();
    return 'Kural kaydedildi';
  });
  const seed = () => run(async () => {
    const have = new Set(all.map(r => r.k3_ad));
    const add = DEFAULT_RULES.filter(r => !have.has(r.k3_ad));
    for (const r of add) await create(SET.onaymatrisi, { ...r, k3_pasif: false });
    await load();
    return add.length ? `${add.length} varsayılan kural eklendi; onaylayan kişileri atayın.` : 'Varsayılan kurallar zaten var.';
  });
  const duzenle = (r: Rec) => {
    const ks = onaylayanlar(r); setSil(null);
    setEdit({ id: r.k3_onaymatrisiid, ad: r.k3_ad ?? '', belgetipi: r.k3_belgetipi, sira: String(r.k3_seviye ?? 1), rol: r.k3_rol ?? '', sayi: String(Math.max(1, ks.length)), kisiler: ks.length ? ks : [{ ad: '', eposta: '' }], kosul: r.k3_kosul ?? KOSUL.herzaman, esik: sayiYaz(r.k3_esik), notlar: r.k3_notlar ?? '' });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };
  const sayiDegis = (v: string) => { const n = Number(v); set({ sayi: v, ...(Number.isInteger(n) && n >= 1 && n <= 9 && n > edit!.kisiler.length ? { kisiler: [...edit!.kisiler, ...Array.from({ length: n - edit!.kisiler.length }, () => ({ ad: '', eposta: '' }))] } : {}) }); };
  const kisi = (i: number, p: Partial<{ ad: string; eposta: string }>) => set({ kisiler: edit!.kisiler.map((k, j) => (j === i ? { ...k, ...p } : k)) });
  const cols: Col<Rec>[] = [
    { key: 'bt', title: 'Belge', value: r => label(BELGE_TIPI, r.k3_belgetipi), filter: 'select', render: r => <><b>{label(BELGE_TIPI, r.k3_belgetipi)}</b>{r.k3_belgetipi !== BT.admin && <div className="muted small">Kural sırası {r.k3_seviye}</div>}</> },
    { key: 'ad', title: 'Kural', value: r => r.k3_ad, filter: 'text', hideMobileLabel: true, render: r => <>{r.k3_ad}<div className="muted small">{r.k3_notlar}</div></> },
    { key: 'ko', title: 'Koşul', value: r => label(ONAY_KOSUL, r.k3_kosul), filter: 'select', render: r => <>{label(ONAY_KOSUL, r.k3_kosul)}{r.k3_kosul === KOSUL.tutar && <div className="muted small">&gt; {fmtNum(r.k3_esik)} TL</div>}</> },
    { key: 'kim', title: 'Rol / onaylayanlar (sırayla)', value: r => (r.k3_rol ?? '') + ' ' + onaylayanlar(r).map(k => `${k.ad} ${k.eposta}`).join(' '), filter: 'text', render: r => { const ks = onaylayanlar(r); return <><b>{r.k3_rol}</b>{ks.length ? ks.map((k, i) => <div key={i}>{ks.length > 1 && <b>{i + 1}. </b>}{k.ad || k.eposta}{k.ad && <div className="muted small">{k.eposta}</div>}</div>) : <div><Badge text="Kişi atanmadı" tone="amber" /></div>}</>; } },
    { key: 'du', title: 'Durum', value: r => (r.k3_pasif ? 'Pasif' : 'Aktif'), filter: 'select', render: r => <><Badge text={r.k3_pasif ? 'Pasif' : 'Aktif'} tone={r.k3_pasif ? 'grey' : 'green'} /><div onClick={e => e.stopPropagation()}><button className="link" onClick={() => duzenle(r)}>Düzenle</button>{' '}<button className="link danger" onClick={() => { setEdit(null); setSil(r); window.scrollTo({ top: 0, behavior: 'smooth' }); }}>Sil</button></div></> },
  ];
  const set = (p: Partial<F>) => setEdit(e => e && { ...e, ...p });
  return (
    <div className="page wide">
      <div className="page-head"><div><h1>Onay matrisi</h1><p className="muted small">QP-PUR-002 §8 · QP-SAL-001 §7.2 · kuraldaki kişilerin hepsi yazıldıkları sırayla onaylar; hazırlayan kendi belgesini onaylayamaz</p></div>
        <div className="actions"><button className="secondary" disabled={busy} onClick={seed}>Varsayılan kuralları ekle</button><button className="primary" onClick={() => setEdit(empty())}>+ Yeni kural</button></div></div>
      {err && <div className="card err">{err}</div>}
      {sil && <section className="card err">
        <h2>Kural silinsin mi?</h2>
        <p><b>{label(BELGE_TIPI, sil.k3_belgetipi)} · {sil.k3_ad}</b></p>
        <p className="small">Silinen kural geri getirilemez. Onayda bekleyen belgeler etkilenmez: onay zinciri belgeye gönderim anında yazılır. Kuralı ileride yeniden kullanacaksanız silmek yerine Düzenle → Pasife al seçin.</p>
        <div className="actions"><button className="primary" disabled={busy} onClick={() => run(async () => { await remove(SET.onaymatrisi, sil.k3_onaymatrisiid); setSil(null); await load(); return 'Kural silindi'; })}>Evet, sil</button><button className="secondary" onClick={() => setSil(null)}>Vazgeç</button></div>
      </section>}
      {edit && <section className="card accent">
        <h2>{edit.id ? 'Kuralı düzenle' : 'Yeni kural'}</h2>
        <Field label="Kural adı"><input value={edit.ad} onChange={e => set({ ad: e.target.value })} /></Field>
        <Field label="Belge tipi"><Choice options={BELGE_TIPI} value={edit.belgetipi} onChange={v => set({ belgetipi: v })} only={[0, 1, 2, 5, 6].map(C)} /></Field>
        {edit.belgetipi === BT.admin && <p className="warn small">Buradaki kişiler teklif, SAT, SA, BOM, G1, G2, FAI, FQC ve sevkiyat onaylarını beklemeden ilerletebilir. Her geçiş gerekçesiyle belgenin geçmişine yazılır. Eksik bilgi ve yetersiz stok kontrolleri admin için de geçerlidir.</p>}
        {edit.belgetipi !== BT.admin && <Field label="Koşul"><Choice options={ONAY_KOSUL} value={edit.kosul} onChange={v => set({ kosul: v })} /></Field>}
        <div className="grid3">
          <Field label={edit.belgetipi === BT.admin ? 'Admin sayısı' : 'Onaycı sayısı (seviye)'} hint="Girdiğiniz sayı kadar kişi satırı açılır"><input inputMode="numeric" value={edit.sayi} onChange={e => sayiDegis(e.target.value.replace(/\D/g, '').slice(0, 1))} /></Field>
          {edit.belgetipi !== BT.admin && edit.kosul === KOSUL.tutar && <Field label="Tutar eşiği (TL)" hint="Belge tutarı bu değerin üstündeyse kural uygulanır"><input inputMode="decimal" value={edit.esik} onChange={e => set({ esik: e.target.value })} /></Field>}
          {edit.belgetipi !== BT.admin && <Field label="Kural sırası" hint="Belgeye birden çok kural uygulanırsa küçük sayı önce onaylanır"><input inputMode="numeric" value={edit.sira} onChange={e => set({ sira: e.target.value.replace(/\D/g, '').slice(0, 1) })} /></Field>}
          <Field label="Rol"><input value={edit.rol} placeholder="ör. Kalite Müdürü" onChange={e => set({ rol: e.target.value })} /></Field>
        </div>
        {edit.kisiler.slice(0, Math.max(1, Math.min(9, Number(edit.sayi) || 1))).map((k, i) => <div className="grid2" key={i}>
          <Field label={`Onaylayan ad soyad ${i + 1}`} hint={i ? undefined : 'Uygulamaya giriş yapan kullanıcının adıyla aynı yazılmalı'}><input value={k.ad} onChange={e => kisi(i, { ad: e.target.value })} /></Field>
          <Field label={`E-posta / kullanıcı adı ${i + 1}`} hint={i ? undefined : 'Eşleşme ve onay bildirimi için'}><input type="email" value={k.eposta} onChange={e => kisi(i, { eposta: e.target.value })} /></Field>
        </div>)}
        <Field label="Not / dayanak"><input value={edit.notlar} onChange={e => set({ notlar: e.target.value })} /></Field>
        {edit.belgetipi !== BT.admin && <p className="muted small">Kişilerin hepsi onaylar: 1. kişi onaylayınca e-posta 2. kişiye gider. Kişi atanmamış kuralı herkes onaylayabilir; geçmişe UYARI düşer. Kural sırası aynı olan iki kuralda ayrı kişiler varsa birinin onayı yeter.</p>}
        <div className="actions"><button className="primary" disabled={busy} onClick={save}>Kaydet</button><button className="secondary" onClick={() => setEdit(null)}>Vazgeç</button>
          {edit.id && <button className="link danger" disabled={busy} onClick={() => run(async () => { const r = all.find(x => x.k3_onaymatrisiid === edit.id)!; await update(SET.onaymatrisi, edit.id!, { k3_pasif: !r.k3_pasif }); setEdit(null); await load(); return r.k3_pasif ? 'Kural aktif edildi' : 'Kural pasife alındı'; })}>{all.find(x => x.k3_onaymatrisiid === edit.id)?.k3_pasif ? 'Aktif et' : 'Pasife al'}</button>}</div>
      </section>}
      {!rows && !err && <div className="loading">Yükleniyor…</div>}
      {rows && <>
        <SummaryCards items={[0, 1, 2, 5].map(i => ({ label: BELGE_TIPI[i], value: String(active.filter(r => r.k3_belgetipi === C(i)).length), sub: `${active.filter(r => r.k3_belgetipi === C(i) && !r.k3_onaylayanad && !r.k3_onaylayaneposta).length} kuralda kişi yok`, tone: 'blue' as const }))} />
        <DataGrid rows={all} cols={cols} rowKey={r => r.k3_onaymatrisiid} file="onay-matrisi" search="Kural, rol, kişi ara…"
          onRow={duzenle} />
      </>}
    </div>
  );
}
