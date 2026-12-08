# 🎁 Yılbaşı Çekilişi

Arkadaş grupları, aileler ve ofisler için yılbaşı hediye çekilişi (Secret Santa) uygulaması.
Saf HTML + CSS + vanilla JavaScript ile yazıldı: build adımı, backend sunucusu ve harici bağımlılığı yok.
Tüm veriler tarayıcıda (`localStorage`) kalır.

## Özellikler

- **Etkinlik bilgileri:** başlık, bütçe, tarih ve not.
- **Katılımcılar:** sınırsız ekleme, düzenleme ve silme; satır satır isim yapıştırarak toplu ekleme; isteğe bağlı dilek listesi.
- **Kurallar:**
  - "X'e Y çıkmasın" (tek yönlü veya karşılıklı)
  - Gruplar: aynı gruptakiler (çiftler, aileler) birbirine çıkmaz
  - Karşılıklı çıkmasın: A→B ise B→A olmaz
  - Tek zincir: herkes tek bir büyük döngü oluşturur (A→B→C→…→A)
  - Kural eklerken anında uygunluk kontrolü ve uyarılar
- **Adil ve kurallara uyan çekiliş:** `crypto.getRandomValues` ile rastgelelik. Çözüm yoksa bunu kesin olarak tespit eder ve nedenini Türkçe açıklar.
- **Sürpriz korunur:** sonuçlar organizatöre gösterilmez. Dağıtmanın iki yolu var:
  - **Kişiye özel linkler:** her kişi için kopyalanabilir gizli link ve "WhatsApp'ta paylaş" seçeneği
  - **Tek cihaz modu:** telefon elden ele dolaşır; herkes kendi kartını bir kez açar
- **Sonuç ekranı:** hediye kutusu animasyonu, konfeti, hediye alınacak kişinin dilek listesi, bütçe ve tarih.
- JSON olarak dışa ve içe aktarma, sıfırlama, kapatılabilir kar efekti, mobil uyumlu koyu kış teması, tamamen Türkçe arayüz.

## Çalıştırma

Uygulama ES modülleri kullandığı için `index.html` dosyası doğrudan açılmaz; bir HTTP sunucusu üzerinden servis edilmelidir:

```bash
python -m http.server 5500
```

Ardından tarayıcıda <http://localhost:5500> adresini açın.

Statik dosyalardan oluştuğu için GitHub Pages, Netlify gibi herhangi bir statik barındırma servisinde de olduğu gibi yayınlanabilir.

## Testler

Node.js 24 ve yerleşik `node:test` kullanılır:

```bash
node --test "tests/*.test.js"
```

## Proje yapısı

```
index.html          Tek sayfa: organizatör ekranı ve sonuç ekranı (#r=<token>)
css/style.css       Tema ve stiller
js/app.js           Arayüz mantığı
js/core/draw.js     Çekiliş algoritması, kural doğrulama (DOM'dan bağımsız)
js/core/codec.js    Kişiye özel link token'ı (encode/decode)
js/core/storage.js  localStorage kaydı, JSON dışa/içe aktarma
js/ui/              Konfeti, kar efekti, modal, bildirim ve DOM yardımcıları
tests/              Node testleri
```

Veri modeli ve modül API'lerinin ayrıntıları [CONTRACT.md](CONTRACT.md) dosyasında.

## Gizlilik notu

Kişiye özel linklerdeki token, organizatörün sonucu yanlışlıkla görmesini engellemek için karartılmıştır. Bu bir şifreleme değildir: linke sahip olan biri, istese token'ı çözebilir.
