# Uygulama Merkezi'ne uygulama yapma kuralları

Bu dosya, Uygulama Merkezi'nde yayınlanacak bir uygulamayı geliştiren herkes için, insan ya da yapay zekâ fark etmez. Yeni bir
uygulamaya başlarken bu dosyayı oku ve kurallara uy. Uymayan APK'yı mağaza sunucusu **yayınlamaz**.

## 1. Güncelleme yalnızca mağazada onaylanınca istenir (zorunlu, sunucu denetler)

- Yeni sürüm GitHub'a (ya da başka bir sunucuya) yüklendiğinde uygulama **güncelleme istemez**.
- Yönetici ya da geliştirici Uygulama Merkezi'nde **Güncelle**'ye basıp o sürümü yayınlayınca uygulama güncelleme ister.
- Güncelleme yalnızca Uygulama Merkezi'nden yapılır. Uygulama içinden APK indirip kurmak yoktur. Uygulama Merkezi cihazda kurulu
  değilse uygulama bunu söyler ve Uygulama Merkezi'ni indirme bağlantısını gösterir.
- Uygulama onaylı sürümü şuradan okur: `https://azataslan065-png.github.io/uygulama-merkezi/guncelleme/surumler.json`
  (`apps.<kimlik>.paket` = paket adı, `apkMs` = onaylanan sürümün zamanı). Kurulum zamanı (`lastUpdateTime`) `apkMs`'den eskiyse
  güncelleme istenir. GitHub'daki APK'ya, sürüm dosyasına ya da derleme numarasına **bakılmaz**. Uygulama listede yoksa ya da
  dosya okunamıyorsa güncelleme istenmez.
- Hazır kod: [`sablon/android/Magaza.java`](sablon/android/Magaza.java). Paket adını değiştirip ekle; ana etkinliğin `onCreate`
  ve `onResume` metodlarında `Magaza.denetle(this)` çağır. AndroidManifest'e `<queries>` içinde `com.azat.uygulamamerkezi`
  paketini ekle. Ayrıntı: [`sablon/README.md`](sablon/README.md).
- Yalnızca web uygulamaları için tek satır yeterli:
  `<script src="https://azataslan065-png.github.io/uygulama-merkezi/guncelle.js" data-uygulama="KIMLIK" data-surum="1.0.0"></script>`
- **Sunucu denetimi:** Sürüm yayınlanırken sunucu APK'nın içine bakar (`classes*.dex` ve `assets/`). Onaylı sürüm bağlantısı
  (`guncelleme/surumler.json` ya da `guncelle.js`) yoksa sürüm reddedilir ve sebebi yönetim paneline düşer.

## 2. APK kaynağı

- Tercih edilen kaynak GitHub'dır: deponun **Releases** bölümüne APK eklenir, mağazada depo adı (`kullanici/depo`) yazılır.
- Başka bir sunucu da olur. APK'nın **https** ile başlayan doğrudan indirme bağlantısı yazılır. Yeni sürümde aynı bağlantıdaki dosya
  yenilenir ve mağazada **Güncelle**'ye basılır.
- Mağaza kullanıcılara kaynaktaki dosyayı değil, Güncelle'ye basıldığı anda alınmış **kopyasını** verir. Kaynağa yeni dosya
  koymak kimseyi etkilemez.

## 3. İmza anahtarı asla depoda açık durmaz

- `.jks` / `.keystore` dosyası ve parolası depoya, koda ya da derleme dosyasına **yazılmaz**. Depo herkese açıksa bunu ele
  geçiren biri uygulamanın sahte bir güncellemesini imzalayabilir.
- Anahtar depoda yalnızca **şifreli** durur (ör. `android/imza.jks.enc`, AES-256). Parola GitHub'daki gizli değerde
  (`Settings > Secrets and variables > Actions`, ör. `IMZA_PAROLASI`) tutulur. Derleme sırasında çözülür ve iş bitince silinir.
- Şifreli anahtar kaybolursa derleme durur. Sessizce yeni anahtar üretilmez, çünkü yeni anahtar telefonlarda yeniden kurulum gerektirir.
- Örnek iş akışı: bu depodaki `.github/workflows/apk.yml`.

## 4. Test önce, kök sonra

- Her yenilik önce **test** sürümüne gider (ör. `test/` klasörü, ayrı paket adı `….test`, üstte TEST bandı).
- Kök (asıl) sürüme yalnızca yönetici onaylayınca geçilir.
- Test klasörü olan her uygulama **ayrı veritabanı** kullanır (ör. `test/` öneki ya da ayrı kök). Test asla gerçek veriye yazmaz.
- Test sürümleri mağazada uygulama olarak kurulmaz; yalnızca web sitesi üzerinden açılır.

## 5. Uygulama kabuğu (WebView APK)

- İki parmakla yakınlaştırma kapalı: `setSupportZoom(false)`, `setBuiltInZoomControls(false)`, `setDisplayZoomControls(false)`.
  Sayfada `maximum-scale=1, user-scalable=no` kullanılır. Hazır kod: herhangi bir uygulamanın `Yakinlastirma.java` dosyası.
- Uygulamanın kendi güncelleme ekranı varsa, göstermeden önce mutlaka `Magaza.onayliSurum(context)` ile onay kontrol edilir.

## 6. Yönetim paneli ayarları

SAHA Admin Paneli'nde uygulama seçiciden uygulama seçilince **bakım modu**, **kullanıma kapalı** ve **duyuru bandı**
ayarlanabilir. Uygulamaya tek satır eklenir (`KIMLIK` = panelde tanımlı kimlik):

```html
<script src="https://azataslan065-png.github.io/futbol-ligi/ortak/uygulama-ayar.js" data-uygulama="KIMLIK" defer></script>
```

Yeni uygulamanın panelde görünmesi için yöneticiye bildirilir. Panelde `UYG_SECENEK` listesine bir satır eklenir.

## 7. Arayüz

- Arayüz dili Türkçedir. Kullanıcıya kibar hitap edilir (ör. "İndiriliyor, lütfen biraz bekleyin").
- Mağaza arayüzüne açıklayıcı ipucu notları eklenmez.
- Mağaza düğmeleri: kurulu değilse **Yükle**, kuruluysa **Aç** + **Kaldır**, güncelleme varsa **Güncelle**.
