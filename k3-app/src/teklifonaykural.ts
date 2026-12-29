// Teklif iç onayı ve müşteriye gönderim (mail taslağı + gönderim kaydı).
// Akış: Taslak → Onayda (onay zinciri) → Onaylandı → [Müşteriye gönder: To/CC/konu/ileti] → Gönderildi.
import { bind, C, create, fmtDate, fmtNum, get, label, list, nowIso, PARA, ref, SET, today, update, type Rec } from './data';
import { tarihHatalari } from './teklifkural';
import { buildChain, BT, done, loadRules, log, MAIL_RE, onayla, parseChain, type Kullanici } from './onay';
import { listKisiler, recipients } from './musterikural';
import { anaTutar, kurMetni, kurOku, tlTutari, toplamOku, tutarMetni } from './para';

export const TD = { taslak: C(0), onayda: C(1), gonderildi: C(2), kabul: C(3), ret: C(4), revize: C(5), iptal: C(6), onaylandi: C(7) };

/** Kalemin para birimi; eski kalemlerde boştur, teklifinki geçerlidir. */
export const kalemPara = (k: Rec, t: Rec) => label(PARA, k.k3_parabirimi ?? t.k3_parabirimi ?? C(0));
export const teklifTutari = (t: Rec) => tutarMetni([toplamOku(t)]);
/** Toplamda kullanılan kur; çevrim yoksa boş. */
export const teklifKuru = (t: Rec) => kurMetni(kurOku(t));
/** Kalem tutarı kendi biriminde; teklifin ana biriminden farklıysa `ana` çevrilmiş tutardır. */
export function kalemTutari(k: Rec, t: Rec): { metin: string; ana?: string } {
  const x = { para: k.k3_parabirimi ?? t.k3_parabirimi ?? C(0), tutar: (k.k3_miktar ?? 0) * (k.k3_birimfiyat ?? 0) }, ana = toplamOku(t).para;
  const c = x.para === ana ? null : anaTutar(x, ana, kurOku(t)?.tl ?? {});
  return { metin: tutarMetni([x]), ...(c == null ? {} : { ana: tutarMetni([{ para: ana, tutar: c }]) }) };
}
/** Yeni müşteri: üst yönetim onayı alınmamış ve hiç siparişi olmayan kayıt (QP-SAL-001 §7.2). İlk yüklemeyle gelen (durumu boş) müşteriler eski sayılır. */
async function yeniMusteri(m0?: Rec): Promise<boolean> {
  if (!m0) return false;
  const [m, sip] = await Promise.all([get(SET.musteri, m0.k3_musteriid, ['k3_musteriid', 'k3_durum', 'k3_onaylayan']), list(SET.siparis, { select: ['k3_siparisid'], filter: `_k3_musteri_value eq ${m0.k3_musteriid} and k3_durum ne ${C(5)}`, top: 1 })]);
  return m.k3_durum != null && !m.k3_onaylayan && !sip.length;
}
const baglam = async (t: Rec, m?: Rec) => ({ tutarTL: tlTutari(t), yeni: await yeniMusteri(m) });

export async function submitTeklif(t: Rec, m: Rec | undefined, u: Kullanici) {
  if (t.k3_durum !== TD.taslak) throw new Error('Yalnız taslak teklif onaya gönderilir.');
  if (!(t.k3_toplam > 0)) throw new Error('Teklif tutarı 0; kalemleri ve fiyatları kontrol edin.');
  const ks = await list(SET.teklifkalemi, { select: ['k3_satir', 'k3_termin'], filter: `_k3_teklif_value eq ${t.k3_teklifid}` });
  const h = tarihHatalari(t.k3_gecerlilik, ks.map(k => ({ satir: k.k3_satir, termin: k.k3_termin ?? undefined })), today());
  if (h.length) throw new Error(`${h.join('; ')}. "Düzenle" ile yeni tarih verin.`);
  const chain = buildChain(await loadRules(BT.teklif), await baglam(t, m));
  const hz = t.k3_hazirlayan || u.name;
  await update(SET.teklif, t.k3_teklifid, { k3_durum: TD.onayda, k3_hazirlayan: hz, k3_onayzinciri: JSON.stringify(chain), k3_onaylayan: null, k3_onayzamani: null,
    k3_gecmis: log(t, u.name, `Onaya gönderildi (${chain.length} seviye: ${chain.map(a => a.rol).join(' → ')}).`) });
  return chain;
}
/** Eski kayıtlarda (bu ekrandan önce "Onayda" kalmış) zincir yoksa onay anında kurulur. */
export async function chainOf(t: Rec, m?: Rec) {
  const c = parseChain(t.k3_onayzinciri);
  return c.length ? c : buildChain(await loadRules(BT.teklif), await baglam(t, m));
}
export async function approveTeklif(t: Rec, m: Rec | undefined, u: Kullanici, adminGerekce?: string) {
  if (t.k3_durum !== TD.onayda) throw new Error('Teklif onay beklemiyor.');
  const r = await onayla(await chainOf(t, m), u, t.k3_hazirlayan, adminGerekce);
  await update(SET.teklif, t.k3_teklifid, {
    k3_onayzinciri: JSON.stringify(r.chain), ...(r.tamam ? { k3_durum: TD.onaylandi, k3_onaylayan: u.name, k3_onayzamani: nowIso() } : {}),
    k3_gecmis: log(t, u.name, `${r.yazi}${r.tamam ? ' Teklif onaylandı; müşteriye gönderilebilir.' : ''}${r.warn ? ' ' + r.warn : ''}`),
  });
  return r;
}
export async function returnTeklif(t: Rec, note: string, who: string) {
  if (t.k3_durum !== TD.onayda && t.k3_durum !== TD.onaylandi) throw new Error('Teklif onayda veya onaylı değil.');
  if (!note.trim()) throw new Error('Red gerekçesi zorunlu.');
  await update(SET.teklif, t.k3_teklifid, { k3_durum: TD.taslak, k3_onayzinciri: null, k3_onaylayan: null, k3_onayzamani: null, k3_gecmis: log(t, who, `${t.k3_durum === TD.onayda ? 'Reddedildi, düzeltme için taslağa döndü' : 'Taslağa geri alındı'}: ${note.trim()}`) });
}

// ---------------------------------------------------------------- mail içeriği
const kalemMetni = (t: Rec, ks: Rec[]) => ks.map(k => `  ${k.k3_satir}  ${k.k3_musteriparcano} — ${fmtNum(k.k3_miktar)} adet × ${fmtNum(k.k3_birimfiyat)} ${kalemPara(k, t)}${k.k3_termin ? ` — sevkiyat termini ${fmtDate(k.k3_termin)}` : ''}`);
/** Onaylayana giden mail: müşterinin göreceği teklif bilgileri. */
export const onayOzeti = (t: Rec, m: Rec | undefined, who: string): [string, string][] => [['Müşteri', `${m?.k3_kod ?? ''} ${m?.k3_ad ?? ''}`.trim()], ['Toplam', teklifTutari(t)], ['Kur', teklifKuru(t)], ['Geçerlilik tarihi', fmtDate(t.k3_gecerlilik)], ['Ödeme şartı', t.k3_odemesarti ?? ''], ['Sevkiyat şartı', t.k3_sevksarti ?? ''], ['Hazırlayan', t.k3_hazirlayan || who]];
export const onayTablosu = (t: Rec, ks: Rec[]) => ({ baslik: ['Satır', 'Parça no', 'Adet', 'Birim fiyat', 'Sevkiyat termini'], satirlar: ks.map(k => [String(k.k3_satir ?? ''), k.k3_musteriparcano ?? '', fmtNum(k.k3_miktar), `${fmtNum(k.k3_birimfiyat)} ${kalemPara(k, t)}`, fmtDate(k.k3_termin)]) });
export const onayMetni = (t: Rec, m: Rec | undefined, ks: Rec[], who: string) => [...onayOzeti(t, m, who).filter(([, v]) => v).map(([k, v]) => `${k}: ${v}`), '', 'Kalemler:', ...kalemMetni(t, ks)].join('\n');

// ---------------------------------------------------------------- müşteriye gönderim
export type Mail = { to: string; cc: string; konu: string; govde: string };
export async function defaultMail(t: Rec, m0: Rec | undefined, ks: Rec[], who: string): Promise<Mail> {
  const m = m0 ? await get(SET.musteri, m0.k3_musteriid) : undefined; // ana veri önbelleğinde e-posta yok
  const r = m ? recipients(m, await listKisiler(m.k3_musteriid)) : { to: [], cc: [] };
  const govde = [
    'Sayın ilgili,', '',
    `Talebiniz için hazırladığımız ${t.k3_teklifno} numaralı teklifimizi bilgilerinize sunarız.`, '',
    ...kalemMetni(t, ks), '',
    `Toplam: ${teklifTutari(t)}`,
    teklifKuru(t) ? `Kur: ${teklifKuru(t)}` : '',
    t.k3_gecerlilik ? `Geçerlilik: ${fmtDate(t.k3_gecerlilik)}` : '',
    t.k3_odemesarti ? `Ödeme şartı: ${t.k3_odemesarti}` : '',
    t.k3_sevksarti ? `Sevkiyat şartı: ${t.k3_sevksarti}` : '', '',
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
export function gonderilebilir(t: Rec) {
  if (t.k3_durum !== TD.onaylandi) throw new Error('Teklif onaylanmadan müşteriye gönderilemez.');
  if (!done(parseChain(t.k3_onayzinciri))) throw new Error('Onay zinciri tamamlanmamış.');
}
/** Gönderim kaydı (kime, CC, konu, ileti, kanal, gönderen, zaman, revizyon) + teklif durumu Gönderildi. */
export async function recordSend(t: Rec, m: Rec | undefined, x: Mail, kanal: number, to: string[], cc: string[], who: string) {
  gonderilebilir(t);
  const now = nowIso();
  await create(SET.teklifgonderim, {
    'k3_teklif@odata.bind': bind(SET.teklif, t.k3_teklifid), ...(m ? { 'k3_musteri@odata.bind': bind(SET.musteri, m.k3_musteriid) } : {}),
    k3_revizyon: t.k3_revizyon ?? 0, k3_kime: to.join('; '), k3_cc: cc.join('; ') || null, k3_konu: x.konu.trim(), k3_govde: x.govde, k3_kanal: kanal, k3_gonderen: who, k3_gonderimzamani: now,
  });
  await update(SET.teklif, t.k3_teklifid, { k3_durum: TD.gonderildi, k3_gonderimzamani: now,
    k3_gecmis: log(t, who, `Müşteriye gönderildi → ${to.join(', ')}${cc.length ? ` (CC ${cc.join(', ')})` : ''}${kanal === C(1) ? ', teklif formu PDF ekiyle' : ''}.`) });
}
export const listSends = (teklifId: string) =>
  list(SET.teklifgonderim, { filter: `_k3_teklif_value eq ${teklifId}`, orderBy: ['k3_gonderimzamani desc'] });
export const musteriOf = (t: Rec) => ref(t, 'k3_musteri');
