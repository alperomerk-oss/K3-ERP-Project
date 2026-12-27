import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { getContext } from '@microsoft/power-apps/app';
import JsBarcode from 'jsbarcode';
import { listAll, SET, type Rec } from './data';

// ---------- messages ----------
type Msg = { kind: 'ok' | 'err'; text: string } | null;
const MsgCtx = createContext<(m: Msg) => void>(() => {});
export function MsgProvider({ children }: { children: ReactNode }) {
  const [msg, setMsg] = useState<Msg>(null);
  useEffect(() => { if (msg?.kind === 'ok') { const t = setTimeout(() => setMsg(null), 3500); return () => clearTimeout(t); } }, [msg]);
  return (
    <MsgCtx.Provider value={setMsg}>
      {children}
      {msg && <div className={`toast ${msg.kind}`} role="status" onClick={() => setMsg(null)}>{msg.text}</div>}
    </MsgCtx.Provider>
  );
}
export const useMsg = () => useContext(MsgCtx);

/** Runs an async action with busy state and error toast. */
export function useAction() {
  const say = useMsg();
  const [busy, setBusy] = useState(false);
  const run = useCallback(async (fn: () => Promise<void | string>) => {
    setBusy(true); say(null); // önceki işlemin hatası ekranda kalmasın
    try { const ok = await fn(); if (ok) say({ kind: 'ok', text: ok }); }
    catch (e) { console.error(e); say({ kind: 'err', text: (e as Error).message }); }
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
