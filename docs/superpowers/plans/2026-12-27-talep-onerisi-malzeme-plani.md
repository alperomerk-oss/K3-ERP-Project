# Talep önerisi, malzeme planı ve "Kalanı kapat" (planlama aşama 3): uygulama planı

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Bütün açık işlerin eksiği ve minimum stok tek ekranda toplansın; uygulama alınacak miktarı önersin; gelmeyecek teslimat eksiği gizlemesin.

**Architecture:** Öneri ayrı bir hesap değildir. Minimum stok, dağıtımda sıranın en sonuna eklenen bir iş gibi sayılır; öneri, işlerin `alinacak` toplamıdır. Böylece sipariş, iş emri ve plan ekranları aynı sayıyı gösterir. Saf hesap `planlama.ts malzemePlani`, okuma `isler.ts planOku`.

**Tech Stack:** React 19, TypeScript, Power Apps code app, Dataverse, Node test koşucusu (yeni paket yok).

**Spec:** [2026-12-27-planlama-ayirma-parti-design.md](../specs/2026-12-27-planlama-ayirma-parti-design.md) §5.7, §5.8, §6, §7, §9 (aşama 3)

## Global Constraints

- Yayın yalnız geliştirme uygulamasına (`e9df6a06…`). `power.config.json` `appId` = `900ddc38…` kalır. Şemaya yalnız ekleme (`tools/schema15.js`).
- Choice = `313000000 + i`; tablo en çok 7 sütun; arayüz Türkçe. Yalnız TEST kayıtlarıyla denenir ve sonunda silinir. Hiçbir SAT veya SA onaya gönderilmez (gerçek e-posta gider).

## Kararlar (tasarımda açık bırakılanlar)

| Konu | Karar | Neden |
|---|---|---|
| Birden çok siparişin ihtiyacı | Tek talep satırı; sipariş ve miktar dökümü gerekçeye yazılır | Tedarikçiye tek satır gider. QP-PUR-002 bağın yazılmasını ister |
| Tek siparişin ihtiyacı | Kaynak "Müşteri siparişi", sipariş ve kalem bağlanır | Mevcut iz zinciri korunur |
| Karışık talebin kaynağı | Listeye "Malzeme planı" eklenir (sona) | "Stok seviyesi" yanlış bilgi olur |
| Minimum stok uyarısı | Sıradaki işlerin ihtiyacı düşüldükten sonra kalan stoğa bakar | Tasarım §5.7 |
| Form açıkken başkası talep açarsa | Kaydederken öneri yeniden hesaplanır; düştüyse kayıt durur | Aynı malzeme iki kez alınmasın |
| Kapatılan satır | Teslim alınan varsa SA tamamlanır; hiç teslim yoksa SA iptal olur | SA açık kalırsa mal kabulde görünür |
| Kapatma geri alınabilir | Evet, gerekçeyle | Tedarikçi malı sonradan gönderebilir |

## Review Focus

1. Geç gelen SA hem eksik görünür hem yeniden önerilir → öneri testi (miktardan düşülür).
2. SKT'li lot minimum stok işinde hiç sayılmaz (çok uzak tarih yüzünden) → minimum testi.
3. Taslak talep varken öneri tekrar çıkar → tasarım §9 testi.
4. Kapatılan miktar mal kabulde veya yolda görünmeye devam eder → `saKalan` tek yerden kullanılır.
5. Pasif malzeme önerilir ama talep kaydedilemez → satır seçilemez, nedeni yazar.

## Görevler

- [ ] **1. Kurallar ve testler.** `planlama.ts`: `Is.min`, `malzemePlani({isler, lotlar, yol, kartlar, bugun})`; `ihtiyac.ts`: `saKalan`, `saDurumu`. Test: `test/oneri.test.ts` (39,5; taslak talepte 0; 166; geç SA; SKT'li lot; muadil; ayrılmış stok). `npm test` geçer.
- [ ] **2. Şema.** `tools/schema15.js`: `satinalmakalemi.kapananmiktar`, `kapamanedeni`; `sat.kaynak` seçeneği "Malzeme planı". `.power` şemaları yenilenir.
- [ ] **3. Okuma ve satın alma kuralları.** `isler.ts planOku`; `satinalmakural.ts`: `oneriTalebi`, `kalaniKapat`, `kapatmayiGeriAl`; `saKalan` kullanan yerler: `malzemekural.ts`, `iqc.ts`, `kpi.ts`, `MalKabul.tsx`.
- [ ] **4. Ekranlar.** `MalzemePlani.tsx` (liste, malzeme ayrıntısı, seçilenlerle talep), `SatinAlma.tsx` (öneriden talep, kalanı kapat), `Home.tsx` ve `Malzemeler.tsx` aynı hesabı kullanır.
- [ ] **5. Geliştirme uygulamasında deneme.** Önce engeller, sonra mutlu yol, sonra veritabanı. TEST kayıtları silinir. Belgeler güncellenir.

## Durum (2026-12-27)

Görev 1–4 yazıldı ve geliştirme uygulamasına yayınlandı. Denendi: malzeme planı listesi ve ayrıntısı, geç gelen SA, "Kalanı kapat" ve geri alma.
Kalan: öneriden talep açma ve kaydetme, form açıkken değişen öneri uyarısı, ana sayfa ve Malzemeler ekranı, dar ekran, mal kabulde kapatılmış satır; sonra CLAUDE.md, tasarım durumu, test yönergesi ve yapılacaklar listesi.
