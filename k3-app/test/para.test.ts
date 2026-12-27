import assert from 'node:assert/strict';
import { test } from 'node:test';
import { tlTutari, topla, toplamlariOku, toplamlariYaz, tutarMetni } from '../src/para.ts';
const T = 313000000, E = T + 1;
test('birimler ayrı toplanır, çevrilmez', () => {
  const ts = topla([{ para: T, tutar: 0.1 }, { para: E, tutar: 500 }, { para: T, tutar: 0.2 }]);
  assert.deepEqual(ts, [{ para: T, tutar: 0.3 }, { para: E, tutar: 500 }]);
  assert.equal(tutarMetni(ts), '0,3 TRY · 500 EUR'); assert.equal(tlTutari(ts), null); assert.equal(tlTutari([ts[0]]), 0.3);
  assert.deepEqual(toplamlariOku(toplamlariYaz(ts)), ts);
});
test('eski kayıt ve asıl uygulamada değişen toplam', () => {
  assert.deepEqual(toplamlariOku({ k3_toplam: 10, k3_parabirimi: E }), [{ para: E, tutar: 10 }]);
  assert.deepEqual(toplamlariOku({ k3_toplam: 99, k3_parabirimi: T, k3_toplamlar: JSON.stringify([{ para: T, tutar: 5 }, { para: E, tutar: 1 }]) }), [{ para: T, tutar: 99 }]);
  assert.equal(toplamlariYaz(topla([{ para: E, tutar: 1 }])).k3_toplamlar, null);
});
