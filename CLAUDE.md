# K3 İzlenebilirlik — devir notu (Claude ve geliştiriciler için)

Bu dosya, projeye yeni katılan bir geliştiricinin ya da onun Claude oturumunun kaldığı yerden devam edebilmesi için yazıldı. Claude Code bu dosyayı proje klasöründe otomatik okur. Durum: **2026-12-21**, yayındaki sürüm **v=30**.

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
| App ID | `900ddc38-8af5-4f1f-80f4-db0290c87143` |
| Yayıncı öneki | `k3_` |
| Uygulama linki | `https://apps.powerapps.com/play/e/24b1797e-445c-e579-9691-d2adba04bffe/app/900ddc38-8af5-4f1f-80f4-db0290c87143?tenantId=4e2527d3-519c-4af4-bb97-408111a2a219&v=30` |

**Yeni geliştiricinin erişimi:** Ortam sahibi sizi ortama **System Customizer** (veya System Administrator) rolüyle eklemeli. Sonra kendi hesabınızla `pac auth create --environment 24b1797e-445c-e579-9691-d2adba04bffe` çalıştırın. Ortam ayarlarında "code apps" açık olmalı (zaten açık).

## 3. Klasör yapısı

```
Power Apps lisans sorunu/
├─ CLAUDE.md            ← bu dosya
├─ docs/                ← geliştirici dokümanı ve ekran görüntüleri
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
| `sevk.ts` | Sevkiyat: uygunluk (`checkItem`), paketleme, CoC üretme/imzalama, FR-LOG-005 kontrol listesi, onay, sevk |
| `ihtiyac.ts` | Malzeme ihtiyacı hesabı (saf fonksiyonlar, Dataverse yok; testleri `test/ihtiyac.test.ts`): BOM patlatma, kullanılabilir/gelecek/eksik, BOM satır kontrolleri, tüketim kontrolü (plan aşımı, FIFO). `saKalan`: SA satırında beklenen miktar (teslim alınan ve kapatılan düşülür); bekleyen miktar gereken her yer bunu kullanır |
| `malzemekural.ts` | Malzeme kartı kuralları, `loadStok` (lot stokları + yoldaki miktar), `listByIds` |
| `planlama.ts` | Parti ve kür çevrimi kuralları (saf fonksiyonlar; testleri `test/planlama.test.ts`): kalan adet, ürün ID aralığı, bölme koşulu, FAI sırası, çevrime girmeyen ürünler. Malzeme dağıtımı da burada (`test/dagitim.test.ts`): `dagitim` (sıra: G2'si verilen, sonra başlangıç, öncelik, termin), `etki`, `tuketimSiniri`, `aktarmaHatasi`. Talep önerisi de burada (`malzemePlani`, `test/oneri.test.ts`): minimum stok, sıranın sonundaki bir iş gibi dağıtılır; ayrı bir minimum hesabı yazmayın |
| `isler.ts` | Açık işleri (iş emri açılmamış sipariş adedi + açık iş emirleri) okur ve dağıtır: `siparisIhtiyaci`, `isemriIhtiyaci`, `g2Malzeme`, `planEtkisi`, `planOku` (malzeme planı: ana sayfa, Malzemeler ve talep formu aynı sonucu kullanır). Malzeme eksiği hesaplayan her yer bunu kullanır; stoğu tek işe göre hesaplamayın |
| `ayirma.ts` | Ayırma kayıtları: `ayir` (G2'de), `birak`, `g2GeriAl`, `aktar`, `ayirmaSiniri`. Kalan ayırma saklanmaz, tüketimden hesaplanır |
| `g1.ts`, `g1kural.ts` | G1 listesi (FR-SAL-001-01, 17 madde), sipariş türüne göre onaylar, şartlı kabul, ret, üretim başlangıcı (`kalemPlani`), `g1Sart`. Saf kurallar `g1.ts` (testleri `test/g1.test.ts`) |
| `partikural.ts` | Parti kayıtları: `kalemPartileri`, `boluIsEmri` (G2 geri alma ve hata olursa geri sarma dahil), `g3Kontrol` |
| `cevrim.ts` | Kür çevrimine giren iş emirleri ve ürünler. Çevrimi okuyan her yer `cevrimlerOf` kullanır; `kurcevrimi`'ni doğrudan `_k3_isemri_value` ile sorgulamayın, ortak çevrimler görünmez |
| `bomkural.ts` | Parça BOM'u: versiyon, ECO, onay; iş emrine BOM kopyası |
| `kpi.ts` | Ana sayfa ve KPI panosu sayıları (`loadSnapshot`, `kpis`), OTD hesabı |
| Ekranlar | `Home`, `Teklif`, `Siparisler`, `MalKabul`, `HmLotlar`, `Malzemeler`, `Bom`, `IhtiyacTablo` (ortak tablo), `MalzemePlani` (menü: Malzeme planı), `SiparisG1` (G1 kartı), `PlanEtki` (etki listesi, plan tarihi, aktarma; adı `Planlama.tsx` olamaz, `planlama.ts` ile çakışır), `IsEmirleri`, `Uretim` (operatör), `Ncr`, `Fqc`, `Fai`, `KaliteIe`, `Capa`, `Scar`, `Sevkiyat`, `Izlenebilirlik`, `Rapor` |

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
| **G1** sözleşme onayı | `SiparisG1.tsx`, `g1kural.ts` | 17 madde cevaplı (Hayır/Şartlı açıklamalı); her satırda terminden sonra olmayan üretim başlangıcı; sipariş türünün onayları (tekrar 1, yeni parça 3, yeni müşteri 4). Şartlı kabul koşul kapanınca tamamlanır; ret siparişi iptal eder. G1'siz sipariş malzeme sırasına girmez, ona bağlı satın alma talebi açılamaz |
| **G2** üretime serbest | `mfg.ts approveG2` | G2 kontrol listesi (FR-MFG-001-01) tam; rota atanmış; `k3_bomkontrol` iş emirlerinde yürürlükteki BOM iş emrine alınmış ve her malzemenin başka partiye ayrılmamış stoğu yeterli (`isler.ts g2Malzeme`; istisna yolu yok); operasyon ve kalite onayı ayrı ayrı (ilk onayla liste kilitlenir); önde olan işi eksiğe düşürüyorsa gerekçe. İkinci onay malzemeyi iş emrine ayırır; planlanan adet = bağlı ürün ID sayısı; FAI gerekiyorsa önceki partide onaylanmış |
| **G3** FAI onayı | `kalite.ts decideFai` | FAI gerekli ise (yeni P/N, revizyon …) AS9102 formu onaylı |
| İş emri kapanışı | `kalite.ts closeChecks` | Serbest ürün için: FAI (gerekiyorsa), tamamlanmış ve onaylı FQC, MRB kararı olmayan red ölçüm yok, açık NCR yok. Rework/hurda için NCR şart |
| **FR-LOG-005** sevkiyat onayı | `sevk.ts decideShipment` | 13 madde cevaplı, "Hayır" yok, elle N/A için not; ürünler `checkItem`'dan geçmiş |

**Sevke uygunluk (`checkItem`):** ürün Serbest; son tamamlanmış FQC "Kabul" + KK onayı + sevk onayı; durumu C4'ten küçük NCR yok; FAI gerekiyorsa onaylı; sipariş kalemi teknik resim revizyonu = iş emri parça revizyonu.

**Durum geçişleri** her kayıtta bir **geçmiş** (memo) satırı yazar. Hazırlayan ve onaylayan aynı kişiyse işlem engellenmez ama geçmişe "UYARI" satırı düşer (rol bazlı yetki henüz yok).

## 5. Veri modeli

Zincirin anahtarı `k3_urun` (ürün ID), hammaddede `k3_hmlot`. Bağlantı `k3_tuketim` üzerinden kurulur.

| Alan | Tablolar | Şema betiği |
|---|---|---|
| Ana veri | `musteri`, `tedarikci`, `malzeme`, `sayac`, `istasyon`, `operasyon`, `rota`, `rotaadimi` | `schema.js`, `schema2.js` |
| Satış | `rfq`, `teklif`, `teklifkalemi`, `siparis`, `sipariskalemi`, `urun` | `schema.js` |
| Tedarik | `satinalma`, `satinalmakalemi`, `malkabul`, `malkabulkalemi`, `hmlot`, `hmhareket` | `schema.js` |
| Üretim | `isemri`, `isemriop`, `kurcevrimi`, `tuketim` | `schema2.js`, `schema3.js` |
| BOM | `bom`, `bomkalemi`, `isemrimalzeme` (iş emri kopyası); `malzeme.k3_minstok/k3_pasif`, `isemri.k3_bom/k3_bomkontrol`, `tuketim.k3_isemrimalzeme/k3_uyari` | `schema12.js`, `12_options.js` |
| Parti | `isemri.k3_partino` (boşsa parti 1), `cevrimurun` (çevrime giren ürün; satırı yoksa çevrim ana iş emrinin bütün ürünlerini kapsar) | `schema13.js` |
| Planlama | `ayirma` (iş emrine ayrılan miktar; `k3_hmlot` bilerek boş, lot kilitleme vizyonu için); `siparis.k3_g1kontrol/k3_g1onaylayan/k3_g1zaman`; `sipariskalemi.k3_planbas/k3_ilkplanbas/k3_oncelik`; `isemri.k3_g2kaliteonaylayan/k3_g2kalitezaman` | `schema14.js` |
| Kalanı kapat | `satinalmakalemi.k3_kapananmiktar/k3_kapamanedeni`; `sat.k3_kaynak` seçeneği "Malzeme planı" | `schema15.js`, `15_options.js` |
| Kalite | `ncr`, `muayene` (FQC), `fai`, `olcum` | `schema3.js`, `schema4.js` |
| İyileştirme | `capa`, `scar` | `schema5.js` |
| Lojistik | `sevkiyat`, `coc`, `sevkkalemi` (+ `musteri.k3_adres`) | `schema6.js` |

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

- **İki uygulama, tek veritabanı:** asıl uygulama `900ddc38…`, geliştirme uygulaması `e9df6a06-9d51-46da-b569-7f46a60d9f2f` (K3 Izlenebilirlik (Gelistirme)). `power.config.json` asıl uygulamayı gösterir; push'tan önce `appId`'yi kontrol edin. Şema değişikliği ikisini de etkiler. Geliştirme uygulamasında bir Outlook bağlantısı vardır; `connectionReferences` boşken yapılan push onu silebilir.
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
- **Dokunulmayacak gerçek kayıtlar:** TEST ile başlamayan teklif, sipariş, PO ve parça kayıtları gerçektir; değiştirmeyin. Teste yazdığınız her bilgiyi geri alın.
- **Public depo:** Bu depo herkese açık. Log dosyalarını, token veya şifre içeren hiçbir dosyayı commit etmeyin.
- **Tarayıcı otomasyonu:** uygulama çapraz kökenli bir iframe içindedir, yalnız koordinatla tıklama çalışır. Önce ekran görüntüsü alıp sonra tıklayın. Geliştirici uyarı şeridi menü tıklamasını engeller, önce kapatın. Tarih alanlarına tuş tuş yazın. Yazdırma düğmeleri tarayıcının yazdırma penceresini açar (önizlenemez, Escape). **"Oturumu kapat"a tıklamayın.**

## 8. QMS belgeleri

Alan adları, form numaraları ve kapılar şirketin QMS belgelerinden gelir; yeni modül tasarlamadan önce ilgili prosedür ve formlar okunmalı (proje sahibi bunu bekliyor). Belgeler proje sahibinin makinesinde yerel bir klasörde (`K3_QMS_Guncel`); başka bir geliştirici kendi kopyasını almalı.

| Modül | Belgeler |
|---|---|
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
| Kabuk, ana sayfa, KPI panosu, izlenebilirlik (11 adım, CSV) | Tamam |
| İş emri (G2, rota, HOLD) + operatör ekranı (lot okutma, SKT/stok/out-time, kür, KK noktaları) | Tamam |
| Kalite: NCR/MRB, FQC, FAI (G3) | Tamam |
| CAPA / 8D, SCAR (NCR MRB kararı CAPA açar; SCAR kapanışı tedarikçi ASL'ini günceller) | Tamam (v=23) |
| Sevkiyat ve CoC (FR-LOG-006, CoC, FR-LOG-005, koli etiketi, OTD) | Tamam (v=25) |
| RFQ ekranı | Tablo var, ekran yok |
| **Makineler ve kalibrasyon** | Yapılmadı (menüde "Sıradaki modüller") |

## 10. Açık işler ve bilinen kısıtlar

1. **Rol bazlı onay yok.** Kendi kendini onaylama yalnız geçmişe UYARI olarak yazılır. Dataverse güvenlik rolleri veya uygulama içi yetki tablosu gerekli.
2. **E-posta yok.** Müşteri bildirimi, SCAR talebi, onay istekleri yalnız kayıt olarak tutulur.
3. **Yazdırma çıktıları** (FR-LOG-005/006, CoC, koli etiketi, 8D formları) görsel olarak doğrulanmadı; PDF arşivleme yok.
4. **CoC çok satırlı alanları** v=25'te düzeltildi (`white-space: pre-wrap`), ekranda tekrar kontrol edilmedi.
5. **Yanlış açılan parti geri birleştirilemez** ve iş emri ekranında iptal düğmesi yok. Asıl uygulama ortak çevrimi yalnız ana iş emrinde gösterir ve parti açamaz.
   **Asıl uygulama ayırmayı bilmez:** orada G2 tek onayla verilir, malzeme ayrılmaz ve başka partiye ayrılmış stok tüketilebilir. G2'si ayırmadan önce verilmiş iş emirlerinin de ayırması yoktur. SA'da kapatılan kalan miktarı da bilmez, o malı beklemeye devam eder.
6. **TEST kayıtları** ortamda duruyor (TEST siparişi ve bağlı kayıtlar, SEV-2026-1000, COC-2026-1000, FQC-2026-1001 / FAI-2026-1000 üzerindeki test değişiklikleri). Canlıya geçmeden temizlenmeli.
7. **Canlıya geçiş** için ayrı bir üretim ortamı, çözüm (solution) taşıma ve lisans planı henüz yapılmadı.
8. Sıradaki aday modüller: Makineler/kalibrasyon (OEE göstergesi bunu bekliyor), rol bazlı yetki, RFQ ekranı.

## 11. Claude oturumları için çalışma kuralları

- Kullanıcıyla **Türkçe** yazışın; kısa ve net olun.
- Bir modüle başlamadan önce ilgili QMS belgelerini okuyun ve form numaralarına göre alan tasarlayın.
- Liste sayfaları yoğun, gösterge paneli tarzında olmalı (`grid.tsx`); **yatay kaydırma gerektiren tablolardan kaçının**, ~7 sütunda kalın, ikincil değerleri ana değerin altına koyun. Masaüstünde ve dar ekranda iyi görünmeli.
- Şifre, kimlik bilgisi veya token **hiçbir zaman** sohbete, koda ya da dosyaya yazılmaz; oturumları kullanıcı kendisi açar.
- Kişisel bilgileri (e-posta, gerçek personel adları) paylaşılan dokümanlara ve test verisine koymayın. Uygulama ekran görüntülerinde giriş yapan kullanıcının adı görünebilir; paylaşmadan önce kontrol edin.
- Gerçek kayıtları değiştirmeyin; yalnız TEST kayıtlarıyla çalışın ve testten sonra yan etkileri geri alın.
- Her değişiklikten sonra `tsc -b` + build + push yapın ve tarayıcıda doğrulayın; doğrulanamayan şeyi (ör. yazdırma) açıkça söyleyin.
