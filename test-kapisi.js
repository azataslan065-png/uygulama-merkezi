/* ═══════════════════════════════════════════════════════════════════════════════════════════════════════════════
   TEST ERİŞİM KAPISI · Uygulama Merkezi
   Kullanıcı (2026-12-05): "ben test sürümünü uygulama merkezinde açtığımda erişilebilir olsun, kapattığımda 'Erişim kapalı'
   veya 'Test sona erdi' uyarısı versin. Mevcut uygulamalar, gelecek yeni uygulamalar ve diğer geliştiricilerin uygulamaları dahil."

   Test sayfasının <head> kısmına, diğer betiklerden ÖNCE tek satır eklenir:
     <script src="https://azataslan065-png.github.io/uygulama-merkezi/test-kapisi.js" data-uygulama="UYGULAMA-KİMLİĞİ"></script>

   Nasıl çalışır:
   · Uygulama Merkezi'nde test açıkken <kök>/testAcik/<kimlik> = true (yayınlarken yazılır). Kapanınca silinir → "Test sona erdi".
   · Mağazada "test sürümü"ne dokunulunca mağaza tek girişlik bir anahtar üretir (<kök>/testGiris/<anahtar>; kurallar gereği yalnızca
     o testi açılmış davetli üretebilir) ve test sayfasını #umgiris=<anahtar> ile açar. Kapı anahtarı bu sekmeye bağlar (ikinci kez
     bağlanamaz) ve adres çubuğundan siler. Aynı sekmede yenileme açık kalır; bağlantı yeni sekmede / başka tarayıcıda açılınca ya da
     anahtar yeniden kullanılınca "Erişim kapalı" (Uygulama Merkezi'nden yeniden girilir). Kalıcı izin yoktur.
   · Açık/kapalı bilgisi canlı dinlenir (Firebase REST akışı, EventSource): test kapatılınca sayfadaki kişi o an "Test sona erdi" görür.
   · data-uygulama TEK kimlik alır; her test sayfası yalnızca kendi uygulamasının testine bağlıdır.
   · Firebase SDK gerekmez (herkese açık REST okuması); her alan adında (diğer geliştiricilerin siteleri dahil) çalışır.
   ═══════════════════════════════════════════════════════════════════════════════════════════════════════════════ */
(function () {
  'use strict';
  var s = document.currentScript || {}, ds = s.dataset || {};
  // (2026-12-05) GÜVENLİK: sayfa yalnızca TEK uygulamanın testine bağlanır. Önceden birden çok kimlik "biri açıksa açık" sayılıyordu;
  // İzleme Listem testi kapatılınca, aynı sayfaya bağlı İzleme Yönetim testi açık kaldığı için kopyalanan bağlantı girmeye devam ediyordu.
  /* (2026-12-13, kullanıcı: "Claude bir işi yaparken sadece o anı düşünme, bütün akışı kontrol et") Bir sayfa birden çok mağaza kaydına
     bağlanabilir (ör. futbol-ligi/test/admin.html: eski "Yönetim Paneli" = yonetim-paneli ve yeni "Admin paneli" = admin-paneli).
     KÖK SEBEP: sayfa tek kimliğe bağlıydı; mağaza admin-paneli için anahtar üretiyor, kapı yonetim-paneli'nin açık olup olmadığına
     bakıp "Test sona erdi" diyordu. 5 Aralık güvenlik kuralı korunur: bu SEKMENİN uygulaması, mağazanın verdiği anahtardaki uygulamadır;
     açık/kapalı yalnızca ona göre denetlenir (o test kapanınca o an "Test sona erdi"). Listede olmayan uygulamanın anahtarı kabul edilmez. */
  /* (2026-12-26, kullanıcı: "İkisini de uygula ve köke al") Kimlikler hoşgörüyle karşılaştırılır: büyük/küçük harf, tire/alt çizgi/nokta
     ve "azataslan065-png" öneki farkı yok sayılır. KÖK SEBEP: test sayfaları kimliği depo adından tahmin ediyordu (model-uretme,
     azataslan065-png-cizim-atolyesi), mağazadaki kimlik farklıydı (modeluretme, cizim-atolyesi) → "Test sona erdi". Sekmenin
     uygulaması yine mağazanın verdiği anahtardaki kimliktir; açık/kapalı yalnızca ona göre denetlenir (güvenlik kuralı değişmedi). */
  function nk(x) { return String(x || '').toLowerCase().replace(/[^a-z0-9]/g, '').replace(/^azataslan065png/, ''); }
  function listede(a) { if (!a) return false; var n = nk(a); for (var i = 0; i < APPS.length; i++) if (APPS[i] === a || (n && nk(APPS[i]) === n)) return true; return false; }
  var APPS = String(ds.uygulama || '').split(/[\s,]+/).filter(Boolean).slice(0, 8), APP = APPS[0] || '', KOK = ds.kok || (/\/uygulama-merkezi\/test\//.test(s.src || '') ? 'umtest' : 'um');
  var DB = 'https://superlig-208e3-default-rtdb.europe-west1.firebasedatabase.app/';
  var UM = KOK === 'umtest' ? 'https://azataslan065-png.github.io/uygulama-merkezi/test/' : 'https://azataslan065-png.github.io/uygulama-merkezi/';
  var JETON_OMRU = 10 * 60e3, kapaliGosterildi = false;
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
  /* (2026-12-05, kullanıcı: "Kullanıcı test sürümüne giriş yaptığında o linke tek girişlik bir anahtar bağlanacak. Aynı linkle tekrar
     giriş yaptığında uygulama merkezi üzerinden giriş yapması istensin. Test sona erdiğinde ... 'test sona erdi' uyarısı verir.")
     TEK GİRİŞLİK ANAHTAR: mağazanın ürettiği anahtar ilk açılışta bu SEKMEYE bağlanır (<kök>/testGiris/<anahtar>/oturum = sekme kimliği;
     kurallar ikinci bağlamayı reddeder). Sekme kimliği yalnızca bu sekmenin oturum belleğinde (sessionStorage) durur:
       · aynı sekmede yenileme / test sitesi içinde gezinme → aynı oturum, açık kalır;
       · bağlantı kopyalanıp yeni sekmede, başka tarayıcıda ya da sekme kapatılıp yeniden açılınca → oturum yok → "Erişim kapalı";
       · anahtar ikinci kez kullanılmak istenirse → zaten bağlı → "Erişim kapalı" (Uygulama Merkezi'nden yeniden girilir);
       · test kapanınca → o an "Test sona erdi", oturum silinir; test yeniden açılsa da bu sekme açılmaz, mağazadan yeniden girilir.
     Kalıcı (localStorage) izin yok. */
  var OT = 'umTestOturum:' + KOK + ':' + APPS.join('+');
  // önceki oturum hangi uygulamayla açıldıysa o (yeni sürümde oturum kaydı uygulamayı da taşır)
  try { var _o = JSON.parse(sessionStorage.getItem(OT) || 'null'); if (_o && _o.app && listede(_o.app)) APP = _o.app; } catch (e) { }
  function ss(k, v) { try { if (v === undefined) return sessionStorage.getItem(k); if (v === null) sessionStorage.removeItem(k); else sessionStorage.setItem(k, v); } catch (e) { return null; } }
  try { localStorage.removeItem('umTestIzin:' + KOK + ':' + APP); } catch (e) { }   // eski sürümün kalıcı izni
  function yeniKimlik() { var h = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789', r = crypto.getRandomValues(new Uint8Array(24)), o = ''; r.forEach(function (x) { o += h[x % h.length]; }); return o; }
  /* (2026-12-05) Zamanlı test: testAcik değeri true ya da { bas, bit } (ms; 0 = sınırsız). Durum: 'acik' | 'yakinda' | 'kapali'.
     Giriş anahtarını sunucu kendi saatine göre yalnızca aralıkta üretir; buradaki saat yalnızca ekranı o an değiştirmek içindir. */
  var aralik = null, zamanlayici = null;
  function durumAl() {
    return oku(KOK + '/testAcik/' + encodeURIComponent(APP)).then(function (x) {
      aralik = (x && typeof x === 'object') ? { bas: +x.bas || 0, bit: +x.bit || 0 } : null;
      if (x === true) return 'acik';
      if (!aralik) return 'kapali';
      var n = Date.now();
      if (aralik.bit && n >= aralik.bit) return 'kapali';
      if (aralik.bas && n < aralik.bas) return 'yakinda';
      return 'acik';
    });
  }
  // bir sonraki sınırda (başlangıç ya da bitiş) yeniden karar ver
  function sinirKur() {
    clearTimeout(zamanlayici); if (!aralik) return;
    var n = Date.now(), t = [aralik.bas, aralik.bit].filter(function (v) { return v > n; }).sort(function (a, b) { return a - b; })[0];
    if (t) zamanlayici = setTimeout(function () { denetle(false); }, Math.min(t - n + 300, 2147483000));
  }
  function tarih(ms) { var d = new Date(ms); return d.toLocaleDateString('tr-TR', { day: 'numeric', month: 'long' }) + ' ' + d.toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' }); }
  function ek(ms) { var d = new Date(ms), n = d.getMinutes() || d.getHours(), b = { 0: 'da', 1: 'de', 2: 'de', 3: 'te', 4: 'te', 5: 'te', 6: 'da', 7: 'de', 8: 'de', 9: 'da' }, o = { 1: 'da', 2: 'de', 3: 'da', 4: 'ta', 5: 'de' };
    return !n ? 'da' : n % 10 ? b[n % 10] : o[n / 10] || 'da'; }
  function sayac(ms) { var s = Math.max(0, Math.round((ms - Date.now()) / 1000)), g = Math.floor(s / 86400), sa = Math.floor(s % 86400 / 3600), dk = Math.floor(s % 3600 / 60); s %= 60;
    return g ? g + ' gün ' + sa + ' saat' : sa ? sa + ' saat ' + dk + ' dakika' : dk ? dk + ' dakika ' + s + ' saniye' : s + ' saniye'; }
  var YAKINDA = function () {
    kilitle('Test henüz başlamadı', 'Bu test ' + tarih(aralik.bas) + '\'' + ek(aralik.bas) + ' başlıyor.<br><b id="umkSayac" style="color:#f1eefa">' + sayac(aralik.bas) + '</b><br>Başlayınca Uygulama Merkezi\'ndeki “test sürümü” bağlantısından gir.', '⏳');
    var z = setInterval(function () { var e = document.getElementById('umkSayac'); if (!e) return clearInterval(z);
      if (Date.now() >= aralik.bas) { clearInterval(z); e.textContent = 'Test başladı. Girmek için Uygulama Merkezi\'ndeki “test sürümü” bağlantısına dokun.'; var h = document.querySelector('h1'); if (h) h.textContent = 'Test başladı'; return; }
      e.textContent = sayac(aralik.bas); }, 1000);
  };

  function denetle(ilk) {
    // yeni girişte önce anahtardaki uygulama öğrenilir; açık/kapalı ona göre denetlenir
    // Çok kimlikli sayfada hangi uygulamanın testi olduğu bilinmiyorsa (anahtar yok / anahtar listede yok / oturum yok) → "Erişim kapalı"
    var bilinmiyor = false;
    var once = Promise.resolve();
    if (APPS.length >= 1) {
      if (ilk && jeton) once = oku(KOK + '/testGiris/' + jeton).then(function (g) { if (g && listede(g.app)) APP = g.app; else bilinmiyor = true; }, function () { bilinmiyor = true; });
      else { var _s = null; try { _s = JSON.parse(ss(OT) || 'null'); } catch (e) { } if (_s && !_s.app && APPS.length === 1) _s.app = APPS[0];   // eski sürümün oturum kaydı (uygulama bilgisi yok): tek kimlikli sayfada o kimlik
        if (!_s || !listede(_s.app)) bilinmiyor = true; }
    }
    return once.then(function () { if (bilinmiyor) { ss(OT, null); if (!bitti) IZINSIZ(); return null; } return durumAl(); }).then(function (d) {
      if (d === null) return;
      sinirKur();
      if (d === 'kapali') { ss(OT, null); if (!kapaliGosterildi) KAPALI(); return; }
      if (d === 'yakinda') { ss(OT, null); if (!bitti) YAKINDA(); return; }
      if (bitti) return;                                   // kilitliyse (erişim kapalı / test sona erdi) yalnızca mağazadan yeniden girilir
      var o = null; try { o = JSON.parse(ss(OT) || 'null'); } catch (e) { }
      if (ilk && jeton) {                                  // mağazadan yeni giriş: anahtarı bu sekmeye bağla
        return oku(KOK + '/testGiris/' + jeton).then(function (g) {
          if (!g || !listede(g.app) || typeof g.t !== 'number' || Math.abs(Date.now() - g.t) > JETON_OMRU || g.oturum) { IZINSIZ(); return; }
          var id = yeniKimlik();
          return fetch(DB + KOK + '/testGiris/' + jeton + '/oturum.json', { method: 'PUT', body: JSON.stringify(id) }).then(function (r) {
            if (!r.ok) { IZINSIZ(); return; }
            ss(OT, JSON.stringify({ a: jeton, k: id, app: g.app })); ac();
          });
        });
      }
      if (!o || !o.a || !o.k) { IZINSIZ(); return; }
      return oku(KOK + '/testGiris/' + o.a).then(function (g) {   // bu sekmenin oturumu hâlâ geçerli mi
        if (g && g.app === APP && listede(g.app) && g.oturum === o.k) ac(); else { ss(OT, null); IZINSIZ(); }
      });
    }, function () {
      if (ilk) kilitle('Bağlantı kurulamadı', 'Test erişimi doğrulanamadı. İnternet bağlantını kontrol edip tekrar dene.', '📡');
    });
  }
  denetle(true).then(dinle, dinle);
  // canlı dinleme: her uygulamanın açık/kapalı bilgisi değişince hemen yeniden karar verilir
  function dinle() {
    if (!window.EventSource) return;
    [APP].forEach(function (a) {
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
