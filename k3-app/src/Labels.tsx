// Printable labels (Code128). Rendered into a print-only area; window.print() prints just the labels.
import { createPortal } from 'react-dom';
import { Barcode } from './ui';
import { fmtDate } from './data';

export type ProductLabel = { urunId: string; musteri: string; musteriParcaNo?: string; siparisNo: string; musteriPo?: string; lot: number; adet: number };
export type LotLabel = { hmNo: string; malzeme: string; ureticiLotu: string; skt?: string; iqcNo?: string; saNo?: string; durum: 'Kabul' | 'Karantina' | 'Beklemede'; miktar: string; tarih: string };

export function PrintArea({ children }: { children: React.ReactNode }) {
  return createPortal(<div className="print-area">{children}</div>, document.body);
}

export function ProductLabelView({ l }: { l: ProductLabel }) {
  return (
    <div className="label">
      <div className="label-top"><b>K3 KOMPOZİT</b><span>ÜRÜN</span></div>
      <div className="label-id">{l.urunId}</div>
      <Barcode value={l.urunId} />
      <div className="label-grid">
        <span>Müşteri</span><b>{l.musteri}</b>
        <span>Parça no</span><b>{l.musteriParcaNo || '—'}</b>
        <span>Lot / adet</span><b>{String(l.lot).padStart(3, '0')} / {String(l.adet).padStart(3, '0')}</b>
        <span>Sipariş</span><b>{l.siparisNo}{l.musteriPo ? ` · PO ${l.musteriPo}` : ''}</b>
      </div>
    </div>
  );
}

export function LotLabelView({ l }: { l: LotLabel }) {
  return (
    <div className={`label lot-${l.durum}`}>
      <div className="label-top"><b>K3 KOMPOZİT</b><span className="label-state">{l.durum === 'Kabul' ? 'KABUL' : l.durum === 'Karantina' ? 'KARANTİNA' : 'BEKLEMEDE'}</span></div>
      <div className="label-id">{l.hmNo}</div>
      <Barcode value={l.hmNo} />
      <div className="label-grid">
        <span>Malzeme</span><b>{l.malzeme}</b>
        <span>Üretici lotu</span><b>{l.ureticiLotu}</b>
        <span>SKT</span><b>{l.skt ? fmtDate(l.skt) : '—'}</b>
        <span>Miktar</span><b>{l.miktar}</b>
        <span>Kabul</span><b>{l.iqcNo} · {l.saNo} · {l.tarih}</b>
      </div>
    </div>
  );
}
