/* ═══════════════════════════════════════════════════════════════════════════════════════════════════════════════
   TEST ERİŞİM KAPISI · Uygulama Merkezi
   Kullanıcı (2026-12-05): "ben test sürümünü uygulama merkezinde açtığımda erişilebilir olsun, kapattığımda 'Erişim kapalı'
   veya 'Test sona erdi' uyarısı versin. Mevcut uygulamalar, gelecek yeni uygulamalar ve diğer geliştiricilerin uygulamaları dahil."

   Test sayfasının <head> kısmına, diğer betiklerden ÖNCE tek satır eklenir:
     <script src="https://azataslan065-png.github.io/uygulama-merkezi/test-kapisi.js" data-uygulama="UYGULAMA-KİMLİĞİ"></script>

   Nasıl çalışır:
   · Uygulama Merkezi'nde test açıkken <kök>/testAcik/<kimlik> = true (yayınlarken yazılır). Kapanınca silinir → "Test sona erdi".
   · Mağazada "test sürümü"ne dokunulunca mağaza tek seferlik bir giriş jetonu üretir (<kök>/testGiris/<jeton>; kurallar gereği
     yalnızca o testi açılmış davetli üretebilir) ve test sayfasını #umgiris=<jeton> ile açar. Kapı jetonu doğrular, bu tarayıcıya
     izin yazar ve adres çubuğundan siler. Kopyalanan bağlantıda jeton yoktur; başka tarayıcıda açılınca "Erişim kapalı".
   · (2026-12-05, kullanıcı: "7 günlük sınırı kaldır; test açılınca veya kapanınca anlık olacak") Açık/kapalı bilgisi canlı dinlenir
     (Firebase REST akışı, EventSource): test kapatılınca sayfadaki kişi o an "Test sona erdi" görür; yeniden açılınca daha önce
     mağazadan girmiş kişinin sayfası kendiliğinden açılır. İzin süresiz; yalnızca test açıkken geçerli.
   · data-uygulama TEK kimlik alır; her test sayfası yalnızca kendi uygulamasının testine bağlıdır.
   · Firebase SDK gerekmez (herkese açık REST okuması); her alan adında (diğer geliştiricilerin siteleri dahil) çalışır.
   ═══════════════════════════════════════════════════════════════════════════════════════════════════════════════ */
(function () {
  'use strict';
  var s = document.currentScript || {}, ds = s.dataset || {};
  // (2026-12-05) GÜVENLİK: sayfa yalnızca TEK uygulamanın testine bağlanır. Önceden birden çok kimlik "biri açıksa açık" sayılıyordu;
  // İzleme Listem testi kapatılınca, aynı sayfaya bağlı İzleme Yönetim testi açık kaldığı için kopyalanan bağlantı girmeye devam ediyordu.
  var APPS = String(ds.uygulama || '').split(/[\s,]+/).filter(Boolean).slice(0, 1), APP = APPS[0] || '', KOK = ds.kok || (/\/uygulama-merkezi\/test\//.test(s.src || '') ? 'umtest' : 'um');
  var DB = 'https://superlig-208e3-default-rtdb.europe-west1.firebasedatabase.app/';
  var UM = KOK === 'umtest' ? 'https://azataslan065-png.github.io/uygulama-merkezi/test/' : 'https://azataslan065-png.github.io/uygulama-merkezi/';
  var IZIN = 'umTestIzin:' + KOK + ':' + APPS.join('+'), JETON_OMRU = 30 * 60e3, kapaliGosterildi = false;
  var de = document.documentElement, bitti = false;

  // karar verilene kadar sayfa görünmez (içerik bir an bile görünmesin)
  var st = document.createElement('style');
  st.textContent = 'html.umk-bekle body{visibility:hidden!important}';
  (document.head || de).appendChild(st);
  de.classList.add('umk-bekle');

  function ls(k, v) { try { if (v === undefined) return localStorage.getItem(k); if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch (e) { return null; } }
  function oku(yol) {
    return fetch(DB + yol + '.json?t=' + Date.now(), { cache: 'no-store' }).then(function (r) { if (!r.ok) throw new Error('http ' + r.status); return r.json(); });
  }
  function ac() { if (bitti) return; de.classList.remove('umk-bekle'); }

  function kilitle(baslik, metin, ikon) {
    bitti = true;
    var ciz = function () {
      try { window.stop(); } catch (e) { }
      try { document.querySelectorAll('audio,video').forEach(function (m) { m.pause(); }); } catch (e) { }
      var b = document.body || de.appendChild(document.createElement('body'));
      b.innerHTML = '';
      b.setAttribute('style', 'margin:0;background:#0f0d16');
      var k = document.createElement('div');
      k.setAttribute('style', 'position:fixed;inset:0;z-index:2147483647;display:flex;align-items:center;justify-content:center;padding:24px;background:radial-gradient(circle at 50% 30%,#2a2142,#0f0d16 70%);font-family:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;color:#f1eefa;visibility:visible');
      k.innerHTML = '<div style="max-width:360px;width:100%;text-align:center;background:rgba(255,255,255,.04);border:1px solid rgba(255,255,255,.09);border-radius:28px;padding:34px 24px;box-shadow:0 20px 60px rgba(0,0,0,.45)">'
        + '<div style="width:74px;height:74px;margin:0 auto 16px;border-radius:22px;display:grid;place-items:center;font-size:36px;background:rgba(124,92,255,.16)">' + ikon + '</div>'
        + '<h1 style="margin:0 0 10px;font-size:23px;font-weight:800">' + baslik + '</h1>'
        + '<p style="margin:0 0 22px;color:#b9b1cf;font-size:15px;line-height:1.5">' + metin + '</p>'
        + '<a href="' + UM + '" style="display:block;padding:14px;border-radius:16px;background:#7c5cff;color:#fff;font-weight:700;text-decoration:none">Uygulama Merkezi\'ni aç</a>'
        + '<button type="button" id="umkTekrar" style="margin-top:10px;width:100%;padding:13px;border-radius:16px;border:1px solid rgba(255,255,255,.12);background:transparent;color:#f1eefa;font-weight:600;font-size:15px">Tekrar dene</button>'
        + '</div>';
      b.appendChild(k);
      de.classList.remove('umk-bekle');
      var t = document.getElementById('umkTekrar'); if (t) t.onclick = function () { location.reload(); };
      document.title = baslik;
    };
    if (document.body) ciz(); else document.addEventListener('DOMContentLoaded', ciz);
    // sayfanın kendi betikleri arayüzü yeniden çizmeye kalkarsa kilit ekranı geri gelsin
    setTimeout(function () { if (!document.getElementById('umkTekrar')) ciz(); }, 1500);
  }
  var KAPALI = function () { kapaliGosterildi = true; kilitle('Test sona erdi', 'Bu uygulamanın test sürümü kapatıldı. Yeni bir test açıldığında Uygulama Merkezi\'nden yeniden girebilirsin.', '🧪'); };
  var IZINSIZ = function () { kilitle('Erişim kapalı', 'Bu test sürümüne yalnızca Uygulama Merkezi\'nden girilebilir. Test erişimin varsa mağazadaki "test sürümü" bağlantısına dokun.', '🔒'); };

  if (!APP) { IZINSIZ(); return; }

  // adresle gelen giriş jetonu (yalnızca bir kez kullanılır, adresten hemen silinir)
  var m = location.hash.match(/umgiris=([A-Za-z0-9]{24,48})/), jeton = m ? m[1] : null;
  if (jeton) {
    var h = location.hash.replace(/[#&]?umgiris=[A-Za-z0-9]+/, '');
    try { history.replaceState(null, '', location.pathname + location.search + (h && h !== '#' ? h : '')); } catch (e) { }
  }
  function izinVar() { return !!ls(IZIN); }
  // sayfanın uygulamalarından biri açıksa test açık sayılır
  function acikMi() {
    return Promise.all(APPS.map(function (a) { return oku(KOK + '/testAcik/' + encodeURIComponent(a)); })).then(function (r) { return r.some(function (x) { return x === true; }); });
  }

  function denetle(ilk) {
    return acikMi().then(function (acik) {
      if (!acik) { if (!bitti || !kapaliGosterildi) KAPALI(); return; }
      if (kapaliGosterildi) { if (izinVar()) location.reload(); return; }   // test yeniden açıldı
      if (bitti) return;
      if (izinVar()) { ac(); return; }
      if (!ilk || !jeton) { IZINSIZ(); return; }
      return oku(KOK + '/testGiris/' + jeton).then(function (g) {
        if (g && APPS.indexOf(g.app) !== -1 && typeof g.t === 'number' && Math.abs(Date.now() - g.t) < JETON_OMRU) { ls(IZIN, '1'); ac(); }
        else IZINSIZ();
      });
    }, function () {
      // ağ yok: daha önce izin verilmiş tarayıcıda açılır, ama test kapanmış olabilir; ağ gelince yeniden bakılır
      if (ilk) { if (izinVar()) ac(); else kilitle('Bağlantı kurulamadı', 'Test erişimi doğrulanamadı. İnternet bağlantını kontrol edip tekrar dene.', '📡'); }
    });
  }
  denetle(true).then(dinle, dinle);
  // canlı dinleme: her uygulamanın açık/kapalı bilgisi değişince hemen yeniden karar verilir
  function dinle() {
    if (!window.EventSource) return;
    APPS.forEach(function (a) {
      try {
        var es = new EventSource(DB + KOK + '/testAcik/' + encodeURIComponent(a) + '.json');
        var ilkOlay = true;
        es.addEventListener('put', function () { if (ilkOlay) { ilkOlay = false; return; } denetle(false); });
        es.addEventListener('patch', function () { denetle(false); });
      } catch (e) { }
    });
  }
  // yedek: akış kesilirse diye seyrek denetim ve sayfaya dönüşte denetim
  setInterval(function () { denetle(false); }, 120e3);
  document.addEventListener('visibilitychange', function () { if (!document.hidden) denetle(false); });
})();
