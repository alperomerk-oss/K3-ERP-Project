// Otomatik e-posta bildirimleri (onay talebi). Gönderim, uygulamaya eklenen Outlook bağlantısıyla yapılır
// (geliştirmede Outlook.com, canlıda K3'ün Office 365 Outlook bağlantısı). Alıcılar onay matrisindeki e-postalardır.
// Gönderim başarısız olursa iş akışı durmaz: mesaj döner, ekranda e-posta taslağı düğmesi yedek olarak kalır.
import { Outlook_comService } from './generated';
import { get, update } from './data';
type SetName = Parameters<typeof get>[0];
import { appLink, current, log, nextMails, type Adim } from './onay';

const esc = (s: unknown) => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

export type Ek = { Name: string; ContentBytes: string }; // ContentBytes: base64
export type Mesaj = { to: string[]; cc?: string[]; konu: string; html: string; ekler?: Ek[] };
export type Tablo = { baslik: string[]; satirlar: string[][] };

/** Tek e-posta gönderir; hata olursa anlaşılır bir Error fırlatır. */
export async function sendMail(m: Mesaj): Promise<void> {
  if (!m.to.length) throw new Error('alıcı yok');
  let r;
  try {
    r = await Outlook_comService.SendEmailV2({ To: m.to.join(';'), Cc: m.cc?.length ? m.cc.join(';') : undefined, Subject: m.konu, Body: m.html, ...(m.ekler?.length ? { Attachments: m.ekler } : {}) });
  } catch (e) { throw new Error((e as Error)?.message || 'bağlantı hatası'); }
  if (!r?.success) throw new Error(r?.error?.message || 'Outlook bağlantısı e-postayı göndermedi');
}

/** Basit, e-posta istemcilerinde düzgün görünen HTML gövde. */
export function htmlBody(baslik: string, satirlar: [string, string][], link: string, not?: string, imza?: string, tablo?: Tablo) {
  const rows = satirlar.filter(([, v]) => v).map(([k, v]) => `<tr><td style="padding:4px 12px 4px 0;color:#666">${esc(k)}</td><td style="padding:4px 0"><b>${esc(v)}</b></td></tr>`).join('');
  const hucre = (e: 'th' | 'td', v: string) => `<${e} style="padding:6px 10px;border:1px solid #ccc;text-align:left">${esc(v)}</${e}>`;
  const kalemler = tablo?.satirlar.length ? `<table style="border-collapse:collapse;margin:12px 0"><tr style="background:#f0f4f9">${tablo.baslik.map(b => hucre('th', b)).join('')}</tr>${tablo.satirlar.map(s => `<tr>${s.map(v => hucre('td', v)).join('')}</tr>`).join('')}</table>` : '';
  return `<div style="font-family:Segoe UI,Arial,sans-serif;font-size:14px;color:#222">
<p>Merhaba,</p><p>${esc(baslik)}</p>
<table style="border-collapse:collapse">${rows}</table>${kalemler}
${not ? `<p>${esc(not)}</p>` : ''}
${link ? `<p><a href="${esc(link)}" style="display:inline-block;background:#0f4c81;color:#fff;padding:8px 16px;border-radius:4px;text-decoration:none">Uygulamada aç</a></p>` : ''}
<p style="color:#888;font-size:12px">K3 Teknoloji ERP otomatik bildirimi${imza ? ` · gönderen: ${esc(imza)}` : ''}</p></div>`;
}

/** Serbest metni (müşteri mailinin gövdesi) olduğu gibi HTML yapar. */
export const metinHtml = (s: string) => `<div style="font-family:Segoe UI,Arial,sans-serif;font-size:14px;color:#222;white-space:pre-wrap">${esc(s).replace(/\r?\n/g, '<br>')}</div>`;

export type OnayBildirimi = {
  set: SetName;           // SET.teklif / SET.sat / SET.satinalma
  id: string;
  page: string;           // uygulama sayfası (derin link)
  q?: string;             // ek parametre (ör. SA detayı için 'sa')
  belge: string;          // "Teklif TKL-…-r00"
  ozet: [string, string][];
  tablo?: Tablo;          // belge kalemleri
  chain: Adim[];
  belgetipi: number;      // BT.x: alıcı bu belgenin onay matrisinden bulunur
  who: string;
  hatirlatma?: boolean;
};

/**
 * Zincirde sıradaki seviyenin onaylayıcılarına e-posta gönderir ve belgenin geçmişine yazar.
 * Hiçbir zaman fırlatmaz: ekranda gösterilecek kısa bir sonuç cümlesi döner ve `ok` ile başarıyı bildirir.
 */
export async function notifyApprovers(b: OnayBildirimi): Promise<{ ok: boolean; text: string }> {
  const a = current(b.chain);
  if (!a) return { ok: true, text: '' };
  try {
    const to = await nextMails(b.chain, b.belgetipi);
    if (!to.length) return { ok: false, text: `Seviye ${a.seviye} (${a.rol}) için onay matrisinde e-posta yok; bildirim gönderilmedi.` };
    const l = await appLink(b.page, b.id);
    const link = l && b.q ? `${l}&q=${encodeURIComponent(b.q)}` : l;
    const konu = `${b.hatirlatma ? 'Hatırlatma — ' : ''}Onay talebi: ${b.belge}`;
    await sendMail({ to, konu, html: htmlBody(`${b.belge} onayınızı bekliyor.`, [...b.ozet, ['Onay seviyesi', `${a.seviye} — ${a.rol}`]], link, undefined, b.who, b.tablo) });
    try {
      const r = await get(b.set, b.id);
      await update(b.set, b.id, { k3_gecmis: log(r, b.who, `${b.hatirlatma ? 'Hatırlatma' : 'Onay talebi'} e-postası gönderildi → ${to.join(', ')} (seviye ${a.seviye}).`) });
    } catch { /* geçmiş yazılamazsa bildirim yine gönderilmiştir */ }
    return { ok: true, text: `Onaylayıcıya e-posta gönderildi (${to.join(', ')}).` };
  } catch (e) {
    return { ok: false, text: `Onay e-postası gönderilemedi: ${(e as Error).message}. "Onaylayıcıya e-posta" ile taslak açabilirsiniz.` };
  }
}
