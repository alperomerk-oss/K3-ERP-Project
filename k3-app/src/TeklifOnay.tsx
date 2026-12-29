// Teklif detayındaki onay + müşteriye gönderim paneli (kurallar teklifonaykural.ts / onay.ts).
import { useCallback, useEffect, useState, type CSSProperties } from 'react';
import { C, fmtDate, fmtDateTime, fmtNum, GONDERIM_KANAL, label, openBytes, SET, type Rec } from './data';
import { metinHtml, notifyApprovers, sendMail } from './bildirim';
import { AdminOnay, Badge, Field, useAction } from './ui';
import { PrintArea } from './Labels';
import { appLink, BT, check, current, mailto, nextMails, openMail, parseChain, splitMails, useAdmin, useUser, type Adim } from './onay';
import { sonRet } from './teklifkural';
import { teklifPdf } from './teklifpdf';
import { approveTeklif, checkMail, defaultMail, gonderilebilir, kalemPara, kalemTutari, listSends, onayMetni, onayOzeti, onayTablosu, recordSend, returnTeklif, submitTeklif, TD, teklifKuru, teklifTutari, type Mail } from './teklifonaykural';

export default function TeklifOnay({ t, ks, m, onChanged }: { t: Rec; ks: Rec[]; m?: Rec; onChanged: () => Promise<void> | void }) {
  const u = useUser(), admin = useAdmin(u);
  const { busy, run } = useAction();
  const [note, setNote] = useState('');
  const [notify, setNotify] = useState<Adim[] | null>(null);
  const [mail, setMail] = useState<Mail | null>(null);
  const [sends, setSends] = useState<Rec[]>([]);
  const [print, setPrint] = useState(false);
  const loadSends = useCallback(() => { listSends(t.k3_teklifid).then(setSends).catch(() => setSends([])); }, [t.k3_teklifid]);
  useEffect(loadSends, [loadSends, t.k3_durum]);
  useEffect(() => { if (!print) return; const x = setTimeout(() => { window.print(); setPrint(false); }, 300); return () => clearTimeout(x); }, [print]);
  const d = t.k3_durum;
  const chain = parseChain(t.k3_onayzinciri);
  const cur = current(chain);
  const chk = d === TD.onayda && chain.length && u.name ? check(chain, u, t.k3_hazirlayan) : {};
  const act = (f: () => Promise<unknown>, msg: string) => run(async () => { await f(); await onChanged(); return msg; });

  /** otomatik onay e-postası (Outlook bağlantısı); başarısızsa taslak düğmesi gösterilir */
  const bild = (c: Adim[], hatirlatma = false) => notifyApprovers({ set: SET.teklif, id: t.k3_teklifid, page: 'teklif', belge: `Teklif ${t.k3_teklifno}`, chain: c, belgetipi: BT.teklif, who: u.name, hatirlatma,
    ozet: onayOzeti(t, m, u.name), tablo: onayTablosu(t, ks) });
  /** Müşteri mailine eklenen PDF'in aynısını açar. */
  const pdfGor = () => run(async () => { openBytes(Uint8Array.from(atob(await teklifPdf(t, ks, m)), c => c.charCodeAt(0)), `${t.k3_teklifno}.pdf`); });
  const say = (a: string, b: string) => [a, b].filter(Boolean).join('. ');

  const notifyApprover = async (c: Adim[]) => {
    const link = await appLink('teklif', t.k3_teklifid);
    const a = current(c);
    openMail(mailto(await nextMails(c, BT.teklif), [], `Onay talebi: Teklif ${t.k3_teklifno}`,
      [`Merhaba,`, '', `${t.k3_teklifno} numaralı teklif onayınızı bekliyor.`, '', onayMetni(t, m, ks, u.name), '',
        a ? `Onay seviyesi: ${a.seviye} — ${a.rol}` : '', '', link ? `Uygulamada aç: ${link}` : '', '', u.name].join('\n')));
  };

  const onay = (gerekce?: string) => run(async () => { const r = await approveTeklif(t, m, u, gerekce); const n = r.tamam ? { ok: true, text: '' } : await bild(r.chain); setNotify(n.ok ? null : r.chain); await onChanged(); return say(r.tamam ? 'Onay verildi; teklif onaylandı' : 'Onay verildi', n.text); });

  return (
    <>
      {chain.length > 0 && (d === TD.onayda || d === TD.onaylandi || d === TD.gonderildi || d === TD.kabul) && (
        <section className="card">
          <h3>İç onay</h3>
          <ol className="stepper">{chain.map(a => <li key={a.seviye} className={a.onaylayan ? 'done' : a === cur ? 'now' : ''}>S{a.seviye} · {a.rol}</li>)}</ol>
          <table className="follow"><tbody>{chain.map(a => (
            <tr key={a.seviye}>
              <td><b>Seviye {a.seviye} · {a.rol}</b><div className="muted small">{a.kosullar.join(' · ')}</div></td>
              <td>{a.adaylar.length ? a.adaylar.map(x => x.ad || x.eposta).join(', ') : <span className="muted small">Matriste kişi yok</span>}</td>
              <td>{a.onaylayan ? <><Badge text={`✓ ${a.onaylayan}`} tone="green" /><div className="muted small">{fmtDateTime(a.zaman)}</div>{a.uyari && <div className="warn small">{a.uyari}</div>}</> : <Badge text="Bekliyor" tone={a === cur ? 'amber' : 'grey'} />}</td>
            </tr>))}</tbody></table>
        </section>
      )}

      {d === TD.taslak && sonRet(t.k3_gecmis) && <div className="card"><p className="warn small">Bu teklif reddedildi. Gerekçe: <b>{sonRet(t.k3_gecmis)}</b></p></div>}
      {d === TD.taslak && <div className="actions">
        <button className="primary" disabled={busy} onClick={() => run(async () => { const c = await submitTeklif(t, m, u); const n = await bild(c); setNotify(n.ok ? null : c); await onChanged(); return say('Teklif onaya gönderildi', n.text); })}>Onaya gönder</button>
        <button className="secondary" onClick={() => setPrint(true)}>Teklif formu yazdır</button><button className="secondary" disabled={busy} onClick={pdfGor}>PDF gör</button>
      </div>}
      {notify && d === TD.onayda && <div className="card accent">
        <p className="small">Otomatik e-posta gönderilemedi; taslakla bildirin. Alıcı onay matrisinden okunur; matriste e-posta yoksa taslakta yazın.</p>
        <div className="actions"><button className="secondary" disabled={busy} onClick={() => run(() => notifyApprover(notify))}>Onaylayıcıya e-posta taslağı aç</button><button className="link" onClick={() => setNotify(null)}>Kapat</button></div>
      </div>}

      {d === TD.onayda && <section className="card accent">
        <h3>Onay — seviye {cur?.seviye} · {cur?.rol}</h3>
        {'err' in chk && chk.err && <p className="warn small">{chk.err}</p>}
        {'warn' in chk && chk.warn && <p className="warn small">{chk.warn}</p>}
        <Field label="Red gerekçesi (reddetmek için zorunlu)"><input value={note} onChange={e => setNote(e.target.value)} /></Field>
        <div className="actions">
          <button className="primary" disabled={busy || !!('err' in chk && chk.err)} onClick={() => onay()}>Onayla</button>
          <button className="secondary" disabled={busy} onClick={() => act(() => returnTeklif(t, note, u.name).then(() => setNote('')), 'Teklif reddedildi; düzeltme için taslağa döndü')}>Reddet</button>
          <button className="link" disabled={busy} onClick={() => run(async () => { const n = await bild(chain, true); if (!n.ok) setNotify(chain); return n.text; })}>Onaylayıcıya hatırlat</button>
        </div>
        <AdminOnay admin={admin} busy={busy} ne="Bekleyen bütün onay seviyeleri geçilir, teklif müşteriye gönderilebilir olur." onGec={onay} />
      </section>}

      {d === TD.onaylandi && <div className="actions">
        <button className="primary" disabled={busy} onClick={() => run(async () => { setMail(await defaultMail(t, m, ks, u.name)); })}>Müşteriye gönder…</button>
        <button className="secondary" onClick={() => setPrint(true)}>Teklif formu yazdır</button><button className="secondary" disabled={busy} onClick={pdfGor}>PDF gör</button>
        <button className="link" disabled={busy} onClick={() => act(() => returnTeklif(t, note || 'Gönderim öncesi düzeltme', u.name), 'Taslağa alındı')}>Taslağa geri al</button>
      </div>}

      {sends.length > 0 && <section className="card">
        <h3>Gönderim kayıtları</h3>
        <table className="follow"><tbody>{sends.map(s => (
          <tr key={s.k3_teklifgonderimid}>
            <td><b>{s.k3_kayitno}</b><div className="muted small">{fmtDateTime(s.k3_gonderimzamani)} · {s.k3_gonderen} · r{String(s.k3_revizyon ?? 0).padStart(2, '0')}</div></td>
            <td>{s.k3_kime}{s.k3_cc && <div className="muted small">CC: {s.k3_cc}</div>}</td>
            <td><span className="small">{label(GONDERIM_KANAL, s.k3_kanal)}</span></td>
          </tr>))}</tbody></table>
      </section>}
      {t.k3_gecmis && <details className="card"><summary>Teklif geçmişi</summary><p className="small pre">{t.k3_gecmis}</p></details>}

      {mail && <SendDialog t={t} m={m} mail={mail} setMail={setMail} busy={busy}
        onPdf={pdfGor}
        onSend={kanal => act(async () => {
          const { to, cc } = checkMail(mail, splitMails);
          gonderilebilir(t);
          if (kanal === C(1)) await sendMail({ to, cc, konu: mail.konu.trim(), html: metinHtml(mail.govde), ekler: [{ Name: `${t.k3_teklifno}.pdf`, ContentBytes: await teklifPdf(t, ks, m) }] });
          if (kanal === C(0)) openMail(mailto(to, cc, mail.konu, mail.govde));
          await recordSend(t, m, mail, kanal, to, cc, u.name);
          setMail(null); loadSends();
        }, kanal === C(1) ? `Teklif PDF ekiyle gönderildi → ${mail.to}` : kanal === C(0) ? 'E-posta taslağı açıldı; teklif "Gönderildi" olarak kaydedildi' : 'Gönderim kaydedildi')} />}
      {print && <PrintArea><TeklifPrint t={t} ks={ks} m={m} /></PrintArea>}
    </>
  );
}

/* ---------------------------------------------------------------- gönderim penceresi */
const overlay: CSSProperties = { position: 'fixed', inset: 0, background: 'rgba(15,23,42,.45)', zIndex: 1000, display: 'flex', alignItems: 'flex-start', justifyContent: 'center', padding: '4vh 12px', overflowY: 'auto' };
const box: CSSProperties = { background: 'var(--card, #fff)', borderRadius: 12, padding: 16, width: 'min(720px, 100%)', boxShadow: '0 12px 40px rgba(0,0,0,.25)' };
function SendDialog({ t, m, mail, setMail, busy, onSend, onPdf }: { t: Rec; m?: Rec; mail: Mail; setMail: (m: Mail | null) => void; busy: boolean; onSend: (kanal: number) => void; onPdf: () => void }) {
  const set = (p: Partial<Mail>) => setMail({ ...mail, ...p });
  return (
    <div style={overlay} role="dialog" aria-modal="true" aria-label="Teklifi müşteriye gönder" onClick={e => { if (e.target === e.currentTarget) setMail(null); }}>
      <div style={box}>
        <div className="row-main"><h2 style={{ margin: 0 }}>Teklifi gönder — {t.k3_teklifno}</h2><button className="link" onClick={() => setMail(null)}>Kapat ✕</button></div>
        <p className="muted small">Varsayılan alıcılar müşteri kartından ({m?.k3_kod} {m?.k3_ad}): "teklif alıcısı" işaretli kişiler, yoksa genel e-posta. Birden çok adresi ; ile ayırın.</p>
        {!mail.to.trim() && <p className="warn small">Müşteri kartında teklif alıcısı veya genel e-posta yok. Adresi buraya yazın ya da müşteri kartına ekleyin.</p>}
        <Field label="Kime (To)"><input value={mail.to} onChange={e => set({ to: e.target.value })} /></Field>
        <Field label="CC"><input value={mail.cc} onChange={e => set({ cc: e.target.value })} /></Field>
        <Field label="Konu"><input value={mail.konu} onChange={e => set({ konu: e.target.value })} /></Field>
        <Field label="İleti"><textarea rows={12} value={mail.govde} onChange={e => set({ govde: e.target.value })} /></Field>
        <p className="muted small">Ek: <b>{t.k3_teklifno}.pdf</b> otomatik eklenir. E-posta uygulamanın Outlook bağlantısındaki hesaptan hemen gider. Kendi hesabınızdan göndermek isterseniz taslağı açın; taslağa PDF otomatik eklenemez, "PDF ekini gör" ile açıp kaydeder, siz eklersiniz.</p>
        <div className="actions">
          <button className="primary" disabled={busy} onClick={() => onSend(C(1))}>{busy ? 'Gönderiliyor…' : 'PDF ekiyle gönder'}</button>
          <button className="secondary" disabled={busy} onClick={() => onSend(C(0))}>E-posta taslağını aç ve kaydet</button>
          <button className="secondary" disabled={busy} onClick={onPdf}>PDF ekini gör</button>
          <button className="link" disabled={busy} onClick={() => onSend(C(2))}>Başka kanalla gönderildi olarak kaydet</button>
        </div>
      </div>
    </div>
  );
}

/* ---------------------------------------------------------------- teklif formu (düz PDF; antetli şablon gelince arka plan eklenecek) */
function TeklifPrint({ t, ks, m }: { t: Rec; ks: Rec[]; m?: Rec }) {
  return (
    <div className="traveler">
      <div className="tr-head"><div><b>K3 Kompozit</b><div>Fiyat teklifi</div></div><div style={{ textAlign: 'right' }}><b>{t.k3_teklifno}</b><div>{fmtDate(new Date().toISOString().slice(0, 10))}</div></div></div>
      <table className="tr-grid"><tbody>
        <tr><th style={{ width: '25%' }}>Müşteri</th><td>{m?.k3_ad}</td><th style={{ width: '20%' }}>Geçerlilik</th><td>{fmtDate(t.k3_gecerlilik)}</td></tr>
        <tr><th>Ödeme şartı</th><td colSpan={3} className="pre">{t.k3_odemesarti}</td></tr>
        {t.k3_sevksarti && <tr><th>Sevkiyat şartı</th><td colSpan={3} className="pre">{t.k3_sevksarti}</td></tr>}
      </tbody></table>
      <table className="tr-grid">
        <thead><tr><th>Satır</th><th>Müşteri parça no</th><th>Miktar</th><th>Birim fiyat</th><th>Tutar</th><th>Sevkiyat termini</th></tr></thead>
        <tbody>{ks.map(k => <tr key={k.k3_teklifkalemiid}><td>{k.k3_satir}</td><td>{k.k3_musteriparcano}</td><td>{fmtNum(k.k3_miktar)}</td><td>{fmtNum(k.k3_birimfiyat)} {kalemPara(k, t)}</td><td>{kalemTutari(k, t).metin}{kalemTutari(k, t).ana && <div>({kalemTutari(k, t).ana})</div>}</td><td>{fmtDate(k.k3_termin)}</td></tr>)}
          <tr><th colSpan={4} style={{ textAlign: 'right' }}>Toplam</th><th colSpan={2}>{teklifTutari(t)}</th></tr></tbody>
      </table>
      {teklifKuru(t) && <p>Kur: {teklifKuru(t)}</p>}
      <p className="tr-foot">Onay: {t.k3_onaylayan ?? '—'} {t.k3_onayzamani ? `· ${fmtDateTime(t.k3_onayzamani)}` : ''} · Yazdırma: {new Date().toLocaleString('tr-TR')}</p>
    </div>
  );
}
