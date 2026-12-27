import assert from 'node:assert/strict';
import { test } from 'node:test';
import { anaTutar, genelToplam, gerekliKurlar, kurMetni, kurOku, tlTutari, topla, tutarMetni, type Kur } from '../src/para.ts';
const T = 313000000, E = T + 1, U = T + 2;
const tl = { [E]: 55, [U]: 50 };
const kur: Kur = { tarih: '2026-12-25', kaynak: 'TCMB döviz satış', tl: { [E]: 54.983 }, cevrim: [E] };
test('EUR kalem güncel kurla TRY toplama eklenir', () => assert.deepEqual(genelToplam([{ para: T, tutar: 1000 }, { para: E, tutar: 10 }], T, tl), { toplam: 1550, eksik: false }));
test('ana birim EUR iken TRY ve USD kalem TL üzerinden çevrilir', () => {
  assert.equal(anaTutar({ para: T, tutar: 5500 }, E, tl), 100); assert.equal(anaTutar({ para: U, tutar: 110 }, E, tl), 100);
  assert.equal(genelToplam([{ para: E, tutar: 1 }, { para: T, tutar: 5500 }, { para: U, tutar: 110 }], E, tl).toplam, 201);
});
test('görünen kalem tutarlarının toplamı genel toplama eşittir', () => {
  const ks = [1, 2, 3].map(() => ({ para: U, tutar: 0.333 }));
  assert.equal(genelToplam(ks, T, { [U]: 51.4609 }).toplam, Math.round(3 * anaTutar(ks[0], T, { [U]: 51.4609 })! * 100) / 100);
});
test('kur yoksa kalem toplama girmez ve eksik görünür', () => assert.deepEqual(genelToplam([{ para: T, tutar: 5 }, { para: E, tutar: 1 }], T, {}), { toplam: 5, eksik: true }));
test('kur yalnız farklı birim varsa gerekir', () => {
  assert.deepEqual(gerekliKurlar([E, E], E), []); assert.deepEqual(gerekliKurlar([], E), []);
  assert.deepEqual(gerekliKurlar([T, E], T), [E]); assert.deepEqual(gerekliKurlar([T], E), [E]); assert.deepEqual(gerekliKurlar([U], E), [E, U]);
});
test('kur metni ve TL eşiği', () => {
  assert.equal(kurMetni(kur), '1 EUR = 54,983 TRY (TCMB döviz satış, 25.12.2026)'); assert.equal(kurMetni({ ...kur, cevrim: [] }), ''); assert.equal(kurMetni(null), '');
  assert.equal(tlTutari({ k3_toplam: 100, k3_parabirimi: E, k3_kurlar: JSON.stringify(kur) }), 5498.3);
  assert.equal(tlTutari({ k3_toplam: 100, k3_parabirimi: E }), null); assert.equal(tlTutari({ k3_toplam: 100 }), 100); assert.equal(kurOku({ k3_kurlar: 'bozuk' }), null);
});
test('listelerde farklı ana birimler eklenmez', () => assert.equal(tutarMetni(topla([{ para: T, tutar: 0.1 }, { para: E, tutar: 500 }, { para: T, tutar: 0.2 }])), '0,3 TRY · 500 EUR'));
