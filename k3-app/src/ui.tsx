import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { getContext } from '@microsoft/power-apps/app';
import JsBarcode from 'jsbarcode';
import { listAll, ODEME_SARTI, SET, type Rec } from './data';
import { eslesenAlanlar } from './alan';
import { virgulle } from './ihtiyac';

// ---------- messages ----------
type Msg = { kind: 'ok' | 'err'; text: string } | null;
const MsgCtx = createContext<(m: Msg) => void>(() => {});
/** `sayfa`: değişince ekrandaki hata silinir (başka sayfanın hatası yanıltmasın); başarı mesajı kendi süresince kalır. */
export function MsgProvider({ sayfa, children }: { sayfa: number; children: ReactNode }) {
  const [msg, setMsg] = useState<Msg>(null);
  useEffect(() => { if (msg?.kind === 'ok') { const t = setTimeout(() => setMsg(null), 3500); return () => clearTimeout(t); } }, [msg]);
  useEffect(() => { setMsg(m => (m?.kind === 'err' ? null : m)); }, [sayfa]);
  return (
    <MsgCtx.Provider value={setMsg}>
      {children}
      {msg && <div className={`toast ${msg.kind}`} role={msg.kind === 'err' ? 'alert' : 'status'}><span>{msg.text}</span><button onClick={() => setMsg(null)} aria-label="Bildirimi kapat">✕</button></div>}
    </MsgCtx.Provider>
  );
}
export const useMsg = () => useContext(MsgCtx);

/** Hata mesajında adı geçen alanları kırmızı yapar, ilkine kaydırır ve odaklanır. Satırlı alanlar `data-satir` taşıyan kutudan tanınır. */
export function alanaGit(mesaj: string) {
  const els = [...document.querySelectorAll<HTMLElement>('.field, [data-alan]')].filter(e => e.offsetParent !== null);
  const idx = eslesenAlanlar(mesaj, els.map(e => {
    const s = e.closest<HTMLElement>('[data-satir]')?.dataset.satir;
    return { ad: e.dataset.alan ?? e.querySelector(':scope > span')?.textContent ?? '', satir: s ? Number(s) : undefined };
  }));
  idx.forEach(i => els[i].classList.add('hata'));
  const ilk = els[idx[0]];
  if (!ilk) return;
  ilk.scrollIntoView({ behavior: 'smooth', block: 'center' });
  (ilk.matches('input, select, textarea') ? ilk : ilk.querySelector<HTMLElement>('input, select, textarea, button'))?.focus({ preventScroll: true });
}
const hataTemizle = (kok: ParentNode = document) => kok.querySelectorAll('.hata').forEach(e => e.classList.remove('hata'));
// Alan düzeltilince kırmızı kalkar.
for (const t of ['input', 'change', 'click']) document.addEventListener(t, e => { const f = (e.target as HTMLElement).closest?.('.hata'); if (f && (t !== 'click' || (e.target as HTMLElement).closest('.choice, .yesno, .chips'))) f.classList.remove('hata'); });
// Ondalık alandan çıkınca nokta virgüle döner. Ölçüm alanlarında (FQC, FAI, kür, sıcaklık, CoA) nokta ondalıktır: onlar `data-nokta` taşır.
document.addEventListener('focusout', e => {
  const i = e.target;
  if (!(i instanceof HTMLInputElement) || i.inputMode !== 'decimal' || i.dataset.nokta != null) return;
  const v = virgulle(i.value);
  if (v === i.value) return;
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(i, v); // React değişikliği görsün
  i.dispatchEvent(new Event('input', { bubbles: true }));
}, true);

/** Runs an async action with busy state and error toast. Hata bir alanı anlatıyorsa o alana gider. */
export function useAction() {
  const say = useMsg();
  const [busy, setBusy] = useState(false);
  const run = useCallback(async (fn: () => Promise<void | string>) => {
    setBusy(true); say(null); hataTemizle(); // önceki işlemin hatası ekranda kalmasın
    try { const ok = await fn(); if (ok) say({ kind: 'ok', text: ok }); }
    catch (e) { const text = (e as Error).message; console.error(e); say({ kind: 'err', text }); setTimeout(() => alanaGit(text), 60); }
    finally { setBusy(false); }
  }, [say]);
  return { busy, run };
}

// ---------- master data ----------
export type Masters = { musteri: Rec[]; tedarikci: Rec[]; malzeme: Rec[]; byId: Map<string, Rec>; reload: () => void };
const MastersCtx = createContext<Masters | null>(null);
export function MastersProvider({ children }: { children: ReactNode }) {
  const [m, setM] = useState<Omit<Masters, 'reload'> | null>(null);
  const [err, setErr] = useState('');
  const load = useCallback(() => {
    Promise.all([
      listAll(SET.musteri, { select: ['k3_musteriid', 'k3_ad', 'k3_kod', 'k3_sonlot', 'k3_durum', 'k3_parabirimi', 'k3_odemesarti'], orderBy: ['k3_kod asc'] }),
      listAll(SET.tedarikci, { select: ['k3_tedarikciid', 'k3_ad', 'k3_kod', 'k3_onaydurumu'], orderBy: ['k3_ad asc'] }),
      listAll(SET.malzeme, { select: ['k3_malzemeid', 'k3_kod', 'k3_ad', 'k3_birim', 'k3_depolamasarti', 'k3_rafomruzorunlu', 'k3_outtimelimitsaat', 'k3_sartname', 'k3_uretici', 'k3_ureticiurunkodu', 'k3_minstok', 'k3_pasif'], orderBy: ['k3_ad asc'] }),
    ]).then(([musteri, tedarikci, malzeme]) => {
      const byId = new Map<string, Rec>();
      musteri.forEach(r => byId.set(r.k3_musteriid, r)); tedarikci.forEach(r => byId.set(r.k3_tedarikciid, r)); malzeme.forEach(r => byId.set(r.k3_malzemeid, r));
      setM({ musteri, tedarikci, malzeme, byId });
    }).catch(e => setErr((e as Error).message));
  }, []);
  useEffect(load, [load]);
  if (err) return <div className="page"><div className="card err">Ana veriler yüklenemedi: {err}</div></div>;
  if (!m) return <div className="page"><div className="loading">Yükleniyor…</div></div>;
  return <MastersCtx.Provider value={{ ...m, reload: load }}>{children}</MastersCtx.Provider>;
}
export const useMasters = () => useContext(MastersCtx)!;

// ---------- small components ----------
/** Ekran verisi beklenirken gösterilir. Okuma hata verirse (yakalanmamış `load()`) beklemeyi bırakıp nedenini yazar. */
export function Yukleniyor({ satir }: { satir?: boolean }) {
  const [err, setErr] = useState('');
  useEffect(() => {
    const h = (e: PromiseRejectionEvent) => setErr(String((e.reason as Error)?.message ?? e.reason));
    window.addEventListener('unhandledrejection', h);
    return () => window.removeEventListener('unhandledrejection', h);
  }, []);
  const ic = err ? <div className="card err">Veriler okunamadı: {err}<div className="small">Bağlantınızı kontrol edip soldaki menüden ekranı yeniden açın.</div></div> : <div className="loading">Yükleniyor…</div>;
  return satir ? ic : <div className="page">{ic}</div>;
}
export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return <label className="field"><span>{label}</span>{children}{hint && <small>{hint}</small>}</label>;
}
/** `kapali`: listede görünür ama seçilemez; nedeni `alt`ta yazılır. */
export type Secenek = { id: string; ad: string; alt?: string; kapali?: boolean };
const kucuk = (s: string) => s.toLocaleLowerCase('tr');
/** Yazdıkça süzen seçim listesi (uzun `<select>` yerine). `serbest`: listede olmayan yazı da değer olur (ör. yeni parça no). */
export function Ara({ secenekler, value, onChange, disabled, serbest, placeholder }: { secenekler: Secenek[]; value: string; onChange: (id: string) => void; disabled?: boolean; serbest?: boolean; placeholder?: string }) {
  const [q, setQ] = useState<string | null>(null); // null: liste kapalı
  const [yazdi, setYazdi] = useState(false);
  const [sira, setSira] = useState(0);
  const liste = useRef<HTMLDivElement>(null);
  const secili = secenekler.find(s => s.id === value);
  const gorunen = secili?.ad ?? (serbest ? value : '');
  const kelimeler = yazdi && q ? kucuk(q).split(/\s+/).filter(Boolean) : [];
  const uygun = secenekler.filter(s => { const t = kucuk(`${s.ad} ${s.alt ?? ''}`); return kelimeler.every(k => t.includes(k)); });
  const goster = uygun.slice(0, 100);
  const kapat = () => { setQ(null); setYazdi(false); };
  const sec = (s: Secenek) => { if (s.kapali) return; onChange(s.id); kapat(); };
  useEffect(() => { liste.current?.children[sira]?.scrollIntoView({ block: 'nearest' }); }, [sira]);
  return (
    <div className="ara">
      <input role="combobox" aria-expanded={q != null} autoComplete="off" disabled={disabled} placeholder={placeholder ?? 'Yazın veya listeden seçin'} value={q ?? gorunen}
        onFocus={e => { setQ(gorunen); setYazdi(false); setSira(0); e.target.select(); }} onClick={() => { if (q == null) setQ(gorunen); }}
        onChange={e => { const v = e.target.value; setQ(v); setYazdi(true); setSira(0); if (serbest) onChange(v); else if (!v) onChange(''); }}
        onBlur={kapat}
        onKeyDown={e => {
          if (e.key === 'Escape') return kapat();
          if (q == null) { if (e.key === 'ArrowDown') setQ(gorunen); return; }
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); setSira(s => Math.max(0, Math.min(goster.length - 1, s + (e.key === 'ArrowDown' ? 1 : -1)))); }
          else if (e.key === 'Enter') { e.preventDefault(); if (yazdi && goster[sira]) sec(goster[sira]); else kapat(); }
        }} />
      {q != null && !disabled && (goster.length > 0 || !serbest) && <div className="ara-liste" role="listbox" ref={liste} onMouseDown={e => e.preventDefault()}>
        {goster.map((s, i) => <button type="button" role="option" aria-selected={s.id === value} tabIndex={-1} key={s.id} disabled={s.kapali} className={i === sira ? 'on' : ''} onClick={e => { e.preventDefault(); sec(s); }}>{s.ad}{s.alt && <small>{s.alt}</small>}</button>)}
        {!goster.length && <p className="muted small">Eşleşen kayıt yok</p>}
        {uygun.length > goster.length && <p className="muted small">{uygun.length - goster.length} kayıt daha var; yazarak daraltın</p>}
      </div>}
    </div>
  );
}
/** Malzeme / müşteri / tedarikçi kayıtlarından seçenek listesi. */
export const kodluSecenek = (rs: Rec[], id: string): Secenek[] => rs.map(r => ({ id: r[id], ad: [r.k3_kod, r.k3_ad].filter(Boolean).join(' · ') }));
/** Ödeme şartı gün sayısı olarak seçilir. Eski serbest metin, değiştirilene kadar korunur. */
export function OdemeSarti({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return <select value={value} onChange={e => onChange(e.target.value)}><option value="">—</option>{value && !ODEME_SARTI.includes(value) && <option value={value}>{value}</option>}{ODEME_SARTI.map(o => <option key={o} value={o}>{o}</option>)}</select>;
}
/** Yalnız admin kullanıcıya görünür: gerekçe yazıp bekleyen kişi onaylarını geçer. */
export function AdminOnay({ admin, busy, ne, onGec }: { admin: boolean; busy: boolean; ne: string; onGec: (gerekce: string) => void }) {
  const [g, setG] = useState('');
  if (!admin) return null;
  return <details className="admin"><summary>Admin olarak ilerlet</summary>
    <p className="muted small">{ne} Geçmişe adınız, zaman ve gerekçeyle "ADMİN" olarak yazılır.</p>
    <Field label="Admin gerekçesi"><input value={g} onChange={e => setG(e.target.value)} /></Field>
    <button type="button" className="secondary" disabled={busy} onClick={() => onGec(g)}>Onay beklemeden ilerlet</button>
  </details>;
}
/** `only`: encoded values to offer, in display order (default: all options in order). */
export function Choice({ options, value, onChange, only }: { options: string[]; value?: number; onChange: (v: number) => void; only?: number[] }) {
  const vals = only ?? options.map((_, i) => 313000000 + i);
  return (
    <div className="choice">
      {vals.map(v => (
        <button type="button" key={v} className={value === v ? 'on' : ''} onClick={() => onChange(v)}>{options[v - 313000000]}</button>
      ))}
    </div>
  );
}
export function YesNo({ value, onChange, yes = 'Uygun', no = 'Uygun değil' }: { value?: boolean; onChange: (v: boolean) => void; yes?: string; no?: string }) {
  return (
    <div className="yesno">
      <button type="button" className={value === true ? 'on yes' : ''} onClick={() => onChange(true)}>✓ {yes}</button>
      <button type="button" className={value === false ? 'on no' : ''} onClick={() => onChange(false)}>✕ {no}</button>
    </div>
  );
}
export function Badge({ text, tone = 'grey' }: { text: string; tone?: 'grey' | 'green' | 'red' | 'amber' | 'blue' }) {
  return <span className={`badge ${tone}`}>{text}</span>;
}
export function Barcode({ value, height = 42 }: { value: string; height?: number }) {
  const ref = useRef<SVGSVGElement>(null);
  useEffect(() => { if (ref.current) JsBarcode(ref.current, value, { format: 'CODE128', displayValue: false, height, margin: 0, width: 1.6 }); }, [value, height]);
  return <svg ref={ref} className="barcode" />;
}
/** Searchable list of big buttons; used for customer / PO pickers. */
export function Picker<T>({ items, text, sub, onPick, placeholder }: { items: T[]; text: (t: T) => string; sub?: (t: T) => string; onPick: (t: T) => void; placeholder: string }) {
  const [q, setQ] = useState('');
  const ql = q.toLocaleLowerCase('tr');
  const shown = items.filter(i => (text(i) + ' ' + (sub?.(i) ?? '')).toLocaleLowerCase('tr').includes(ql));
  return (
    <div className="picker">
      <input autoFocus placeholder={placeholder} value={q} onChange={e => setQ(e.target.value)}
        onKeyDown={e => { if (e.key === 'Enter' && shown.length === 1) onPick(shown[0]); }} />
      <div className="picker-list">
        {shown.map((i, k) => (
          <button type="button" key={k} onClick={() => onPick(i)}><b>{text(i)}</b>{sub && <span>{sub(i)}</span>}</button>
        ))}
        {!shown.length && <p className="muted">Sonuç yok</p>}
      </div>
    </div>
  );
}

// ---------- signed-in user (for operator / approver fields) ----------
let mePromise: Promise<string> | null = null;
export function useMe() {
  const [n, setN] = useState('');
  useEffect(() => {
    (mePromise ??= getContext().then(c => c.user?.fullName || c.user?.userPrincipalName || 'Kullanıcı').catch(() => 'Kullanıcı')).then(setN);
  }, []);
  return n;
}
