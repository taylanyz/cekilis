# Yılbaşı Çekilişi — Teknik Sözleşme (Tech Lead)

Saf statik web uygulaması: HTML + CSS + vanilla JS (ES modules). Build yok, backend sunucu yok, harici bağımlılık yok.
Veri tarayıcıda `localStorage`'da tutulur. Yerelde `python -m http.server 5500` ile servis edilir.
Testler: `node --test "tests/*.test.js"` (Node 24, `node:test` + `node:assert/strict`).

## Klasör yapısı
```
index.html            tek sayfa (organizatör ekranı + reveal ekranı aynı sayfada, hash'e göre)
css/style.css
js/core/draw.js       (BACKEND) saf çekiliş algoritması, DOM'a dokunmaz
js/core/codec.js      (BACKEND) reveal-link token encode/decode
js/core/storage.js    (BACKEND) localStorage state load/save (+ JSON export/import)
js/app.js             (FRONTEND) UI mantığı, sadece aşağıdaki API'yi kullanır
tests/*.test.js       (BACKEND) node testleri
```

## Veri modeli
```js
Participant = { id: string, name: string, email?: string, wishlist?: string }
Rules = {
  exclusions: Array<{ from: string, to: string, mutual: boolean }>, // from kişisine to çıkmasın (mutual ise tersi de)
  groups: Array<{ id: string, name: string, memberIds: string[] }>,  // aynı gruptakiler birbirine çıkmaz (çift, aile vb.)
  noReciprocal: boolean,   // A→B ise B→A olmasın (2'li döngü yok)
  singleCycle: boolean,    // herkes tek bir büyük zincir oluştursun (A→B→C→…→A)
}
Event = { title: string, budget?: string, date?: string, note?: string }
State = { version: 1, event: Event, participants: Participant[], rules: Rules,
          result: null | { createdAt: string, assignments: Record<giverId, receiverId> } }
```

## API (js/core/draw.js)
```js
export function validate(participants, rules)
  // -> { ok: true } | { ok: false, errors: string[] }  (Türkçe, kullanıcıya gösterilebilir mesajlar)
  // < 3 katılımcı, boş/tekrarlı isim, bilinmeyen id'li kural, kendine-kural, kimseye çıkamayacak kişi,
  // kimsenin çekemeyeceği kişi gibi önceden tespit edilebilen durumlar.
export function allowedMatrix(participants, rules)
  // -> Record<giverId, receiverId[]>  (kendisi hariç, kurallar uygulanmış aday listesi)
export function draw(participants, rules, { rng = cryptoRandom, maxAttempts } = {})
  // -> { ok: true, assignments: Record<giverId, receiverId> } | { ok: false, errors: string[] }
  // Rastgele (eşit dağılıma yakın) ve kurallara %100 uyan sonuç. Çözüm yoksa bunu kesin tespit edip
  // açıklayıcı Türkçe hata döner (backtracking / tam arama; 30 kişiye kadar hızlı olmalı).
export function verify(participants, rules, assignments) // -> { ok, errors } (bağımsız doğrulayıcı)
export function cryptoRandom() // -> [0,1) crypto.getRandomValues tabanlı
```

## API (js/core/codec.js)
Kişiye özel gizli link: `index.html#r=<token>`. Token, organizatörün "yanlışlıkla görmemesi" için okunamaz olmalı
(gerçek kripto şart değil ama düz base64 JSON da olmasın: basit XOR+base64url yeterli). UTF-8 Türkçe karakterleri desteklemeli.
```js
export function encodeReveal({ giver, receiver, wishlist, event }) // -> string token (giver/receiver isim string)
export function decodeReveal(token) // -> obje | null (bozuk token'da null, exception yok)
```

## API (js/core/storage.js)
```js
export function defaultState()            // boş State
export function loadState()               // localStorage'dan, yoksa/bozuksa defaultState()
export function saveState(state)
export function exportJSON(state)         // string
export function importJSON(text)          // -> State | throws Error(Türkçe mesaj)
export function uid()                     // kısa benzersiz id
```
storage.js `localStorage` yoksa (node testi) sessizce no-op olmalı.

## Frontend ekranları
1. **Etkinlik**: başlık, bütçe, tarih, not.
2. **Katılımcılar**: sınırsız ekle/sil/düzenle, toplu ekleme (satır satır isim yapıştır), opsiyonel dilek listesi.
3. **Kurallar**: "X'e Y çıkmasın" (tek yön / karşılıklı), gruplar (çift/aile), "karşılıklı çıkmasın", "tek zincir" anahtarları.
   Kural eklenirken anlık uygunluk kontrolü (validate) ve uyarılar.
4. **Çekiliş**: animasyonlu "Çek!" butonu. Sonuç organizatöre GÖSTERİLMEZ (sürpriz bozulmasın). Sonra iki dağıtım modu:
   - **Linkler**: her kişi için kopyalanabilir gizli link (+ "WhatsApp'ta paylaş" linki `https://wa.me/?text=`).
   - **Tek cihaz**: telefon elden ele; kişi adına basar, onay ister ("Sen X misin?"), kartı açar, kapatınca bir daha göstermez (sadece "gördü" işaretlenir).
   - "Sonuçları yine de göster" (onay diyaloğu ile, organizatör de katılmıyorsa).
5. **Reveal ekranı** (`#r=` varsa): hediye kutusu açılma animasyonu + konfeti, kime hediye alacağı, onun dilek listesi, bütçe/tarih.
Ek: JSON dışa/içe aktar, sıfırla, kar yağışı efekti (kapatılabilir), mobil uyumlu, koyu kış/yılbaşı teması, tamamen Türkçe arayüz.
