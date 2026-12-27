// Malzeme ihtiyacı kuralları (src/ihtiyac.ts). Çalıştırma: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { bomHatalari, gerekler, ihtiyacHesapla, kullanimDus, minimumAltinda, parcaAnahtari, planla, sayi, sayiOku, sayiYaz, tuketimKontrol, ucHane, uygunLot, type Gerek, type Lot, type Satir } from '../src/ihtiyac.ts';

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
test('sayi: binlik ve ondalik', () => {
  for (const [t, n] of [['1.200,5', 1200.5], ['1.000.000', 1000000], ['0.125', 0.125], ['3.28', 3.28], ['1.2345', 1.2345], ['1,250', 1.25], ['1000', 1000], ['-18,5', -18.5], [' 5 ', 5], ['.5', 0.5]] as const) assert.equal(sayi(t), n, t);
  for (const t of ['1.000', '12.500', '1.25,5', '1,000.5', '1,2,3', '1 000', '1e3', '']) assert.ok(Number.isNaN(sayi(t)), t);
});
test('sayiOku: belirsiz yazim nasil yazilacagini soyler', () => {
  assert.throws(() => sayiOku('1.250', 'Miktar'), /Miktar.*1250.*1,250/);
  assert.throws(() => sayiOku('abc', 'Miktar'), /geçerli bir sayı/);
  assert.equal(sayiOku('', 'Miktar'), null); assert.equal(sayiOku('1,5', 'Miktar'), 1.5);
});
test('sayiYaz: forma yazilan deger ayni okunur', () => {
  for (const n of [1.25, 0.125, 1000, 1000.5, 1234.567, 0]) assert.equal(sayi(sayiYaz(n)), n);
  assert.equal(sayiYaz(undefined), '');
});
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
  assert.match(tk({ satirlar: [s({ id: 's1', planlanan: 5.28 })], kullanilan: new Map([['s1', 4]]), miktar: 1.5 }).gerekceIster[0], /toplam 5,5, planlanan 5,28\./);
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
const B = '2026-12-27';
test('parça anahtarı: İ, I, i ve ı aynı sayılır', () => {
  const k = parcaAnahtari('039', 'TIP-I');
  for (const x of ['TİP-İ', 'tip-i', 'tıp-ı', 'tip-i̇']) assert.equal(parcaAnahtari('039', x), k);
});
test('kesişen muadiller: karşılanabilir ihtiyaç eksik görünmez', () => {
  const g1 = [ger({ malzeme: 'A', alternatif: ['C', 'D'], miktar: 10 }), ger({ malzeme: 'B', alternatif: ['C'], miktar: 10 })];
  const r1 = ihtiyacHesapla(g1, [lot({ malzeme: 'C' }), lot({ id: '2', malzeme: 'D' })], new Map(), B);
  assert.deepEqual(r1.map(x => [x.kullanilabilir, x.eksik]), [[10, 0], [10, 0]]);
  const g2 = [ger({ malzeme: 'A', alternatif: ['B'], miktar: 10 }), ger({ malzeme: 'B', alternatif: ['C'], miktar: 10 })];
  assert.deepEqual(ihtiyacHesapla(g2, [lot({ malzeme: 'B' }), lot({ id: '2', malzeme: 'C' })], new Map(), B).map(x => x.eksik), [0, 0]);
});
test('yoldaki malzeme muadille birlikte en az eksik kalacak şekilde sayılır', () => {
  const g = [ger({ malzeme: 'A', alternatif: ['C'], miktar: 10 }), ger({ malzeme: 'B', alternatif: ['C'], miktar: 10 })];
  const r = ihtiyacHesapla(g, [lot({ malzeme: 'C' })], new Map([['A', 10]]), B);
  assert.deepEqual(r.map(x => x.eksik), [0, 0]);
  r.forEach(x => assert.ok(x.kullanilabilir + x.gelecek >= x.miktar));
});
test('muadil yalnız tanımlandığı satırda geçerli', () => {
  const g = gerekler([{ satirlar: [s({ operasyon: 'o1', alternatif: ['C'] }), s({ operasyon: 'o2' })], adet: 10 }]);
  const r = ihtiyacHesapla(g, [lot({ malzeme: 'C', stok: 20 })], new Map(), B);
  assert.equal(r.reduce((a, x) => a + x.eksik, 0), 10);
});
test('kopyası olmayan iş emrinde kullanılan malzeme ihtiyaçtan düşer', () => {
  const r = kullanimDus([s({ miktar: 1, fire: 10, alternatif: ['C'] }), s({ malzeme: 'B' })], 10, new Map([['A', 6], ['C', 2]]));
  assert.deepEqual(gerekler([{ satirlar: r, adet: 1 }]).map(x => x.miktar), [3, 10]);
});
test('3 haneden küçük miktar yakalanır', () => {
  assert.equal(ucHane(0.0004), false); assert.equal(ucHane(0.1 + 0.2), true); assert.equal(ucHane(31.68), true);
  assert.match(bomHatalari([s({ fire: 2.0005 })], new Map([['A', 0]]))[0], /fire/i);
});
test('minimum stok: altına düşen malzeme bulunur, yoldaki yetiyorsa yeni talep istenmez', () => {
  const k = (id: string, min?: number, pasif = false) => ({ id, min, pasif });
  const lotlar = [lot({ id: 'l1', malzeme: 'A', stok: 5 }), lot({ id: 'l2', malzeme: 'B', stok: 5 }), lot({ id: 'l3', malzeme: 'C', stok: 20 }), lot({ id: 'l4', malzeme: 'F', stok: 50, durum: 'bekle' })];
  const r = minimumAltinda([k('A', 20), k('B', 20), k('C', 20), k('D'), k('E', 20, true), k('F', 20)], lotlar, new Map([['B', 15]]), '2026-12-27');
  assert.deepEqual(r.map(x => [x.id, x.kullanilabilir, x.gelecek, x.talepGerek]), [['A', 5, 0, true], ['B', 5, 15, false], ['F', 0, 50, false]]);
});
