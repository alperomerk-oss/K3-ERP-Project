import assert from 'node:assert/strict';
import { test } from 'node:test';
import { adimlariKur, adminGec, approveStep, check, current, onaylayanlarOku, type Kural } from '../src/zincir.ts';

const A = { ad: 'Test A', eposta: 'a@ornek.test' }, B = { ad: 'Test B', eposta: 'b@ornek.test' }, Z = { ad: 'Test Z', eposta: '' };
const k = (sira: number, onaylayanlar: Kural['onaylayanlar'], kosul = 'Her zaman', rol = 'Kalite'): Kural => ({ sira, rol, onaylayanlar, kosul });
const kisi = (a: typeof A) => ({ name: a.ad, upn: a.eposta });

test('bir kuraldaki kişilerin hepsi yazıldıkları sırayla onaylar', () => {
  const c = adimlariKur([k(1, [A, B])]);
  assert.deepEqual(c.map(a => [a.seviye, a.adaylar.map(x => x.ad)]), [[1, ['Test A']], [2, ['Test B']]]);
  assert.match(check(c, kisi(B)).err!, /Test A/);
  const r = approveStep(c, kisi(A)); assert.equal(r.tamam, false); assert.equal(current(r.chain)!.adaylar[0].ad, 'Test B');
  assert.equal(approveStep(r.chain, kisi(B)).tamam, true);
});
test('aynı kişi iki koşulda da varsa bir kez onaylar; aynı sıradaki farklı kişi yedektir', () => {
  assert.equal(adimlariKur([k(2, [A], 'Tutar'), k(2, [A], 'Kritik')]).length, 1);
  assert.deepEqual(adimlariKur([k(1, [A]), k(1, [Z])])[0].adaylar.map(x => x.ad), ['Test A', 'Test Z']);
});
test('sıralar küçükten büyüğe dizilir ve seviyeler baştan numaralanır', () => {
  assert.deepEqual(adimlariKur([k(4, [Z]), k(1, [A, B])]).map(a => `${a.seviye}${a.adaylar[0].ad}`), ['1Test A', '2Test B', '3Test Z']);
});
test('kişisi olmayan kural yine bir adım açar', () => assert.equal(adimlariKur([k(1, [])]).length, 1));
test('eski tek kişilik kural okunur; asıl uygulamada değişen ilk kişi geçerlidir', () => {
  assert.deepEqual(onaylayanlarOku(null, 'Test A', 'a@ornek.test'), [A]);
  assert.deepEqual(onaylayanlarOku(JSON.stringify([A, B]), 'Test Z', ''), [Z, B]);
  assert.deepEqual(onaylayanlarOku('bozuk', '', ''), []);
});
test('admin bekleyen adımları gerekçeyle geçer, verilmiş onaya dokunmaz', () => {
  const c = approveStep(adimlariKur([k(1, [A, B]), k(2, [Z])]), kisi(A)).chain;
  assert.throws(() => adminGec(c, { name: 'Test Admin', upn: '' }, ' '), /gerekçe/);
  const r = adminGec(c, { name: 'Test Admin', upn: '' }, 'deneme');
  assert.equal(r.tamam, true); assert.deepEqual(r.chain.map(a => a.onaylayan), ['Test A', 'Test Admin', 'Test Admin']);
  assert.match(r.yazi, /ADMİN.*Test B.*Test Z.*deneme/); assert.equal(r.chain[0].uyari, undefined);
});
