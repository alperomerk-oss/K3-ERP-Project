import assert from 'node:assert/strict';
import { test } from 'node:test';
import { adimlariKur as kur, adminGec, akisMi, akisOku, approveStep, check, current, guncelAdaylar, HERZAMAN, TUTAR, type Kosul, type MatrisSatiri, type Seviye } from '../src/zincir.ts';

const A = { ad: 'Test A', eposta: 'a@ornek.test' }, B = { ad: 'Test B', eposta: 'b@ornek.test' }, Z = { ad: 'Test Z', eposta: '' };
const KRITIK = HERZAMAN + 3;
const adimlariKur = (akis: Seviye[], uygun: (k: Kosul) => boolean = () => true) => kur(akis, uygun, k => String(k.kosul - HERZAMAN));
const s = (kisiler: Seviye['kisiler'], kosullar: Kosul[] = [{ kosul: HERZAMAN }], rol = 'Kalite'): Seviye => ({ rol, kosullar, kisiler });
const kural = (k3_seviye: number, a: typeof A | null, x: Partial<MatrisSatiri> = {}): MatrisSatiri => ({ k3_seviye, k3_rol: 'Kalite', k3_kosul: HERZAMAN, k3_onaylayanad: a?.ad, k3_onaylayaneposta: a?.eposta, ...x });
const kisi = (a: typeof A) => ({ name: a.ad, upn: a.eposta });

test('seviyeler sırayla onaylar', () => {
  const c = adimlariKur([s([A]), s([B])]);
  assert.match(check(c, kisi(B)).err!, /Test A/);
  const r = approveStep(c, kisi(A)); assert.equal(r.tamam, false); assert.equal(current(r.chain)!.adaylar[0].ad, 'Test B');
  assert.equal(approveStep(r.chain, kisi(B)).tamam, true);
});
test('yedek onaylayan asılın yerine onaylar', () => assert.equal(approveStep(adimlariKur([s([A, B])]), kisi(B)).tamam, true));
test('koşulu sağlanmayan seviye atlanır, numaralar baştan verilir; koşullardan biri yeter', () => {
  const akis = [s([A]), s([B], [{ kosul: TUTAR, esik: 5000 }, { kosul: KRITIK }]), s([Z], [{ kosul: TUTAR, esik: 100000 }])];
  const c = adimlariKur(akis, k => k.kosul === HERZAMAN || k.kosul === KRITIK);
  assert.deepEqual(c.map(a => [a.seviye, a.adaylar[0].ad, a.kosullar]), [[1, 'Test A', ['0']], [2, 'Test B', ['3']]]);
  assert.deepEqual(adimlariKur(akis, k => k.kosul === HERZAMAN || (k.esik ?? 0) >= 100000).map(a => `${a.seviye}${a.adaylar[0].ad}`), ['1Test A', '2Test Z']);
});
test('kişisi olmayan seviye yine bir adım açar', () => assert.equal(adimlariKur([s([])]).length, 1));
test('akış kaydı aynen okunur ve eski kuralların yerine geçer; iki akış varsa en son değişen geçerlidir', () => {
  const akis = [s([A]), s([B, Z], [{ kosul: TUTAR, esik: 10 }], 'Üst')];
  const r = (x: Seviye[], modifiedon: string): MatrisSatiri => ({ k3_onaylayanlar: JSON.stringify(x), modifiedon });
  assert.deepEqual(akisOku([kural(1, Z), r(akis, '2026-01-02'), r([s([Z])], '2026-01-01')]), akis);
  assert.equal(akisMi(kural(1, A, { k3_onaylayanlar: JSON.stringify([A, B]) })), false); assert.equal(akisMi({ k3_onaylayanlar: 'bozuk' }), false);
});
test('eski ayrı kurallar tek akışta birleşir: aynı sıra bir seviye, pasif kural atlanır', () => {
  const x = akisOku([kural(2, B, { k3_kosul: KRITIK }), kural(1, A), kural(2, B, { k3_kosul: TUTAR, k3_esik: 5000 }), kural(3, Z, { k3_pasif: true })]);
  assert.deepEqual(x, [s([A]), s([B], [{ kosul: KRITIK }, { kosul: TUTAR, esik: 5000 }])]);
});
test('eski kuralın sıralı kişileri ardışık seviye olur; kişisiz kural korunur', () => {
  assert.deepEqual(akisOku([kural(1, A, { k3_onaylayanlar: JSON.stringify([A, B]) }), kural(2, null)]), [s([A]), s([B]), s([])]);
  assert.deepEqual(akisOku([]), []);
});
test('admin bekleyen adımları gerekçeyle geçer, verilmiş onaya dokunmaz', () => {
  const c = approveStep(adimlariKur([s([A]), s([B]), s([Z])]), kisi(A)).chain;
  assert.throws(() => adminGec(c, { name: 'Test Admin', upn: '' }, ' '), /gerekçe/);
  const r = adminGec(c, { name: 'Test Admin', upn: '' }, 'deneme');
  assert.equal(r.tamam, true); assert.deepEqual(r.chain.map(a => a.onaylayan), ['Test A', 'Test Admin', 'Test Admin']);
  assert.match(r.yazi, /ADMİN.*Test B.*Test Z.*deneme/); assert.equal(r.chain[0].uyari, undefined);
});

test('bildirim adresi matrisin güncel halinden gelir, belgedeki eski kopyadan değil', () => {
  const c = adimlariKur([s([A, Z])]);
  const yeni = { ...A, eposta: 'yeni@ornek.test' }, baska = { ...A, eposta: 'baska@ornek.test' };
  assert.deepEqual(guncelAdaylar(c, [s([baska], undefined, 'Diğer'), s([yeni])]).map(x => x.eposta), ['yeni@ornek.test', '']);
  // matristen çıkarılan kişi: onay yetkisi zincirde olduğu için belgedeki adres kalır, yerine gelen eklenmez
  assert.deepEqual(guncelAdaylar(c, [s([B])]), [A, Z]);
});
