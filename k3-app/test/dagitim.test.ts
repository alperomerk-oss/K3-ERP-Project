// İhtiyacın işlere dağıtılması ve ayırma kuralları (src/planlama.ts). Çalıştırma: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import type { Lot } from '../src/ihtiyac.ts';
import { aktarmaHatasi, dagitim, etki, kalanAyirma, tuketimSiniri, type Is, type Yol } from '../src/planlama.ts';

const BUGUN = '2026-12-27';
const lot = (p: Partial<Lot> = {}): Lot => ({ id: 'l1', no: 'HM-1', malzeme: 'M', durum: 'kabul', outDk: 0, limitDk: 0, kabul: '2026-12-01', stok: 30, ...p });
const is = (id: string, bas: string, miktar: number, p: Partial<Is> = {}): Is => ({ id, ad: id, bas, oncelik: 2, sipno: id, gerek: [{ malzeme: 'M', alternatif: [], miktar, kritik: false }], ...p });
const A = is('A', '2027-02-27', 27.5), B = is('B', '2027-01-03', 22), CC = is('C', '2026-12-28', 10);
const calis = (isler: Is[], p: { lotlar?: Lot[]; yol?: Yol[]; one?: string } = {}) => {
  const r = dagitim({ isler, lotlar: p.lotlar ?? [lot()], yol: p.yol ?? [], bugun: BUGUN, one: p.one });
  return (id: string) => { const s = r.get(id)!.satirlar[0]; return [s.ayrilan, s.stok, s.yolda, s.eksik]; };
};

test('aynı stok iki işe birden yeterli görünmez; erken başlayan önce alır', () => {
  const f = calis([A, B]);
  assert.deepEqual(f('B'), [0, 22, 0, 0]); assert.deepEqual(f('A'), [0, 8, 0, 19.5]);
});
test('acil iş araya girer, eksik sıradakilere geçer', () => {
  const f = calis([A, B, CC]);
  assert.deepEqual(f('C'), [0, 10, 0, 0]); assert.deepEqual(f('B'), [0, 20, 0, 2]); assert.deepEqual(f('A'), [0, 0, 0, 27.5]);
});
test('ayrılmış miktar korunur', () => {
  const f = calis([A, { ...B, ayrilan: [{ malzeme: 'M', miktar: 22 }], ayirmaZaman: '1' }, CC]);
  assert.deepEqual(f('B'), [22, 0, 0, 0]); assert.deepEqual(f('C'), [0, 8, 0, 2]);
});
test('SKT iş bitmeden dolarsa lot sayılmaz; bitiş yoksa başlangıca bakılır', () => {
  const l = [lot({ skt: '2027-01-27' })];
  assert.deepEqual(calis([A], { lotlar: l })('A'), [0, 0, 0, 27.5]);
  assert.deepEqual(calis([{ ...B, bit: '2027-01-28' }], { lotlar: l })('B'), [0, 0, 0, 22]);
  assert.deepEqual(calis([{ ...B, bit: '2027-01-27' }], { lotlar: l })('B'), [0, 22, 0, 0]);
});
test('önce SKT\'si yakın uygun lot kullanılır', () => {
  // Uzak tarihli iş kısa ömürlü lotu kullanamaz; erken iş onu tüketince uzun ömürlü lot ona kalır.
  const l = [lot({ id: 'uzun', stok: 27.5 }), lot({ id: 'kisa', skt: '2027-01-20', stok: 22 })];
  const f = calis([A, B], { lotlar: l });
  assert.deepEqual(f('B'), [0, 22, 0, 0]); assert.deepEqual(f('A'), [0, 27.5, 0, 0]);
});
test('parti 6 + 4: ilki 16,5 ayırır, ikincisi 3,5 alır', () => {
  const f = calis([is('P1', '2027-01-04', 16.5, { ayrilan: [{ malzeme: 'M', miktar: 16.5 }], ayirmaZaman: '1' }), is('P2', '2027-01-11', 11)], { lotlar: [lot({ stok: 20 })] });
  assert.deepEqual(f('P2'), [0, 3.5, 0, 7.5]);
});
test('başlangıç eşitse öncelik, sonra termin, sonra sipariş no', () => {
  const g = '2027-01-04', l = [lot({ stok: 10 })];
  assert.equal(calis([is('x', g, 10), is('y', g, 10, { oncelik: 0 })], { lotlar: l })('y')[3], 0);
  assert.equal(calis([is('x', g, 10, { termin: '2027-02-02' }), is('y', g, 10, { termin: '2027-02-01' })], { lotlar: l })('y')[3], 0);
  assert.equal(calis([is('y', g, 10), is('x', g, 10)], { lotlar: l })('x')[3], 0);
});
test('yoldaki: kabul bekleyen lot ve zamanında gelen SA kapatır, diğerleri kapatmaz', () => {
  const y = (tur: Yol['tur'], tarih?: string): Yol[] => [{ malzeme: 'M', miktar: 50, tur, tarih }];
  const t = (yol: Yol[], lotlar: Lot[] = []) => { const s = dagitim({ isler: [B], lotlar, yol, bugun: BUGUN }).get('B')!.satirlar[0]; return [s.yolda, s.eksik, s.alinacak, s.notlar[0]?.tur, s.notlar[0]?.kapsar]; };
  assert.deepEqual(t([], [lot({ durum: 'bekle' })]), [22, 0, 0, 'kabul', true]);
  assert.deepEqual(t(y('sa', '2027-01-03')), [22, 0, 0, 'sa', true]);
  // Kapatmayan kayıt eksiği göstermeye devam eder ama aynı miktar ikinci kez alınmaz.
  assert.deepEqual(t(y('sa', '2027-01-04')), [0, 22, 0, 'sa', false]);
  assert.deepEqual(t(y('sa')), [0, 22, 0, 'sa', false]);
  assert.deepEqual(t(y('onayli')), [0, 22, 0, 'onayli', false]);
  assert.deepEqual(t([{ malzeme: 'M', miktar: 5, tur: 'taslak' }]), [0, 22, 17, 'taslak', false]);
});
test('yoldaki miktar da iki işe birden sayılmaz', () => {
  const f = calis([B, CC], { lotlar: [], yol: [{ malzeme: 'M', miktar: 25, tur: 'sa', tarih: '2026-12-28' }] });
  assert.deepEqual(f('C'), [0, 0, 10, 0]); assert.deepEqual(f('B'), [0, 0, 15, 7]);
});
test('muadil ana malzemeden sonra kullanılır', () => {
  const r = dagitim({ isler: [is('A', BUGUN, 15, { gerek: [{ malzeme: 'M', alternatif: ['Z'], miktar: 15, kritik: false }] })], lotlar: [lot({ id: 'z', malzeme: 'Z' }), lot({ stok: 10 })], yol: [], bugun: BUGUN });
  assert.deepEqual([...r.get('A')!.satirlar[0].stokAkis], [['M', 10], ['Z', 5]]);
});
test('stok ayrılanın altına düşerse son ayrılan parti karşılıksız kalır', () => {
  const a = is('A', '2027-02-01', 20, { ayrilan: [{ malzeme: 'M', miktar: 20 }], ayirmaZaman: '2026-12-20' });
  const b = is('B', '2027-01-04', 15, { ayrilan: [{ malzeme: 'M', miktar: 15 }], ayirmaZaman: '2026-12-21' });
  const r = dagitim({ isler: [b, a], lotlar: [lot()], yol: [], bugun: BUGUN });
  assert.deepEqual(r.get('A')!.karsiliksiz, []); assert.deepEqual(r.get('B')!.karsiliksiz, [{ malzeme: 'M', miktar: 5 }]);
  assert.equal(r.get('B')!.satirlar[0].eksik, 5);
});
test('etki: yalnız eksiği artan işler, artış miktarıyla', () => {
  const p = { lotlar: [lot()], yol: [], bugun: BUGUN };
  const e = etki(dagitim({ ...p, isler: [A, B] }), dagitim({ ...p, isler: [A, B, CC] }), [A, B]);
  assert.deepEqual(e.map(x => [x.is.id, x.once, x.sonra]), [['B', 0, 2], ['A', 19.5, 27.5]]);
  // Sırada arkada olan partiye G2 vermek öndekini eksiğe düşürür.
  const g = etki(dagitim({ ...p, isler: [A, B] }), dagitim({ ...p, isler: [A, B], one: 'A' }), [B]);
  assert.deepEqual(g.map(x => [x.is.id, x.sonra]), [['B', 19.5]]);
});
test('kalan ayırma: tüketim düşülür, başka malzemeyle yapılan tüketim aynı satırdan düşer', () => {
  const a = [{ satir: 's', malzeme: 'M', miktar: 10 }, { satir: 's', malzeme: 'Z', miktar: 5 }];
  const t = (...x: [string, number][]) => kalanAyirma(a, x.map(([malzeme, miktar]) => ({ satir: 's', malzeme, miktar }))).map(k => k.miktar);
  assert.deepEqual(t(['M', 4]), [6, 5]); assert.deepEqual(t(['M', 12]), [0, 3]); assert.deepEqual(t(['Z', 7]), [8, 0]); assert.deepEqual(t(['M', 20]), [0, 0]);
});
test('ayrılandan fazlası yalnız serbest stoktan kullanılır', () => {
  assert.equal(tuketimSiniri({ miktar: 16, kendi: 16, diger: 10, stok: 20 }), null); // karşılıksız kalsa da kendi ayırması kullanılır
  assert.equal(tuketimSiniri({ miktar: 18, kendi: 16, diger: 10, stok: 28 }), null);
  assert.match(tuketimSiniri({ miktar: 19, kendi: 16, diger: 10, stok: 28 })!, /en çok 18/);
  assert.match(tuketimSiniri({ miktar: 1, kendi: 0, diger: 10, stok: 8 })!, /en çok 0/);
});
test('aktarma yalnız üretimi başlamamış G2\'li partiden', () => {
  const p = { durum: 1, g2: true, baslayan: false, tuketim: false, gerekce: 'x' };
  assert.equal(aktarmaHatasi(p), null);
  for (const x of [{ durum: 2 }, { baslayan: true }, { tuketim: true }, { g2: false }, { gerekce: ' ' }]) assert.ok(aktarmaHatasi({ ...p, ...x }));
});
