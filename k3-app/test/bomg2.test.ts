// BOM seçimi (parça no) ve G2 7. madde kanıtı (src/ihtiyac.ts). Çalıştırma: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { ayniParcaNo, listeSec, malzemeKaniti, type Lot } from '../src/ihtiyac.ts';

test('parça no büyük/küçük harf ve boşluğa takılmaz; boş parça eşleşmez', () => {
  assert.equal(ayniParcaNo(' abc-1 ', 'ABC-1'), true); assert.equal(ayniParcaNo('ABC-1', 'ABC-2'), false); assert.equal(ayniParcaNo('', ''), false);
});
test('liste: aynı revizyon, sonra revizyonsuz, sonra en yeni versiyon', () => {
  const a = { rev: 'A', v: 1 }, b = { rev: 'B', v: 2 }, yok = { rev: null, v: 1 };
  assert.equal(listeSec([a, b, yok], 'a'), a); assert.equal(listeSec([a, b, yok], 'C'), yok); assert.equal(listeSec([a, b], 'C'), b); assert.equal(listeSec([a, b]), b); assert.equal(listeSec([], 'A'), undefined);
});

const lot = (p: Partial<Lot>): Lot => ({ id: p.no ?? 'l', no: 'HM-1', malzeme: 'm', durum: 'kabul', outDk: 0, limitDk: 0, kabul: '2027-01-01', stok: 10, coc: 'C-1', ...p });
const satir = (p = {}) => ({ malzeme: 'm', alternatif: [] as string[], miktar: 5, ayrilan: 0, stok: 10, ...p });
const o = { bugun: '2027-01-10', bitis: '2027-02-01', ad: () => 'Prepreg', tarih: (t: string) => t };
test('stok, CoC, SKT ve out-time uygunsa madde Tamam', () => {
  const r = malzemeKaniti([satir()], [lot({ skt: '2027-06-01', limitDk: 600, outDk: 60 })], o);
  assert.equal(r.d, 'T'); assert.equal(r.k, 'Prepreg: HM-1, CoC C-1, SKT 2027-06-01, kalan out-time 9 sa');
});
test('eksik stok, CoC yok veya SKT bitişten önceyse Bekliyor', () => {
  assert.match(malzemeKaniti([satir({ stok: 3 })], [lot({ stok: 3 })], o).k, /eksik: 5 gerekli, uygun stok 3/);
  for (const l of [lot({ coc: undefined }), lot({ skt: '2027-01-20' })]) assert.equal(malzemeKaniti([satir()], [l], o).d, 'B');
  assert.equal(malzemeKaniti([satir({ stok: 3 })], [lot({ stok: 3 })], o).d, 'B'); assert.equal(malzemeKaniti([], [], o).d, 'B');
});
test('lotlar kabul sırasıyla, ihtiyaç dolana kadar yazılır; uygun olmayan lot yazılmaz', () => {
  const r = malzemeKaniti([satir()], [lot({ no: 'HM-3', kabul: '2027-01-03' }), lot({ no: 'HM-2', kabul: '2027-01-02', stok: 4 }), lot({ no: 'HM-0', durum: 'bekle' }), lot({ no: 'HM-4', kabul: '2027-01-04' })], o);
  assert.match(r.k, /HM-2.*HM-3/); assert.doesNotMatch(r.k, /HM-0|HM-4/);
});
