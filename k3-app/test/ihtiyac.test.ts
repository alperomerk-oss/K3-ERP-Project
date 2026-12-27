// Malzeme ihtiyacı kuralları (src/ihtiyac.ts). Çalıştırma: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { bomHatalari, gerekler, ihtiyacHesapla, parcaAnahtari, planla, sayi, tuketimKontrol, uygunLot, type Gerek, type Lot, type Satir } from '../src/ihtiyac.ts';

const s = (p: Partial<Satir> = {}): Satir => ({ id: 's', satir: 10, malzeme: 'A', miktar: 1, fire: 0, adetBirim: false, kritik: false, alternatif: [], ...p });
const lot = (p: Partial<Lot> = {}): Lot => ({ id: 'l', no: 'HM-0', malzeme: 'A', durum: 'kabul', outDk: 0, limitDk: 0, kabul: '2026-12-01T08:00:00Z', stok: 10, ...p });
const ger = (p: Partial<Gerek> = {}): Gerek => ({ malzeme: 'A', alternatif: [], miktar: 1, kritik: false, ...p });
const tk = (p: Partial<Parameters<typeof tuketimKontrol>[0]> = {}) => {
  const l = p.lot ?? lot();
  return tuketimKontrol({ satirlar: [s({ planlanan: 100 })], kullanilan: new Map(), lot: l, lotlar: p.lotlar ?? [l], miktar: 1, bugun: '2026-12-27', ...p });
};

test('ihtiyaç: 24 adet × 1,20 + %10 fire', () => assert.equal(planla(s({ miktar: 1.2, fire: 10 }), 24), 31.68));
test('adet birimi yukarı yuvarlanır', () => assert.equal(planla(s({ miktar: 2, fire: 5, adetBirim: true }), 3), 7));
test('tam sayı adet kayan nokta yüzünden artmaz', () => assert.equal(planla(s({ miktar: 1, fire: 10, adetBirim: true }), 10), 11));
test('sayi', () => { assert.equal(sayi('1,20'), 1.2); assert.equal(sayi('1.20'), 1.2); assert.ok(Number.isNaN(sayi('abc'))); });
test('parça anahtarı yazım farkını yok sayar', () => {
  assert.equal(parcaAnahtari('039', ' test-p-01 ', 'a'), '039|TEST-P-01|A');
  assert.equal(parcaAnahtari('039', 'tip-i', ''), parcaAnahtari('039', 'TIP-I'));   // toUpperCase('en-US')
  assert.equal(parcaAnahtari('039', 'X'), '039|X|-');
});
test('aynı malzeme tek satırda toplanır, stok bir kez sayılır', () => {
  const g = gerekler([{ satirlar: [s({ malzeme: 'A', miktar: 1 }), s({ malzeme: 'A', miktar: 2, operasyon: 'o2' })], adet: 10 }]);
  assert.equal(g.length, 1); assert.equal(g[0].miktar, 30);
  assert.equal(ihtiyacHesapla(g, [lot({ malzeme: 'A', stok: 20 })], new Map(), '2026-12-27')[0].eksik, 10);
});
test('ortak muadil stoğu iki ihtiyaca birden dağıtılmaz', () => {
  const g = [ger({ malzeme: 'A', alternatif: ['C'], miktar: 10 }), ger({ malzeme: 'B', alternatif: ['C'], miktar: 10 })];
  assert.deepEqual(ihtiyacHesapla(g, [lot({ malzeme: 'C', stok: 10 })], new Map(), '2026-12-27').map(x => x.eksik), [0, 10]);
});
test('yalnız uygun lot sayılır', () => {
  const b = '2026-12-27';
  assert.equal(uygunLot(lot({ skt: b }), b), true);                       // son gün kullanılabilir
  assert.equal(uygunLot(lot({ skt: '2026-12-26' }), b), false);
  assert.equal(uygunLot(lot({ durum: 'bekle' }), b), false);
  assert.equal(uygunLot(lot({ outDk: 600, limitDk: 600 }), b), false);
  assert.equal(uygunLot(lot({ outDk: 600, limitDk: 0 }), b), true);       // limitsiz malzeme
  assert.equal(uygunLot(lot({ stok: 0 }), b), false);
});
test('gelecek miktar ve bekleyen lot eksikten düşer, kullanılabilire girmez', () => {
  const r = ihtiyacHesapla([ger({ miktar: 31.68 })], [lot({ stok: 20 }), lot({ id: '2', durum: 'bekle', stok: 5 })], new Map([['A', 2]]), '2026-12-27')[0];
  assert.deepEqual([r.kullanilabilir, r.gelecek, r.eksik], [20, 7, 4.68]);
});
test('0,1 × 3 tam karşılanır', () => assert.equal(ihtiyacHesapla(gerekler([{ satirlar: [s({ miktar: 0.1 })], adet: 3 }]), [lot({ stok: 0.3 })], new Map(), '2026-12-27')[0].eksik, 0));
test('BOM hataları', () => {
  const br = new Map([['A', 0], ['B', 0], ['C', 1]]);
  assert.match(bomHatalari([], br)[0], /en az bir satır/i);
  assert.match(bomHatalari([s({ miktar: 0 })], br)[0], /miktar/);
  assert.match(bomHatalari([s({ miktar: 0.0005 })], br)[0], /daha küçük birim/);
  assert.match(bomHatalari([s({ fire: 101 })], br)[0], /fire/i);
  assert.match(bomHatalari([s({}), s({ satir: 20 })], br)[0], /tekrar/);
  assert.match(bomHatalari([s({ alternatif: ['C'] })], br)[0], /birim/);
  assert.deepEqual(bomHatalari([s({ alternatif: ['B'] })], br), []);
});
test('tüketim: listede olmayan engellenir, muadil kabul edilir', () => {
  assert.equal(tk({ lot: lot({ malzeme: 'Z' }) }).engel.length, 1);
  assert.equal(tk({ satirlar: [s({ alternatif: ['Z'] })], lot: lot({ malzeme: 'Z' }) }).engel.length, 0);
});
test('tüketim: aşım ve FIFO gerekçe ister, operasyon farkı yalnız uyarır', () => {
  assert.equal(tk({ satirlar: [s({ id: 's1', planlanan: 10 })], kullanilan: new Map([['s1', 8]]), miktar: 3 }).gerekceIster.length, 1);
  assert.equal(tk({ satirlar: [s({ id: 's1', planlanan: 10 })], kullanilan: new Map([['s1', 8]]), miktar: 2 }).gerekceIster.length, 0);
  const eski = lot({ id: 'e', no: 'HM-1', kabul: '2026-12-01T08:00:00Z' }), yeni = lot({ id: 'y', no: 'HM-2', kabul: '2026-12-10T08:00:00Z' });
  assert.match(tk({ lot: yeni, lotlar: [eski, yeni] }).gerekceIster[0], /HM-1/);
  assert.equal(tk({ lot: eski, lotlar: [eski, yeni] }).gerekceIster.length, 0);
  const o = tk({ satirlar: [s({ operasyon: 'o1' })], operasyon: 'o2' }); assert.equal(o.uyari.length, 1); assert.equal(o.gerekceIster.length, 0);
});
test('tüketim: önce operasyonu eşleşen satır, sonra küçük satır no', () => {
  const xs = [s({ id: '1', satir: 10, operasyon: 'o1' }), s({ id: '2', satir: 20, operasyon: 'o2' })];
  assert.equal(tk({ satirlar: xs, operasyon: 'o2' }).satir!.id, '2'); assert.equal(tk({ satirlar: xs }).satir!.id, '1');
});
