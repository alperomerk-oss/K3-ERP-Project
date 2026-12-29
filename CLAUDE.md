# K3 İzlenebilirlik — devir notu (Claude ve geliştiriciler için)

Bu dosya, projeye yeni katılan bir geliştiricinin ya da onun Claude oturumunun kaldığı yerden devam edebilmesi için yazıldı. Claude Code bu dosyayı proje klasöründe otomatik okur. Durum: **2026-12-28**.

> **Tarayıcıda test yapacak Claude:** doğrudan **§12**'ye gidin. Uygulama linki, kurallar, adımlar ve rapor biçimi oradadır. Depoya erişim gerekmez.

**Kısa durum (önce bunu okuyun):**
- Güncel geliştirme dalı **`feature/musteri-sat-teklif-onay`** (`main`'in içeriğini kapsar, `main`'e henüz birleştirilmedi). Müşteri, satın alma, onay, BOM, G1, ayırma, parti ve malzeme planı yalnız bu dalda ve geliştirme uygulamasında; asıl uygulamada yok.
- Asıl uygulamanın belgelenen son sürümü **v=30**. İki uygulama aynı veritabanını kullanır (bkz. §6).
- Sıradaki büyük iş: planlama **aşama 4, makine doluluğu ve haftalık plan** (tasarım: `docs/superpowers/specs/2026-12-27-planlama-ayirma-parti-design.md` §5.9). Süreler ve çalışma saatleri müşteriden bekleniyor.
- Yeni bilgisayarda çalışmaya başlıyorsanız §2'deki kurulum adımlarını izleyin. Her `git pull` sonrasında `k3-app` içinde `npm install` çalıştırın (son eklenen paket: `pdfmake`).

Ekranların kullanımı ve iş akışı diyagramı için ayrıca geliştirici dokümanı var (`docs/`, Word/PDF). Ayrıca müşteriye gönderilen ekran özeti `docs/K3_ERP_Sistemi_Ekran_Ozeti.pdf`.

---

## 1. Ne yapıyoruz

K3 Kompozit için AS9100 uyumlu bir **izlenebilirlik uygulaması**. Bir müşteri teklifinden sevkiyata kadar her ürün parçasını (ürün ID) ve kullanılan hammadde lotlarını tek zincirde izler. Kağıt formların (FR-…) dijital karşılıklarını üretir ve kalite kapılarını (gate) kural olarak uygular.

- **Platform:** Power Apps **code app** (React 19 + Vite + TypeScript) ve arkada **Dataverse**. Canvas/model-driven app değildir; ekranlar tamamen kodla yazılır.
- **Dil:** Arayüz, alan adları ve kullanıcıyla yazışma Türkçe. Kod tanımlayıcıları da çoğunlukla Türkçe (ASCII'ye çevrilmiş: `isemri`, `sevkkalemi`).
- **Yöntem:** Modül modül ilerlenir. Her modül önce ilgili QMS prosedürü ve formlarından tasarlanır, yayınlanır ve tarayıcıda TEST verisiyle uçtan uca denenir.

## 2. Ortam

| Ne | Değer |
|---|---|
| Ortam | "K3 Izlenebilirlik Dev" (Developer ortamı) |
| Environment ID | `24b1797e-445c-e579-9691-d2adba04bffe` |
| Org URL | `https://k3izlenebilirlikdev.crm12.dynamics.com` |
| Tenant | `4e2527d3-519c-4af4-bb97-408111a2a219` |
| App ID (asıl uygulama) | `900ddc38-8af5-4f1f-80f4-db0290c87143` |
| App ID (geliştirme uygulaması) | `e9df6a06-9d51-46da-b569-7f46a60d9f2f` |
| Yayıncı öneki | `k3_` |
| **Geliştirme uygulaması linki (testler burada)** | `https://apps.powerapps.com/play/e/24b1797e-445c-e579-9691-d2adba04bffe/app/e9df6a06-9d51-46da-b569-7f46a60d9f2f?tenantId=4e2527d3-519c-4af4-bb97-408111a2a219` |
| Asıl uygulama linki | `https://apps.powerapps.com/play/e/24b1797e-445c-e579-9691-d2adba04bffe/app/900ddc38-8af5-4f1f-80f4-db0290c87143?tenantId=4e2527d3-519c-4af4-bb97-408111a2a219&v=30` |

**Yeni geliştiricinin erişimi:** Ortam sahibi sizi ortama **System Customizer** (veya System Administrator) rolüyle eklemeli. Sonra kendi hesabınızla `pac auth create --environment 24b1797e-445c-e579-9691-d2adba04bffe` çalıştırın. Ortam ayarlarında "code apps" açık olmalı (zaten açık).

### Yeni bilgisayarda kurulum

1. **Node.js 22.18 veya üstü** kurun. Daha eski 22.x'te `npm test` `ERR_UNKNOWN_FILE_EXTENSION` verir (22.16'da görüldü). Sürüm yükseltilemiyorsa: `node --experimental-strip-types --test test/*.test.ts` (Bash).
2. Depoyu klonlayın ve `git checkout feature/musteri-sat-teklif-onay` yapın.
3. `k3-app` ve `tools` klasörlerinin ikisinde de `npm install` çalıştırın.
4. Power Platform CLI'ı (pac) kurun, `pac auth create --environment …` ile oturum açın, `pac auth list` ile doğru ortamı kontrol edin.
5. **`k3-app/power.config.json`'ı geliştirme uygulamasına çevirin.** Git'teki sürüm ASIL uygulamayı gösterir; klonlayıp hemen `pac code push` yapmak canlı uygulamanın üstüne yazar. Yerelde `appId` = `e9df6a06-9d51-46da-b569-7f46a60d9f2f`, `appDisplayName` = `K3 Izlenebilirlik (Gelistirme)` yapın, `connectionReferences`'a Outlook ve TCMB Kur bağlantılarını ekleyin, sonra dosyayı git'ten gizleyin:
   ```bash
   git update-index --skip-worktree k3-app/power.config.json
   git ls-files -v k3-app/power.config.json   # başında S olmalı
   ```
   Uzaktan `power.config.json` değişikliği gelince `git pull` durur: yerel kopyayı yedekleyin, `--no-skip-worktree` + `git checkout -- k3-app/power.config.json` yapıp çekin, sonra bu adımı yeniden uygulayın. Yeni gelen `databaseReferences` satırlarını kaybetmeyin.
6. Kontrol: `npm test` (114 test geçmeli) ve `npx tsc -b` (hatasız olmalı). `npm run lint` bugün 56 hata veriyor; yayın koşulu değildir.

**Git'e girmeyen, elle taşınacak dosyalar:** `CLAUDE.local.md` (kişisel not), `K3_QMS_Guncel/` (QMS belgeleri), yerel `k3-app/power.config.json`. Token önbelleklerini taşımayın; yeni bilgisayarda yeniden oturum açın.

## 3. Klasör yapısı

```
k3erp/                  ← depo kökü
├─ CLAUDE.md            ← bu dosya
├─ docs/                ← geliştirici dokümanı ve ekran görüntüleri (v=25 dönemi, yeni modüller yok)
│  └─ superpowers/      ← BOM ve planlama tasarımları (specs/) ile uygulama planları (plans/)
├─ K3_QMS_Guncel/       ← QMS belgeleri (yalnız yerel, git'te yok)
├─ k3-analiz.html       ← ilk analiz sayfası (11 adımlı izlenebilirlik zinciri)
├─ k3-app/              ← uygulama (React/Vite code app)
│  ├─ power.config.json ← app ID, ortam, veri kaynakları (pac yönetir, elle düzenleme)
│  ├─ .power/           ← pac'in ürettiği şema bilgisi (dataSourcesInfo)
│  └─ src/
└─ tools/               ← Dataverse betikleri (Node): şema, seed, ad-hoc sorgu
```

### src/ dosyaları

Kural: **ekran dosyası** (`X.tsx`) yalnız arayüzdür; iş kuralları ayrı **kural dosyasında** (`.ts`) durur. Bir kapının ya da durum geçişinin mantığı değişecekse kural dosyası değişir.

| Dosya | Görev |
|---|---|
| `main.tsx`, `App.tsx` | Kabuk: sol menü (`MENU`), yönlendirme (`Route = {page, id?, q?}`, `go()`), sayfa seçimi |
| `data.ts` | İnce Dataverse katmanı (`list/get/create/update`, `bind`, `ref`, `isDuplicate`), `SET` tablo adları, **tüm choice etiket dizileri** ve tarih/sayı biçimleyicileri |
| `ui.tsx` | Ortak bileşenler: `Field`, `Choice`, `YesNo`, `Badge`, `Barcode`, `Picker`, `useAction` (hata/mesaj), `useMasters` (müşteri/tedarikçi/malzeme önbelleği), `useMe` (imza adı) |
| `grid.tsx` | Liste sayfası kalıbı: `SummaryCards`, `FollowUp` ("Takip edilecekler"), `StatusSplit`, `DataGrid` (arama, filtre, sıralama, sayfalama, CSV; ≤760px'de kart) |
| `charts.tsx`, `icons.tsx`, `index.css`, `Labels.tsx` | Grafik, ikon, stil, etiket/barkod baskıları |
| `numbering.ts` | Numaralandırma: iç no `MMMYYAAGGSS`, teklif `TKL-<iç no>-rXX`, sipariş no = iç no, ürün ID `MMM-LLL-PPP-AAA` |
| `orders.ts` | `createOrder` (teklif kabulünden sipariş + ürün ID'ler), `loadOrder` |
| `mfg.ts` | İş emri ve üretim: G2 kontrol listesi, `approveG2`, operasyon başlat/bitir/atla, KK onayı, lot tüketimi (`checkConsume`/`consume`), kür çevrimi, HOLD, `closeWorkOrder` |
| `kalite.ts` | NCR (MRB, müşteri onayı, kapanış), FQC (kontrol listesi, sonuç, KK ve sevk onayı), FAI (AS9102 Form 1-2-3, G3), `closeChecks` (iş emri kapanış engelleri) |
| `capaflow.ts` | CAPA/8D (ekip, geçici aksiyon, kök neden, plan onayı, aksiyonlar, etkinlik, kapanış) ve SCAR. Adı `capa.ts` değil: Windows büyük/küçük harf ayırmaz, `Capa.tsx` ile çakışır |
| `iqc.ts`, `IqcPrint.tsx` | Mal kabul kuralları (FR-QMS-007 r01): girdi muayenesi, giriş belgeleri ve tedarikçi dosyası yükleme, `trackKey`; form baskıları. `MalKabul.tsx` yalnız Gönderildi / Teyit alındı / Kısmi teslim durumundaki SA'yı teslim alır |
| `onay.ts` | **Ortak onay katmanı:** `k3_onaymatrisi` akışından onay zinciri (`loadRules` → `buildChain`), `onayla` (admin geçişi dahil), `useAdmin`, geçmiş satırı (`log`), derin link (`appLink`), e-posta taslağı (`mailto`), `useUser`, `VARSAYILAN` (prosedürdeki akışlar), `KOSULLAR` (belgede seçilebilen koşullar). Yeni bir belgeye onay eklerken bunu kullanın. Zincirin saf kuralları (`akisOku`, `adimlariKur`, `check`, `approveStep`) `zincir.ts` içindedir (testleri `test/zincir.test.ts`) |
| `alan.ts` | Hata mesajından ilgili form alanını bulma (testleri `test/alan.test.ts`). `useAction` hata alınca alanı kırmızı yapıp oraya kayar; bu yüzden hata metni alanın etiketini içermeli |
| `para.ts` | Teklifin ana para birimi: başka birimdeki kalem kurla ana birime çevrilir, tek toplam olur (`genelToplam`, `anaTutar`, `tlTutari`; testleri `test/para.test.ts`). Kurlar her zaman "1 döviz kaç TL" saklanır (`teklif.k3_kurlar` JSON: tarih, kaynak, tl, cevrim) |
| `kur.ts` | Güncel kuru okur: TCMB'nin resmî günlük bülteni, döviz satış (kullanıcı kararı, 2026-12-27). Tarayıcı TCMB'ye doğrudan bağlanamadığı için "TCMB Kur" özel bağlayıcısı kullanılır (kaynağı `tools/tcmb/`; XML'i JSON'a `script.csx` çevirir). Okunamazsa ekranda kur elle yazılır |
| `teklifkural.ts`, `uretimkural.ts`, `bakim.ts` | Saf kurallar (testleri aynı adla `test/` altında): teklif miktar/tarih kontrolü ve değişiklik özeti; eksik malzeme tüketimi ve kür kontrolleri; kalıp bakım tarihi ve durumu |
| `operasyonkural.ts`, `kalipkural.ts` | Operasyon tanımları ve kalıp kartı kayıtları. KK, malzeme ve kür işaretleri açık iş emirlerini de etkiler. Bakımı geçmiş kalıp engellemez, UYARI yazılır |
| `teklifpdf.ts` | Müşteri mailine eklenen teklif PDF'i (pdfmake, yalnız gerektiğinde yüklenir). Teklif formu baskısı değişirse bu da değişmeli |
| `bildirim.ts` | Otomatik onay e-postası: `notifyApprovers` (teklif, SAT, SA, BOM), `sendMail` (Outlook bağlantısı). Hata iş akışını durdurmaz; ekranda e-posta taslağı düğmesi yedek kalır. Koda adres yazılmaz: onaylayanın adresi gönderim anında onay matrisinden okunur (`onay.ts nextMails`), belgedeki zincir kopyasından değil |
| `teklifonaykural.ts`, `TeklifOnay.tsx` | Teklif iç onayı, müşteriye gönderim penceresi (To/CC/konu/ileti), `k3_teklifgonderim` kaydı, teklif formu baskısı |
| `musterikural.ts` | Müşteri kartı: kod önerisi (`nextKod`) ve kilidi, iletişim kişileri, teklif alıcıları (`recipients`) |
| `satinalmakural.ts` | SAT ve SA: doğrulama, flowdown şartları, onay, SAT → SA (`createSaFromLines`, tedarikçiye göre gruplar), gönderim, iptal, `oneriTalebi`, `kalaniKapat` |
| `sevk.ts` | Sevkiyat: uygunluk (`checkItem`), paketleme, CoC üretme/imzalama, FR-LOG-005 kontrol listesi, onay, sevk |
| `ihtiyac.ts` | Malzeme ihtiyacı hesabı (saf fonksiyonlar, Dataverse yok; testleri `test/ihtiyac.test.ts`): BOM patlatma, kullanılabilir/gelecek/eksik, BOM satır kontrolleri, tüketim kontrolü (plan aşımı, FIFO). `saKalan`: SA satırında beklenen miktar (teslim alınan ve kapatılan düşülür); bekleyen miktar gereken her yer bunu kullanır |
| `malzemekural.ts` | Malzeme kartı kuralları, `loadStok` (lot stokları + yoldaki miktar), `listByIds` |
| `planlama.ts` | Parti ve kür çevrimi kuralları (saf fonksiyonlar; testleri `test/planlama.test.ts`): kalan adet, ürün ID aralığı, bölme koşulu, FAI sırası, çevrime girmeyen ürünler. Malzeme dağıtımı da burada (`test/dagitim.test.ts`): `dagitim` (sıra: G2'si verilen, sonra başlangıç, öncelik, termin), `etki`, `tuketimSiniri`, `aktarmaHatasi`. Talep önerisi de burada (`malzemePlani`, `test/oneri.test.ts`): minimum stok, sıranın sonundaki bir iş gibi dağıtılır; ayrı bir minimum hesabı yazmayın |
| `isler.ts` | Açık işleri (iş emri açılmamış sipariş adedi + açık iş emirleri) okur ve dağıtır: `siparisIhtiyaci`, `isemriIhtiyaci`, `g2Malzeme`, `planEtkisi`, `planOku` (malzeme planı: ana sayfa, Malzemeler ve talep formu aynı sonucu kullanır). Malzeme eksiği hesaplayan her yer bunu kullanır; stoğu tek işe göre hesaplamayın |
| `ayirma.ts` | Ayırma kayıtları: `ayir` (G2'de), `birak`, `g2GeriAl`, `aktar`, `ayirmaSiniri`. Kalan ayırma saklanmaz, tüketimden hesaplanır |
| `g1.ts`, `g1kural.ts` | G1 listesi (FR-SAL-001-01, 17 madde), sipariş türüne göre onaylar, şartlı kabul, ret, üretim başlangıcı (`kalemPlani`), `g1Sart`. Saf kurallar `g1.ts` (testleri `test/g1.test.ts`) |
| `partikural.ts` | Parti kayıtları: `kalemPartileri`, `boluIsEmri` (G2 geri alma ve hata olursa geri sarma dahil), `g3Kontrol` |
| `cevrim.ts` | Kür çevrimine giren iş emirleri ve ürünler. Çevrimi okuyan her yer `cevrimlerOf` kullanır; `kurcevrimi`'ni doğrudan `_k3_isemri_value` ile sorgulamayın, ortak çevrimler görünmez |
| `bomkural.ts` | Parça BOM'u: versiyon, ECO, onay; iş emrine BOM kopyası. Liste müşteri + parça no ile bulunur, revizyon alanı yoktur; aynı parçanın revizyonlu eski kayıtları varsa sıra: aynı revizyon, revizyonsuz, en yeni versiyon |
| `kpi.ts` | Ana sayfa ve KPI panosu sayıları (`loadSnapshot`, `kpis`), OTD hesabı |
| Ekranlar | `Home`, `Teklif`, `Siparisler`, `Musteri`, `SatinAlma` (SAT ve SA sekmeleri), `OnayMatrisi`, `PartiListe` (siparişin partileri), `MalKabul`, `HmLotlar`, `Malzemeler`, `Operasyonlar`, `Kaliplar` (ürün başına kalıp no bileşeni `UrunKalip` da burada), `Bom`, `IhtiyacTablo` (ortak tablo), `MalzemePlani` (menü: Malzeme planı), `SiparisG1` (G1 kartı), `PlanEtki` (etki listesi, plan tarihi, aktarma; adı `Planlama.tsx` olamaz, `planlama.ts` ile çakışır), `IsEmirleri`, `Uretim` (operatör), `Ncr`, `Fqc`, `Fai`, `KaliteIe`, `Capa`, `Scar`, `Sevkiyat`, `Izlenebilirlik`, `Rapor` |

## 4. İş akışı ve kapılar

```
Teklif ──kabul──► Sipariş + ürün ID'ler ──G1──► İş emri ──G2──► Operatör ekranı ──► FQC (+FAI/G3)
                         │                                       ▲                      │
                         └─► Satın alma ─► Mal kabul (IQC) ─► HM lotu ──tüketim──┘      ▼
                                                                         İş emri kapanışı (ürün başına Serbest/Hurda)
                                                                                         │
                                                       Sevkiyat (FR-LOG-006, CoC, FR-LOG-005 ONAY) ─► Sevk edildi
Uygunsuzluk her yerde: NCR ─► MRB kararı ─► CAPA/8D ─► (tedarikçi kaynaklıysa) SCAR
İzlenebilirlik ekranı: herhangi bir numaradan 11 adımlı zinciri okur (ürün ID ↔ HM lotu).
```

| Kapı | Nerede | Koşul (özet) |
|---|---|---|
| **G1** sözleşme onayı | `SiparisG1.tsx`, `g1kural.ts` | 17 madde cevaplı (Hayır/Şartlı açıklamalı); her satırda teknik resim revizyonu ve terminden sonra olmayan üretim başlangıcı (revizyon G2'si verilmemiş iş emirlerine yayılır); sipariş türünün onayları (tekrar 1, yeni parça 3, yeni müşteri 4). Şartlı kabul koşul kapanınca tamamlanır; ret siparişi iptal eder. G1'siz sipariş malzeme sırasına girmez, ona bağlı satın alma talebi açılamaz |
| **G2** üretime serbest | `mfg.ts approveG2` | G2 kontrol listesi (FR-MFG-001-01) tam; rota atanmış; `k3_bomkontrol` iş emirlerinde yürürlükteki BOM iş emrine alınmış ve her malzemenin başka partiye ayrılmamış stoğu yeterli (`isler.ts g2Malzeme`; istisna yolu yok); operasyon ve kalite onayı ayrı ayrı (ilk onayla liste kilitlenir); önde olan işi eksiğe düşürüyorsa gerekçe. İkinci onay malzemeyi iş emrine ayırır; planlanan adet = bağlı ürün ID sayısı; FAI gerekiyorsa önceki partide onaylanmış |
| **G3** FAI onayı | `kalite.ts decideFai` | FAI gerekli ise (yeni P/N, revizyon …) AS9102 formu onaylı |
| İş emri kapanışı | `kalite.ts closeChecks` | Serbest ürün için: FAI (gerekiyorsa), tamamlanmış ve onaylı FQC, MRB kararı olmayan red ölçüm yok, açık NCR yok. Rework/hurda için NCR şart |
| **FR-LOG-005** sevkiyat onayı | `sevk.ts decideShipment` | 13 madde cevaplı, "Hayır" yok, elle N/A için not; ürünler `checkItem`'dan geçmiş |

**Belge onay akışları** (`onay.ts`; onaylayanlar "Onay matrisi" ekranından):

| Belge | Durumlar | Kural |
|---|---|---|
| Teklif | Taslak → Onayda → Onaylandı → Gönderildi → Kabul / Ret / Revize | Zincir bitmeden müşteriye gönderilemez; yeni müşteride 2. seviye üst yönetim |
| SAT | Taslak → Onay bekliyor → Onaylandı / Reddedildi → kısmen / tam SA'ya dönüştü | Yalnız OTL onaylı tedarikçi önerilir (acil alım hariç); siparişe bağlıysa önce G1 |
| SA | Taslak → Onay bekliyor → Onaylandı → Gönderildi → Teyit → Kısmi → Tamamlandı | QP-PUR-002 §8 TL eşikleri: 5.000 / 25.000 / 100.000; kritik, acil ve OTL dışı alımda ek seviye. Dövizli SA'da TL karşılığı zorunlu |
| BOM | Taslak → Onay bekliyor → Yürürlükte → Arşiv | `bomkural.ts` |
| Müşteri | Onaylı ⇄ Pasif | Matrisi **kullanmaz**, onay beklemeden "Onaylı" açılır (kullanıcı kararı, 2026-12-27). Yeni müşteri onayı teklif zincirinde ve G1'de alınır. QP-SAL-001 ile farkı müşteriye soruldu |

Onaylayan, matristeki ad veya e-posta ile eşleşmelidir. Seviyede başka onaylayıcı varsa hazırlayan kendi belgesini onaylayamaz; yoksa onaylar ve geçmişe UYARI düşer. Matriste kişi yoksa herkes onaylayabilir (UYARI ile). **Her belge tipinin tek akışı vardır:** bütün seviyeler tek `k3_onaymatrisi` kaydında, `k3_onaylayanlar` JSON'unda durur (`[{rol, kosullar, kisiler}]`). Seviyeler sırayla onaylar; bir seviyenin koşullarından biri sağlanırsa o seviye uygulanır; `kisiler`in ilki asıl, sonrakiler yedektir (birinin onayı yeter). Akış kaydı yoksa eski ayrı kurallar okurken tek akışta birleştirilir; akış kaydedilince eski kurallar pasife alınır.

**Admin:** matriste belge tipi "Admin" olan kayıttaki kişi teklif, SAT, SA, BOM, G1, G2, FAI, FQC ve sevkiyat onaylarını gerekçe yazarak bekletmeden geçer; geçmişe "ADMİN" satırı düşer. Eksik bilgi ve stok kontrolleri admin için de geçerlidir.

**Derin link:** `…&page=<PageId>&id=<guid>` (`App.tsx` açılışta okur); SA detayı için ayrıca `&q=sa`. Uygulama içi örnekler: `teklif` `q=new?musteri=<id>`, `satinalma` `q=new?siparis=<id>&ihtiyac=1` veya `q=new?plan=<malzeme id>`.

**Sevke uygunluk (`checkItem`):** ürün Serbest; son tamamlanmış FQC "Kabul" + KK onayı + sevk onayı; durumu C4'ten küçük NCR yok; FAI gerekiyorsa onaylı; sipariş kalemi teknik resim revizyonu = iş emri parça revizyonu.

**Durum geçişleri** her kayıtta bir **geçmiş** (memo) satırı yazar. Onay matrisi kullanmayan modüllerde (kalite, üretim, sevkiyat, müşteri) hazırlayan ve onaylayan aynı kişiyse işlem engellenmez ama geçmişe "UYARI" satırı düşer.

## 5. Veri modeli

Zincirin anahtarı `k3_urun` (ürün ID), hammaddede `k3_hmlot`. Bağlantı `k3_tuketim` üzerinden kurulur.

| Alan | Tablolar | Şema betiği |
|---|---|---|
| Ana veri | `musteri`, `tedarikci`, `malzeme`, `sayac`, `istasyon`, `operasyon`, `rota`, `rotaadimi` | `schema.js`, `schema2.js` |
| Satış | `rfq`, `teklif`, `teklifkalemi`, `siparis`, `sipariskalemi`, `urun` | `schema.js` |
| Tedarik | `satinalma`, `satinalmakalemi`, `malkabul`, `malkabulkalemi`, `hmlot`, `hmhareket` | `schema.js` |
| Üretim | `isemri`, `isemriop`, `kurcevrimi`, `tuketim` | `schema2.js`, `schema3.js` |
| Giriş belgeleri | `girisbelge` (dosya kolonu `k3_dosya` dahil); `malkabul` ve `malkabulkalemi` form alanları | `schema7.js`, `schema8.js`, `schema9.js` |
| Müşteri kartı | `musterikisi`; `musteri`'ye durum, vergi, e-posta, fatura adresi, para birimi, Incoterms … | `schema11.js` |
| Onay ve satın alma | `onaymatrisi`, `teklifgonderim`, `sat`, `satkalemi`; `teklif`, `satinalma`, `satinalmakalemi`'ne onay ve FR-PUR-002-01 alanları | `schema10.js`, `10_options.js` |
| BOM | `bom`, `bomkalemi`, `isemrimalzeme` (iş emri kopyası); `malzeme.k3_minstok/k3_pasif`, `isemri.k3_bom/k3_bomkontrol`, `tuketim.k3_isemrimalzeme/k3_uyari` | `schema12.js`, `12_options.js` |
| Parti | `isemri.k3_partino` (boşsa parti 1), `cevrimurun` (çevrime giren ürün; satırı yoksa çevrim ana iş emrinin bütün ürünlerini kapsar) | `schema13.js` |
| Planlama | `ayirma` (iş emrine ayrılan miktar; `k3_hmlot` bilerek boş, lot kilitleme vizyonu için); `siparis.k3_g1kontrol/k3_g1onaylayan/k3_g1zaman`; `sipariskalemi.k3_planbas/k3_ilkplanbas/k3_oncelik`; `isemri.k3_g2kaliteonaylayan/k3_g2kalitezaman` | `schema14.js` |
| Kalanı kapat | `satinalmakalemi.k3_kapananmiktar/k3_kapamanedeni`; `sat.k3_kaynak` seçeneği "Malzeme planı" | `schema15.js`, `15_options.js` |
| Para birimi, sıralı onay, tedarikçi teklifi | `teklif.k3_toplamlar` (artık yazılmaz), `teklifkalemi.k3_parabirimi`, `onaymatrisi.k3_onaylayanlar`, `satkalemi.k3_tedteklifno/k3_tedtekliftarihi`; belge tipi "Admin" | `schema16.js`, `16_options.js` |
| Teklif kuru | `teklif.k3_kurlar` | `schema17.js` |
| Kalıp ve sevkiyat şartı | `kalip` (kart, bakım), `urun.k3_kalipno`, `teklif.k3_sevksarti` | `schema18.js` |
| Kalite | `ncr`, `muayene` (FQC), `fai`, `olcum` | `schema3.js`, `schema4.js` |
| İyileştirme | `capa`, `scar` | `schema5.js` |
| Lojistik | `sevkiyat`, `coc`, `sevkkalemi` (+ `musteri.k3_adres`) | `schema6.js` |

Şema betikleri 1–18 kullanıldı; yeni şema **`schema19.js`**. `k3_kalip` veri kaynağı `power.config.json`'da olmalı; git'teki dosyada yoktur, her geliştirici `pac code add-data-source -a dataverse -t k3_kalip` çalıştırır. Bu komut yerel yapılandırmada TCMB Kur bağlantısı yoksa onun bloğunu `dataSourcesInfo.ts`'ten siler; `git diff` ile kontrol edin. Her zaman yalnız ekleme yapın: asıl uygulama aynı tabloları kullanır.

**Kurallar:**
- **Choice değeri = `313000000 + i`** (`C(i)` yardımcı fonksiyonu). Etiketler `data.ts` dizilerinde. Yeni seçenek **dizinin sonuna** eklenir; araya eklemek eski kayıtların anlamını bozar. Formdaki sırayı değiştirmek için `*_FORM` dizileri, eski seçenekleri gizlemek için `Choice`'un `only` prop'u kullanılır.
- **Tuzak:** `Choice` bileşeni zaten kodlanmış değeri (313000000+i) alır ve döndürür. Onu tekrar `C()` içine sarmayın.
- Lookup yazma: `'k3_isemri@odata.bind': bind(SET.isemri, id)`. Okuma: `ref(kayit, 'k3_isemri')`.
- Kontrol listeleri ve tablo halindeki form bölümleri JSON olarak memo kolonda durur (`k3_g2kontrol`, `k3_kontrol` …).
- İmza = metin + zaman çifti (`k3_onaylayan` / `k3_onayzamani`); değer `useMe()`'den gelir.
- Benzersizlik alternate key ile sağlanır (`tools/04_keys.js`); çakışma `isDuplicate(e)` ile yakalanıp yeniden denenir (numara sayaçları).
- Miktar ve tutar alanları `ihtiyac.ts` `sayiOku` ile okunur, forma `sayiYaz` ile yazılır. "1.250" belirsiz sayılır ve reddedilir. Ölçüm alanları (FQC, FAI, test sonucu) ve kür çevrimi bilerek dışarıda: orada nokta ondalıktır.
- Lot tüketimi (`mfg.ts consume`) stok hareketini ve `k3_tuketim` kaydını tek iç içe istekte oluşturur; bunu ayrı isteklere bölmeyin.
- `data.ts` bilerek tipsizdir (`Rec`); üretilen tipli servisler kısmi kayıtlar için fazla katı.

## 6. Geliştirme döngüsü

`k3-app` klasöründe (PowerShell):

```powershell
npm test
npx tsc -b
npm run build
(& "$env:LOCALAPPDATA\Microsoft\PowerAppsCLI\pac.cmd" code push 2>&1 | Out-String) -match 'pushed successfully'
```

- **İki uygulama, tek veritabanı:** asıl uygulama `900ddc38…`, geliştirme uygulaması `e9df6a06-9d51-46da-b569-7f46a60d9f2f` (K3 Izlenebilirlik (Gelistirme)). Git'teki `power.config.json` asıl uygulamayı gösterir (yerelde nasıl çevrileceği §2'de); **her push'tan önce `appId`'yi kontrol edin**. Şema değişikliği ikisini de etkiler. Geliştirme uygulamasında Outlook ve TCMB Kur bağlantıları vardır; `connectionReferences` boşken yapılan push onları silebilir.
- **Outlook bağlantısı kişiseldir:** geliştirme uygulamasındaki bağlantı bir geliştiricinin kendi Outlook.com hesabıyla kuruldu (`shared_outlook`). Onaya gönderilen her TEST belgesi matristeki adreslere **gerçek e-posta** yollar. Canlıya geçerken bu bağlantı silinmeli, yerine şirketin Office 365 Outlook bağlantısı konmalı (`bildirim.ts` içindeki servis de değişir).
- Yayın hemen etkilidir. Uygulamayı açık tutanlar üstte "eski sürüm / Yenile" şeridi görür. Test linkindeki `&v=N`'yi bir artırmak önbelleği atlatır.
- **Yeni tablo eklemek:** `tools/schemaN.js` yazın (biçim: `{name, display, plural, primary:[suffix, display, maxLen, autoNumber?], cols:[[suffix, display, type, opts]]}`) → `tools` içinde `SCHEMA=./schemaN node 02_tables.js` (tekrar çalıştırılabilir) → gerekirse `04_keys.js` / `08_options.js` → `k3-app` içinde `pac code add-data-source -a dataverse -t k3_x` → `data.ts` `SET`'e ekleyin.
- **Yeni modül eklemek:** kural dosyası (`x.ts`) + ekran (`X.tsx`) → `App.tsx`'te `PageId`, `MENU`, `switch` → gerekiyorsa `kpi.ts`, `Home.tsx`, `Rapor.tsx`, `Izlenebilirlik.tsx` (zincir adımı). Liste sayfasında `grid.tsx` kalıbını kullanın.
- **Ad-hoc Dataverse sorgusu** (`tools` içinde, Bash):
  ```bash
  export DV_ORG=https://k3izlenebilirlikdev.crm12.dynamics.com
  node -e "const {api}=require('./dv'); api('GET','k3_sevkiyats?\$top=5').then(r=>console.log(r.value))"
  ```
  `dv.js` device-code ile oturum açar (kullanıcı kendisi giriş yapar); token `%LOCALAPPDATA%\k3-dv-token-cache.json`'da tutulur, proje içinde değil.

### Ortam tuzakları
- **Türkçe yerel ayar:** pac bazı komutlarda `init` yerine `ınit` bekler (`pac code ınit`).
- **Windows App Control** yerel `.node` modüllerini engeller. Bu yüzden `package.json`'da rollup ve esbuild WASM sürümlerine yönlendirilmiş (`overrides`). Bu engeli aşmaya çalışmayın.
- **Büyük/küçük harf:** Windows'ta `capa.ts` ile `Capa.tsx` aynı dosya sayılır; kural dosyalarına farklı ad verin.
- **Python yok.** QMS `.docx` dosyalarının metni PowerShell ile (zip açıp `word/document.xml` okuyarak) çıkarılır.

## 7. Test kuralları

- Her modül yayından sonra tarayıcıda uçtan uca denenir: önce **engeller** (eksik onay, yanlış paket no, gerekçesiz N/A …) hata vermeli, sonra mutlu yol, sonra veritabanında durum ve geçmiş satırları doğrulanır.
- **Yalnız TEST verisi:** TEST siparişi `03926121501` (PO `TEST-PO-4501`, ürünler `039-001-000-001/002/003`), tedarikçiler `TEST-T01` / `TEST-T02`, `TEST-KP-01` kontrol planı, sevkiyat `SEV-2026-1000`, `COC-2026-1000`.
- **Diğer TEST ana verisi:** müşteriler `042 TEST Müşteri 01`, `043 TEST Müşteri 02`; malzemeler `MAL-001017 TEST Prepreg 01`, `MAL-001018 TEST Prepreg 02`; `TEST-PANEL-01` rev `A` için onaylı FAI (`FAI-2026-1000`). Tek rota: "Standart prepreg kalıplama". Uçtan uca senaryo: §12.
- **Dokunulmayacak gerçek kayıtlar:** TEST ile başlamayan teklif, sipariş, PO ve parça kayıtları gerçektir; değiştirmeyin. Teste yazdığınız her bilgiyi geri alın.
- **Public depo:** Bu depo herkese açık. Log dosyalarını, token veya şifre içeren hiçbir dosyayı commit etmeyin.
- **Tarayıcı otomasyonu:** uygulama çapraz kökenli bir iframe içindedir, yalnız koordinatla tıklama çalışır. Önce ekran görüntüsü alıp sonra tıklayın. Geliştirici uyarı şeridi menü tıklamasını engeller, önce kapatın. Tarih alanlarına tuş tuş yazın. Yazdırma düğmeleri tarayıcının yazdırma penceresini açar (önizlenemez, Escape). **"Oturumu kapat"a tıklamayın.**

## 8. QMS belgeleri

Alan adları, form numaraları ve kapılar şirketin QMS belgelerinden gelir; yeni modül tasarlamadan önce ilgili prosedür ve formlar okunmalı (proje sahibi bunu bekliyor). Belgeler proje sahibinin makinesinde yerel bir klasörde (`K3_QMS_Guncel`); başka bir geliştirici kendi kopyasını almalı.

| Modül | Belgeler |
|---|---|
| Müşteri, teklif, G1 | QP-SAL-001 r08 (§7.2 onaylar), QP-SAL-002, FR-SAL-001-01 r03 (G1 listesi) |
| Satın alma | QP-PUR-002 r05 (§6 talep, §7 SA içeriği, §8 onay eşikleri, §11 acil), FR-PUR-002-01 (SA formu), QP-PUR-001 (OTL) |
| Mal kabul | FR-QMS-007 r01 (girdi muayene formu), QP-QUA-001 r04 |
| BOM, planlama, stok | QP-MFG-004 §7, QP-MFG-001, QP-MFG-002 r05 (kür), QP-MFG-003 (ürün ID), QP-LOG-001 §8 (FIFO), QP-QMS-008 (FEFO) |
| İş emri / üretim | FR-MFG-001 r06 (rota), FR-MFG-001-01 r04 (G2) |
| NCR | FR-QMS-002-F01 (9 bölüm), QP-QMS-005 |
| FQC | FR-QMS-007 (10 maddelik liste, A–D), QP-QUA-003 |
| FAI | **FR-QMS-009** (−010 değil), QP-QUA-005 §7, AS9102 |
| CAPA / 8D / SCAR | QP-QMS-004, F02/F03, FR-SAL-003-03 |
| Sevkiyat / CoC | QP-LOG-002 r03, FR-LOG-005, FR-LOG-006, CoC = FR-QMS-013 |
| KPI | QM-002, QP-QMS-006 (OTD hedefi ≥ %95) |

Belgelerde ve `Kayıtlar/...` klasöründe **gerçek personel adları ve gerçek kayıtlar** var: yalnız yapı için kullanın, uygulamaya, test verisine ya da paylaşılan dokümanlara kopyalamayın.

## 9. Modül durumu

| Modül | Durum |
|---|---|
| Teklif → sipariş → ürün ID (G1) | Tamam |
| Mal kabul (IQC, FR-QMS-007 r01 girdi muayenesi), HM lotları, etiket; ret → NCR, kabul → giriş belgeleri (CoC, kimyasalda SDS + CoA, `k3_girisbelge`, `schema7.js`, kurallar `iqc.ts`). Kabul lotu belgeler doğrulanınca serbest. Tedarikçi etiketinden (malzeme no, lot, SKT, müşteri no) `K3T-…` takip anahtarı (`iqc.ts trackKey`, `schema8.js`), lotta kabul zamanı (out-time başlangıcı), logolu iç etiket; ıslak imza için doldurulmuş FR-QMS-007 / CoC / SDS / CoA baskıları (`IqcPrint.tsx`) | Tamam (v=30) |
| Müşteri kartı ve iletişim kişileri | Dalda tamam |
| Satın alma: SAT → onay → SA → tedarikçiye gönderim, FR-PUR-002-01 baskısı, kalanı kapat | Dalda tamam |
| Onay matrisi ve otomatik onay e-postası | Dalda tamam; e-posta kişisel bağlantıyla çalışıyor |
| Teklif iç onayı ve müşteriye gönderim | Dalda tamam; PDF ekiyle otomatik veya e-posta taslağıyla |
| Malzeme kartları, BOM (versiyon, ECO, onay), malzeme ihtiyacı | Dalda tamam |
| G1 listesi, G2 çift onay, parti, ortak kür çevrimi, ayırma ve aktarma, malzeme planı ve talep önerisi (planlama aşama 1–3) | Dalda tamam, TEST verisiyle denendi |
| **Makine doluluğu ve haftalık plan** (planlama aşama 4) | Yapılmadı; tasarımı hazır |
| Kabuk, ana sayfa, KPI panosu, izlenebilirlik (11 adım, CSV) | Tamam |
| İş emri (G2, rota, HOLD) + operatör ekranı (lot okutma, SKT/stok/out-time, kür, KK noktaları) | Tamam |
| Kalite: NCR/MRB, FQC, FAI (G3) | Tamam |
| CAPA / 8D, SCAR (NCR MRB kararı CAPA açar; SCAR kapanışı tedarikçi ASL'ini günceller) | Tamam (v=23) |
| Sevkiyat ve CoC (FR-LOG-006, CoC, FR-LOG-005, koli etiketi, OTD) | Tamam (v=25) |
| RFQ ekranı | Tablo var, ekran yok |
| **Makineler ve kalibrasyon** | Yapılmadı (menüde "Sıradaki modüller") |

## 10. Açık işler ve bilinen kısıtlar

1. **Rol bazlı yetki kısmi.** Onay matrisi yalnız teklif, SAT, SA ve BOM'da geçerli. Matriste iş emri ve müşteri belge tipleri var ama koda bağlı değil. Matrisi açabilen herkes kendini admin yapabilir. Denetim yalnız uygulama içinde; Dataverse güvenlik rolleri tanımlı değil.
2. **E-posta kısmi.** Otomatik giden yalnız onay talepleri. Teklif "PDF ekiyle gönder" ile Outlook bağlantısından PDF ekli gidebilir (gerçek gönderim denenmedi). SA ve teklif taslağı kullanıcının e-posta istemcisinde açılır; `mailto` ek taşıyamadığı için PDF elle eklenir. Taslak açılınca kayıt "Gönderildi" olur, e-postanın gerçekten gittiği denetlenmez. NCR müşteri bildirimi ve SCAR yalnız kayıttır.
3. **Yazdırma çıktıları** (FR-LOG-005/006, CoC, koli etiketi, 8D formları, teklif formu, FR-PUR-002-01) görsel olarak doğrulanmadı; PDF arşivleme yok.
4. **CoC çok satırlı alanları** v=25'te düzeltildi (`white-space: pre-wrap`), ekranda tekrar kontrol edilmedi.
5. **Yanlış açılan parti geri birleştirilemez** ve iş emri ekranında iptal düğmesi yok. Asıl uygulama ortak çevrimi yalnız ana iş emrinde gösterir ve parti açamaz.
   **Asıl uygulama ayırmayı bilmez:** orada G2 tek onayla verilir, malzeme ayrılmaz ve başka partiye ayrılmış stok tüketilebilir. G2'si ayırmadan önce verilmiş iş emirlerinin de ayırması yoktur. SA'da kapatılan kalan miktarı da bilmez, o malı beklemeye devam eder.
6. **TEST kayıtları** ortamda duruyor (TEST siparişi ve bağlı kayıtlar, SEV-2026-1000, COC-2026-1000, FQC-2026-1001 / FAI-2026-1000 üzerindeki test değişiklikleri). Canlıya geçmeden temizlenmeli.
7. **Canlıya geçiş** için ayrı bir üretim ortamı, çözüm (solution) taşıma ve lisans planı henüz yapılmadı.
8. Sıradaki aday modüller: haftalık plan ve makine doluluğu, Makineler/kalibrasyon (OEE göstergesi bunu bekliyor), rol bazlı yetkinin kalanı, RFQ ekranı.
9. **Eski iki müşteri durumu** (Taslak, Üst yönetim onayı bekliyor) seçenek listesinde duruyor, yeni kayıtta kullanılmıyor. Asıl uygulama müşteriyi hâlâ kendi kurallarıyla açar.
10. **"TCMB Kur" bağlayıcısı yalnız geliştirme uygulamasına bağlı.** Asıl uygulamaya ya da yeni ortama geçerken bağlayıcı `pac connector create` (`tools/tcmb`) ile kurulmalı, bağlantısı açılmalı ve `connectionReferences`'a eklenmeli. Özel bağlayıcı premium sayılır (code app zaten premium lisans ister). İkinci bir kullanıcıyla denenmedi. Asıl uygulama kalem para birimini ve kuru bilmez; orada düzenlenen dövizli teklifin toplamı yanlış olur.
11. **Şirket adı karışık:** kabuk "K3 Teknoloji" yazıyor; teklif ve SA formları ile e-posta metinleri "K3 Kompozit" yazıyor. Karar bekliyor.
12. **Malzeme planında ekranda denenmeyenler:** tek siparişe bağlanan öneri, hiç mal gelmeden tamamı kapatılan SA, kapatılmış SA'ya mal kabul.

## 11. Claude oturumları için çalışma kuralları

- Oturum başında `git fetch` ve `git log` ile daldaki son işleri kontrol edin; aynı dalda birden çok geliştirici çalışıyor. Bu belge ile kod çelişirse kod geçerlidir, belgeyi düzeltin.
- Kullanıcıyla **Türkçe** yazışın; kısa ve net olun.
- Bir modüle başlamadan önce ilgili QMS belgelerini okuyun ve form numaralarına göre alan tasarlayın.
- Liste sayfaları yoğun, gösterge paneli tarzında olmalı (`grid.tsx`); **yatay kaydırma gerektiren tablolardan kaçının**, ~7 sütunda kalın, ikincil değerleri ana değerin altına koyun. Masaüstünde ve dar ekranda iyi görünmeli.
- Şifre, kimlik bilgisi veya token **hiçbir zaman** sohbete, koda ya da dosyaya yazılmaz; oturumları kullanıcı kendisi açar.
- Kişisel bilgileri (e-posta, gerçek personel adları) paylaşılan dokümanlara ve test verisine koymayın. Uygulama ekran görüntülerinde giriş yapan kullanıcının adı görünebilir; paylaşmadan önce kontrol edin.
- Gerçek kayıtları değiştirmeyin; yalnız TEST kayıtlarıyla çalışın ve testten sonra yan etkileri geri alın.
- **Asıl uygulamaya (`900ddc38…`) push etmeyin**; geliştirme `e9df6a06…` üzerindedir. Asıl uygulamaya yayın yalnız proje ekibinin açık kararıyla yapılır.
- Her değişiklikten sonra `npm test` + `tsc -b` + build + (geliştirme uygulamasına) push yapın ve tarayıcıda doğrulayın; doğrulanamayan şeyi (ör. yazdırma) açıkça söyleyin.

## 12. Uçtan uca tarayıcı testi (Claude için senaryo)

**Görev:** Geliştirme uygulamasında bir ürünü müşteri kartından sevkiyata ve izlenebilirlik zincirine kadar götürün. Her adımda önce engeli, sonra mutlu yolu deneyin. Sonunda §12.5'teki raporu Türkçe yazın. Kod değiştirmeyin; hatayı yalnız raporlayın.

**Link:** `https://apps.powerapps.com/play/e/24b1797e-445c-e579-9691-d2adba04bffe/app/e9df6a06-9d51-46da-b569-7f46a60d9f2f?tenantId=4e2527d3-519c-4af4-bb97-408111a2a219`

Adresteki uygulama kimliği `e9df6a06…` ile başlamalı. `900ddc38…` asıl uygulamadır; orada test yapmayın.

### 12.1 Kurallar

1. **Oturumu kullanıcı açar.** Giriş ekranı gelirse durup isteyin. Şifre yazmayın, "Oturumu kapat"a tıklamayın.
2. **Yalnız bu testte açtığınız kayıtları değiştirin.** Aynı veritabanında başkaları da çalışıyor. Ortak TEST kayıtlarını (`TEST-T01`, `MAL-001017` …) seçebilir, düzenleyemezsiniz.
3. Açtığınız her kaydın adı ya da notu `TEST E2E <tarih>` içersin. Kaydın numarasını hemen not edin.
4. **E-posta gerçektir.** Teklif, SAT, SA ve BOM'daki "Onaya gönder", onay matrisindeki adreslere gerçek e-posta yollar. Başlamadan önce "Ana veri → Onay matrisi"ne bakın; test kişisi dışında biri görünüyorsa durup kullanıcıya sorun.
5. "PDF ekiyle gönder"i kullanmayın. "E-posta taslağını aç…" düğmesi posta programını açar; taslağı göndermeden kapatın. Yeni kişi kaydında `test@example.com` yazın.
6. Onay matrisini değiştirmeyin, kendinizi admin yapmayın. Onay yetkisi çıkmazsa durup sorun.
7. Dosya yükleyemiyor ya da bir adımda ikinci kişi gerekiyorsa kullanıcıdan isteyin; kontrolü dolanmayın.
8. Aynı hata iki denemede de çıkarsa ekran görüntüsünü ve mesajın tam metnini kaydedin. O adıma bağlı olmayan testlere devam edin.

**Kullanım ipuçları:**
- Uygulama iframe içindedir: ekran görüntüsü alın, koordinatla tıklayın. Üstteki geliştirici şeridini önce kapatın.
- Tarihleri tuş tuş yazın. Aranan listelerde yazıp açılan satıra tıklayın.
- Miktar ve fiyatta ondalık virgüldür; `1.250` bilerek reddedilir. FQC, FAI ve kür değerlerinde ondalık noktadır.
- Yazdırma penceresi açılırsa Escape ile kapatın.
- Hatalı alan kırmızı olur ve ekran oraya kayar. Bunun çalışıp çalışmadığını da not edin.

### 12.2 Test verisi

| Alan | Değer |
|---|---|
| Müşteri | yeni: `TEST E2E <tarih>` (kod: önerilen) |
| Parça no / revizyon | `TEST-PANEL-01` / `A` (onaylı FAI'si var; ana yolda FAI istenmez) |
| Adet | 2 |
| Malzeme | `MAL-001017 TEST Prepreg 01` (m², −18 °C, raf ömürlü), parça başına 1 m² |
| Satın alma | 5 m², tedarikçi `TEST-T01`, toplam 5.000 TL altında |
| Müşteri PO no | `TEST-E2E-<tarih>` |
| Sevkiyat termini | bugünden 30 gün sonra |

### 12.3 Ana yol

"Engel" sütunundaki denemede uygulama kaydı reddetmeli ve anlaşılır bir mesaj vermelidir.

| # | Ekran ve işlem | Engel denemesi | Beklenen sonuç |
|---|---|---|---|
| 1 | **Ana veri → Müşteriler → "+ Yeni müşteri"**: ad yazın, "Müşteriyi kaydet". "İletişim kişileri" → "+ Kişi ekle", "Teklif alıcısı (To)" | Boş ad; kullanılan bir kod; e-postasız teklif alıcısı | Müşteri onay beklemeden "Onaylı" |
| 2 | **Malzeme listeleri (BOM) → "+ Yeni BOM"**: müşteri, parça no, malzeme, miktar 1 → "Taslağı kaydet" → "Onaya gönder" → "Onayla" | Malzemesiz BOM'u onaya gönderme | "Yürürlükte" |
| 3 | **Teklifler → "+ Yeni teklif"**: müşteri, ana para birimi TRY, "+ Kalem ekle" (parça no, 2 adet, birim fiyat, sevkiyat termini) → "Kaydet" | Müşterisiz; kalemsiz; miktar ya da fiyatta `1.250` | `TKL-…-r00`, "Taslak" |
| 4 | Teklifi EUR kalemle deneyin: "Güncel kuru al" ya da kuru elle yazma. Sonra kalemi TRY'ye çevirin | Kursuz döviz kalemi | Tek toplam, ana para biriminde |
| 5 | "PDF gör" | – | Kalemler, toplam ve Türkçe harfler doğru |
| 6 | "Onaya gönder" → "Reddet" → düzeltip yeniden "Onaya gönder" → bütün seviyelerde "Onayla" | Gerekçesiz ret | Ret taslağa döndürür. Yeni müşteride 2 seviye; sonunda "Onaylandı" |
| 7 | "Müşteriye gönder…" → **"Başka kanalla gönderildi olarak kaydet"** | Boş alıcı; geçersiz e-posta | "Gönderildi", gönderim kaydı oluşur |
| 8 | "Kabul edildi → sipariş oluştur": PO no, sipariş tarihi → "Siparişi oluştur" | Boş PO no | Sipariş ve 2 ürün ID (`MMM-LLL-PPP-AAA`) |
| 9 | **Siparişler → sipariş → G1**: revizyon `A`, planlanan üretim başlangıcı, sipariş türü yeni müşteri, 17 madde "Evet", karar "Kabul" → "Kaydet" → 4 onay | Önce G1'siz sipariş için talep açma; terminden sonraki başlangıç; açıklamasız "Hayır"; eksik maddeyle onay | G1 onaylı |
| 10 | **Satın alma → "+ Yeni talep (SAT)"** (siparişe bağlı): malzeme, şartname rev., 5 m², ihtiyaç tarihi, `TEST-T01`, asgari kalan raf ömrü → "Kaydet ve onaya gönder" → "Onayla" | Miktarsız; asgari raf ömrü boş | `SAT-…`, "Onaylandı" |
| 11 | "SA'ya aktar →": fiyat, termin, ödeme şartı → "Kaydet" → "Onaya gönder" → bütün seviyeler → "E-posta taslağını aç ve gönderildi kaydet" (taslağı kapatın) | Fiyatsız onaya gönderme | `SA-…`, "Gönderildi" |
| 12 | **Mal kabul**: SA no → "Teslim al"; SA teyidi "Kontrol et", irsaliye, 5 m², sıcaklık −18, lot `TEST-E2E-LOT`, SKT bir yıl sonra, uygunluklar, kabul türü "Tam kabul" → "Formu kaydet". Her belge için ayrı "Var / Eksik" seçin; etiketteki değerleri kendiniz girin ya da "Etikette de aynısı yazıyor" deyin. **Belge yüklemesi (PDF/JPG) gerekir: kullanıcıdan isteyin** | Yanlış SA no; lotsuz; belgesiz tam kabul; geçmiş SKT | `HM-…` lotu açılır, henüz serbest değil |
| 13 | Lotun belgeleri: "Doldur" → belge no, tarih → "Doğrula — uygun". Formun istediği kalite ve satın alma imzalarını da verin | Belge no boş | Bütün belgeler doğrulanınca lot "Serbest"; SA "Kısmi" ya da "Tamamlandı" |
| 14 | **İş emirleri → "+ Yeni iş emri"**: kalem, 2 adet, parça adı, rota → "İş emrini aç" → "BOM'u iş emrine al" → G2 listesi → "Kaydet" → operasyon onayı → kalite onayı | BOM almadan G2; kanıtsız "Tamam" | İkinci onayla malzeme ayrılır, iş emri üretime açılır. FAI istenmez |
| 15 | "Operatör ekranında aç": istasyon → "Başlat" → HM lotu, 2 m², dışarıda kalınan süre → "Kontrol et" → "Lotu kaydet" → "Bitir". Bütün adımları sırayla bitirin | KK onayı vermeden sonraki adımı başlatma; plan üstü miktarı gerekçesiz kaydetme; çevrim kaydı olmadan kürü bitirme; malzeme adımını lot kaydetmeden bitirme | Adımlar tamam, tüketim lottan düşer. Stokta daha eski lot varsa FIFO gerekçesi istenir; bu doğru davranıştır |
| 16 | KK adımlarında "KK onayı ver". Kürde reçete, sıcaklık, süre, basınç, zamanlar, karar "Parametreler uygun" → "Çevrimi kaydet". Uygulanmayan adım: gerekçe → "Uygulanmadı olarak kaydet" | Gerekçesiz "Uygulanmadı" | Bütün adımlar bitmiş ya da gerekçeli. "Final muayene" adımı 17. sıradaki FQC tamamlanmadan bitirilemez; önce FQC'yi yapıp buraya dönün |
| 17 | **Final muayene (FQC) → "Muayene başlat"**: karakteristik ekleyin (alt/üst sınır), iki ürünü sınır içinde ölçün, 10 madde → "Muayeneyi tamamla" → "Değişiklik yok" → "Kalite onayı ver (serbest bırak)" → "Lojistik / sevkiyat onayı ver" | FQC'den **önce** iş emrini kapatma | FQC "Kabul", iki onay da var |
| 18 | İş emri: iki ürün "Serbest" → "Üretimi tamamla" | Bir ürünü sonuçsuz bırakma | İş emri tamamlandı |
| 19 | **Sevkiyat ve CoC → "+ Yeni sevkiyat"**: sipariş, 2 ürün → adres, ambalaj sınıfı, 1 paket → "Ambalaj listesi hazır" → "CoC oluştur" → "Beyanı onayla ve imzala" → "Sevkiyat kontrolüne gönder (FR-LOG-005)" | Adressiz ambalaj listesi; imzasız CoC ile gönderme | `SEV-…`, imzalı `COC-…` |
| 20 | 13 madde, kargo `TEST Kargo`, "Değişiklik yok" → "ONAY — sevkiyat yapılabilir" → takip no, irsaliye → "Sevk et" | Cevapsız madde; gerekçesiz "N/A"; taşıyıcısız onay; takip nosuz sevk | "Sevk edildi"; sipariş durumu güncellenir |
| 21 | **İzlenebilirlik**: ürün ID → "Sorgula"; sonra HM lotu ile ters sorgu; "CSV indir" | Olmayan numara | 11 adım: teklif, sipariş, lot, iş emri, kür, FQC, CoC ve sevkiyat numaraları notlarınızla aynı |
| 22 | **Ana sayfa** ve **KPI panosu** | – | Açık iş kalmadı, sayılar tutarlı, sayfa hatasız |

Ekran görünümünü de kontrol edin: yatay kaydırma, taşan metin, bozuk Türkçe harf. Bir liste ve bir detay sayfasına dar pencerede (yaklaşık 400 px) de bakın.

### 12.4 Ek yollar (ana yol bittikten sonra, kullanıcı isterse)

1. **FAI (G3):** yeni bir parça noyla (`TEST-E2E-FAI`) ilerleyin; onaylı FAI olmadan ürün serbest bırakılamamalı. FAI'yi hazırlayan kalite onayını **veremez** (kural, hata değil). Onay için ikinci bir kullanıcı gerekir; kullanıcıdan isteyin.
2. **Uygunsuzluk:** ayrı bir test iş emrinde sınır dışı ölçüm girin → NCR → MRB kararı → CAPA / SCAR. NCR kapanmadan ürün serbest bırakılamamalı.
3. **Parti:** 2 adetlik, üretimi başlamamış iş emrini 1 + 1 bölün; ürün ID'ler doğru dağılmalı. Bölme geri alınamaz.
4. **Kalıp ve operasyon:** "Ana veri → Kalıplar"da `TEST E2E` adlı kalıp açın, geçmiş bir bakım tarihiyle "Bakımı geçti"yi görün; iş emrinde ürüne kalıp no yazın ve İzlenebilirlik'te kontrol edin. "Operasyonlar"daki mevcut kayıtları değiştirmeyin: bütün iş emirleri kullanır.
5. **Malzeme planı:** stoktan fazla isteyen ikinci bir test siparişiyle eksiği görün ve "Talep aç"ı deneyin.

### 12.5 Rapor

Önce tek cümlelik sonuç yazın: zincir tamamlandı mı, tamamlanmadıysa hangi adımda durdu. Sonra:

1. **Adım tablosu:** `# | Adım | Engel denemesi | Mutlu yol | Geçti / Kaldı / Denenmedi | Not`. Denemediğiniz adımı "Geçti" yazmayın.
2. **Hatalar** (önem sırasıyla): ekran, yapılan, beklenen, görülen, hata metni, kayıt no, ekran görüntüsü.
3. **Görünüm ve kullanım notları.**
4. **Açılan kayıtlar:** bütün numaralar. Temizliği kullanıcı kararlaştırır; kayıtları kendiliğinizden iptal etmeyin.

**Hata saymayın:** aynı kişi hazırlayıp onayladığında geçmişe düşen "UYARI" satırı; §10'daki bilinen kısıtlar; "K3 Teknoloji" / "K3 Kompozit" ad farkı; menüdeki "Sıradaki modüller".
