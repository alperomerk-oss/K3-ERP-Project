// Teklif formunun PDF'i: müşteri mailine eklenir. Tarayıcıda üretilir; kütüphane (pdfmake) yalnız gerektiğinde yüklenir.
import { fmtDate, fmtDateTime, fmtNum, type Rec } from './data';
import { kalemPara, kalemTutari, teklifKuru, teklifTutari } from './teklifonaykural';

export async function teklifPdf(t: Rec, ks: Rec[], m?: Rec): Promise<string> {
  const [{ default: pdfMake }, { default: vfs }] = await Promise.all([import('pdfmake/build/pdfmake'), import('pdfmake/build/vfs_fonts')]);
  pdfMake.addVirtualFileSystem(vfs);
  const b = (text: string, x: object = {}) => ({ text, bold: true, ...x });
  return pdfMake.createPdf({
    pageSize: 'A4', pageMargins: [40, 40, 40, 50], defaultStyle: { fontSize: 9.5 }, info: { title: t.k3_teklifno },
    content: [
      { columns: [[b('K3 Kompozit', { fontSize: 16 }), 'Fiyat teklifi'], [b(t.k3_teklifno, { fontSize: 13, alignment: 'right' }), { text: fmtDate(new Date().toISOString().slice(0, 10)), alignment: 'right' }]] },
      { margin: [0, 16, 0, 12], table: { widths: [90, '*', 70, 80], body: [
        [b('Müşteri'), m?.k3_ad ?? '', b('Geçerlilik'), fmtDate(t.k3_gecerlilik)],
        [b('Ödeme şartı'), { text: t.k3_odemesarti ?? '', colSpan: 3 }, '', ''],
        ...(t.k3_sevksarti ? [[b('Sevkiyat şartı'), { text: t.k3_sevksarti, colSpan: 3 }, '', '']] : []),
      ] } },
      { table: { headerRows: 1, widths: [30, '*', 45, 85, 90, 75], body: [
        ['Satır', 'Müşteri parça no', 'Miktar', 'Birim fiyat', 'Tutar', 'Sevkiyat termini'].map((x, i) => b(x, { fillColor: '#eef2f7', alignment: i > 1 && i < 5 ? 'right' : 'left' })),
        ...ks.map(k => [String(k.k3_satir ?? ''), k.k3_musteriparcano ?? '', { text: fmtNum(k.k3_miktar), alignment: 'right' }, { text: `${fmtNum(k.k3_birimfiyat)} ${kalemPara(k, t)}`, alignment: 'right' },
          { text: [kalemTutari(k, t).metin, kalemTutari(k, t).ana && `(${kalemTutari(k, t).ana})`].filter(Boolean).join('\n'), alignment: 'right' }, fmtDate(k.k3_termin)]),
        [b('Toplam', { colSpan: 3, alignment: 'right' }), '', '', b(teklifTutari(t), { colSpan: 3 }), '', ''],
      ] } },
      ...(teklifKuru(t) ? [{ text: `Kur: ${teklifKuru(t)}`, fontSize: 8.5, margin: [0, 6, 0, 0] as [number, number, number, number] }] : []),
    ],
    footer: (s: number, n: number) => ({ margin: [40, 10], fontSize: 8, color: '#666', text: `Onay: ${t.k3_onaylayan ?? '—'}${t.k3_onayzamani ? ` · ${fmtDateTime(t.k3_onayzamani)}` : ''} · Sayfa ${s} / ${n}` }),
  }).getBase64();
}
