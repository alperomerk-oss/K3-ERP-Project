// Teklif iç onayı ve müşteriye gönderim (mail taslağı + gönderim kaydı).
// Akış: Taslak → Onayda (onay zinciri) → Onaylandı → [Müşteriye gönder: To/CC/konu/ileti] → Gönderildi.
import { bind, C, create, fmtDate, fmtNum, get, label, list, nowIso, PARA, ref, SET, update, type Rec } from './data';
import { approveStep, buildChain, BT, done, loadRules, log, MAIL_RE, parseChain, type Kullanici } from './onay';
import { listKisiler, recipients } from './musterikural';

export const TD = { taslak: C(0), onayda: C(1), gonderildi: C(2), kabul: C(3), ret: C(4), revize: C(5), iptal: C(6), onaylandi: C(7) };

const isNewCustomer = (m?: Rec) => !!m && (m.k3_durum === C(0) || m.k3_durum === C(1));
const tutarTL = (t: Rec) => ((t.k3_parabirimi ?? C(0)) === C(0) ? t.k3_toplam ?? 0 : null);

export async function submitTeklif(t: Rec, m: Rec | undefined, u: Kullanici) {
  if (t.k3_durum !== TD.taslak) throw new Error('Yalnız taslak teklif onaya gönderilir.');
  if (!(t.k3_toplam > 0)) throw new Error('Teklif tutarı 0; kalemleri ve fiyatları kontrol edin.');
  const chain = buildChain(await loadRules(BT.teklif), { tutarTL: tutarTL(t), yeni: isNewCustomer(m) });
  const hz = t.k3_hazirlayan || u.name;
  await update(SET.teklif, t.k3_teklifid, { k3_durum: TD.onayda, k3_hazirlayan: hz, k3_onayzinciri: JSON.stringify(chain), k3_onaylayan: null, k3_onayzamani: null,
    k3_gecmis: log(t, u.name, `Onaya gönderildi (${chain.length} seviye: ${chain.map(a => a.rol).join(' → ')}).`) });
  return chain;
}
/** Eski kayıtlarda (bu ekrandan önce "Onayda" kalmış) zincir yoksa onay anında kurulur. */
export async function chainOf(t: Rec, m?: Rec) {
  const c = parseChain(t.k3_onayzinciri);
  return c.length ? c : buildChain(await loadRules(BT.teklif), { tutarTL: tutarTL(t), yeni: isNewCustomer(m) });
}
export async function approveTeklif(t: Rec, m: Rec | undefined, u: Kullanici) {
  if (t.k3_durum !== TD.onayda) throw new Error('Teklif onay beklemiyor.');
  const r = approveStep(await chainOf(t, m), u, t.k3_hazirlayan);
  await update(SET.teklif, t.k3_teklifid, {
    k3_onayzinciri: JSON.stringify(r.chain), ...(r.tamam ? { k3_durum: TD.onaylandi, k3_onaylayan: u.name, k3_onayzamani: nowIso() } : {}),
    k3_gecmis: log(t, u.name, `Seviye ${r.seviye} onayı verildi.${r.tamam ? ' Teklif onaylandı; müşteriye gönderilebilir.' : ''}${r.warn ? ' ' + r.warn : ''}`),
  });
  return r;
}
export async function returnTeklif(t: Rec, note: string, who: string) {
  if (t.k3_durum !== TD.onayda && t.k3_durum !== TD.onaylandi) throw new Error('Teklif onayda veya onaylı değil.');
  if (!note.trim()) throw new Error('İade gerekçesi zorunlu.');
  await update(SET.teklif, t.k3_teklifid, { k3_durum: TD.taslak, k3_onayzinciri: null, k3_onaylayan: null, k3_onayzamani: null, k3_gecmis: log(t, who, `Düzeltmeye iade edildi: ${note.trim()}`) });
}

// ---------------------------------------------------------------- müşteriye gönderim
export type Mail = { to: string; cc: string; konu: string; govde: string };
export async function defaultMail(t: Rec, m0: Rec | undefined, ks: Rec[], who: string): Promise<Mail> {
  const m = m0 ? await get(SET.musteri, m0.k3_musteriid) : undefined; // ana veri önbelleğinde e-posta yok
  const r = m ? recipients(m, await listKisiler(m.k3_musteriid)) : { to: [], cc: [] };
  const para = label(PARA, t.k3_parabirimi);
  const lines = ks.map(k => `  ${k.k3_satir}  ${k.k3_musteriparcano}${k.k3_teknikresimrev ? ` rev ${k.k3_teknikresimrev}` : ''} — ${fmtNum(k.k3_miktar)} adet × ${fmtNum(k.k3_birimfiyat)} ${para}${k.k3_termin ? ` — sevkiyat termini ${fmtDate(k.k3_termin)}` : ''}`);
  const govde = [
    'Sayın ilgili,', '',
    `Talebiniz için hazırladığımız ${t.k3_teklifno} numaralı teklifimizi bilgilerinize sunarız.`, '',
    ...lines, '',
    `Toplam: ${fmtNum(t.k3_toplam)} ${para}`,
    t.k3_gecerlilik ? `Geçerlilik: ${fmtDate(t.k3_gecerlilik)}` : '',
    t.k3_odemesarti ? `Ödeme / teslim şartları: ${t.k3_odemesarti}` : '', '',
    'Teklif formu ektedir.', '',
    'Saygılarımızla,', who, 'K3 Kompozit',
  ].filter((l, i, a) => l !== '' || a[i - 1] !== '').join('\n');
  return { to: r.to.join('; '), cc: r.cc.join('; '), konu: `Teklif ${t.k3_teklifno}${m ? ` — ${m.k3_kisaad || m.k3_ad}` : ''}`, govde };
}
export function checkMail(x: Mail, split: (s: string) => string[]) {
  const to = split(x.to), cc = split(x.cc);
  if (!to.length) throw new Error('Alıcı (To) zorunlu.');
  const bad = [...to, ...cc].filter(e => !MAIL_RE.test(e));
  if (bad.length) throw new Error(`Geçersiz e-posta: ${bad.join(', ')}`);
  if (!x.konu.trim()) throw new Error('Konu zorunlu.');
  return { to, cc };
}
/** Gönderim kaydı (kime, CC, konu, ileti, kanal, gönderen, zaman, revizyon) + teklif durumu Gönderildi. */
export async function recordSend(t: Rec, m: Rec | undefined, x: Mail, kanal: number, to: string[], cc: string[], who: string) {
  if (t.k3_durum !== TD.onaylandi) throw new Error('Teklif onaylanmadan müşteriye gönderilemez.');
  if (!done(parseChain(t.k3_onayzinciri))) throw new Error('Onay zinciri tamamlanmamış.');
  const now = nowIso();
  await create(SET.teklifgonderim, {
    'k3_teklif@odata.bind': bind(SET.teklif, t.k3_teklifid), ...(m ? { 'k3_musteri@odata.bind': bind(SET.musteri, m.k3_musteriid) } : {}),
    k3_revizyon: t.k3_revizyon ?? 0, k3_kime: to.join('; '), k3_cc: cc.join('; ') || null, k3_konu: x.konu.trim(), k3_govde: x.govde, k3_kanal: kanal, k3_gonderen: who, k3_gonderimzamani: now,
  });
  await update(SET.teklif, t.k3_teklifid, { k3_durum: TD.gonderildi, k3_gonderimzamani: now,
    k3_gecmis: log(t, who, `Müşteriye gönderildi → ${to.join(', ')}${cc.length ? ` (CC ${cc.join(', ')})` : ''}.`) });
}
export const listSends = (teklifId: string) =>
  list(SET.teklifgonderim, { filter: `_k3_teklif_value eq ${teklifId}`, orderBy: ['k3_gonderimzamani desc'] });
export const musteriOf = (t: Rec) => ref(t, 'k3_musteri');
