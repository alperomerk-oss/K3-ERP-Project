# Stok ayırma, parti ve haftalık planlama: tasarım

Tarih: 2026-12-27 · Dal: `feature/musteri-sat-teklif-onay` · Durum: **onaylandı**; aşama 1 ve 2 geliştirme uygulamasında, aşama 3 ve 4 yapılmadı

Önceki tasarım: `2026-12-27-bom-malzeme-ihtiyaci-design.md`. O belgede kapsam dışı bırakılan stok ayırma burada eklenir.

## 1. Amaç

Bugün iki iş emri aynı stoğa güvenip üretim izni alabiliyor. Testte 30 m² stokla, toplam 49,5 m² isteyen iki iş emrine G2 verildi. Hedef:

- aynı malzemenin iki işe söz verilmemesi;
- malzemenin boşuna bekletilmemesi ve son kullanma tarihinin (SKT) geçmemesi;
- eksiğin satın almaya zaman kalırken görünmesi;
- siparişin partilere bölünmesi ve her partinin izlenmesi;
- planlamacının makine çakışmasını haftalık planda ve hafta içinde görmesi.

**Dayanak:** QP-MFG-001 (haftalık kapasite değerlendirmesi, termin geriye planlanır, G1–G5), QP-MFG-003 (iz zinciri, ürün ID), QP-PUR-002 §6 (minimum stok talebi tetikler), QP-LOG-001 §8 (FIFO), QP-QMS-008 (raf ömürlüde FEFO), QP-MFG-002 r05 (ortak kür çevrimi), QP-SAL-001 r08 ve FR-SAL-001-01 r03 (sipariş kabulü). Kullanılan revizyonların bir kısmı belgelerde "Onay bekliyor" durumundadır.

## 2. Kullanıcının verdiği kararlar

| Konu | Karar |
|---|---|
| Alım yolları | Siparişe bağlı alım ve genel stok birlikte çalışır |
| Acil sipariş | Stok acile verilir, diğer siparişlerin eksiği görünür ve satın almaya bağlanır |
| Lotu siparişe kilitleme | Vizyon listesinde; veri yapısı hazırlanır, uygulanmaz |
| Parti | İş emri partilere bölünür ve izlenir (zorunlu) |
| Makine | Doluluk uyarısı haftalık planda görünür |
| Satın alma talebi | Sistem önerir, minimum stok uyarısıyla birlikte gelir |

## 3. Kapsam

| Konu | Durum | Sürece etkisi |
|---|---|---|
| G1'de ihtiyaç, G2'de miktar ayırma | Dahil | Planlanan üretim başlangıcı zorunlu olur; yanlış tarih sırayı bozar |
| Acil iş etkisi, gerekçeli aktarma | Dahil | Acil işte bir adım ekler |
| SKT'yi üretim tarihine göre sayma | Dahil | Tarih kayınca eksik değişir |
| Partiye bölme | Dahil | Her parti ayrı G2, kalite ve kapanış ister |
| Talep önerisi | Dahil | Minimum stok ve BOM doğru olmalı |
| Kısmi teslimde "kalanı kapat" | Dahil | Kapatılan miktar yeniden talep gerektirir |
| Makine doluluğu | Dahil | Operasyon süreleri ve çalışma saati bir kez girilir |
| G1 kontrol listesi, G2'de çift onay | Dahil | Onay süresi uzayabilir |
| Lotu siparişe kilitleme | Dahil değil | Uygun durumdaki her lot kullanılabilir |
| Personel ve kalıp kapasitesi | Dahil değil | Bu çakışmayı planlamacı izler |
| Otomatik çizelgeleme | Dahil değil | Sistem uyarır, planı kişi yapar |
| Bir kür çevriminde birden çok iş emri | Dahil | Prosedür şartı (QP-MFG-002). Çevrime giren bütün iş emirleri ve ürünler seçilmelidir |
| Uyarıların e-postayla gitmesi | Dahil değil | Uyarı ancak uygulama açılınca görülür |

## 4. Yaklaşımlar

| Yaklaşım | Değerlendirme |
|---|---|
| **A. İhtiyaç G1'de hesaba girer, miktar G2'de ayrılır** | **Önerilen.** Malzeme beklemez, eksik erken görünür. Üretim tarihlerinin güncel tutulmasını ister. |
| B. Malzemeyi G1'de ayırmak | En basit kural. Uzak tarihli iş stoğu tutar, SKT riski doğar. Kullanıcı bu nedenle istemedi. |
| C. Malzemeyi yalnız G2'de ayırmak, öncesinde hesap yapmamak | Bekletmez; eksik satın alma için geç kalınınca görünür. |

## 5. Kurallar

### 5.1 G1: sipariş kabulü
- G1 kontrol listesi FR-SAL-001-01 r03'ün 17 maddesidir (Evet, Hayır, Şartlı). Onaylayan ve zaman kaydedilir. Bugün yalnız evet/hayır tutuluyor.
- Onaylayan sipariş türüne göre değişir (QP-SAL-001 §7.2): tekrar siparişte operasyon; yeni parça numarasında operasyon, kalite ve üretim; yeni müşteri veya ürün tipinde üst yönetim.
- G1'de her sipariş kalemi için **planlanan üretim başlangıcı** girilir. Terminden sonra olamaz. Tarih değişirse ilk plan saklanır, güncel tarih ayrı gösterilir (QP-MFG-001 §3.3).
- Siparişe bağlı satın alma talebi G1'den önce açılamaz. Siparişsiz talep etkilenmez.
- Eski siparişlerde liste boş kalır; G1'i verilmiş kabul edilir. Başlangıç tarihi yoksa termin kullanılır ve ekranda "tarih girilmedi" yazar.

### 5.2 İhtiyacın dağıtılması
İhtiyaç sahibi (iş) iki türdür: iş emri açılmış parti ve sipariş kaleminin henüz iş emrine bağlanmamış adedi.

1. G2'li partilerin ayrılan miktarı önce düşülür. Kalan **serbest stoktur**.
2. Diğer işler planlanan başlangıca göre sıralanır; eşitlikte öncelik (P1–P4), termin, sonra sipariş no.
3. Her iş, sırası gelince malzeme alır. Lot yalnız SKT'si işin planlanan bitişinden önce dolmuyorsa sayılır. Önce SKT'si en yakın uygun lot kullanılır. Bitiş tarihi yoksa başlangıç esas alınır.
4. Stok yetmezse yoldaki malzemeye bakılır:

| Yoldaki kayıt | Eksiği kapatır mı? | Ekranda |
|---|---|---|
| Kabul bekleyen lot | Evet | Kabul bekliyor |
| SA satırı, geliş tarihi işin başlangıcına kadar | Evet | Yolda, tarih |
| SA satırı, geliş tarihi daha geç veya boş | Hayır | Geç geliyor / tarih yok |
| Onaylı talep, SA açılmamış | Hayır | Talepte, siparişe dönmedi |
| Taslak veya onay bekleyen talep | Hayır | Talep hazırlanıyor |

5. Onaylı muadil malzemeler bugünkü gibi, ana malzemeden sonra kullanılır.

Bu hesap kaydedilmez; her açılışta yeniden yapılır. Böylece eski sonuç ekranda kalmaz.

### 5.3 G2: üretime izin ve ayırma
- G2 iki onayla tamamlanır: operasyon ve kalite. Ayırma ikinci onayla birlikte oluşur.
- Koşul: partinin bütün malzemeleri için kabul edilmiş, tarihi uygun serbest stok yeterli olmalı. Yoldaki malzeme G2 için sayılmaz.
- Sırada önde başka bir iş varsa ve bu G2 onu eksiğe düşürüyorsa ekran işi ve miktarı gösterir; gerekçe istenir.
- İki kişi aynı anda G2 verirse kayıt sonrası toplam yeniden okunur. Ayrılan toplam stoğu aşıyorsa sonra oluşan ayırma ve o G2 geri alınır.

### 5.4 Ayırmanın yaşamı
- Tüketim, partinin ayrılan miktarını azaltır. Ayrılandan fazlası yalnız serbest stoktan, bugünkü plan aşımı gerekçesiyle kullanılır.
- İş emri kapanınca veya iptal olunca kalan miktar serbest kalır. HOLD'da ayırma korunur.
- Lot karantinaya alınır, SKT'si geçer veya fire yazılırsa ayrılan toplam uygun stoğu aşabilir. Bu durumda son ayrılan partiden başlanarak "ayrılan malzeme karşılıksız" uyarısı çıkar.

### 5.5 Acil sipariş
- Acil iş, başlangıç tarihi öne alındığı için sırada öne geçer. İş emrindeki Acil türü yalnız etikettir.
- Prosedürdeki öncelik ayrıca gösterilir (QP-MFG-001 §3): P1 hat duruşu riski, P2 teslimi beş iş günü içinde, P3 normal, P4 Ar-Ge. Öncelik tek başına stoğu taşımaz; başlangıç tarihleri eşitse sırayı belirler.
- G1 verilmeden veya tarih değiştirilmeden önce etki listesi gösterilir: hangi iş, ne kadar eksiğe düşüyor, ne zaman başlayacaktı.
- Eksiğe düşen işler için talep önerisi oluşur. Tedarik yetişmiyorsa sistem bunu çözemez; işi kaydırma veya acili geri çekme kararı planlamacınındır.
- G2'si verilmiş işin malzemesi korunur. Aktarma yalnız **üretimi başlamamış** partiden yapılır: gerekçe ve onay istenir, kaynak partinin G2'si geri alınır, iki iş emrinin geçmişine kim/ne zaman/neden yazılır.

### 5.6 Parti
- Bir sipariş kalemine birden çok iş emri açılabilir. Her iş emri bir partidir ve parti no alır.
- **Ortak kür çevrimi:** bir çevrime birden çok iş emri ve ürün bağlanabilir. Ölçümler ana iş emrinde bir kez girilir, diğer iş emirleri aynı CY numarasını gösterir. Çevrim uygunsuzsa bağlı bütün iş emirleri ve ürünler listelenir.
- Partilerin planlanan adet toplamı sipariş adedini aşamaz. İptal edilen parti sayılmaz.
- Ürün ID'leri değişmez. Partiye, bağlanmamış en küçük numaralardan başlanarak atanır; planlamacı aralığı değiştirebilir.
- Mevcut iş emri yalnız üretimi başlamadıysa bölünür. G2 verilmişse önce geri alınır ve ayırma serbest kalır.
- Her partinin BOM kopyası, ayırması, lotları, kür çevrimleri, muayenesi, NCR'ı ve kapanışı kendine aittir.
- İlk parça onayı (G3) gerekiyorsa ilk partide yapılır. Onaylanana kadar sonraki partilerin G2'si verilemez.
- Ekranda sipariş için "10 adet: 6 üretimde, 4 malzeme bekliyor" özeti gösterilir. İzlenebilirlik ekranı parti noyu gösterir.

### 5.7 Talep önerisi
Malzeme başına: **öneri = açık işlerin kalan ihtiyacı + minimum stok − uygun stok − yoldaki miktar − hazırlanan talepler**. Sonuç sıfır veya altıysa öneri çıkmaz.

- G2'li partilerin ayrılmış miktarı hem ihtiyaçta hem stokta vardır; birbirini götürür.
- Geç gelen SA da miktardan düşülür, çünkü ikinci kez alınmamalıdır. Ayrıca "geç geliyor" uyarısı verilir.
- İhtiyaç tarihi, ilk eksiğe düşen işin başlangıcıdır. Yalnız minimum stok eksikse bugünün tarihidir.
- Öneri kendiliğinden talebe dönmez. Kişi miktarı ve tarihi düzenleyip taslak talep açar; sonra mevcut onay akışı işler.
- Minimum stok uyarısı da serbest stoktan, sıradaki işlerin ihtiyacı düşülerek hesaplanır.

### 5.8 Kısmi teslim
Gönderilmiş SA satırında "Kalanı kapat" işlemi eklenir; gerekçe zorunludur. Kapanan miktar yoldan düşer ve eksik yeniden öneriye girer. Tedarikçiye bilgi verme kişinin sorumluluğundadır.

### 5.9 Makine doluluğu
**Bugünkü açık:** makineler kayıtlı; operasyon süresi, makinenin çalışma saati ve işin planlandığı makine kayıtlı değil. Haftalık toplantı çakışmayı bu yüzden kişinin bilgisiyle bulur. Toplantıdan sonra gelen acil iş, arıza veya geciken malzeme bir sonraki toplantıya kadar görünmez.

- Rota adımına hazırlık süresi, parça başı süre veya çevrim süresi ile çevrim başına adet girilir.
- Plan süresi = hazırlık + adet × parça süresi **veya** hazırlık + yukarı yuvarlanan (adet / çevrim adedi) × çevrim süresi.
- İş emri adımına planlanan makine ve planlanan gün yazılır. Öneri, operasyon türüne uygun ilk aktif makinedir.
- Doluluk = haftadaki tamamlanmamış adımların plan süresi / makinenin o haftaki çalışma süresi. %100'ün üstü kırmızı, %85 ve üstü sarı (eşik ayarlanabilir).
- Arıza ve bakım için makineye hafta bazında farklı çalışma saati girilebilir.
- Süresi girilmemiş adım sıfır sayılmaz; "süresi eksik N iş" olarak ayrıca gösterilir.
- Uyarı üretimi durdurmaz.

### 5.10 Siparişle bağ
| Bilgi | Kaynak | Nerede görünür |
|---|---|---|
| Hangi sipariş için alındı | Lot → mal kabul → SA satırı → talep satırı → sipariş kalemi (bugün var) | Lot kartı, izlenebilirlik |
| Kime ayrılı | Ayırma kaydı | İş emri, malzeme planı |
| Nerede kullanıldı | Tüketim (bugün var) | İzlenebilirlik |

Müşteriye verilen belgelerde yalnız kullanım bilgisi yer alır; ayırma iç kayıttır. Müşterinin cevabı bunu değiştirebilir.

## 6. Veri modeli (`tools/schema13.js`, yalnız ekleme)

| Tablo | Eklenen |
|---|---|
| `ayirma` (yeni) | `isemri` (zorunlu), `isemrimalzeme`, `malzeme` (zorunlu), `hmlot` (**boş kalır, vizyon için**), `miktar`, `kullanilan`, `durum` (Aktif, Kullanıldı, Serbest bırakıldı, Aktarıldı), `neden`, `yapan`, `zaman` |
| `cevrimurun` (yeni) | `kurcevrimi` (zorunlu), `isemri` (zorunlu), `isemriop`, `urun` |
| `istasyonkapasite` (yeni) | `istasyon`, `hafta` (pazartesi tarihi), `saat`, `neden` |
| `siparis` | `g1kontrol` (memo), `g1onaylayan`, `g1zaman` |
| `sipariskalemi` | `planbas`, `ilkplanbas` (tarih), `oncelik` (P1–P4) |
| `isemri` | `partino`, `g2kaliteonaylayan`, `g2kalitezaman` |
| `isemriop` | `planistasyon`, `plangun`, `plandk` |
| `rotaadimi` | `hazirlikdk`, `parcadk`, `cevrimdk`, `cevrimadet` |
| `istasyon` | `haftasaat` |
| `satinalmakalemi` | `kapananmiktar`, `kapamanedeni` |

**Risk:** asıl uygulama aynı veritabanını kullanır ve ayırmayı bilmez. Oradan verilen G2 ayırma oluşturmaz. Bu özellikler kullanılırken asıl uygulama da güncellenmeli veya iş emri işlemleri tek uygulamadan yapılmalıdır.

## 7. Ekranlar

| Ekran | Değişiklik |
|---|---|
| **Malzeme planı** (yeni) | Malzeme başına stok, ayrılan, serbest, yolda, sıradaki işler, ilk eksik tarihi, öneri miktarı, "Talep aç" |
| **Haftalık plan** (yeni) | Makine × hafta doluluk tablosu; hücreye tıklayınca işler ve başka makine/haftaya alma |
| Sipariş | G1 listesi, planlanan başlangıç, acil etkisi, parti özeti |
| İş emri | Parti açma/bölme, iki G2 onayı, ayrılan malzeme, aktarma |
| Ana sayfa | Karşılıksız ayırma, başlangıca yetişmeyen malzeme, aşılan makine kapasitesi |
| Satın alma | Kalanı kapat |

Kural dosyaları: `planlama.ts` (saf hesap: dağıtım, öneri, doluluk; Dataverse'siz, testli) ve `ayirma.ts` (kayıt işlemleri).

## 8. Uygulama sırası

1. **Parti ve ortak kür çevrimi:** diğer hesapların birimi partidir.
2. **G1, ihtiyaç dağıtımı, G2'de ayırma, acil etkisi ve aktarma.**
3. **Talep önerisi, malzeme planı, kalanı kapat.**
4. **Makine doluluğu ve haftalık plan.** Süreler müşteriden gelmeden canlı sonuç vermez.

Her aşama ayrı planlanır, geliştirme uygulamasında yayınlanır ve TEST verisiyle denenir.

## 9. Kabul örnekleri

| Durum | Beklenen |
|---|---|
| Stok 30; B 22 (haftaya), A 27,5 (iki ay sonra) | B yeterli; A 8 alır, 19,5 eksik |
| Yukarıdakine C 10 (yarın) eklenir | C 10; B 20 alır, 2 eksik; A 27,5 eksik |
| B'nin G2'si verilmişken C 10 gelir | B'nin 22'si korunur; C 8 alır, 2 eksik |
| Stok 30, SKT bir ay sonra; A iki ay sonra | A lotu saymaz, 27,5 eksik |
| A 27,5 + B 22, minimum 20, stok 30, yolda yok | Öneri 39,5 |
| Aynı durumda 39,5 için taslak talep var | Yeni öneri yok; eksik görünmeye devam eder |
| 10 adet × 2,75; stok 20; parti 6 + 4 | Parti 1 16,5 ayırır; parti 2 3,5 alır, 7,5 eksik |
| Partiler 6 + 5, sipariş 10 | Kaydedilmez |
| Üretimi başlamış partiden aktarma | Engellenir |
| İki iş emri aynı çevrimde, çevrim reddedildi | İki iş emrinin ürünleri de listelenir |
| Makine 40 saat, plan 50 saat | %125, kırmızı uyarı |

## 10. Açık sorular ve o zamana kadarki varsayım

| Soru | Varsayım |
|---|---|
| Müşteri ayırma bilgisini görmek ister mi? | Hayır, iç kayıt |
| Aktarmayı kim onaylar? | Operasyon rolü; rol bazlı yetki gelene kadar kaydı yapan kişi |
| Süreler ve çalışma saatleri | Girilene kadar doluluk hesaplanmaz. Belgelerde yalnız "1 vardiya" yazıyor |
| Onaylayanın yedeği | Tanımlanana kadar iş bekler. Belgelerde yalnız ürün serbest bırakma için yedek var (QP-QUA-005) |
| Önce gelen mi, SKT'si yakın lot mu? | Raf ömürlüde SKT'si yakın, diğerinde önce gelen. QP-QMS-008 FEFO, QP-LOG-001 FIFO dediği için kalite teyidi gerekir |

### Belgelerde cevabı bulunanlar

| Konu | Cevap | Kaynak |
|---|---|---|
| Müşterinin verdiği malzeme | Kapsamda: %100 muayene, müşteri CoC'si, rette müşteriye bildirim | QP-QUA-001 |
| Lotun hangi sipariş için alındığı | Talepte müşteri siparişi ve ürün/iş emri bağlantısı yazılır | QP-PUR-002 r05 |
| Haftalık plan | Operasyonlar Sorumlusu yönetir; Pazartesi toplantısı | QP-MFG-001, QP-QMS-007 |
| Gecikme | Sorumlu, termin ve toparlanma planı; ilk plan silinmez | QP-MFG-001 §3.3 |
| Parçalı teslimat | Müşteri isterse iş emri ve faturalama buna göre planlanır | QP-SAL-002 |
| Kalıp ve yetkinlik | Üç kalıp; yetkinlik matrisi | FR-QUA-001-01 r04, FR-HR-002 r03 |
| G1 onayı | Satış/operasyon, sipariş türüne göre ek onay | QP-PRJ-001, QP-SAL-001 §7.2 |
| G2 onayı | Kaynakları operasyon, teknik uygunluğu kalite | QP-MFG-001 §3.4, FR-MFG-001-01 r04 |
| P3 CAPA süresi | 30 gün. Uygulamada varsayılan 45 gün; düzeltilecek | FR-QMS-002 |
