// Teklif formu kuralları (src/teklifkural.ts). Çalıştırma: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { adetHatasi, sonRet, tarihHatalari, teklifFarki } from '../src/teklifkural.ts';

test('adet tam sayıdır; ondalık ve binlik ayırıcı reddedilir', () => {
  assert.equal(adetHatasi('2', 10), undefined);
  for (const s of ['2,5', '1.250', '', '0']) assert.match(adetHatasi(s, 10)!, /Satır 10: miktar/);
});
test('geçerlilik ve termin geçmişte olamaz, bugün olur', () => {
  assert.deepEqual(tarihHatalari('2027-01-01', [{ satir: 10, termin: '2027-01-01' }, { satir: 20 }], '2027-01-01'), []);
  assert.equal(tarihHatalari('2026-12-31', [{ satir: 10, termin: '2026-12-30' }], '2027-01-01').length, 2);
});
test('değişiklik dökümü: değişen alan, eklenen ve silinen satır', () => {
  const e = { bas: { 'ödeme şartı': '30 gün' }, kalemler: [{ satir: 10, alan: { miktar: '2', termin: '' } }, { satir: 20, alan: { miktar: '1' } }] };
  assert.equal(teklifFarki(e, e), '');
  assert.equal(teklifFarki(e, { bas: { 'ödeme şartı': '60 gün' }, kalemler: [{ satir: 10, alan: { miktar: '3', termin: '05.02.2027' } }, { satir: 30, alan: {} }] }),
    'ödeme şartı 30 gün → 60 gün; satır 10: miktar 2 → 3, termin — → 05.02.2027; satır 30 eklendi; satır 20 silindi');
});
test('son ret gerekçesi, yeniden gönderilince kalkar', () => {
  const g = 'a: Onaya gönderildi (1 seviye).\nb: Reddedildi, düzeltme için taslağa döndü: fiyat: düşük';
  assert.equal(sonRet(g), 'fiyat: düşük'); assert.equal(sonRet(g + '\nc: Onaya gönderildi (1 seviye).'), undefined); assert.equal(sonRet(), undefined);
});
