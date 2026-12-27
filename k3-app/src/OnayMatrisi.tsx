// Onay matrisi: belge tipi × seviye × koşul → onaylayan kişi. Kurallar onay.ts'de (zincir kurma, yetki kontrolü).
import { useCallback, useEffect, useState } from 'react';
import { BELGE_TIPI, C, create, fmtNum, label, list, ONAY_KOSUL, SET, update, type Rec } from './data';
import { Badge, Choice, Field, useAction } from './ui';
import { DataGrid, SummaryCards, type Col } from './grid';
import { sayiOku, sayiYaz } from './ihtiyac';
import { DEFAULT_RULES, KOSUL, MAIL_RE } from './onay';

type F = { id?: string; ad: string; belgetipi?: number; seviye: string; rol: string; onaylayanad: string; onaylayaneposta: string; kosul?: number; esik: string; notlar: string };
const empty = (): F => ({ ad: '', belgetipi: undefined, seviye: '1', rol: '', onaylayanad: '', onaylayaneposta: '', kosul: KOSUL.herzaman, esik: '', notlar: '' });

export default function OnayMatrisi() {
  const { busy, run } = useAction();
  const [rows, setRows] = useState<Rec[] | null>(null);
  const [edit, setEdit] = useState<F | null>(null);
  const [err, setErr] = useState('');
  const load = useCallback(() => list(SET.onaymatrisi, { orderBy: ['k3_belgetipi asc', 'k3_seviye asc'] }).then(setRows).catch(e => setErr(e.message)), []);
  useEffect(() => { load(); }, [load]);
  const all = rows ?? [];
  const active = all.filter(r => !r.k3_pasif);
  const save = () => run(async () => {
    const f = edit!;
    if (!f.ad.trim()) throw new Error('Kural adı zorunlu.');
    if (f.belgetipi == null) throw new Error('Belge tipi seçin.');
    const sv = Number(f.seviye);
    if (!Number.isInteger(sv) || sv < 1 || sv > 9) throw new Error('Seviye 1–9 arası olmalı.');
    if (f.kosul === KOSUL.tutar && !((sayiOku(f.esik, 'Tutar eşiği') ?? -1) >= 0)) throw new Error('Tutar eşiği (TL) girin.');
    if (f.onaylayaneposta.trim() && !MAIL_RE.test(f.onaylayaneposta.trim())) throw new Error('Onaylayan e-posta / kullanıcı adı e-posta biçiminde olmalı.');
    const b = { k3_ad: f.ad.trim(), k3_belgetipi: f.belgetipi, k3_seviye: sv, k3_rol: f.rol.trim() || null, k3_onaylayanad: f.onaylayanad.trim() || null, k3_onaylayaneposta: f.onaylayaneposta.trim() || null,
      k3_kosul: f.kosul ?? KOSUL.herzaman, k3_esik: f.kosul === KOSUL.tutar ? sayiOku(f.esik, 'Tutar eşiği') : null, k3_notlar: f.notlar.trim() || null };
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
  const cols: Col<Rec>[] = [
    { key: 'bt', title: 'Belge', value: r => label(BELGE_TIPI, r.k3_belgetipi), filter: 'select', render: r => <><b>{label(BELGE_TIPI, r.k3_belgetipi)}</b><div className="muted small">Seviye {r.k3_seviye}</div></> },
    { key: 'ad', title: 'Kural', value: r => r.k3_ad, filter: 'text', hideMobileLabel: true, render: r => <>{r.k3_ad}<div className="muted small">{r.k3_notlar}</div></> },
    { key: 'ko', title: 'Koşul', value: r => label(ONAY_KOSUL, r.k3_kosul), filter: 'select', render: r => <>{label(ONAY_KOSUL, r.k3_kosul)}{r.k3_kosul === KOSUL.tutar && <div className="muted small">&gt; {fmtNum(r.k3_esik)} TL</div>}</> },
    { key: 'rol', title: 'Rol', value: r => r.k3_rol ?? '' },
    { key: 'kim', title: 'Onaylayan', value: r => `${r.k3_onaylayanad ?? ''} ${r.k3_onaylayaneposta ?? ''}`, filter: 'text', render: r => r.k3_onaylayanad || r.k3_onaylayaneposta ? <>{r.k3_onaylayanad}<div className="muted small">{r.k3_onaylayaneposta}</div></> : <Badge text="Kişi atanmadı" tone="amber" /> },
    { key: 'du', title: 'Durum', value: r => (r.k3_pasif ? 'Pasif' : 'Aktif'), filter: 'select', render: r => <Badge text={r.k3_pasif ? 'Pasif' : 'Aktif'} tone={r.k3_pasif ? 'grey' : 'green'} /> },
  ];
  const set = (p: Partial<F>) => setEdit(e => e && { ...e, ...p });
  return (
    <div className="page wide">
      <div className="page-head"><div><h1>Onay matrisi</h1><p className="muted small">QP-PUR-002 §8 · QP-SAL-001 §7.2 · aynı seviyedeki kişilerden biri onaylar; hazırlayan kendi belgesini onaylayamaz</p></div>
        <div className="actions"><button className="secondary" disabled={busy} onClick={seed}>Varsayılan kuralları ekle</button><button className="primary" onClick={() => setEdit(empty())}>+ Yeni kural</button></div></div>
      {err && <div className="card err">{err}</div>}
      {edit && <section className="card accent">
        <h2>{edit.id ? 'Kuralı düzenle' : 'Yeni kural'}</h2>
        <Field label="Kural adı"><input value={edit.ad} onChange={e => set({ ad: e.target.value })} /></Field>
        <Field label="Belge tipi"><Choice options={BELGE_TIPI} value={edit.belgetipi} onChange={v => set({ belgetipi: v })} only={[0, 1, 2, 5].map(C)} /></Field>
        <Field label="Koşul"><Choice options={ONAY_KOSUL} value={edit.kosul} onChange={v => set({ kosul: v })} /></Field>
        <div className="grid3">
          <Field label="Seviye (1 = ilk)"><input inputMode="numeric" value={edit.seviye} onChange={e => set({ seviye: e.target.value })} /></Field>
          {edit.kosul === KOSUL.tutar && <Field label="Tutar eşiği (TL)" hint="Belge tutarı bu değerin üstündeyse kural uygulanır"><input inputMode="decimal" value={edit.esik} onChange={e => set({ esik: e.target.value })} /></Field>}
          <Field label="Rol"><input value={edit.rol} placeholder="ör. Kalite Müdürü" onChange={e => set({ rol: e.target.value })} /></Field>
        </div>
        <div className="grid2">
          <Field label="Onaylayan ad soyad" hint="Uygulamaya giriş yapan kullanıcının adıyla aynı yazılmalı"><input value={edit.onaylayanad} onChange={e => set({ onaylayanad: e.target.value })} /></Field>
          <Field label="Onaylayan e-posta / kullanıcı adı" hint="Eşleşme ve onay bildirimi için"><input type="email" value={edit.onaylayaneposta} onChange={e => set({ onaylayaneposta: e.target.value })} /></Field>
        </div>
        <Field label="Not / dayanak"><input value={edit.notlar} onChange={e => set({ notlar: e.target.value })} /></Field>
        <p className="muted small">Kişi atanmamış seviyeyi herkes onaylayabilir; geçmişe UYARI düşer. Aynı seviyeye birden çok kişi eklemek için aynı belge tipi ve seviyeyle ayrı kural açın.</p>
        <div className="actions"><button className="primary" disabled={busy} onClick={save}>Kaydet</button><button className="secondary" onClick={() => setEdit(null)}>Vazgeç</button>
          {edit.id && <button className="link danger" disabled={busy} onClick={() => run(async () => { const r = all.find(x => x.k3_onaymatrisiid === edit.id)!; await update(SET.onaymatrisi, edit.id!, { k3_pasif: !r.k3_pasif }); setEdit(null); await load(); return r.k3_pasif ? 'Kural aktif edildi' : 'Kural pasife alındı'; })}>{all.find(x => x.k3_onaymatrisiid === edit.id)?.k3_pasif ? 'Aktif et' : 'Pasife al'}</button>}</div>
      </section>}
      {!rows && !err && <div className="loading">Yükleniyor…</div>}
      {rows && <>
        <SummaryCards items={[0, 1, 2].map(i => ({ label: BELGE_TIPI[i], value: String(active.filter(r => r.k3_belgetipi === C(i)).length), sub: `${active.filter(r => r.k3_belgetipi === C(i) && !r.k3_onaylayanad && !r.k3_onaylayaneposta).length} kuralda kişi yok`, tone: 'blue' as const }))} />
        <DataGrid rows={all} cols={cols} rowKey={r => r.k3_onaymatrisiid} file="onay-matrisi" search="Kural, rol, kişi ara…"
          onRow={r => setEdit({ id: r.k3_onaymatrisiid, ad: r.k3_ad ?? '', belgetipi: r.k3_belgetipi, seviye: String(r.k3_seviye ?? 1), rol: r.k3_rol ?? '', onaylayanad: r.k3_onaylayanad ?? '', onaylayaneposta: r.k3_onaylayaneposta ?? '', kosul: r.k3_kosul ?? KOSUL.herzaman, esik: sayiYaz(r.k3_esik), notlar: r.k3_notlar ?? '' })} />
      </>}
    </div>
  );
}
