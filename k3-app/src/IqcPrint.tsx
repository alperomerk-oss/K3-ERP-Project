// Printable, filled copies of the receiving forms for wet signatures (A4):
// FR-QMS-007 r01 "Girdi muayene ve kabul formu" laid out like the QMS template (header block, A–E, checkboxes),
// and the incoming documents (CoC per FR-QMS-013 fields, SDS/MSDS, CoA) with K3 verification and signature boxes.
import { Fragment } from 'react';
import { BIRIM, C, fmtDate, fmtDateTime, fmtNum, GB_TUR, label, ref, TESLIM_TIPI, type Rec } from './data';
import { BELGE_ROWS, FORMS, GB, GHS, lotOf, parseJson, type BelgeKontrol, type DocData, type Receipt, type TestRow } from './iqc';
import logo from './assets/k3-logo.png?inline';

const box = (on: boolean, t: string) => <span className="pf-box">{on ? '☒' : '☐'} {t}</span>;
const sigCell = (title: string, who?: string, when?: string) => (
  <td className="pf-sig"><b>{title}</b><div>İsim: {who ?? ''}</div><div>İmza:</div><div>Tarih: {when ? fmtDate(when.slice(0, 10)) : ''}</div></td>
);

/** Header block of the QMS templates: logo | title | Belge No / Rev No / Tarih / Kayıt no. */
export function FormHead({ title, no, rev, date, rec }: { title: string; no: string; rev: string; date: string; rec?: string }) {
  return (
    <table className="pf-head"><tbody><tr>
      <td className="pf-logo"><img src={logo} alt="K3" /></td>
      <td className="pf-title">{title}</td>
      <td className="pf-meta"><div><span>Belge No:</span> {no}</div><div><span>Rev No:</span> {rev}</div><div><span>Tarih:</span> {date}</div>{rec && <div><span>Kayıt no:</span> <b>{rec}</b></div>}</td>
    </tr></tbody></table>
  );
}

/* ------------------------------------------------------------ FR-QMS-007 r01 */
export function Fr007Print({ d, byId }: { d: Receipt; byId: Map<string, Rec> }) {
  const mk = d.mk, bk = parseJson<BelgeKontrol>(mk.k3_belgekontrol, {});
  const ted = byId.get(ref(mk, 'k3_tedarikci') ?? '');
  const H = (t: string) => <div className="pf-sec">{t}</div>;
  const eksik = BELGE_ROWS.filter(r => bk[r.key]?.m === 'H' || (bk[r.key]?.m === 'E' && bk[r.key]?.u === false));
  return (
    <div className="traveler pform">
      <FormHead title="Girdi Muayene ve Kabul Formu" no="FR-QMS-007" rev="01" date="07.10.2026" rec={mk.k3_iqcno} />
      {H('A.  TESLİMAT BİLGİLERİ')}
      <table className="tr-grid"><tbody>
        <tr><th>Tarih – Saat:</th><td>{fmtDateTime(mk.k3_kabulzamani)}</td><th>Teslim Alan:</th><td>{mk.k3_teslimalan}</td><th>Tedarikçi Firma:</th><td>{ted?.k3_ad}</td></tr>
        <tr><th>Sipariş No (PO):</th><td>{d.sa?.k3_sano}</td><th>İrsaliye No:</th><td>{mk.k3_irsaliyeno}</td><th>Teslimat Tipi:</th><td>{label(TESLIM_TIPI, mk.k3_teslimtipi)}</td></tr>
        <tr><td colSpan={6}>{TESLIM_TIPI.map((t, i) => <span key={t}>{box(mk.k3_teslimtipi === C(i), t)} </span>)}</td></tr>
      </tbody></table>
      {H('B.  GİRDİ MUAYENE TABLOSU')}
      <table className="tr-grid pf-small" style={{ tableLayout: 'fixed', width: '100%' }}>
        <colgroup><col style={{ width: '6mm' }} /><col style={{ width: '29mm' }} /><col style={{ width: '16mm' }} /><col style={{ width: '25mm' }} /><col style={{ width: '17mm' }} /><col style={{ width: '16mm' }} /><col style={{ width: '16mm' }} /><col style={{ width: '13mm' }} /><col /></colgroup>
        <thead><tr>
        <th>No</th><th>Malzeme / Cihaz Adı</th><th>Miktar (Teslim / İrsaliye)</th><th>Model / Seri / Lot No</th><th>Belge Uygunluğu (CoC / CoA / SDS)</th>
        <th>Fiziksel Durum (Ambalaj / Hasar)</th><th>Teknik Uygunluk (Şartname)</th><th>Kabul Türü</th><th>Açıklama</th>
      </tr></thead><tbody>
        {d.lines.map((l, i) => {
          const mz = byId.get(ref(l, 'k3_malzeme') ?? ''), lot = lotOf(d, l.k3_malkabulkalemiid), b = label(BIRIM, mz?.k3_birim);
          return <tr key={l.k3_malkabulkalemiid}>
            <td>{i + 1}</td>
            <td>{l.k3_etiketmalzemeadi || mz?.k3_ad}<div className="pf-sub">{l.k3_etiketmalzemeno || mz?.k3_kod}{l.k3_etiketmusterino ? ` · müşteri no ${l.k3_etiketmusterino}` : ''}</div></td>
            <td>{fmtNum(l.k3_miktar, 3)} / {fmtNum(l.k3_irsaliyemiktar, 3)} {b}</td>
            <td>{[l.k3_seri, l.k3_ureticilotu].filter(Boolean).join(' / ')}<div className="pf-sub">{l.k3_skt ? `SKT ${fmtDate(l.k3_skt)} · ` : ''}{lot?.k3_hmlotno}{lot?.k3_takipkey ? ` · ${lot.k3_takipkey}` : ''}{l.k3_sicaklik != null ? ` · ${fmtNum(l.k3_sicaklik, 1)} °C` : ''}</div></td>
            <td>{box(!!l.k3_belgeuygun, 'Uygun')}<br />{box(!l.k3_belgeuygun, 'Eksik')}</td>
            <td>{box(!!l.k3_fizikseluygun, 'Uygun')}<br />{box(!l.k3_fizikseluygun, 'Hasarlı')}</td>
            <td>{box(!!l.k3_teknikuygun, 'Uygun')}<br />{box(!l.k3_teknikuygun, 'Değil')}</td>
            <td>{box(l.k3_karar === C(1), 'Kabul')}<br />{box(l.k3_karar === C(2), 'Şartlı')}<br />{box(l.k3_karar === C(3), 'Ret')}</td>
            <td className="pf-pre" style={{ overflowWrap: 'anywhere' }}>{l.k3_aciklama}</td>
          </tr>;
        })}
      </tbody></table>
      {H('C.  BELGE KONTROLÜ')}
      <table className="tr-grid pf-small"><thead><tr><th>Kontrol Edilen Belge</th><th>Gereksinim</th><th>Mevcut mu?</th><th>Uygun mu?</th></tr></thead><tbody>
        {BELGE_ROWS.map((r, i) => { const x = bk[r.key] ?? {}; return <Fragment key={r.key}><tr>
          <td>{r.ad}</td><td>{r.ger}</td>
          <td>{box(x.m === 'E', 'Evet')} {box(x.m === 'H', 'Hayır')}{i >= 5 || x.m === 'UD' ? <> {box(x.m === 'UD', 'U/D')}</> : null}</td>
          <td>{box(x.m === 'E' && x.u === true, 'Uygun')} {box(x.m === 'E' && x.u === false, 'Değil')}</td>
        </tr><tr><td colSpan={4} style={{ overflowWrap: 'anywhere' }}><b>Not:</b> {x.not}</td></tr></Fragment>; })}
      </tbody></table>
      {H('D.  KABUL KARARI VE GENEL AÇIKLAMA')}
      <table className="tr-grid"><tbody>
        <tr><td>{box(mk.k3_karar === C(1), 'TAM KABUL')}</td><td>{box(mk.k3_karar === C(2), `ŞARTLI KABUL — Tedarikçi bilgilendirildi${mk.k3_karar === C(2) ? (mk.k3_tedarikcibilgi ? ' (evet)' : ' (hayır)') : ''}`)}</td><td>{box(mk.k3_karar === C(3), 'RED — Karantinaya alındı / İade')}</td></tr>
        <tr><td colSpan={3} style={{ height: '14mm' }}><b>Genel Açıklama / Fotoğraf Referansı:</b> {mk.k3_aciklama}{mk.k3_karar === C(0) ? ' (Karar: beklemede)' : ''}</td></tr>
      </tbody></table>
      {H('E.  İMZALAR')}
      <table className="tr-grid"><tbody><tr>
        {sigCell('Mal Kabul Yapan (Depo / Ops.)', mk.k3_teslimalan, mk.k3_kabulzamani)}{sigCell('Kalite Kontrol (Gerekirse)', mk.k3_kkonaylayan, mk.k3_kkonayzamani)}{sigCell('Satın Alma Bilgi', mk.k3_sabilgi, mk.k3_sabilgizamani)}
      </tr></tbody></table>
      <p className="pf-note">Belge gerekliliği sipariş, malzeme ve müşteri şartlarına göre belirlenir. Uygulanamaz seçimi gerekçelendirilir. Eksik belge nedeniyle şartlı kabul, üretimde kullanım izni değildir; malzeme bekletilir. Uygunsuz ürün için QP-QMS-005 kapsamında yetkili karar ve gerekli müşteri izni alınır.</p>
      <table className="tr-grid pf-small"><thead><tr><th>Eksik belge veya uygunsuzluk</th><th>Tedarikçiye bildirim</th><th>Tamamlama termini</th><th>Kapanış kanıtı ve onay</th></tr></thead><tbody>
        {(eksik.length ? eksik : [null]).map((r, i) => <tr key={i}><td>{r ? `${r.ad}${bk[r.key]?.not ? ` — ${bk[r.key]?.not}` : ''}` : ''}</td><td></td><td></td><td></td></tr>)}
      </tbody></table>
      <p className="tr-foot">Uygulamadan dolduruldu: {mk.k3_iqcno} · Yazdırma {new Date().toLocaleString('tr-TR')} · Islak imza sonrası dosyalayın.</p>
    </div>
  );
}

/* ------------------------------------------------------------ CoC / SDS / CoA */
const DOC_HEAD: Record<number, { title: string; no: string; rev: string; date: string }> = {
  [GB.coc]: { title: 'Ürün Uygunluk Belgesi (CoC) — Girdi', no: 'FR-QMS-013', rev: '01', date: '28.10.2026' },
  [GB.sds]: { title: 'Güvenlik Bilgi Formu (SDS / MSDS) Kontrol Kaydı', no: 'K3-GB-SDS', rev: '00', date: '—' },
  [GB.coa]: { title: 'Analiz Sertifikası (CoA) Kontrol Kaydı', no: 'K3-GB-CoA', rev: '00', date: '—' },
};

export function DocPrint({ doc, d, byId }: { doc: Rec; d: Receipt; byId: Map<string, Rec> }) {
  const tur = doc.k3_tur as number, form = FORMS[tur], data = parseJson<DocData>(doc.k3_icerik, {}), head = DOC_HEAD[tur];
  const lot = d.lots.find(t => t.k3_hmlotid === ref(doc, 'k3_hmlot'));
  const ted = byId.get(ref(doc, 'k3_tedarikci') ?? '');
  const val = (k: string, type: string) => {
    const v = data[k];
    if (type === 'yn') return <>{box(v === true, 'Evet')} {box(v === false, 'Hayır')}</>;
    if (type === 'date') return fmtDate(v as string);
    if (type === 'ghs') return GHS.map(([c, t]) => <span key={c}>{box(((v as string[]) ?? []).includes(c), `${c} ${t}`)} </span>);
    if (type === 'signal') return ['Tehlike', 'Dikkat', 'Yok'].map(t => <span key={t}>{box(v === t, t)} </span>);
    return <span className="pf-pre">{(v as string) ?? ''}</span>;
  };
  return (
    <div className="traveler pform">
      <FormHead title={head.title} no={head.no} rev={head.rev} date={head.date} rec={doc.k3_kayitno} />
      <table className="tr-grid"><tbody>
        <tr><th>Belge türü</th><td>{label(GB_TUR, tur)}</td><th>Standart</th><td>{form.std}</td></tr>
        <tr><th>Tedarikçi / belge no</th><td>{ted?.k3_ad} · {doc.k3_belgeno}</td><th>Belge tarihi</th><td>{fmtDate(doc.k3_belgetarihi)}</td></tr>
        <tr><th>K3 HM lotu / takip anahtarı</th><td>{lot?.k3_hmlotno} · {lot?.k3_takipkey}</td><th>Mal kabul (FR-QMS-007)</th><td>{d.mk.k3_iqcno} · {fmtDate(d.mk.k3_kabulzamani)}</td></tr>
      </tbody></table>
      {form.sections.map(s => (
        <table key={s.title} className="tr-grid pf-small"><tbody>
          <tr><th colSpan={2} className="pf-sh">{s.title}{s.note ? ` — ${s.note}` : ''}</th></tr>
          {s.fields.map(f => f.type === 'tests' ? (
            <tr key={f.key}><td colSpan={2}>
              <table className="tr-grid pf-small" style={{ margin: 0 }}><thead><tr><th>Parametre</th><th>Yöntem</th><th>Min</th><th>Max</th><th>Birim</th><th>Sonuç</th><th>Uygun</th></tr></thead><tbody>
                {((data[f.key] as TestRow[]) ?? []).filter(r => r.p || r.s).map((r, i) => <tr key={i}><td>{r.p}</td><td>{r.y}</td><td>{r.min}</td><td>{r.max}</td><td>{r.birim}</td><td>{r.s}</td><td>{box(r.ok === true, 'Evet')} {box(r.ok === false, 'Hayır')}</td></tr>)}
              </tbody></table>
            </td></tr>
          ) : <tr key={f.key}><th style={{ width: '45%' }}>{f.label}</th><td>{val(f.key, f.type)}</td></tr>)}
        </tbody></table>
      ))}
      <table className="tr-grid"><tbody>
        <tr><th>Sonuç</th><td colSpan={2}>{box(doc.k3_durum === C(1), 'Doğrulandı — uygun')} {box(doc.k3_durum === C(2), 'Uygun değil')} {box(doc.k3_durum === C(0), 'Doldurulacak')}</td></tr>
        <tr>{sigCell('Doğrulayan (Kalite)', doc.k3_dogrulayan, doc.k3_dogrulamazamani)}{sigCell('Mal kabul yapan', d.mk.k3_teslimalan, d.mk.k3_kabulzamani)}{sigCell('Kontrol / onay')}</tr>
      </tbody></table>
      <p className="tr-foot">Uygulamadan dolduruldu: {doc.k3_kayitno} · Yazdırma {new Date().toLocaleString('tr-TR')} · Tedarikçi belgesinin aslı bu kayda eklenir.</p>
    </div>
  );
}
