// G1 kontrol listesi kuralları (src/g1.ts). Çalıştırma: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { G1_ITEMS, G1_ROL, g1Eksik, g1SiraHatasi, g1Tamam, turOner, type G1 } from '../src/g1.ts';

const dolu = (p: Partial<G1> = {}): G1 => ({ tur: 0, m: Object.fromEntries(G1_ITEMS.map(i => [i.n, { d: 'E' as const, a: '' }])), karar: 'K', ...p });
const kalem = [{ satir: 1, rev: 'A', planbas: '2027-01-04', termin: '2027-01-29' }];
const onay = { ad: 'x', zaman: 't' };

test('liste 17 madde; hepsi cevaplanır, Hayır ve Şartlı açıklama ister', () => {
  assert.equal(G1_ITEMS.length, 17); assert.deepEqual(g1Eksik(dolu(), kalem), []);
  const g = dolu(); delete g.m[5]; g.m[11] = { d: 'H', a: '' }; g.m[4] = { d: 'S', a: ' ' };
  const e = g1Eksik(g, kalem).join(' '); assert.match(e, /5/); assert.match(e, /madde 4, madde 11/);
});
test('üretim başlangıcı zorunlu ve terminden sonra olamaz', () => {
  assert.match(g1Eksik(dolu(), [{ satir: 1, rev: 'A', termin: '2027-01-29' }])[0], /Satır 1/);
  assert.match(g1Eksik(dolu(), [{ satir: 1, rev: 'A', planbas: '2027-01-30', termin: '2027-01-29' }])[0], /terminden sonra/);
  assert.deepEqual(g1Eksik(dolu(), [{ satir: 1, rev: 'A', planbas: '2027-01-29', termin: '2027-01-29' }]), []);
});
test('başlangıç geçmişte olamaz; onay sürerken gün geçmesi durdurmaz; termini geçmiş siparişte terminden sonra olabilir', () => {
  assert.match(g1Eksik(dolu(), kalem, '2027-01-05', true)[0], /geçmişte/);
  assert.deepEqual(g1Eksik(dolu(), kalem, '2027-01-05'), []); assert.deepEqual(g1Eksik(dolu(), kalem, '2027-01-04', true), []);
  assert.deepEqual(g1Eksik(dolu(), [{ ...kalem[0], planbas: '2027-02-10' }], '2027-02-01', true), []);
});
test('üst yönetim onayı en son', () => {
  assert.match(g1SiraHatasi(dolu({ tur: 2, onay: { op: onay } }), 'ust')!, /kalite/); assert.equal(g1SiraHatasi(dolu({ tur: 2 }), 'op'), undefined);
  assert.equal(g1SiraHatasi(dolu({ tur: 2, onay: { op: onay, kalite: onay, uretim: onay } }), 'ust'), undefined);
});
test('karar: şartlı kabul koşul, ret gerekçe ister', () => {
  assert.equal(g1Eksik(dolu({ karar: undefined }), kalem).length, 1);
  assert.equal(g1Eksik(dolu({ karar: 'S' }), kalem).length, 1); assert.equal(g1Eksik(dolu({ karar: 'R' }), kalem).length, 1);
  assert.deepEqual(g1Eksik(dolu({ karar: 'S', kosul: 'k' }), kalem), []);
});
test('onaylar sipariş türüne göre', () => {
  assert.deepEqual([0, 1, 2].map(t => G1_ROL[t].length), [1, 3, 4]);
  assert.equal(g1Tamam(dolu()), false); assert.equal(g1Tamam(dolu({ onay: { op: onay } })), true);
  assert.equal(g1Tamam(dolu({ tur: 1, onay: { op: onay, kalite: onay } })), false);
  assert.equal(g1Tamam(dolu({ tur: 1, onay: { op: onay, kalite: onay, uretim: onay } })), true);
  assert.equal(g1Tamam(dolu({ karar: 'R', onay: { op: onay } })), false);
});
test('şartlı kabul, koşul kapanmadan G1 sayılmaz', () => {
  assert.equal(g1Tamam(dolu({ karar: 'S', kosul: 'k', onay: { op: onay } })), false);
  assert.equal(g1Tamam(dolu({ karar: 'S', kosul: 'k', kapanis: 'e-posta', onay: { op: onay } })), true);
});
test('sipariş türü önerisi', () => {
  assert.equal(turOner({ oncekiSiparis: 0, yeniParca: true }), 2); assert.equal(turOner({ oncekiSiparis: 3, yeniParca: true }), 1); assert.equal(turOner({ oncekiSiparis: 3, yeniParca: false }), 0);
});
test('her satırda teknik resim / model revizyonu istenir', () => {
  assert.deepEqual(g1Eksik(dolu(), [{ ...kalem[0], rev: ' ' }]), ['Satır 1: teknik resim / model rev zorunlu.']);
});
