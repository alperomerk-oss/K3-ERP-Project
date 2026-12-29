import assert from 'node:assert/strict';
import { test } from 'node:test';
import { eksikTuketim, kurHatasi, rafOmru, type Adim, type MzSatir } from '../src/uretimkural.ts';

const adim = (id: string, sira: number, x: Partial<Adim> = {}): Adim => ({ id, sira, operasyon: id, mz: true, durum: 'acik', ...x });
const kesim = adim('kesim', 10), serim = adim('serim', 20), kur = adim('kur', 30, { mz: false }), boya = adim('boya', 40);
const s = (ad: string, operasyon?: string, kullanilan = 0): MzSatir => ({ ad, operasyon, planlanan: 2, kullanilan });

test('adıma bağlı malzeme kaydedilmeden o adım bitmez', () => {
  const a = [kesim, serim, kur];
  assert.deepEqual(eksikTuketim([s('Prepreg', 'serim')], a, { tip: 'bitir', adim: 'serim' }), ['Prepreg']);
  assert.deepEqual(eksikTuketim([s('Prepreg', 'serim')], a, { tip: 'bitir', adim: 'kesim' }), []);
  assert.deepEqual(eksikTuketim([s('Prepreg', 'serim', 1)], a, { tip: 'bitir', adim: 'serim' }), []);
});
test('adımı belli olmayan malzeme son malzeme adımında istenir', () => {
  assert.deepEqual(eksikTuketim([s('Prepreg')], [kesim, serim], { tip: 'bitir', adim: 'kesim' }), []);
  assert.deepEqual(eksikTuketim([s('Prepreg')], [{ ...kesim, durum: 'bitti' }, serim], { tip: 'bitir', adim: 'serim' }), ['Prepreg']);
  assert.deepEqual(eksikTuketim([s('Prepreg')], [kesim, { ...serim, durum: 'atlandi' }], { tip: 'bitir', adim: 'kesim' }), ['Prepreg']);
  // bağlı olduğu adım uygulanmıyorsa adımsız sayılır
  assert.deepEqual(eksikTuketim([s('Prepreg', 'serim')], [kesim, { ...serim, durum: 'atlandi' }], { tip: 'bitir', adim: 'kesim' }), ['Prepreg']);
});
test('kür, kendinden önceki malzemeleri bekler; sonrakini beklemez', () => {
  const a = [{ ...kesim, durum: 'bitti' as const }, { ...serim, durum: 'bitti' as const }, kur, boya];
  assert.deepEqual(eksikTuketim([s('Prepreg', 'serim'), s('Boya', 'boya')], a, { tip: 'kur', adim: 'kur' }), ['Prepreg']);
  assert.deepEqual(eksikTuketim([s('Prepreg')], a.slice(0, 3), { tip: 'kur', adim: 'kur' }), ['Prepreg']);
  assert.deepEqual(eksikTuketim([s('Prepreg')], a, { tip: 'kur', adim: 'kur' }), []); // boyada da kaydedilebilir
});
test('kapanışta hiç tüketilmemiş her satır istenir', () => {
  assert.deepEqual(eksikTuketim([s('A', 'serim', 1), s('B'), { ...s('C'), planlanan: 0 }], [], { tip: 'kapat' }), ['B']);
});

const simdi = new Date('2026-12-28T12:00:00Z');
const iyi = { hedef: 130, alt: 125, ust: 135, sure: 90, bas: '2026-12-28T08:00:00Z', bit: '2026-12-28T10:00:00Z' };
test('kür değerleri', () => {
  assert.equal(kurHatasi(iyi, true, simdi), null);
  assert.match(kurHatasi({ ...iyi, hedef: 140 }, true, simdi)!, /Sıcaklık hedef/);
  assert.match(kurHatasi({ ...iyi, hedef: 140 }, false, simdi)!, /arasında/);
  assert.match(kurHatasi({ ...iyi, alt: 150 }, true, simdi)!, /alt limit üst/);
  assert.match(kurHatasi({ ...iyi, hedef: NaN }, false, simdi)!, /geçerli bir sayı/);
  assert.match(kurHatasi({ ...iyi, sure: null }, true, simdi)!, /Kürleme süresi/);
  assert.match(kurHatasi({ ...iyi, bit: '2026-12-28T07:00:00Z' }, false, simdi)!, /başlangıçtan sonra/);
  assert.match(kurHatasi({ ...iyi, bit: '2026-12-29T07:00:00Z' }, false, simdi)!, /gelecekte/);
  assert.match(kurHatasi({ ...iyi, sure: 180 }, true, simdi)!, /120 dk sürmüş/);
  assert.equal(kurHatasi({ ...iyi, sure: 180 }, false, simdi), null); // kısa çevrim sapma olarak kaydedilebilir
  assert.equal(kurHatasi({ hedef: null, alt: null, ust: null, sure: null }, false, simdi), null);
});

test('asgari kalan raf ömrü', () => {
  const b = '2026-12-28';
  assert.deepEqual(rafOmru('%80', '2027-12-28', '2026-12-01', b), {});
  assert.match(rafOmru('en az %80', '2027-01-28', '2026-01-28', b).hata!, /%8; .*%80/);
  assert.deepEqual(rafOmru('80 %', '2027-12-28', '', b), { uretimGerek: true });
  assert.match(rafOmru('6 ay', '2027-05-01', '', b).hata!, /6 ay/);
  assert.deepEqual(rafOmru('en az 6 ay', '2027-06-28', '', b), {});
  assert.match(rafOmru('90 gün', '2027-03-01', '', b).hata!, /63 gün/);
  assert.deepEqual(rafOmru('2 ay', '2027-02-28', '', '2026-12-31'), {}); // ay sonu taşmaz
  assert.deepEqual(rafOmru('makul süre', '2027-03-01', '', b), { okunamadi: true });
  assert.deepEqual(rafOmru('%80 veya 6 ay', '2027-03-01', '', b), { okunamadi: true });
  assert.deepEqual(rafOmru('', '2027-03-01', '', b), {});
});
