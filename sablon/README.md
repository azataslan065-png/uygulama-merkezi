# Yeni uygulama şablonu: güncelleme kuralı

**Kural (2026-11-29, tüm mevcut ve gelecekteki uygulamalar):** Bir uygulamanın yeni sürümü GitHub'a yüklendiğinde uygulama
**güncelleme istemez**. Sürüm Uygulama Merkezi'nde yönetici ya da geliştirici tarafından **Güncelle** ile yayınlandıktan
sonra ister. Güncelleme yalnızca Uygulama Merkezi'nden yapılır; uygulama içinden indirme/kurma yoktur.

Uygulamaya eklenecek tek dosya: `android/Magaza.java` (paket adını değiştir). Ana etkinlikte:

```java
@Override protected void onCreate(Bundle b) { ...; Magaza.denetle(this); }
@Override protected void onResume() { super.onResume(); Magaza.denetle(this); }
```

Nasıl çalışır: Magaza yalnızca mağazanın sürüm dosyasını (`guncelleme/surumler.json` → `apkMs`, onaylanan sürümün zamanı)
okur. GitHub'daki APK'ya, sürüm dosyasına ya da derleme numarasına **bakmaz**. Uygulama mağazada yoksa ya da dosya
okunamıyorsa güncelleme istenmez. AndroidManifest'e `<queries>` içinde `com.azat.uygulamamerkezi` paketi eklenmelidir
(Uygulama Merkezi kurulu mu diye bakmak için).

Uygulamanın kendi güncelleme kartı varsa (ör. eski `Guncelle.java`), gösterilmeden önce mutlaka
`Magaza.onayliSurum(context)` ile onaylı sürüm kontrol edilmeli; onay yoksa ya da kurulu sürüm onaylı sürümden yeni/eşitse kart çıkmaz.
