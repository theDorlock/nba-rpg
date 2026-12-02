# NBA-RPG • FM Edition (MyCoach & GM) — Proje Tasarım Özeti

Bu dosya, projenin oyun tasarımcısı ile alınmış tüm kararlarını ve yol haritasını özetler.

## Kullanıcı Profili & İletişim Kuralları
- Kullanıcı oyunun **Oyun Tasarımcısıdır**, kodlama bilgisi yoktur. Tüm teknik kararlar ve uygulama asistana bırakılmıştır.
- Tüm arayüz ve iletişim dili **Türkçe**dir (yerleşik NBA terimleri korunur: *Pick & Roll, Draft, Play-In, Playoff, Free Agency, ATO, PPP*).
- **Kesin Bütçe Kısıtı:** Aylık **\$0** (sıfır maliyetli PWA + GitHub Pages / ileride Cloudflare Pages + Workers ücretsiz katman).
- **Tasarım Dili:** Koyu NBA yayın teması, sıcak akçaağaç parke 2D saha, saf **Vanilla CSS** (Tailwind yok).

## Onaylanmış Oyun Vizyonu
- **Mod:** Football Manager tarzı derin **NBA MyCoach + MyGM (Tek Koltukta Koç + GM)** sandbox kariyer simülasyonu.
- **Ekran Düzeni (Hibrit Seçenek 2):** Menüler hem dikey hem yatay çalışır; Maç Merkezi yatay FM Split-Screen (%63 sabit 94×50 2D saha + skor/spiker, %37 sağ Koç Masası: `5'Lİ` / `TAKTİK` / `ANALİZ` + sabit `MOLA` / `SET ÇİZ`).
- **Gerçek Veri:** `apps/pwa/src/data/nba-data.json` içinde gerçek 2026–27 NBA kadroları (30 takım, 531 oyuncu, 24 özellik + 8 eğilim + rozetler, 120 gelecek Draft adayı).

## Tamamlanan Faz 1 (Koç Test Sürümü)
- Sabit 1:1 ölçekli 94×50 2D parke saha + canlı kaybolan basketbol diyagram çizgileri (`〰` dripling, `──➤` cut, `- -➤` pas, `┤` çoklu T-perde).
- Gerçek top sürekliliği (kenardan başlatma, ribaund çıkış pası, 14 sn hücum ribaundu reseti — sıfır ışınlanma).
- Canlı 2D serbest atış dizilimi ve atış animasyonu.
- Gerçek NBA mola kuralı (yalnızca top bizdeyken / ölü topta) ve Masa Hakemi oyuncu değişikliği kuyruğu (pozisyon ortasında oyuncu çekilmez).
- **32 gerçek NBA hücum seti** (4 kategori × 8 set: *PnR & Ball-Screen, Şutör & Hareketli, Alan Kırıcı & Sistem, ATO & Son Top*), çoklu eşzamanlı perde (`screenerSlots`) ve canlı rakip savunmasını kıran set bonusu (`⚡ Rakibi Kıran`).
- **4 Koçluk Paketi:** Synergy Set Verimliliği (`PPP`), Ribaund/Geçiş dengesi + Son Dakika Faul kuralları (*Kasıtlı Faul*, *3 Öndeyken Faul*), Maç Önü Yardımcı Koç Scouting Brifingi, Tek Tıkla WhatsApp Koç Raporu kopyalama.

## Tamamlanan Faz 2 — Kilometre Taşı 2 (82 Maçlık Yaşayan NBA GM Sandbox)
- **Kalıcı Franchise Kariyeri (`IndexedDB / Dexie`):** 30 NBA takımından birini seçerek çoklu kariyer kaydı, otomatik kayıt ve `.json` yedekleme/içe aktarma (ek olarak 1 tıkla Hızlı Dostluk Maçı modu korunmuştur).
- **82 Maçlık NBA Takvimi + Postseason:** Her takım için tam 82 maçlık (41 Ev / 41 Deplasman) dengeli fikstür, Doğu/Batı Play-In Turnuvası ve 2-2-1-1-1 formatlı Best-of-7 NBA Playoff Ağacı.
- **Hızlı Simülasyon & Canlı 2D Maç Geçişi:** Kalibre edilmiş lig geneli hızlı simülatör (gerçekçi ~112 sayı, %46 FG, %36.7 3L ortalamaları) + dilediğin herhangi bir maçta tam 2D FM Koç Maç Merkezine geçiş ve maç sonucunun/istatistiklerin anında lige işlenmesi.
- **Puan Durumu, Lig Liderleri & Kalibrasyon Özeti:** Doğu/Batı puan durumu, ilk 20 lig liderleri (Sayı, Ribaund, Asist, TÇ, Blok, MVP Yarışı) ve anlık Lig Simülasyon Kalibrasyon Özeti.
- **Maaş Tavanı, 7 Yıllık Draft Haklı Takas Makinesi & AI GM:** 2026–27 CBA Salary Cap (\$154.6M), Luxury Tax (\$187.9M), 1./2. Apron denetimi, 7 yıllık 1./2. tur draft hakları, AI GM değerlemesi ve Takas Bloğu AI teklif bulucu.
- **Kadro, Antrenman, Sakatlık & Soyunma Odası:** İlk 5 seçimi, 6 haftalık antrenman programı, 4 kademeli gerçekçi sakatlık sistemi (Günübirlik → Sezon Kapatan) ve Soyunma Odası Kimya/Moral takibi.
- **Sezon Arası Merkezi:** Sezon Ödülleri (MVP, Finaller MVP, DPOY, ROY, 6MOY, MIP), Oyuncu Gelişimi/Yaşlanma/Emeklilik raporu, Lotarya + 2 Turlu NBA Draft Odası (120 gerçek aday + sonraki yıllar için jenerasyon) ve Bird Hakları / MLE / Vet Min destekli Free Agency pazarı.

## Gelecek Fazlar
- **Faz 3:** Arkadaş grubuyla \$0 Asenkron Online Lig (Cloudflare Workers + Durable Objects, Hibrit Hazır + Oto-İlerleme Zamanlayıcı).
- **Opsiyonel:** Aynı yaşayan ligin içine entegre `MyPlayer` modu.
