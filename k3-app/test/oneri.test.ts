// Talep önerisi, malzeme planı ve kapatılan SA miktarı (src/planlama.ts malzemePlani, src/ihtiyac.ts saKalan). Çalıştırma: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { saDurumu, saKalan, type Lot } from '../src/ihtiyac.ts';
import { malzemePlani, type Is, type Yol } from '../src/planlama.ts';

const BUGUN = '2026-12-27';
const lot = (p: Partial<Lot> = {}): Lot => ({ id: 'l1', no: 'HM-1', malzeme: 'M', durum: 'kabul', outDk: 0, limitDk: 0, kabul: '2026-12-01', stok: 30, ...p });
const is = (id: string, bas: string, miktar: number, p: Partial<Is> = {}): Is => ({ id, ad: id, bas, oncelik: 2, sipno: id, gerek: [{ malzeme: 'M', alternatif: [], miktar, kritik: false }], ...p });
const A = is('A', '2027-02-27', 27.5), B = is('B', '2027-01-03', 22);
const yol = (miktar: number, tur: Yol['tur'], tarih?: string): Yol => ({ malzeme: 'M', miktar, tur, tarih, no: 'X' });
const plan = (isler: Is[], p: { lotlar?: Lot[]; yol?: Yol[]; min?: number; pasif?: boolean } = {}) =>
  malzemePlani({ isler, lotlar: p.lotlar ?? [lot()], yol: p.yol ?? [], kartlar: [{ id: 'M', min: p.min, pasif: p.pasif }], bugun: BUGUN }).satirlar[0];

test('öneri = ihtiyaç + minimum − stok; tarih ilk eksiğe düşen işin başlangıcı', () => {
  const s = plan([A, B], { min: 20 });
  assert.deepEqual([s.ihtiyac, s.eksik, s.oneri, s.tarih], [49.5, 19.5, 39.5, '2027-02-27']);
  assert.equal(plan([is('B', '2027-02-02', 22), is('C', '2027-02-03', 82.5), is('D', '2027-02-04', 44)], { lotlar: [lot({ stok: 2.5 })], min: 20 }).oneri, 166);
});
test('hazırlanan talep öneriden düşer, eksik görünmeye devam eder', () => {
  const s = plan([A, B], { min: 20, yol: [yol(39.5, 'taslak')] });
  assert.deepEqual([s.oneri, s.eksik, s.talepte, s.yolda], [0, 19.5, 39.5, 0]);
});
test('geç gelen SA ikinci kez önerilmez, uyarı verir', () => {
  const s = plan([A, B], { yol: [yol(19.5, 'sa', '2027-03-10')] });
  assert.deepEqual([s.oneri, s.eksik, s.gec.map(n => [n.miktar, n.tarih])], [0, 19.5, [[19.5, '2027-03-10']]]);
  assert.deepEqual(plan([A, B], { yol: [yol(19.5, 'sa', '2027-02-20')] }).gec, []);
});
test('yalnız minimum eksikse ihtiyaç tarihi bugündür', () => {
  const s = plan([], { min: 50 });
  assert.deepEqual([s.oneri, s.tarih, s.minAlti, s.minKalan], [20, BUGUN, true, 30]);
});
test('minimum uyarısı sıradaki işler düşüldükten sonra kalan stoğa bakar', () => {
  const s = plan([B], { min: 20 }); // stok 30 minimumun üstünde, ama 22 m² sıradaki işe gidecek
  assert.deepEqual([s.minAlti, s.minKalan, s.oneri], [true, 8, 12]);
  assert.equal(plan([B], { min: 8 }).minAlti, false);
});
test('raf ömürlü lot minimum stokta sayılır; süresi geçmiş lot sayılmaz', () => {
  assert.equal(plan([], { min: 20, lotlar: [lot({ skt: '2027-01-15' })] }).oneri, 0);
  assert.equal(plan([], { min: 20, lotlar: [lot({ skt: '2026-12-26' })] }).oneri, 20);
});
test('ayrılmış miktar ihtiyaçta ve stokta birbirini götürür', () => {
  const s = plan([{ ...B, ayrilan: [{ malzeme: 'M', miktar: 22 }], ayirmaZaman: '1' }, A]);
  assert.deepEqual([s.stok, s.ayrilan, s.serbest, s.oneri], [30, 22, 8, 19.5]);
});
test('muadil stoğu önce ihtiyaca sayılır, kendi minimumunu eksiltir', () => {
  const r = malzemePlani({ isler: [is('A', '2027-02-27', 10, { gerek: [{ malzeme: 'M', alternatif: ['Z'], miktar: 10, kritik: true }] })], lotlar: [lot({ malzeme: 'Z', stok: 12 })], yol: [], kartlar: [{ id: 'M' }, { id: 'Z', min: 5 }], bugun: BUGUN }).satirlar;
  assert.deepEqual(r.map(s => [s.malzeme, s.eksik, s.oneri]), [['M', 0, 0], ['Z', 0, 3]]);
});
test('tarihi geçmiş veya girilmemiş iş; hareketsiz kart listeye girmez', () => {
  assert.equal(plan([is('E', '2026-12-01', 40)]).tarih, BUGUN);
  assert.equal(plan([is('T', '9999-12-31', 40)]).tarih, undefined);
  assert.equal(plan([], { lotlar: [] }), undefined);
});
test('karşılıksız ayırma plandan okunur ve yeniden önerilir', () => {
  const r = malzemePlani({ isler: [{ ...B, ayrilan: [{ malzeme: 'M', miktar: 22 }], ayirmaZaman: '1' }], lotlar: [lot({ durum: 'diger' })], yol: [], kartlar: [{ id: 'M' }], bugun: BUGUN });
  assert.deepEqual([r.karsiliksiz.map(k => k.miktar), r.satirlar[0].oneri, r.satirlar[0].ayrilan], [[22], 22, 0]);
});
test('kapatılan SA miktarı beklenmez; SA durumu', () => {
  const k = (m: number, t = 0, kap?: number) => ({ k3_miktar: m, k3_teslimalinan: t, k3_kapananmiktar: kap });
  assert.deepEqual([saKalan(k(100, 80)), saKalan(k(100, 80, 20)), saKalan(k(10, 12)), saKalan(k(0.3, 0.1))], [20, 0, 0, 0.2]);
  assert.deepEqual([[k(100, 80, 20)], [k(100, 0, 100)], [k(100, 80, 20), k(5)], [k(5)], [k(100, 0, 100), k(5)]].map(saDurumu), ['tamam', 'iptal', 'kismi', 'acik', 'acik']);
});
