// Kalıp bakımının saf kuralları (import yok). Testler: test/bakim.test.ts
/** Son bakım + aralık (gün). İkisinden biri yoksa boş. */
export function sonrakiBakim(son: string | undefined, gun: number | undefined): string | undefined {
  if (!son || !(gun && gun > 0)) return undefined;
  const d = new Date(`${son}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + gun);
  return d.toISOString().slice(0, 10);
}
export const YAKIN_GUN = 14;
export type BakimDurumu = 'Kullanım dışı' | 'Bakımı geçti' | 'Bakımı yaklaşıyor' | 'Uygun' | 'Bakım tarihi yok';
export function bakimDurumu(k: { pasif?: boolean; sonraki?: string }, bugun: string): BakimDurumu {
  if (k.pasif) return 'Kullanım dışı';
  if (!k.sonraki) return 'Bakım tarihi yok';
  if (k.sonraki < bugun) return 'Bakımı geçti';
  return k.sonraki <= sonrakiBakim(bugun, YAKIN_GUN)! ? 'Bakımı yaklaşıyor' : 'Uygun';
}
