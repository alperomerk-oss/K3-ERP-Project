# Parti ve ortak kür çevrimi (planlama aşama 1): uygulama planı

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Bir sipariş kalemini birden çok iş emriyle (parti) üretmek, başlamamış iş emrini bölmek ve bir kür çevrimine birden çok iş emri ile ürünü bağlamak.

**Architecture:** Hesap ve karar kuralları import'suz `planlama.ts` dosyasında saf fonksiyonlardır ve Node ile test edilir. Kayıt işlemleri `mfg.ts` (iş emri) ve `cevrim.ts` (kür çevrimi bağları) içindedir. Çevrimi okuyan bütün ekranlar tek fonksiyonu (`cevrimlerOf`) kullanır.

**Tech Stack:** React 19, TypeScript, Vite, Power Apps code app, Dataverse, Node yerleşik test koşucusu (yeni paket yok).

**Spec:** [2026-12-27-planlama-ayirma-parti-design.md](../specs/2026-12-27-planlama-ayirma-parti-design.md) §5.6, §6, §9 (aşama 1)

## Global Constraints

- Dal `feature/musteri-sat-teklif-onay`. Git push yok; yalnız yerel commit.
- Şemaya yalnız ekleme yapılır; asıl uygulama aynı Dataverse'i kullanır. Yayın yalnız geliştirme uygulamasına (`e9df6a06…`).
- `power.config.json` içinde `appId` commit'te `900ddc38…` kalır.
- Choice değeri `313000000 + i`; tablo en çok 7 sütun; arayüz Türkçe.
- Test yalnız TEST kayıtlarıyla, sonunda silinir. `docs/kullanici-kilavuzu/` commit edilmez.

## Kararlar (tasarımda açık bırakılanlar)

| Konu | Karar | Neden |
|---|---|---|
| Uygunsuz ortak çevrim | Her iş emrine kendi NCR'ı açılır ve hepsi HOLD olur. NCR'lar aynı CY noyu ve diğer iş emirlerini yazar | §5.6: her partinin NCR'ı ve kapanışı kendine aittir |
| Çevrime girmeyen ürün | Kür adımı, bütün ürünler (hurda hariç) bir çevrime girmeden bitirilemez | Aksi hâlde kür kaydı olmayan ürün ilerler |
| Eski çevrimler (`cevrimurun` satırı yok) | Ana iş emrinin bütün ürünlerini kapsar sayılır | Geriye uyum |
| İlk parti hiç FAI almadan kapanırsa (hepsi hurda) | FAI sırası kalan en küçük numaralı partiye geçer | Kilitlenmeyi önler |
| Eski iş emri (`k3_partino` boş) | Parti 1 sayılır | Eskiden kaleme tek iş emri açılırdı |
| Bölme sonrası BOM | İki partinin listesi yürürlükteki BOM'dan yeniden alınır | Planlanan miktarlar değişir |

## Review Focus

1. Bölme yarıda kesilirse adet ve ürün ID sayısı tutmaz → geri alma + G2'de sayı kontrolü (Görev 3).
2. Kısmi sevkten sonra ikinci partiye G2: sipariş durumu "Kısmi sevk"ten geriye düşmemeli (Görev 3).
3. Aynı parça için sipariş ihtiyacı iki partiyi de ve açılmamış kalanı da saymalı (Görev 3).
4. 500'den fazla ürünlü kalemde liste ilk sayfada kesilmemeli → `listAll` (Görev 3).
5. Bağlı iş emrinin CoC, FAI Form 2 ve FQC ön kontrolü ortak çevrimi görmeli (Görev 4).

---

### Görev 1: Saf kurallar

**Files:** Create `k3-app/src/planlama.ts`, `k3-app/test/planlama.test.ts`

**Interfaces — Produces:**
- `type Parti = { id: string; no: number; adet: number; durum: number }` (`durum`: ISEMRI_DURUM sırası, 0–6)
- `acikAdet(miktar: number, ps: Parti[]): number`; `yeniPartiNo(ps: Parti[]): number`
- `adetHatasi(miktar: number, ps: Parti[], adet: number): string | null`
- `urunSec<T extends { kod: string }>(bos: T[], adet: number, ilk?: string): T[]` (hata fırlatır)
- `bolmeHatasi(p: { durum: number; adet: number; yeni: number; baslayan: boolean; tuketim: boolean }): string | null`
- `partiOzeti(miktar: number, ps: Parti[]): string`
- `faiSirasi(ps: Parti[], id: string): Parti | null` (FAI'yi yapması gereken önceki parti; sıra bu partideyse null)
- `kurDisi(urunler: { id: string; kod: string; hurda: boolean }[], cevrimler: { urunler?: string[] }[]): string[]`

- [ ] Testleri yaz: sipariş 10'da 6 + 5 reddedilir, 6 + 4 olur; iptal parti sayılmaz ama numarası yeniden kullanılmaz; 0, ondalık ve negatif adet reddedilir; ürünler en küçük numaradan; `ilk` seçilince oradan; aralık yetmezse hata; başlamış/HOLD/kapanmış iş emri bölünmez; bölünen adet 1..n−1; özet `10 adet: 6 üretimde, 4 iş emri açılmadı`; FAI sırası; satırsız eski çevrim bütün ürünleri kapsar, kısmi çevrimde eksik ürünler listelenir.
- [ ] `npm test` → FAIL (modül yok). Yaz. `npm test` → PASS. Commit.

### Görev 2: Şema

**Files:** Create `tools/schema13.js`; Modify `k3-app/src/data.ts` (`SET.cevrimurun = 'k3_cevrimuruns'`), `k3-app/.power/*` (pac üretir)

- [ ] `isemri.partino` (int 1–999); `cevrimurun` (`kurcevrimi` zorunlu, `isemri` zorunlu, `isemriop`, `urun`; birincil `ad` = `<iş emri no> / <ürün ID>`).
- [ ] `SCHEMA=./schema13 node 02_tables.js` → `DONE`; ikinci çalıştırma hiçbir `+` yazmaz. `pac code add-data-source`. Commit.

### Görev 3: Parti açma ve bölme

**Files:** Modify `mfg.ts`, `IsEmirleri.tsx`, `bomkural.ts`, `Teklif.tsx`

**Interfaces — Produces (`mfg.ts`):**
- `kalemPartileri(skId: string): Promise<{ ies: Rec[]; partiler: Parti[]; bos: Rec[] }>` (`bos`: iş emrine bağlı olmayan veya iptal partiye bağlı ürünler)
- `createWorkOrder(p & { adet: number; ilkUrun?: string }, byId): Promise<string>`
- `g2GeriAl(ie: Rec, gerekce: string, who: string): Promise<void>`
- `boluIsEmri(ieId: string, p: { adet: number; ilkUrun?: string; plabas: string; plabit: string; gerekce: string }, who: string, byId): Promise<string>`

- [ ] `approveG2`: planlanan adet = ürün ID sayısı değilse engel; FAI sırası önceki partideyse engel; onaylı FAI sonradan geldiyse bağlanır; sipariş durumu yalnız "Üretime devredildi"den küçükse yükselir.
- [ ] `siparisIhtiyaci`: kalemin bütün partileri + açılmamış kalan adet. `bomsuzKalemler`: kalem, bütün partileri bitmiş ve kalanı 0 ise listeden düşer.
- [ ] Ekranlar: yeni iş emrinde "Bu partinin adedi" ve "İlk ürün ID"; detayda parti no, kalemin partileri, "Partiyi böl"; sipariş kartında parti özeti.
- [ ] `npm test`, `npx tsc -b` → hatasız. Commit.

### Görev 4: Ortak kür çevrimi

**Files:** Create `k3-app/src/cevrim.ts`; Modify `mfg.ts`, `Uretim.tsx`, `kalite.ts`, `sevk.ts`, `Izlenebilirlik.tsx`, `Ncr.tsx`, `IsEmirleri.tsx`

**Interfaces — Produces (`cevrim.ts`):**
- `cevrimlerOf(ieId: string): Promise<Rec[]>`: ana kaydı veya bağlı satırı bu iş emri olan çevrimler; her birinde `_op` (bu iş emrindeki operasyon), `_urunler?: string[]` (ürün id), `_ana: boolean`
- `cevrimKapsami(cyId: string): Promise<{ ie: Rec; urunler: Rec[]; ana: boolean }[]>`
- `cevrimAdaylari(ieId: string): Promise<{ ie: Rec; op: Rec; urunler: Rec[] }[]>`: kür adımı süren diğer iş emirleri
- `mfg.ts saveCycle(ie, op, v, who, kapsam: { ie: Rec; op: Rec; urunler: Rec[] }[])` (ilk eleman ana iş emri)

- [ ] Çevrim ve satırları tek istekte oluşur. Uygunsuzsa kapsamdaki her iş emrine NCR + HOLD.
- [ ] `finishOp`: `kurDisi` boş değilse engel. `_k3_isemri_value` ile çevrim okuyan 5 yer `cevrimlerOf` kullanır.
- [ ] İzlenebilirlik: `CY-…` araması; adım 8'de parti no ve ortak iş emirleri; üründe yalnız girdiği çevrimler.
- [ ] `npm test`, `npx tsc -b` → hatasız. Commit.

### Görev 5: P3 CAPA süresi 30 gün

- [ ] `defaultHedef`: P2 45, diğerleri 30; `Capa.tsx` ipucu ve CLAUDE.md §10 madde 5. Commit.

### Görev 6: Yayın ve deneme

- [ ] Geliştirme uygulamasına yükle; TEST siparişiyle: 6 + 5 engeli, 6 + 4, bölme, ortak çevrim (uygun ve ret), izlenebilirlik; veritabanında doğrula; TEST kayıtlarını sil; CLAUDE.md'yi güncelle.
