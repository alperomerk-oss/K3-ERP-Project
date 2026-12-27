# G1 listesi, ihtiyaç dağıtımı ve G2'de ayırma (planlama aşama 2): uygulama planı

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Aynı stok iki siparişe birden yeterli görünmesin; G2 verilen partinin malzemesi ayrılsın; acil işin kimi eksiğe düşürdüğü karar verilmeden görülsün.

**Architecture:** Dağıtım `planlama.ts` içinde saf hesaptır ve kaydedilmez. `isler.ts` açık işleri, ayırmaları ve stoğu okuyup bu hesabı çalıştırır. `ayirma.ts` ayırma kayıtlarını yazar, G2'yi geri alır ve aktarır. `g1kural.ts` G1 listesini ve onayları yönetir.

**Tech Stack:** React 19, TypeScript, Power Apps code app, Dataverse, Node test koşucusu (yeni paket yok).

**Spec:** [2026-12-27-planlama-ayirma-parti-design.md](../specs/2026-12-27-planlama-ayirma-parti-design.md) §5.1–5.5, §5.10, §6, §9 (aşama 2)

## Global Constraints

- Yalnız yerel commit; git push yok. Yayın yalnız geliştirme uygulamasına (`e9df6a06…`). `power.config.json` `appId` = `900ddc38…` kalır.
- Şemaya yalnız ekleme yapılır (`tools/schema14.js`).
- Choice = `313000000 + i`; tablo en çok 7 sütun; arayüz Türkçe. Yalnız TEST kayıtlarıyla denenir ve sonunda silinir.

## Kararlar (tasarımda açık bırakılanlar)

| Konu | Karar | Neden |
|---|---|---|
| G1'i verilmemiş sipariş | Sıraya girmez; yalnız kendi ekranında "G1 verilirse" diye hesaplanır | Kabul edilmemiş iş başkasını eksik göstermemeli |
| Şartlı kabul | Koşulun kapanış kanıtı yazılmadan G1 tamamlanmaz | Form: "mutabakat sağlandıktan sonra üretime başlanacaktır" |
| Ret | Gerekçe ister, sipariş İptal olur; iş emri açılmışsa engellenir | Formun üçüncü kararı |
| "Hayır" cevabı | Engellemez, açıklama ister | Bazı maddelerde Hayır olumlu cevaptır (ör. özel ambalaj talebi) |
| Yeni müşteri onayı | Operasyon, kalite, üretim ve üst yönetim | Yeni müşterinin parçası da yenidir; formdaki dört imza |
| Gönderilmemiş SA (taslak, onayda, onaylı) | Eksiği kapatmaz | Tedarikçiye gitmemiştir |
| Kalan ayırma | Ayrılan − iş emri satırına bağlı tüketim (okunurken hesaplanır). `kullanilan` serbest bırakılırken yazılır | İki kayıt birbirinden sapmaz; asıl uygulamadaki tüketim de düşer |
| Geçerli ayırma | Durumu Aktif ve iş emri G2'li, serbest / üretimde / HOLD | Asıl uygulamadan kapatılan iş emri stoğu tutmaz |
| İlk G2 onayından sonra liste | Kilitlenir; değişiklik için onay geri alınır. BOM yenilenince onay düşer | İkinci onaylayan aynı içeriği onaylar |
| Aynı anda G2 | Ayırma önce yazılır, sonra toplam okunur. Kendinden önceki ayırmalarla stok aşılırsa ayırma bırakılır, G2 verilmez | Sonra yazan, önce yazılanı mutlaka görür |
| Aktarma | Kaynağın G2'si geri alınır, bütün ayırması serbest kalır. Hedef, kendi G2'sinde ayırır | Ayırma yalnız G2'de oluşur |

## Review Focus

1. Ayrılandan fazla tüketim başka partinin ayrılmış stoğunu yiyor → `tuketimSiniri` testi.
2. Muadil ayrılmışken ana malzeme tüketilirse kalan ayırma yanlış kalıyor → `kalanAyirma` testi.
3. SKT'si iş bitmeden dolan lot sayılıyor → dağıtım testi.
4. G2 geri alınınca silinemeyen BOM satırı (Restrict bağ) → bırakmada `isemrimalzeme` bağı boşaltılır.
5. Eksik için ikinci kez talep açılması → `alinacak`, hazırlanan talep ve geç gelen SA düşülerek hesaplanır.

---

### Görev 1: Saf kurallar
**Files:** Modify `ihtiyac.ts` (`akislar` dışa açılır), `planlama.ts`; Test `test/planlama.test.ts`, `test/g1.test.ts`; Create `g1.ts`
**Produces:**
- `akislar(g: Gerek[], miktar: number[], havuz: Map<string, number>): Map<string, number>[]`
- `Is = { id, ad, bas, bit?, oncelik, termin?, sipno, gerek: IsGerek[], ayrilan?: {satir, malzeme, miktar}[], ayirmaZaman? }`, `IsGerek = Gerek & { satir?: string }`
- `Yol = { malzeme, miktar, tur: 'kabul'|'sa'|'saHazir'|'onayli'|'taslak', tarih?, no? }`
- `dagitim({ isler, lotlar, yol, bugun, one? }): Map<isId, IsSonuc>`; `IsSonuc = { satirlar: DagSatir[]; karsiliksiz: {malzeme, miktar}[] }`; `DagSatir = IsGerek & { ayrilan, stok, stokAkis, yolda, eksik, alinacak, notlar }`
- `etki(once, sonra, isler): Etki[]`, `kalanAyirma`, `tuketimSiniri`, `aktarmaHatasi`
- `g1.ts`: `G1_ITEMS` (17), `G1_TUR`, `G1_ROL`, `g1Eksik(g, kalemler)`, `g1Tamam(g)`
- [ ] §9'daki dağıtım örnekleri ve Review Focus 1–3, 5 test olarak yazılır, kırmızı görülür, uygulanır, yeşil görülür, commit

### Görev 2: Şema
**Files:** Create `tools/schema14.js`; Modify ilgili `.power` şemaları, `data.ts` (`SET.ayirma`, `ONCELIK`, `AYIRMA_DURUM`)
- [ ] Tablo ve kolonlar oluşturulur, veri kaynağı eklenir, `appId` kontrol edilir, commit

### Görev 3: İşleri okuma ve ihtiyaç tablosu
**Files:** Create `isler.ts`; Modify `malzemekural.ts` (`Stok.yol`), `bomkural.ts` (ihtiyaç bölümü taşınır), `IhtiyacTablo.tsx`, `satinalmakural.ts` (`alinacak`), çağıranlar
**Produces:** `isleriOku(byId, sipId?)`, `siparisIhtiyaci`, `isemriIhtiyaci`, `isemriListesi`, `siparisEtkisi`, `tarihEtkisi`, `karsiliksizlar`

### Görev 4: G1
**Files:** Create `g1kural.ts`, `SiparisG1.tsx`; Modify `Teklif.tsx`, `satinalmakural.ts` (G1'siz siparişe talep yok), `SatinAlma.tsx`, `IsEmirleri.tsx` (varsayılan başlangıç), `Izlenebilirlik.tsx`

### Görev 5: G2 çift onay ve ayırma
**Files:** Create `ayirma.ts`; Modify `mfg.ts` (`approveG2(ie, rol, …)`, tüketim sınırı, kapanış), `partikural.ts`, `bomkural.ts`, `IsEmirleri.tsx`

### Görev 6: Acil etkisi ve aktarma
**Files:** Create `Planlama.tsx` (`EtkiListesi`, `PlanTarih`, `Aktarma`); Modify `IsEmirleri.tsx`, `SiparisG1.tsx`, `Home.tsx` (karşılıksız ayırma)

### Görev 7: Yayın ve deneme
- [ ] `npm test`, `npx tsc -b`, geliştirme uygulamasına yayın
- [ ] Önce engeller, sonra mutlu yol, sonra veritabanı; TEST kayıtları silinir; belgeler güncellenir
