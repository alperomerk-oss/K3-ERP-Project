// Kalıp bakım kuralları (src/bakim.ts). Çalıştırma: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { bakimDurumu, sonrakiBakim } from '../src/bakim.ts';

test('sonraki bakım: son bakım + aralık, ay ve yıl geçişiyle', () => {
  assert.equal(sonrakiBakim('2026-12-20', 30), '2027-01-19');
  assert.equal(sonrakiBakim(undefined, 30), undefined); assert.equal(sonrakiBakim('2026-12-20', 0), undefined);
});
test('bakım durumu: günü bugünse geçmemiştir', () => {
  assert.equal(bakimDurumu({ sonraki: '2027-01-01' }, '2027-01-01'), 'Bakımı yaklaşıyor');
  assert.equal(bakimDurumu({ sonraki: '2026-12-31' }, '2027-01-01'), 'Bakımı geçti');
  assert.equal(bakimDurumu({ sonraki: '2027-01-16' }, '2027-01-01'), 'Uygun');
  assert.equal(bakimDurumu({}, '2027-01-01'), 'Bakım tarihi yok'); assert.equal(bakimDurumu({ pasif: true, sonraki: '2020-01-01' }, '2027-01-01'), 'Kullanım dışı');
});
