// Onay matrisi: belge tipi başına TEK onay akışı. Bütün seviyeler, koşulları ve onaylayanları aynı kayıtta düzenlenir; ikinci bir akış açılamaz.
// Kurallar onay.ts ve zincir.ts'de. Eski ayrı kurallar (akış kaydı yokken) tek akış olarak okunur; akış kaydedilince pasife alınır.
import { useCallback, useEffect, useState } from 'react';
import { BELGE_TIPI, C, create, label, list, ONAY_KOSUL, SET, update, type Rec } from './data';
import { Badge, Field, useAction } from './ui';
import { sayiOku, sayiYaz } from './ihtiyac';
import { BT, KOSUL, kosulMetni, KOSULLAR, MAIL_RE, VARSAYILAN } from './onay';
import { akisMi, akisOku, type Kosul, type Seviye } from './zincir';

type Kisi = { ad: string; eposta: string };
type Satir = { rol: string; kosullar: number[]; esik: string; kisiler: Kisi[] };
type F = { bt: number; sayi: string; seviyeler: Satir[]; notlar: string };
const SIRA = [BT.teklif, BT.sat, BT.sa, BT.bom, BT.admin];
const AZAMI = 9;
const bosKisi = (): Kisi => ({ ad: '', eposta: '' });
const bosSatir = (): Satir => ({ rol: '', kosullar: [KOSUL.herzaman], esik: '', kisiler: [bosKisi()] });
const satirYap = (s: Omit<Seviye, 'kisiler'> & { kisiler?: Kisi[] }): Satir => ({ rol: s.rol, kosullar: s.kosullar.map(k => k.kosul), esik: sayiYaz(s.kosullar.find(k => k.kosul === KOSUL.tutar)?.esik), kisiler: s.kisiler?.length ? s.kisiler : [bosKisi()] });
const kisiAdi = (k: Kisi) => k.ad || k.eposta;

export default function OnayMatrisi() {
  const { busy, run } = useAction();
  const [rows, setRows] = useState<Rec[] | null>(null);
  const [edit, setEdit] = useState<F | null>(null);
  const [err, setErr] = useState('');
  const load = useCallback(() => list(SET.onaymatrisi, { orderBy: ['k3_belgetipi asc', 'k3_seviye asc'] }).then(setRows).catch(e => setErr(e.message)), []);
  useEffect(() => { load(); }, [load]);
  const kayitlar = (bt: number) => (rows ?? []).filter(r => r.k3_belgetipi === bt);
  const kayitNotu = (bt: number) => kayitlar(bt).find(akisMi)?.k3_notlar as string | undefined;

  const duzenle = (bt: number) => {
    const s = akisOku(kayitlar(bt)), v = VARSAYILAN[bt];
    const seviyeler = (s.length ? s : v.seviyeler).map(satirYap);
    // admin tek seviyedir: eski kayıtlarda birden çoksa kişiler birleştirilir
    const son = bt === BT.admin ? [{ ...seviyeler[0], kisiler: seviyeler.flatMap(x => x.kisiler) }] : seviyeler;
    setEdit({ bt, sayi: String(son.length), seviyeler: son, notlar: kayitNotu(bt) ?? v.not });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };
  const set = (p: Partial<F>) => setEdit(e => e && { ...e, ...p });
  const satir = (i: number, p: Partial<Satir>) => set({ seviyeler: edit!.seviyeler.map((s, j) => (j === i ? { ...s, ...p } : s)) });
  const kisi = (i: number, j: number, p: Partial<Kisi>) => satir(i, { kisiler: edit!.seviyeler[i].kisiler.map((k, n) => (n === j ? { ...k, ...p } : k)) });
  const sayiDegis = (v: string) => {
    const n = Number(v), var_ = edit!.seviyeler;
    set({ sayi: v, ...(n > var_.length ? { seviyeler: [...var_, ...Array.from({ length: n - var_.length }, bosSatir)] } : {}) });
  };
  const gorunen = edit ? edit.seviyeler.slice(0, Math.max(1, Number(edit.sayi) || 1)) : [];
  const kaldir = (i: number) => { const s = gorunen.filter((_, j) => j !== i); set({ seviyeler: s, sayi: String(s.length) }); };
  const yukari = (i: number) => { const s = [...edit!.seviyeler]; [s[i - 1], s[i]] = [s[i], s[i - 1]]; set({ seviyeler: s }); };
  /** "Her zaman" tek başına durur; diğer koşullar birlikte seçilebilir (biri sağlanırsa seviye uygulanır). */
  const kosulSec = (i: number, k: number) => {
    const x = edit!.seviyeler[i].kosullar, y = k === KOSUL.herzaman ? [k] : x.includes(k) ? x.filter(z => z !== k) : [...x.filter(z => z !== KOSUL.herzaman), k];
    satir(i, { kosullar: y.length ? y : [KOSUL.herzaman] });
  };

  const save = () => run(async () => {
    const f = edit!, admin = f.bt === BT.admin, n = Number(f.sayi);
    if (!Number.isInteger(n) || n < 1 || n > AZAMI) throw new Error(`Onay seviyesi sayısı 1–${AZAMI} arası olmalı.`);
    const akis: Seviye[] = f.seviyeler.slice(0, n).map((s, i) => {
      const no = admin ? 'Admin' : `Seviye ${i + 1}`;
      const kisiler = s.kisiler.map(k => ({ ad: k.ad.trim(), eposta: k.eposta.trim() })).filter(kisiAdi);
      kisiler.forEach((k, j) => {
        if (k.eposta && !MAIL_RE.test(k.eposta)) throw new Error(`${no} e-posta: "${k.eposta}" e-posta biçiminde değil.`);
        if (kisiler.some((o, z) => z < j && ((k.eposta && o.eposta.toLowerCase() === k.eposta.toLowerCase()) || (!k.eposta && o.ad.toLocaleLowerCase('tr') === k.ad.toLocaleLowerCase('tr'))))) throw new Error(`${no}: ${kisiAdi(k)} iki kez yazılmış.`);
      });
      if (!admin && !s.rol.trim() && !kisiler.length) throw new Error(`${no} rol veya onaylayan zorunlu.`);
      const kosullar: Kosul[] = admin ? [{ kosul: KOSUL.herzaman }] : s.kosullar.map(k => {
        if (k !== KOSUL.tutar) return { kosul: k };
        const esik = sayiOku(s.esik, `${no} tutar eşiği`);
        if (esik == null || esik < 0) throw new Error(`${no} tutar eşiği zorunlu.`);
        return { kosul: k, esik };
      });
      return { rol: admin ? 'Admin' : s.rol.trim(), kosullar, kisiler };
    });
    if (!akis.some(s => s.kosullar.some(k => k.kosul === KOSUL.herzaman))) throw new Error('En az bir seviyenin koşulu "Her zaman" olmalı; yoksa hiçbir koşula uymayan belge onaysız kalır.');
    const json = JSON.stringify(akis);
    if (json.length > 4000) throw new Error('Akış kayda sığmıyor; yedek onaylayan sayısını azaltın.');
    const eski = kayitlar(f.bt), var_ = eski.filter(akisMi).sort((a, b) => String(b.modifiedon).localeCompare(String(a.modifiedon)))[0], ilk = akis[0].kisiler[0];
    const b = { k3_ad: `${label(BELGE_TIPI, f.bt)} onay akışı`, k3_belgetipi: f.bt, k3_seviye: 1, k3_kosul: KOSUL.herzaman, k3_esik: null, k3_rol: akis[0].rol || null,
      k3_onaylayanad: ilk?.ad || null, k3_onaylayaneposta: ilk?.eposta || null, k3_onaylayanlar: json, k3_notlar: f.notlar.trim() || null, k3_pasif: false };
    if (var_) await update(SET.onaymatrisi, var_.k3_onaymatrisiid, b); else await create(SET.onaymatrisi, b);
    for (const r of eski) if (r !== var_ && !r.k3_pasif) await update(SET.onaymatrisi, r.k3_onaymatrisiid, { k3_pasif: true });
    setEdit(null); await load();
    return `${label(BELGE_TIPI, f.bt)} onay akışı kaydedildi`;
  });

  const admin = edit?.bt === BT.admin;
  return (
    <div className="page wide">
      <div className="page-head"><div><h1>Onay matrisi</h1><p className="muted small">Her belgenin tek onay akışı vardır. Seviyeler sırayla onaylar; hazırlayan kendi belgesini onaylayamaz. QP-PUR-002 §8 · QP-SAL-001 §7.2</p></div></div>
      {err && <div className="card err">{err}</div>}
      {edit && <section className="card accent">
        <h2>{label(BELGE_TIPI, edit.bt)}: onay akışı</h2>
        {admin
          ? <p className="warn small">Buradaki kişiler teklif, SAT, SA, BOM, G1, G2, FAI, FQC ve sevkiyat onaylarını beklemeden ilerletebilir. Her geçiş gerekçesiyle belgenin geçmişine yazılır. Eksik bilgi ve yetersiz stok kontrolleri admin için de geçerlidir.</p>
          : <Field label="Onay seviyesi sayısı" hint="Girdiğiniz sayı kadar seviye aşağıda açılır"><input inputMode="numeric" value={edit.sayi} onChange={e => sayiDegis(e.target.value.replace(/[^1-9]/g, '').slice(0, 1))} /></Field>}
        {gorunen.map((s, i) => <div className="card line" key={i}>
          {!admin && <>
            <div className="line-head"><b>Seviye {i + 1}</b><div>{i > 0 && <button className="link" onClick={() => yukari(i)}>Yukarı taşı</button>}{' '}{gorunen.length > 1 && <button className="link danger" onClick={() => kaldir(i)}>Kaldır</button>}</div></div>
            <Field label={`Seviye ${i + 1} rol`}><input value={s.rol} placeholder="ör. Kalite Müdürü" onChange={e => satir(i, { rol: e.target.value })} /></Field>
            <div className="field"><span>Ne zaman gerekir?</span>
              <div className="chips">{[KOSUL.herzaman, ...KOSULLAR[edit.bt]].map(k => <button key={k} type="button" className={s.kosullar.includes(k) ? 'on' : ''} onClick={() => kosulSec(i, k)}>{ONAY_KOSUL[k - C(0)]}</button>)}</div>
              {s.kosullar.length > 1 && <small>Seçilen koşullardan biri sağlanırsa bu seviye onaylar.</small>}</div>
            {s.kosullar.includes(KOSUL.tutar) && <Field label={`Seviye ${i + 1} tutar eşiği (TL)`} hint="Belgenin TL karşılığı bu değerin üstündeyse"><input inputMode="decimal" value={s.esik} onChange={e => satir(i, { esik: e.target.value })} /></Field>}
          </>}
          {s.kisiler.map((k, j) => { const ne = admin ? `Admin ${j + 1}` : j ? `Seviye ${i + 1} yedek ${j}` : `Seviye ${i + 1} onaylayan`; return <div className="grid2" key={j}>
            <Field label={`${ne} ad soyad`} hint={!i && !j ? 'Uygulamaya giriş yapan kullanıcının adıyla aynı yazılmalı' : undefined}><input value={k.ad} onChange={e => kisi(i, j, { ad: e.target.value })} /></Field>
            <Field label={`${ne} e-posta`} hint={!i && !j ? 'Eşleşme ve onay bildirimi için' : undefined}><input type="email" value={k.eposta} onChange={e => kisi(i, j, { eposta: e.target.value })} /></Field>
          </div>; })}
          <div className="actions"><button className="link" onClick={() => satir(i, { kisiler: [...s.kisiler, bosKisi()] })}>{admin ? '+ Admin ekle' : '+ Yedek onaylayan ekle'}</button>
            {s.kisiler.length > 1 && <button className="link danger" onClick={() => satir(i, { kisiler: s.kisiler.slice(0, -1) })}>Son kişiyi kaldır</button>}</div>
        </div>)}
        <Field label="Not / dayanak"><input value={edit.notlar} onChange={e => set({ notlar: e.target.value })} /></Field>
        {!admin && <p className="muted small">Seviye 1 onaylayınca e-posta seviye 2'ye gider. Yedek yazılmışsa o seviyede birinin onayı yeter. Kişi yazılmayan seviyeyi herkes onaylayabilir ve geçmişe UYARI düşer. Değişiklik, bundan sonra onaya gönderilen belgelerde geçerlidir; onayda bekleyenler gönderildikleri akışla devam eder.</p>}
        <div className="actions"><button className="primary" disabled={busy} onClick={save}>Kaydet</button><button className="secondary" onClick={() => setEdit(null)}>Vazgeç</button></div>
      </section>}
      {!rows && !err && <div className="loading">Yükleniyor…</div>}
      {rows && SIRA.map(bt => {
        const s = akisOku(kayitlar(bt)), kisisiz = s.filter(x => !x.kisiler.length).length, adm = bt === BT.admin;
        return <section className="card" key={bt}>
          <div className="line-head"><h2>{label(BELGE_TIPI, bt)}</h2><div>
            {!s.length ? <Badge text={adm ? 'Admin yok' : 'Akış tanımlı değil'} tone={adm ? 'grey' : 'red'} /> : kisisiz ? <Badge text={adm ? 'Admin yok' : `${kisisiz} seviyede kişi yok`} tone="amber" /> : <Badge text={adm ? `${s.flatMap(x => x.kisiler).length} kişi` : `${s.length} seviye`} tone="green" />}{' '}
            <button className="secondary" onClick={() => duzenle(bt)}>{s.length ? 'Düzenle' : 'Tanımla'}</button></div></div>
          {adm ? s.flatMap(x => x.kisiler).map((k, i) => <div key={i}>{k.ad || k.eposta} {k.ad && <span className="muted small">{k.eposta}</span>}</div>)
            : s.length > 0 && <div className="table-wrap"><table>
              <thead><tr><th>Seviye</th><th>Rol</th><th>Ne zaman gerekir</th><th>Onaylayan</th></tr></thead>
              <tbody>{s.map((x, i) => <tr key={i}><td>{i + 1}</td><td style={{ whiteSpace: 'normal' }}><b>{x.rol}</b></td><td style={{ whiteSpace: 'normal' }}>{x.kosullar.map((k, j) => <div key={j}>{j > 0 && 'veya '}{kosulMetni(k)}</div>)}</td>
                <td style={{ whiteSpace: 'normal' }}>{x.kisiler.length ? x.kisiler.map((k, j) => <div key={j}>{j > 0 && <span className="muted">yedek: </span>}{k.ad || k.eposta}{k.ad && <div className="muted small" style={{ overflowWrap: 'anywhere' }}>{k.eposta}</div>}</div>) : <Badge text="Kişi atanmadı" tone="amber" />}</td></tr>)}</tbody>
            </table></div>}
          {kayitNotu(bt) && <p className="muted small">{kayitNotu(bt)}</p>}
        </section>;
      })}
    </div>
  );
}
