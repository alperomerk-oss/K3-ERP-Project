import assert from 'node:assert/strict';
import { test } from 'node:test';
import { eslesenAlanlar } from '../src/alan.ts';
import { sayi, virgulle } from '../src/ihtiyac.ts';

const bul = (m: string, a: (string | [string, number])[]) => eslesenAlanlar(m, a.map(x => (typeof x === 'string' ? { ad: x } : { ad: x[0], satir: x[1] })));
test('alan adı mesajdan bulunur, uzun ad kısa adı örter', () => {
  assert.deepEqual(bul('Talep eden birim zorunlu (QP-PUR-002 §6).', ['Talep eden', 'Talep eden birim', 'Talep tarihi']), [1]);
  assert.deepEqual(bul('Müşteri kodu 3 haneli sayı olmalı.', ['Müşteri kodu (3 hane)', 'Kısa ad']), [0]);
  assert.deepEqual(bul('Müşteri PO no zorunlu', ['Müşteri PO no *', 'PO Revizyonu (Müşteriden gelen PO no)']), [0]);
});
test('satır numarası yalnız o satırın alanını seçer', () => {
  const a: [string, number][] = [['Miktar', 10], ['Birim fiyat', 10], ['Miktar', 20], ['Birim fiyat', 20]];
  assert.deepEqual(bul('Satır 20: miktar zorunlu.', a), [2]);
  assert.deepEqual(bul('Tamamlayın: satır 10 birim fiyat, satır 20 miktar', a), [1, 2]);
});
test('satır virgülden sonra da sürer; başlık alanı yine bulunur', () => {
  assert.deepEqual(bul('Satır 20: miktar, birim fiyat zorunlu; ödeme şartı zorunlu', [['Miktar', 10], ['Birim fiyat', 10], ['Miktar', 20], ['Birim fiyat', 20], 'Ödeme şartı']), [2, 3, 4]);
});
test('kelime ortası ve başka satır eşleşmez', () => {
  assert.deepEqual(bul('Geçmiş notlar okunamadı', ['Otlar']), []);
  assert.deepEqual(bul('Satır 30: miktar zorunlu', [['Miktar', 10]]), []);
});
test('ondalık nokta virgüle döner, binlik yazım bozulmaz', () => {
  assert.equal(virgulle('2.5'), '2,5'); assert.equal(virgulle('0.125'), '0,125'); assert.equal(virgulle('.5'), ',5'); assert.equal(virgulle('1000.50'), '1000,50');
  for (const s of ['1.500', '1.200,5', '1.000.000', '2,5', '', 'abc', '2.']) assert.equal(virgulle(s), s);
  assert.equal(sayi(virgulle('2.5')), 2.5);
});
