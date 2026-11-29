package com.azat.uygulamamerkezi;

import android.Manifest;
import android.app.Activity;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.Settings;
import android.view.View;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import org.json.JSONObject;

/*
 * Uygulama Merkezi kabuğu: mağaza sitesini açar ve sayfaya "UMYerel" köprüsünü verir.
 * Köprüyle sayfa, uygulamaları TARAYICIYA UĞRAMADAN indirir ve Android'in kendi kurucusuyla (PackageInstaller) kurar;
 * böylece Chrome'un "Dosya zararlı olabilir" uyarısı hiç çıkmaz. Hangi uygulamanın kurulu ve güncel olduğunu da köprü söyler.
 * Diğer uygulamaların güncelleme ekranı "uygulamamerkezi://paket/<paket adı>" ile buraya, o uygulamanın sayfasına gönderir.
 */
public class Ana extends Activity {
    static final String EV = "azataslan065-png.github.io", YOL = "/uygulama-merkezi/";
    static final String SITE = "https://" + EV + YOL;
    private static final int DOSYA = 21, BILDIRIM = 22;
    static Ana etkin;
    WebView w;
    private ValueCallback<Uri[]> dosyaGeri;
    private String[] bekleyenKurulum;   // kurulum izni verilince devam edilecek: {id, url}
    private boolean yuklendi;

    @Override protected void onCreate(Bundle b) {
        super.onCreate(b);
        etkin = this;
        w = new WebView(this);
        w.setBackgroundColor(Color.parseColor("#07070c"));
        setContentView(w);
        WebSettings s = w.getSettings();
        Yakinlastirma.kur(w);   // iki parmakla yakınlaştırma kapalı (bkz. Yakinlastirma)
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setAllowFileAccess(false);
        s.setTextZoom(100);
        s.setSupportZoom(false);
        s.setUserAgentString(s.getUserAgentString() + " UygulamaMerkeziApp/" + BuildConfig.VERSION_CODE);
        w.setOverScrollMode(View.OVER_SCROLL_NEVER);
        w.addJavascriptInterface(new Kopru(), "UMYerel");
        w.setWebViewClient(new WebViewClient() {
            @Override public void onPageCommitVisible(WebView v, String u) { super.onPageCommitVisible(v, u); Yakinlastirma.engelle(v); }
            @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
                Uri u = r.getUrl(); String p = u.getPath();
                if ("https".equals(u.getScheme()) && EV.equals(u.getHost()) && p != null && p.startsWith(YOL)) return false;
                if ("uygulamamerkezi".equals(u.getScheme())) { ac(u); return true; }
                try { startActivity(new Intent(Intent.ACTION_VIEW, u).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)); } catch (Exception ignored) { }
                return true;
            }
            @Override public void onPageFinished(WebView v, String url) { Yakinlastirma.engelle(v); yuklendi = true; }
        });
        w.setWebChromeClient(new WebChromeClient() {
            // Video tam ekran (tanıtım videoları)
            private View tam; private CustomViewCallback tamGeri;
            @Override public void onShowCustomView(View v, CustomViewCallback g) {
                if (tam != null) { g.onCustomViewHidden(); return; }
                tam = v; tamGeri = g;
                ((android.widget.FrameLayout) getWindow().getDecorView()).addView(v, new android.widget.FrameLayout.LayoutParams(-1, -1));
            }
            @Override public void onHideCustomView() {
                if (tam == null) return;
                ((android.widget.FrameLayout) getWindow().getDecorView()).removeView(tam); tam = null;
                if (tamGeri != null) tamGeri.onCustomViewHidden(); tamGeri = null;
            }
            @Override public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> geri, FileChooserParams p) {
                if (dosyaGeri != null) dosyaGeri.onReceiveValue(null);
                dosyaGeri = geri;
                /* (2026-11-21) KÖK SEBEP ("fotoğraf seçince hiçbir şey olmuyor"): hazır p.createIntent() + parseResult() yalnızca tek dosyalık
                   cevabı (getData) okuyor; galeri seçimi liste (ClipData) olarak döndürünce sonuç boş kalıyor, sayfa dosya almıyordu.
                   Seçici burada kurulur, cevaptaki tüm dosyalar (getData + ClipData) sayfaya verilir. */
                String[] tur = p.getAcceptTypes(); String t0 = (tur != null && tur.length > 0 && tur[0] != null && !tur[0].isEmpty()) ? tur[0] : "*/*";
                Intent sec = new Intent(Intent.ACTION_GET_CONTENT).addCategory(Intent.CATEGORY_OPENABLE).setType(t0);
                if (tur != null && tur.length > 1) sec.putExtra(Intent.EXTRA_MIME_TYPES, tur);
                if (p.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE) sec.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
                try { startActivityForResult(Intent.createChooser(sec, null), DOSYA); } catch (Exception e) { dosyaGeri = null; return false; }
                return true;
            }
        });
        String dis = disAdres(getIntent());
        w.loadUrl(dis != null ? dis : SITE + BuildConfig.SAYFA + hedef(getIntent()));
        if (BuildConfig.MAGAZA && Build.VERSION.SDK_INT >= 33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED)
            requestPermissions(new String[]{ Manifest.permission.POST_NOTIFICATIONS }, BILDIRIM);
        if (BuildConfig.MAGAZA) Denetci.planla(this);   // güncelleme bildirimleri yalnızca mağazada
    }

    /** https://azataslan065-png.github.io/uygulama-merkezi/?d=KOD (davet bağlantısı) ya da uygulamamerkezi://davet/KOD → yüklenecek tam adres */
    private static String disAdres(Intent i) {
        Uri u = i == null ? null : i.getData();
        if (u == null || !BuildConfig.MAGAZA) return null;
        if ("https".equals(u.getScheme()) && EV.equals(u.getHost()) && u.getPath() != null && u.getPath().startsWith(YOL.substring(0, YOL.length() - 1))) {
            String s = u.toString(); return s.contains("/admin.html") ? null : s;
        }
        if ("uygulamamerkezi".equals(u.getScheme()) && "davet".equals(u.getHost())) {
            String kod = u.getLastPathSegment();
            if (kod != null && kod.matches("[a-z0-9-]{4,40}")) return SITE + "?d=" + kod;
        }
        return null;
    }
    /** uygulamamerkezi://paket/com.azat.haykir → "#/paket/com.azat.haykir"; uygulamamerkezi://app/haykir → "#/app/haykir" */
    private static String hedef(Intent i) {
        Uri u = i == null ? null : i.getData();
        if (u == null || !"uygulamamerkezi".equals(u.getScheme())) return "";
        String tur = u.getHost(), deger = u.getLastPathSegment();
        if (deger == null || !deger.matches("[A-Za-z0-9._-]{1,120}")) return "";
        return "paket".equals(tur) ? "#/paket/" + deger : "app".equals(tur) ? "#/app/" + deger : "";
    }
    private void ac(Uri u) { String h = hedef(new Intent().setData(u)); if (!h.isEmpty()) w.evaluateJavascript("location.hash=" + JSONObject.quote(h), null); }

    @Override protected void onNewIntent(Intent i) {
        super.onNewIntent(i); setIntent(i);
        String dis = disAdres(i);
        if (dis != null) { w.loadUrl(dis); return; }
        String h = hedef(i);
        if (h.isEmpty()) return;
        if (yuklendi) w.evaluateJavascript("location.hash=" + JSONObject.quote(h), null); else w.loadUrl(SITE + BuildConfig.SAYFA + h);
    }

    /** Sayfaya olay gönder (indirme ilerlemesi, kurulum sonucu…). Her iş parçacığından çağrılabilir. */
    static void olay(final JSONObject j) {
        final Ana a = etkin; if (a == null) return;
        a.runOnUiThread(() -> { if (a.w != null) a.w.evaluateJavascript("window.UMYerelOlay&&window.UMYerelOlay(" + j + ")", null); });
    }

    final class Kopru {
        /** Paket kurulu mu? {"kurulu":true,"ad":"1.0.12","kod":12,"zaman":1732140000000} */
        @JavascriptInterface public String bilgi(String paket) { return Kurucu.bilgi(Ana.this, paket).toString(); }
        @JavascriptInterface public String surum() { return BuildConfig.VERSION_NAME; }
        @JavascriptInterface public boolean izinVar() { return Build.VERSION.SDK_INT < 26 || getPackageManager().canRequestPackageInstalls(); }
        /** İndir ve kur. Olaylar: ilerleme, kuruluyor, onay, izin, bitti. */
        @JavascriptInterface public void kur(final String id, final String url) {
            runOnUiThread(() -> {
                if (Build.VERSION.SDK_INT >= 26 && !getPackageManager().canRequestPackageInstalls()) {
                    bekleyenKurulum = new String[]{ id, url };
                    Kurucu.gonder("izin", id, null);
                    try { startActivity(new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + getPackageName()))); } catch (Exception ignored) { }
                    return;
                }
                Kurucu.kur(getApplicationContext(), id, url);
            });
        }
        /** Uygulamayı kaldır: Android'in kaldırma onayı açılır; dönünce sayfa düğmeleri yenilenir (bkz. onResume "odak"). */
        @JavascriptInterface public void kaldir(final String paket) {
            runOnUiThread(() -> {
                if (paket == null || paket.isEmpty() || paket.equals(getPackageName())) return;
                try { startActivity(new Intent(Intent.ACTION_DELETE, Uri.parse("package:" + paket))); }
                catch (Exception e) { Kurucu.gonder("bitti", "", "Kaldırma ekranı açılamadı."); }
            });
        }
        /** Kurulu uygulamayı aç. */
        @JavascriptInterface public boolean ac(String paket) {
            Intent i = getPackageManager().getLaunchIntentForPackage(paket);
            if (i == null) return false;
            startActivity(i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)); return true;
        }
    }

    @Override protected void onActivityResult(int kod, int sonuc, Intent veri) {
        super.onActivityResult(kod, sonuc, veri);
        if (kod == DOSYA && dosyaGeri != null) {
            Uri[] secilen = null;
            if (sonuc == RESULT_OK && veri != null) {
                java.util.ArrayList<Uri> l = new java.util.ArrayList<>();
                if (veri.getClipData() != null) for (int i = 0; i < veri.getClipData().getItemCount(); i++) { Uri u = veri.getClipData().getItemAt(i).getUri(); if (u != null) l.add(u); }
                if (l.isEmpty() && veri.getData() != null) l.add(veri.getData());
                if (!l.isEmpty()) secilen = l.toArray(new Uri[0]);
            }
            dosyaGeri.onReceiveValue(secilen); dosyaGeri = null;
        }
    }

    @Override protected void onResume() {
        super.onResume(); etkin = this; w.onResume();
        if (bekleyenKurulum != null && (Build.VERSION.SDK_INT < 26 || getPackageManager().canRequestPackageInstalls())) {
            String[] k = bekleyenKurulum; bekleyenKurulum = null; Kurucu.kur(getApplicationContext(), k[0], k[1]);
        } else if (bekleyenKurulum != null) { Kurucu.gonder("bitti", bekleyenKurulum[0], "Kurulum izni verilmedi."); bekleyenKurulum = null; }
        // Kurulum/kaldırma ekranından dönüldü: sayfa düğmeleri (Yükle / Güncelle / Aç) yeniden hesaplasın
        try { olay(new JSONObject().put("tur", "odak")); } catch (Exception ignored) { }
    }
    @Override protected void onPause() { super.onPause(); w.onPause(); }
    @Override public void onBackPressed() { if (w.canGoBack()) w.goBack(); else super.onBackPressed(); }
    @Override protected void onDestroy() { if (etkin == this) etkin = null; if (w != null) w.destroy(); super.onDestroy(); }
}
