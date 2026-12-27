# Parça BOM'u ve malzeme ihtiyacı: tasarım

Tarih: 2026-12-27 · Dal: `feature/musteri-sat-teklif-onay` · Durum: **onay bekliyor**

## 1. Amaç

Sistem bugün bir siparişin hangi malzemeye, ne kadar ihtiyaç duyduğunu bilmiyor. Bu yüzden:

- satın alma talebi elle, tahminle açılıyor;
- G2'de "malzeme hazır" maddesi yalnız elle yazılmış bir metne dayanıyor;
- operatör parçaya ait olmayan bir malzemeyi kullanabiliyor.

Çözüm: malzeme listesi (BOM) parça no + revizyon için bir kez hazırlanır, onaylanır ve satın alma, G2 ve üretim bu listeyi kullanır.

**Dayanak:** QP-MFG-004 §7 (BOM ERP'de yönetilir, revizyon onaylı ECO ile değişir, her versiyon arşivlenir, yürürlükteki BOM dışında üretim yapılmaz), QP-PUR-002 §6, QP-MFG-001 (kaynak hazır değilse iş emri yalnız taslak), QP-LOG-001 §8 (FIFO), FR-MFG-001 r06 bölüm B, FR-MFG-001-01 r04 madde 4 ve 7.

## 2. Kapsam

**Var:** malzeme kartı ekranı, revizyonlu ve onaylı BOM, sipariş ve iş emrinde ihtiyaç tablosu, eksikten SAT açma, G2 malzeme kontrolü, operatör ekranında malzeme kontrolü.

**Yok:**
- Lotu siparişe veya iş emrine ayırma (rezervasyon). Sonuç: iki iş aynı stoğu yeterli görebilir. Ekranda "stok ayrılmaz" notu yazılır.
- Alt montaj BOM'u (parent–child), parça bazında tüketim, ECO modülü, maliyet, otomatik SAT açma.

**Olmaması gereken:** açık iş emirlerinin durması; onaylı BOM'un sonradan sessizce değişmesi; gerçek kayıtların test için değiştirilmesi.

## 3. Yaklaşımlar

| Yaklaşım | Değerlendirme |
|---|---|
| **A. Revizyonlu parça BOM'u + iş emrine kopya** | **Seçildi (kullanıcı, 2026-12-27).** Prosedüre uyar, ihtiyaç iş emrinden önce siparişten hesaplanır. Her parça için ilk giriş gerekir. |
| B. Yalnız iş emrinde elle liste | Daha az iş; revizyon ve onay yok, tekrar siparişte yeniden yazılır. |
| C. Listeyi rotaya bağlamak | Aynı rota farklı malzemeli parçalarda kullanıldığı için elendi. |

## 4. Veri modeli (`tools/schema12.js`)

Değişiklikler yalnız ekleme şeklindedir. Dev uygulaması ile asıl uygulama aynı Dataverse'i kullanır; asıl uygulama eski haliyle çalışmaya devam eder.

**`malzeme` (ek kolonlar):** `minstok` (dec), `pasif` (bool), `gecmis` (memo).

**`bom` (yeni):**

| Kolon | Tip | Not |
|---|---|---|
| `bomno` | birincil, otomatik no | `BOM-YYYY-NNNN` |
| `anahtar` | metin, alternate key | `MMM\|PARÇANO\|REV\|vNN`; aynı versiyonun iki kez açılmasını engeller |
| `musteri` | lookup, zorunlu | |
| `parcano`, `parcarev`, `parcaadi` | metin | parça no zorunlu; revizyon boş olabilir (`-` olarak anahtara girer) |
| `versiyon` | int | 1'den başlar |
| `durum` | choice | Taslak, Onayda, Yürürlükte, Arşiv, İptal |
| `eco` | metin | v2 ve sonrasında zorunlu (ECO / FR-QMS-020 no) |
| `aciklama`, `hazirlayan`, `onaylayan`, `onayzamani`, `onayzinciri`, `gecmis` | | mevcut onay kalıbı (`onay.ts`) |

**`bomkalemi` (yeni):** `ad` (birincil), `bom` (lookup, zorunlu), `satir`, `malzeme` (lookup, zorunlu), `miktar` (parça başına, malzemenin temel biriminde), `fire` (%), `operasyon` (lookup, isteğe bağlı), `kritik` (bool), `alternatif` (memo, JSON: onaylı muadil malzeme kimlikleri), `notlar`.

**`isemrimalzeme` (yeni, iş emrindeki kopya):** `ad`, `isemri` (lookup, zorunlu), `satir`, `malzeme` (lookup, zorunlu), `miktar`, `fire`, `planlanan` (hesaplanmış toplam), `operasyon`, `kritik`, `alternatif`.

**`isemri` (ek):** `bom` (lookup), `bomkontrol` (bool). `bomkontrol` yalnız yeni sürümle açılan iş emirlerinde `true` olur; boş olanlar eski kuralla tamamlanır.

**`tuketim` (ek):** `isemrimalzeme` (lookup), `uyari` (metin: aşım veya FIFO gerekçesi).

**Onay matrisi:** `belgetipi` listesinin **sonuna** "Malzeme listesi (BOM)" eklenir (`BT.bom = C(5)`).

## 5. Kurallar

Kurallar yeni `bomkural.ts` ve `malzemekural.ts` dosyalarında, ekranlar `Bom.tsx` ve `Malzemeler.tsx` dosyalarındadır (Windows'ta büyük/küçük harf çakışması olmasın diye adlar farklı).

### 5.1 Malzeme kartı
- Ad ve temel birim zorunlu; kod otomatik (`MAL-…`).
- Kart bir BOM, SAT, SA veya lotta kullanıldıysa birim değiştirilemez.
- Aynı ad veya aynı üretici + ürün kodu varsa uyarı verilir.
- Kart silinmez, pasife alınır. Pasif malzeme yeni BOM ve SAT'ta seçilemez.
- Kullanılabilir stok minimumun altındaysa listede "Minimum altı" görünür ve "Talep aç" düğmesi çıkar (kaynak: Stok seviyesi).

### 5.2 BOM yaşam döngüsü
```
Taslak ──► Onayda ──► Yürürlükte ──► Arşiv (yeni versiyon yürürlüğe girince)
   ▲          │iade
   └──────────┘
```
- Eşleştirme müşteri + parça no + revizyon iledir; baştaki/sondaki boşluk ve büyük/küçük harf dikkate alınmaz.
- Aynı parça ve revizyon için aynı anda en çok bir "Yürürlükte" ve bir açık (Taslak/Onayda) versiyon olur.
- Yalnız taslak düzenlenir. "Yeni versiyon" yürürlüktekini taslak olarak kopyalar ve ECO no ister.
- v2 ve sonrası onaya giderken "FAI gereğini değerlendirin (QP-QUA-005)" hatırlatması gösterilir; FAI kuralı değişmez.
- Çizim revizyonu değişirse yeni BOM gerekir; önceki revizyondan kopyalanabilir.
- Onaya göndermek için: en az bir satır, her satırda miktar > 0, fire %0–100, aynı malzeme bir operasyonda bir kez, muadilin birimi ana malzemeyle aynı.
- Onay mevcut matris ve bildirim akışından geçer. Son onayda yeni versiyon "Yürürlükte", önceki "Arşiv" olur. Önce eski arşivlenir; ikinci yazma başarısız olursa eskisi geri alınır.

### 5.3 İhtiyaç hesabı
Malzeme başına, kalem ve adet toplanarak:

| Değer | Hesap |
|---|---|
| İhtiyaç | adet × parça başı miktar × (1 + fire/100); birim "adet" ise yukarı yuvarlanır |
| Kullanılabilir | "Kabul" durumunda, SKT'si geçmemiş, out-time limiti dolmamış lotların stok hareketleri toplamı; muadiller dahil |
| Gelecek | iptal olmayan açık SA satırlarının teslim alınmamış miktarı + SAT'ın henüz SA'ya aktarılmamış miktarı (reddedilen/iptal hariç) + "Beklemede" lotların stoğu |
| Eksik | ihtiyaç − kullanılabilir − gelecek; en az 0 |

- Karantinadaki ve tarihi geçmiş lotlar hiçbir sütunda sayılmaz.
- Stok ve gelecek miktar şirket geneli içindir, siparişe ayrılmaz.
- Gelecek miktara muadiller de dahildir. Muadil kullanımı, ait olduğu ana satırın planlananından düşer; bir malzeme birden çok satıra uyuyorsa önce operasyonu eşleşen satır, sonra küçük satır no seçilir.
- İş emrinde ihtiyaçtan o iş emrinde kullanılmış miktar düşülür.

### 5.4 Eksikten satın alma talebi
- "Eksikler için talep aç" SAT formunu doldurur; kullanıcı kontrol edip kaydeder, onay akışı değişmez.
- Siparişten açılırsa kaynak "Müşteri siparişi", iş emrinden açılırsa "İş emri" olur. `sat.k3_isemri` ilk kez bu akışta yazılır; formda iş emri seçimi de görünür.
- Şartname ve birim karttan, ihtiyaç tarihi planlanan başlangıçtan (yoksa terminden) gelir. Kritik işareti BOM satırından taşınır.
- Kayıtlar arası taşıma adresle yapılır (`new?siparis=…&ihtiyac=1`, `new?isemri=…`); form listeyi kendisi hesaplar.

### 5.5 İş emri ve G2
- İş emri açılırken yürürlükteki BOM kopyalanır. BOM yoksa iş emri taslak açılır; ekranda uyarı ve "BOM'u iş emrine al" düğmesi bulunur.
- Bu düğme G2'ye kadar yeniden kullanılabilir; G2'den sonra kopya sabittir. G2 öncesinde yeni versiyon çıkarsa uyarı görünür.
- `bomkontrol = true` olan iş emrinde G2 şu durumlarda verilmez: BOM bağlı değil; bağlı BOM artık yürürlükte değil; herhangi bir satırda kullanılabilir stok < ihtiyaç. Hata, eksik malzemeyi ve miktarı yazar.
- Gelecek miktar G2 için yeterli sayılmaz.
- Madde 4'ün kanıtına BOM no/versiyonu, madde 7'ninkine uygun lot numaraları öneri olarak dolar. "Tamam" kararını yine kişi verir. Madde 7 "UD" seçilse de stok kontrolü çalışır.
- Prototip iş emri de aynı kurala tabidir.

### 5.6 Operatör ekranı
`bomkontrol = true` iş emirlerinde, mevcut kontrollere ek olarak:

| Durum | Sonuç |
|---|---|
| Malzeme listede yok, muadil de değil | Engel |
| Toplam kullanım planlananı aşıyor | Uyarı; gerekçe yazılmadan kaydedilmez |
| Aynı malzemenin daha önce kabul edilmiş, kullanılabilir lotu var | FIFO uyarısı; gerekçe yazılmadan kaydedilmez |
| Satır başka bir operasyona bağlı | Yalnız uyarı |

- Gerekçe `tuketim.k3_uyari` alanına ve hareket açıklamasına yazılır.
- Operatör, malzeme listesini planlanan / kullanılan / kalan olarak görür.
- Tüm iş emirlerinde, G2'siz veya "Üretimde" olmayan iş emrine malzeme kaydı engellenir.

## 6. Ekranlar

- **Ana veri → Malzemeler** (yeni): liste + kart. Stok, minimum, son hareketler, kullanıldığı BOM'lar.
- **Üretim → Malzeme listeleri (BOM)** (yeni): liste + detay + versiyon geçmişi + onay zinciri. "Takip edilecekler": BOM'u olmayan açık sipariş kalemleri ve onay bekleyenler.
- **Teklif ekranındaki sipariş bölümü:** ihtiyaç tablosu. (Siparişler listesindeki satır zaten bu ekranı açıyor; ayrı sipariş detayı yok.)
- **İş emri detayı:** BOM ve ihtiyaç tablosu; yolculuk kartı baskısına BOM no/versiyonu.
- **Operatör ekranı:** 5.6.
- **SAT formu:** iş emri seçimi ve otomatik satırlar.
- **İzlenebilirlik, adım 8:** BOM no ve versiyonu.

```
Malzeme ihtiyacı — sipariş kalemi 10 · TEST-P-01 rev A · 24 adet · BOM v1
Malzeme                İhtiyaç   Kullanılabilir   Gelecek   Eksik
MAL-001000 Prepreg     31,68 m²  20               0         11,68
MAL-001001 Reçine      1,26 kg   10               0         —
Stok siparişe ayrılmaz.                 [Eksikler için talep aç]
```

Tablolar en çok 7 sütundur ve ≤760 px'de kart görünümüne geçer (`grid.tsx`).

## 7. Hata durumları
- BOM kopyası yarım kalırsa (bağlantı koptu) `isemri.k3_bom` yazılmaz; düğme eski satırları temizleyip yeniden kopyalar.
- Stok, G2 ve tüketim kaydından hemen önce yeniden okunur.
- BOM'suz kalemler ihtiyaç tablosunda "BOM yok" yazar; toplam eksiksizmiş gibi gösterilmez.

## 8. Test
Yalnız TEST kayıtları kullanılır ve sonunda silinir. TEST müşterisi, TEST malzemesi ve `TEST-P-01` parçasıyla sırayla:

1. Engeller: satırsız BOM onaya gitmez; ECO'suz v2 açılmaz; BOM'suz ve stoksuz iş emrine G2 verilmez; listede olmayan lot okutulamaz.
2. Mutlu yol: BOM onayı → sipariş ihtiyacı → SAT → SA → mal kabul → G2 → tüketim.
3. v2 yürürlüğe girince G2 almış iş emrinin listesi değişmez.
4. Bu değişiklikten önce açılmış bir iş emri eski kuralla ilerler (gerçek kayıtta yalnız okunarak kontrol edilir).
5. İhtiyaç sayıları elle hesapla karşılaştırılır.

Not: yayın öncesi `power.config.json` hedefi dev uygulaması (`e9df6a06…`) olmalı; dosya şu an asıl uygulamayı gösteriyor.

## 9. Teyit edilecek varsayımlar
1. **BOM onaylayanı:** prosedür rol belirtmiyor. Varsayılan kural "Kalite Müdürü" olarak eklenir; onay matrisinden değiştirilebilir.
2. **G2 kesin engeldir:** eksik malzemeyle istisna yolu yoktur.
3. **FIFO uyarıdır, engel değildir;** sıra lotun kabul zamanına göredir.

## 10. Geliştiriciye bırakılanlar
Bileşen bölünmesi, sorgu birleştirme, metinlerin son hali, ikon seçimi.

Bilinen sınır: kurallar uygulamada çalışır. Aynı veritabanını kullanan eski sürüm uygulamadan verilen G2 bu kontrollerden geçmez.
