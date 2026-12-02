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

## Sıradaki Onay Bekleyen Aşama — Kilometre Taşı 2 (82 Maçlık Yaşayan NBA GM Sandbox)
- 30 takımdan birini seçerek kalıcı Franchise Kariyer kaydı (`IndexedDB / Dexie`).
- 82 maçlık gerçekçi NBA fikstürü + Play-In + Best-of-7 Playoff + Hızlı Simüle / Canlı 2D Maç geçişi.
- Maaş Tavanı (Salary Cap / Luxury Tax), 7 yıllık draft haklı Takas Makinesi ve AI GM değerlemesi.
- Sezon arası: NBA Draft (120 gerçek aday), Free Agency, Oyuncu Gelişimi/Yaşlanma, Antrenman, 4 kademeli gerçekçi Sakatlık sistemi ve Soyunma Odası Morali.

## Gelecek Fazlar
- **Faz 3:** Arkadaş grubuyla \$0 Asenkron Online Lig (Cloudflare Workers + Durable Objects, Hibrit Hazır + Oto-İlerleme Zamanlayıcı).
- **Opsiyonel:** Aynı yaşayan ligin içine entegre `MyPlayer` modu.
