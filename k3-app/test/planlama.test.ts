// Parti ve kür çevrimi kuralları (src/planlama.ts). Çalıştırma: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { acikAdet, adetHatasi, bolmeHatasi, faiSirasi, kurDisi, partiOzeti, urunSec, yeniPartiNo, type Parti } from '../src/planlama.ts';

const p = (no: number, adet: number, durum = 0): Parti => ({ id: `ie${no}`, no, adet, durum });
const u = (n: number) => ({ kod: `039-001-000-${String(n).padStart(3, '0')}` });
const son = (xs: { kod: string }[]) => xs.map(x => Number(x.kod.slice(-3)));

test('partiler 6 + 5, sipariş 10: kaydedilmez', () => assert.match(adetHatasi(10, [p(1, 6)], 5)!, /en çok 4/));
test('partiler 6 + 4, sipariş 10: olur', () => assert.equal(adetHatasi(10, [p(1, 6)], 4), null));
test('kalan yoksa açıkça söyler', () => assert.match(adetHatasi(10, [p(1, 6), p(2, 4)], 1)!, /tamamı/));
test('iptal parti adetten sayılmaz, numarası yeniden kullanılmaz', () => {
  const ps = [p(1, 6), p(2, 4, 6)];
  assert.equal(acikAdet(10, ps), 4); assert.equal(yeniPartiNo(ps), 3); assert.equal(yeniPartiNo([]), 1);
});
test('geçersiz adet', () => { for (const n of [0, -1, 1.5, NaN]) assert.match(adetHatasi(10, [], n)!, /tam sayı/, String(n)); });

test('ürünler en küçük numaradan atanır', () => assert.deepEqual(son(urunSec([u(9), u(7), u(10), u(8)], 2)), [7, 8]));
test('ilk ürün seçilince oradan başlar', () => assert.deepEqual(son(urunSec([u(1), u(2), u(3), u(4)], 2, u(3).kod)), [3, 4]));
test('seçilen aralık yetmezse hata', () => assert.throws(() => urunSec([u(1), u(2), u(3)], 2, u(3).kod), /1 ürün/));
test('listede olmayan ilk ürün', () => assert.throws(() => urunSec([u(1)], 1, u(5).kod), /bağlı/));
test('boş ürün adetten azsa hata', () => assert.throws(() => urunSec([u(1)], 2), /1 ürün/));

const b = (x: Partial<Parameters<typeof bolmeHatasi>[0]> = {}) => bolmeHatasi({ durum: 0, adet: 10, yeni: 4, baslayan: false, tuketim: false, ...x });
test('taslak ve G2 verilmiş iş emri bölünür', () => { assert.equal(b(), null); assert.equal(b({ durum: 1 }), null); });
test('üretimi başlamış, HOLD, kapanmış iş emri bölünmez', () => {
  for (const durum of [2, 3, 4, 5, 6]) assert.ok(b({ durum }), String(durum));
  assert.match(b({ durum: 1, baslayan: true })!, /başla/); assert.match(b({ tuketim: true })!, /malzeme/i);
});
test('bölünen adet en az 1, en çok adet − 1', () => { for (const yeni of [0, 10, 11, 2.5]) assert.match(b({ yeni })!, /1 ile 9/); assert.match(b({ adet: 1, yeni: 1 })!, /bölünemez/); });

test('sipariş özeti', () => {
  assert.equal(partiOzeti(10, [p(1, 6, 2)]), '10 adet: 6 üretimde, 4 iş emri açılmadı');
  assert.equal(partiOzeti(10, [p(1, 3, 4), p(2, 2, 5), p(3, 5, 0), p(4, 9, 6)]), '10 adet: 5 üretimi tamamlandı, 5 G2 bekliyor');
  assert.equal(partiOzeti(10, []), '10 adet: 10 iş emri açılmadı');
});

test('FAI ilk partide yapılır', () => {
  const ps = [p(2, 4), p(1, 6, 2)];
  assert.equal(faiSirasi(ps, 'ie1'), null); assert.equal(faiSirasi(ps, 'ie2')?.no, 1);
});
test('ilk parti iptal ya da FAI almadan kapandıysa sıra sonrakine geçer', () => { for (const d of [4, 5, 6]) assert.equal(faiSirasi([p(1, 6, d), p(2, 4)], 'ie2'), null); });

const ur = (n: number, hurda = false) => ({ id: `u${n}`, kod: `K${n}`, hurda });
test('çevrime girmeyen ürünler', () => {
  assert.deepEqual(kurDisi([ur(1), ur(2), ur(3)], [{ urunler: ['u1'] }]), ['K2', 'K3']);
  assert.deepEqual(kurDisi([ur(1), ur(2)], [{ urunler: ['u1'] }, { urunler: ['u2'] }]), []);
  assert.deepEqual(kurDisi([ur(1), ur(2, true)], [{ urunler: ['u1'] }]), []);
});
test('ürün satırı olmayan eski çevrim bütün ürünleri kapsar', () => assert.deepEqual(kurDisi([ur(1), ur(2)], [{}]), []));
