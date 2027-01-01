/* Uygulama Merkezi — yönetici paneli
 * Rotalar: #/panel · #/uygulamalar · #/yeni · #/duzenle/<id> · #/kisiler · #/mesajlar · #/ayarlar
 * Giriş: SAHA yönetici hesabı (Firebase e-posta/şifre). İlk giren tam yönetici mağazanın sahibi olur.
 * Kaydet → bu cihazdaki taslak. Yayınla → Firebase'e yazar (görseller GitHub'a), davetliler görür.
 */
(function () {
  "use strict";
  const { $, $$, html, raw, I, toast, alertErr, confirmDlg, dialog, loading, copy, qrSvg, fmtNum, fmtDate, fmtSize, ago, slug, appIcon, modal, starsHtml, readImage, esc } = UI;
  const D = UMData, C = UM_CONFIG;
  const REL = "https://github.com/" + C.repo.owner + "/" + C.repo.name + "/releases/download/apk/";
  const APK_STORE = REL + "Uygulama-Merkezi.apk", APK_ADMIN = REL + "Uygulama-Merkezi-Yonetim.apk";
  const Y = window.UMYerel || null;
  // Yönetim uygulamasının kendi güncellemesi: GitHub'daki son APK telefondakinden yeniyse sorar ve içeriden kurar
  async function selfUpdate() {
    if (!Y) return;
    try {
      const me = JSON.parse(Y.bilgi("com.azat.uygulamamerkeziyonetim")); const s = await D.releaseStats(APK_ADMIN, { fresh: true });
      if (!s || !me.kurulu || me.zaman >= Date.parse(s.updated) - 120000) return;
      if (await confirmDlg("Yönetim uygulaması güncellemesi", "Yeni sürüm hazır (" + fmtSize(s.size) + "). Şimdi kurulsun mu?", "Güncelle")) { window.UMYerelOlay = (e) => { if (e && e.tur === "ilerleme" && e.toplam) loading(true, "İndiriliyor %" + Math.round(e.inen * 100 / e.toplam)); else if (e && e.tur === "onay") loading(false); else if (e && e.tur === "bitti") { loading(false); if (e.mesaj) alertErr("Kurulamadı", e.mesaj); } }; loading(true, "İndiriliyor…"); Y.kur("__admin", APK_ADMIN); }
    } catch {}
  }
  const view = $("#view");
  let db = null, published = null, stats = {}, live = { sayac: {}, invites: {}, members: {}, claims: {}, events: {}, reviews: {}, reports: {}, queue: {}, devs: {}, gapps: {} };

  /* ================== GİRİŞ ================== */
  function authView(msg) {
    $("#topbar").classList.add("hidden"); $("#tabs").classList.add("hidden"); $("#fab").classList.add("hidden");
    view.innerHTML = html`<div class="auth view"><form class="box glass" id="authForm" autocomplete="on">
      <div class="logo">${raw(I.logo)}</div>
      <h2 style="margin:0 0 6px;letter-spacing:-.02em">Yönetici girişi</h2>
      <p style="color:var(--mut);margin:0 0 18px;font-size:14px">SAHA yönetici hesabınla (e-posta ve şifre) giriş yap.</p>
      ${msg ? html`<div class="note warn" style="margin-bottom:14px">${msg}</div>` : ""}
      <label class="field"><span>E-posta</span><input class="inp" type="email" id="em" autocomplete="username" required inputmode="email"></label>
      <label class="field"><span>Şifre</span><input class="inp" type="password" id="pw" autocomplete="current-password" required></label>
      <button class="btn primary block" type="submit">Giriş yap</button>
      <button class="btn ghost block" type="button" id="forgot" style="margin-top:10px">Şifremi unuttum</button>
    </form></div>`.s;
    $("#em").focus();
    $("#authForm").onsubmit = async (e) => {
      e.preventDefault();
      loading(true, "Giriş yapılıyor…");
      try { await FB.signIn($("#em").value.trim(), $("#pw").value); await claimOwner(); loading(false); toast("Hoş geldin", "ok"); start(); }
      catch (err) { loading(false); if (err.code !== "owner") alertErr("Giriş yapılamadı", err.message); }
    };
    $("#forgot").onclick = async () => {
      const em = $("#em").value.trim(); if (!em) return alertErr("E-posta gerekli", "Önce e-posta adresini yaz.");
      try { await FB.resetPassword(em); dialog({ title: "E-posta gönderildi", message: em + " adresine şifre sıfırlama bağlantısı gönderildi.", type: "ok" }); } catch (err) { alertErr("Gönderilemedi", err.message); }
    };
  }
  // Mağaza sahibi: ilk giriş yapan tam yönetici (kurallar kısıtlı yöneticiye izin vermez)
  async function claimOwner() {
    let owner = await FB.get("owner");
    if (!owner) { try { await FB.set("owner", FB.uid); owner = FB.uid; } catch { await FB.signOut(); const e = new Error(); e.code = "owner"; authView("Bu hesap tam yetkili SAHA yöneticisi değil."); throw e; } }
    if (owner !== FB.uid) { await FB.signOut(); const e = new Error(); e.code = "owner"; authView("Bu hesap mağazanın sahibi değil. Mağazayı ilk kuran hesapla giriş yap."); throw e; }
  }
  async function logout() { await FB.signOut(); location.hash = ""; authView(); }

  /* ================== VERİ ================== */
  async function loadData() {
    loading(true, "Veriler yükleniyor…");
    try {
      const [cat, beta, ozel] = await Promise.all([FB.get("catalog"), FB.get("beta"), D.loadOzel()]);
      published = D.normalize(cat || {});
      // Yalnızca yönetici uygulamaları ayrı dalda durur; panelde diğerleriyle birlikte düzenlenir
      ozel.forEach((a) => { if (!published.apps.some((x) => x.id === a.id)) published.apps.push(a); });
      published.apps.forEach((a) => { if (beta && beta[a.id]) a.beta = D.normBeta(beta[a.id]); });
    } catch (e) { published = D.normalize({}); toast("Yayındaki katalog okunamadı: " + e.message, "warn", 4000); }
    finally { loading(false); }
    const meta = D.draft.meta();
    db = meta && meta.dirty ? D.normalize(meta.db) : D.toDraft(published);
    refreshDirty();
    // Paket adı boş olan APK uygulamalarına otomatik paket adı (diğer uygulamaların güncelleme ekranı ve mağazadaki Aç/Kaldır bununla çalışır)
    Promise.all(db.apps.filter((a) => !a.paket && a.kind !== "web").map(async (a) => { const pk = await D.guessPackage(a); if (pk) { a.paket = pk; return a.name; } }))
      .then((l) => { l = l.filter(Boolean); if (l.length) { save("Paket adı bulundu: " + l.join(", ")); render(); } });
    // Paket adı APK'yla uyuşmuyorsa düzelt (ör. test APK'sına kök paket yazılmış): yayınlayınca mağaza ve zorunlu güncelleme doğru paketi bulur
    Promise.all(db.apps.filter((a) => a.paket && a.kind !== "web" && D.parseRelease(a.apkUrl)).map(async (a) => {
      const p = D.parseRelease(a.apkUrl), pk = await D.packagesOf(p.owner, p.repo), best = D.pickPackage(pk, a.apkUrl);
      if (best && pk.length > 1 && !D.pkgsOf(a).includes(best)) { a.paket = best; return a.name + " → " + best; }
    })).then((l) => { l = l.filter(Boolean); if (l.length) { save("Paket adı düzeltildi: " + l.join(", ")); render(); } });
    loadLive();
    db.apps.forEach(async (a) => { const s = a.kind === "apk" && (await D.releaseStats(a.apkUrl)); if (s) { stats[a.id] = s; if (route() === "panel") { panelKpis(); if (a.adminOnly) ownRefresh(); } } });
    setTimeout(ownUpdateNotice, 3500);
    applyPendingPins().then(fixTestSources).then(pinUnpinned);
  }
  async function loadLive(keys = ["invites", "members", "claims", "events", "reviews", "reports", "queue", "devs", "gapps", "sayac"]) {
    const path = { queue: "pushQueue", devs: "gelistirici" };
    await Promise.all(keys.map(async (k) => { try { live[k] = (await FB.get(path[k] || k)) || {}; } catch { live[k] = {}; } }));
    // eski indirme kayıtlarından tekil sayaca bir kez aktarım (kişi = davet kodu)
    if (keys.includes("sayac") && keys.includes("members")) {
      const ek = {};
      Object.values(live.members).forEach((m) => m && m.code && Object.entries(m.dl || {}).forEach(([app, d]) => { if (d && !d.beta && !(live.sayac[app] || {})[m.code]) ek[app + "/" + m.code] = true; }));
      if (Object.keys(ek).length) { try { await FB.update("sayac", ek); Object.keys(ek).forEach((k) => { const [app, c] = k.split("/"); (live.sayac[app] = live.sayac[app] || {})[c] = true; }); } catch {} }
    }
    const r = route(), h = location.hash; if (r === "panel") panel(true); else if (r === "kisiler") people(true); else if (r === "mesajlar") messages(true); else if (h.startsWith("#/uygulamalar")) apps();
    updateBadge();
  }
  const route = () => { const h = location.hash || "#/panel"; return h.startsWith("#/kisiler") ? "kisiler" : h.startsWith("#/mesajlar") ? "mesajlar" : h.startsWith("#/ayarlar") ? "ayarlar" : h.startsWith("#/uygulamalar") || h.startsWith("#/yeni") || h.startsWith("#/duzenle") ? "uygulamalar" : "panel"; };
  const isDirty = () => { const m = D.draft.meta(); return !!(m && m.dirty); };
  function refreshDirty() { $("#dirtyDot").classList.toggle("hidden", !isDirty()); }
  function updateBadge() { const n = Object.values(live.reports).filter((r) => r && !r.done).length; const b = $("#msgCnt"); if (b) { b.textContent = n > 9 ? "9+" : n; b.classList.toggle("hidden", !n); } }
  function save(msg = "Taslak kaydedildi") {
    try { D.draft.set(db); refreshDirty(); toast(msg + " · yayınlamayı unutma", "ok"); return true; }
    catch (e) { alertErr("Kaydedilemedi", e.message); return false; }
  }
  async function publishNow() {
    if (!isDirty() && !(await confirmDlg("Değişiklik yok", "Yayındaki katalogla aynı. Yine de yeniden yayınlansın mı?", "Yayınla"))) return;
    const news = D.changes(published, db);
    loading(true, "Yayınlanıyor…");
    try {
      const r = await D.publish(db, published, (s) => loading(true, s));
      published = JSON.parse(JSON.stringify(r.db)); db = D.toDraft(r.db); D.draft.clean(db); refreshDirty();
      loading(false);
      const extra = (news.length ? `\n\n${news.length} duyuru ${db.store.autoNotify ? "bildirim kutusuna ve telefonlara (5 dk içinde) gönderildi" : "bildirim kutusuna eklendi"}.` : "") + (r.versionsNote ? "\n\n" + r.versionsNote : "");
      const pl = planlar().filter((x) => /Yayına|güncellemesi/.test(x.ne));
      const zm = pl.length ? "\n\nZamanlanmış: " + pl.map((x) => `${x.a.name} → ${UI.fmtZaman(x.t)}`).join(", ") + " (o ana kadar kullanıcılar eski hâlini görür)." : "";
      dialog({ title: "Yayınlandı 🎉", message: "Davetliler değişiklikleri hemen görür." + zm + extra, type: "ok" });
      render(); loadLive(["queue"]);
    } catch (e) { loading(false); alertErr("Yayınlanamadı", e.message); }
  }

  /* ================== YARDIMCILAR ================== */
  function setTab(t) { $$("#tabs a").forEach((a) => a.classList.toggle("on", a.dataset.t === t)); $("#fab").classList.toggle("hidden", !(t === "uygulamalar" || t === "panel")); }
  const evList = () => Object.values(live.events.dl || {}).filter(Boolean);
  // (2026-11-28) tekil indirme: her kişi bir uygulama için bir kez sayılır (um/sayac/<uygulama>/<davet kodu>)
  const dlCount = (id) => Object.keys(live.sayac[id] || {}).length;
  const totalDownloads = () => db.apps.reduce((s, a) => s + dlCount(a.id), 0);
  function ratingOf(id) { const r = Object.values(live.reviews[id] || {}); if (!r.length) return null; return { avg: r.reduce((s, x) => s + (+x.stars || 0), 0) / r.length, n: r.length }; }
  const randCode = () => { const a = "abcdefghjkmnpqrstuvwxyz23456789"; return [...crypto.getRandomValues(new Uint8Array(10))].map((b) => a[b % a.length]).join(""); };
  const inviteUrl = (code) => C.siteUrl + "?d=" + code;   // test mağazasının davetleri ayrı veritabanında
  const membersOf = (code) => Object.entries(live.members).filter(([, m]) => m && m.code === code).map(([uid, m]) => Object.assign({ uid }, m));
  const appName = (id) => (db.apps.find((a) => a.id === id) || {}).name || id;
  const appCur = (id) => (db.apps.find((a) => a.id === id) || {}).version;
  const shortUa = (ua) => { ua = String(ua || ""); const m = ua.match(/Android [\d.]+;\s*([^;)]+)/); return m ? m[1].replace(/Build.*/, "").trim() : /iPhone/.test(ua) ? "iPhone" : /Windows/.test(ua) ? "Bilgisayar" : ""; };

  /* ================== YÖNETİCİ UYGULAMALARI ==================
     "Sadece yönetici" işaretli uygulamalar (ör. SAHA Admin) herkese açık mağazada görünmez; güncellemeleri yalnızca burada,
     Yönetim uygulamasının içinden kurulur. Başka bir cihazda bu paket kurulu olsa bile mağaza ona güncelleme göstermez. */
  const ownApps = () => db.apps.filter((a) => a.adminOnly && !a.hidden && a.kind !== "web");
  const ownBusy = {};
  function ownInfo(a) {
    if (!Y) return null;
    for (const p of D.pkgsOf(a)) { try { const i = JSON.parse(Y.bilgi(p)); if (i.kurulu) return Object.assign({ paket: p }, i); } catch { return null; } }
    return { kurulu: false, paket: D.pkgsOf(a)[0] || "" };
  }
  function ownState(a) {
    if (ownBusy[a.id]) return { k: "busy", label: ownBusy[a.id] };
    const i = ownInfo(a); if (!i) return { k: "web", label: "İndir" };
    if (!i.kurulu) return { k: "yukle", label: "Yükle" };
    const apk = a.apkMs;   // onaylanmış (sabitlenmiş) sürüm
    return apk && i.zaman < apk - 120000 ? { k: "guncelle", label: "Güncelle" } : { k: "ac", label: "Aç" };
  }
  function ownHtml() {
    const l = ownApps(); if (!l.length) return "";
    return html`<section class="sec"><div class="sec-h"><h2>Yönetici uygulamalarım</h2><span>yalnızca sen görürsün</span></div>
      ${l.map((a) => { const st = ownState(a); return html`<div class="adm-own" data-own="${a.id}">${appIcon(a)}<div class="t"><b>${a.name}</b><small>Sürüm ${a.version} · ${fmtDate(a.updated)}</small></div>
        <button class="pill ${st.k}" data-own-act="${a.id}"><span>${st.label}</span></button></div>`; })}</section>`;
  }
  function ownRefresh() { const b = $("#ownBox"); if (b) { b.innerHTML = ownHtml().s || ""; bindOwn(); } }
  function bindOwn() {
    $$("[data-own-act]").forEach((b) => b.onclick = () => {
      const a = db.apps.find((x) => x.id === b.dataset.ownAct); if (!a) return;
      const st = ownState(a), i = ownInfo(a);
      if (st.k === "busy") return;
      if (st.k === "web") { window.open(a.apkUrl, "_blank", "noopener"); return; }
      if (st.k === "ac") { if (!Y.ac(i.paket)) toast("Açılamadı", "err"); return; }
      ownBusy[a.id] = "İndiriliyor…"; ownRefresh(); Y.kur(a.id, a.apkUrl);
    });
  }
  // Yönetim uygulamasından gelen kurulum olayları (kendi güncellemesi ve yönetici uygulamaları)
  window.UMYerelOlay = (e) => {
    if (!e) return;
    if (e.tur === "odak") { ownRefresh(); return; }
    if (e.id === "__admin") { if (e.tur === "ilerleme" && e.toplam) loading(true, "İndiriliyor %" + Math.round(e.inen * 100 / e.toplam)); else if (e.tur === "onay" || e.tur === "bitti") { loading(false); if (e.mesaj) alertErr("Kurulamadı", e.mesaj); } return; }
    if (e.tur === "ilerleme") ownBusy[e.id] = e.toplam > 0 ? "%" + Math.min(100, Math.round(e.inen * 100 / e.toplam)) : "İndiriliyor…";
    else if (e.tur === "kuruluyor") ownBusy[e.id] = "Kuruluyor…";
    else if (e.tur === "onay") ownBusy[e.id] = "Onay bekleniyor…";
    else if (e.tur === "izin") { delete ownBusy[e.id]; dialog({ title: "Bir kerelik izin", message: "Açılan ekranda “Bu kaynağa izin ver”i aç ve geri dön.", type: "info" }); }
    else if (e.tur === "bitti") { delete ownBusy[e.id]; if (e.mesaj) alertErr("Kurulamadı", e.mesaj); else toast("Kuruldu ✓", "ok"); }
    ownRefresh();
  };
  function ownUpdateNotice() {
    const ups = ownApps().filter((a) => ownState(a).k === "guncelle");
    if (ups.length) toast(ups.length === 1 ? ups[0].name + " için güncelleme var" : ups.length + " yönetici uygulamasında güncelleme var", "warn", 4500);
  }

  /* ================== SÜRÜM SABİTLEME (2026-11-28) ==================
     GitHub'a yüklenen yeni APK kullanıcılara kendiliğinden gitmez. "Güncelle" o anki APK'nın kopyasını sunucuya aldırır
     (um/sabitle/y/<uygulama>); kopya hazır olunca kataloğa yazılır, yayınlayınca kullanıcılar onu görür. */
  const today = () => new Date().toISOString().slice(0, 10);
  function applyPin(a, x) {
    const prevV = a.version, prevUrl = a.apkUrl;
    a.apkUrl = x.url; a.apkMs = x.ms; a.size = x.size || a.size; if (x.paket) a.paket = x.paket; if (x.minAndroid && !a.minAndroid) a.minAndroid = x.minAndroid;
    // (2026-11-29, kullanıcı: "otomatik sürüm geçmişi ve sürüm numarası yazılıyor; bunu engelle") sürüm numarası ve geçmiş yalnızca yönetici tarafından yazılır
    a.updated = today();
  }
  /* (2026-11-28) Kaynak alanına APK bağlantısı yerine depo adresi yazılırsa (ör. github.com/kullanici/depo ya da kullanici/depo)
     deponun son kök sürümündeki APK bulunur. Önceden bu durumda sunucu dosyayı indiremiyordu. */
  async function resolveKaynak(u) {
    u = String(u || "").trim();
    // APK bağlantısıysa ve GitHub'da gerçekten varsa olduğu gibi; yoksa (yanlış ad / silinmiş dosya) deponun güncel kök APK'sı bulunur
    if (D.parseRelease(u) && (await D.releaseStats(u, { fresh: true }))) return u;
    // (2026-11-29) GitHub dışı sunucudaki APK bağlantısı olduğu gibi kullanılır (sunucu indirip denetler)
    if (/^https:\/\/\S+$/i.test(u) && !/^https:\/\/([\w-]+\.)?github(usercontent)?\.com\//i.test(u)) return u;
    if (D.parseRelease(u)) { const p = D.parseRelease(u); u = p.owner + "/" + p.repo; }
    const r = D.parseRepo(u.replace(/^https?:\/\//i, "").replace(/^(www\.)?github\.com\//i, ""));
    if (!r) throw new Error("APK kaynağı anlaşılmadı. GitHub deposunu (kullanici/depo) ya da APK'nın indirme bağlantısını (https://…) yaz.");
    const info = await D.releases(r.owner + "/" + r.repo);
    const rel = D.rootRelease(info.releases.filter((x) => x.apks.length));
    if (!rel) throw new Error(`${r.owner}/${r.repo} deposunun sürümlerinde (Releases) APK yok.`);
    return D.rootApks(rel)[0].url;
  }
  async function pinApp(a, quiet) {
    const kaynak = await resolveKaynak(a.kaynak || a.apkUrl || a.ghRepo);   // kaynak boşsa "GitHub'dan doldur" kutusundaki depo kullanılır
    a.kaynak = kaynak;
    await D.pin.request("y", a.id, kaynak);
    if (!quiet) loading(true, "Sürüm hazırlanıyor… (genelde 1-3 dk)");
    try { const x = await D.pin.wait("y", a.id, () => {}); applyPin(a, x); return x; } finally { if (!quiet) loading(false); }
  }
  // Panel kapalıyken biten sabitlemeler açılışta kataloğa işlenir
  async function applyPendingPins() {
    let all = {}; try { all = (await FB.get("sabitle/y")) || {}; } catch { return; }
    const done = [];
    db.apps.forEach((a) => { const x = all[a.id]; if (x && x.durum === "tamam" && x.ms > (a.apkMs || 0) && x.url !== a.apkUrl && (!a.kaynak || x.kaynak === a.kaynak)) { applyPin(a, x); done.push(a.name); } });
    if (done.length) { save("Yeni sürüm hazır: " + done.join(", ")); render(); }
  }
  /* Test APK'sıyla eklenmiş uygulamalar (ör. Skorbord-Test.apk): kök APK'ya çevrilir, test sitesi "test sürümü" olarak bağlanır,
     kök sürüm sabitlenir. Yayınlayınca mağazada kök uygulama, test erişimi olanlara "Bu uygulama için test sürümü mevcut" çıkar. */
  async function fixTestSources() {
    const l = db.apps.filter((a) => a.kind !== "web" && D.isTestUrl(a.kaynak || a.apkUrl));
    const done = [];
    for (const a of l) {
      try {
        const p = D.parseRelease(a.kaynak || a.apkUrl), info = await D.releases(p.owner + "/" + p.repo);
        const rel = D.rootRelease(info.releases); if (!rel) continue;
        const apk = D.rootApks(rel)[0]; a.kaynak = apk.url;
        if (!a.beta) { const site = await D.testSite(p.owner, p.repo), tr = D.testRelease(info.releases); if (site) a.beta = { version: tr ? D.versionFrom(tr) : "test", webUrl: site, apkUrl: "", notes: [], updated: today() }; }
        a.changelog = a.changelog.filter((c) => !D.isTestUrl(c.url));
        try { await pinApp(a, true); } catch { a.apkUrl = apk.url; }
        done.push(a.name);
      } catch {}
    }
    if (done.length) { save("Kök sürüme çevrildi, test sitesi bağlandı: " + done.join(", ")); render(); dialog({ title: "Kök sürüme çevrildi", message: done.join(", ") + " artık mağazada kök (kararlı) APK ile görünüyor; test sürümü yalnızca sitesinden açılır. Kişiler → Test erişimi'nden kimlerin göreceğini seç, sonra Yayınla.", type: "ok" }); }
  }
  // Henüz sabitlenmemiş uygulamalar (her GitHub yüklemesi doğrudan kullanıcıya gidiyordu): bir kez sabitlenir
  async function pinUnpinned() {
    const l = db.apps.filter((a) => a.kind !== "web" && a.apkUrl && !D.isPinned(a.apkUrl));
    if (!l.length) return;
    toast(l.length + " uygulamanın sürümü sabitleniyor…", "info", 3500);
    for (const a of l) { try { a.kaynak = await resolveKaynak(a.kaynak || a.apkUrl); } catch { a.kaynak = a.kaynak || a.apkUrl; } await D.pin.request("y", a.id, a.kaynak).catch(() => {}); }
    const ok = [];
    await Promise.all(l.map(async (a) => { try { applyPin(a, await D.pin.wait("y", a.id)); ok.push(a.name); } catch {} }));
    if (ok.length) { save("Sürümler sabitlendi: " + ok.join(", ")); render(); }
  }
  async function updateFlow(a) {
    try { await pinApp(a); } catch (e) { return alertErr("Güncellenemedi", e.message); }
    save(`${a.name} v${a.version} hazır`); render();
    if (await confirmDlg(`${a.name} v${a.version} kullanıcılara gönderilsin mi?`, "Yayınlayınca davetliler bu sürümü görür ve güncelleyebilir.", "Yayınla")) publishNow();
  }
  // Kaynakta yeni APK var mı: satırlara "Yeni sürüm · Dene · Güncelle" eklenir
  function markNewVersions() {
    $$("[data-yeni]").forEach(async (el) => {
      const a = db.apps.find((x) => x.id === el.dataset.yeni); if (!a || a.kind === "web" || !a.kaynak) return;
      if (!(await D.pin.hasNew(a))) return;
      el.innerHTML = `<span class="badge upd">GITHUB'DA YENİ SÜRÜM</span> <button class="btn ghost sm" data-dene>Dene</button> <button class="btn ok sm" data-guncelle>Güncelle</button>`;
      $("[data-dene]", el).onclick = () => { if (Y) { ownBusy[a.id] = "İndiriliyor…"; Y.kur(a.id, a.kaynak); toast("Yeni sürüm bu telefona kuruluyor (yalnızca sen)", "info"); } else window.open(a.kaynak, "_blank", "noopener"); };
      $("[data-guncelle]", el).onclick = () => updateFlow(a);
    });
  }

  /* ================== PANEL ================== */
  function panel(soft) {
    setTab("panel");
    const recent = [...db.apps].sort((x, y) => new Date(y.updated) - new Date(x.updated)).slice(0, 6);
    view.innerHTML = html`<div class="view">
      <section class="hero glass"><div class="hi">YÖNETİM PANELİ</div><h1>Merhaba, <span>${db.store.owner || "yönetici"}</span></h1>
        <p>${isDirty() ? "Yayınlanmamış değişikliklerin var." : db.store.updatedAt ? "Son yayın: " + ago(db.store.updatedAt) : "Henüz hiç yayın yapılmadı."}</p>
        ${isDirty() ? raw(`<button class="btn primary" style="margin-top:14px" id="pubInline">${I.cloud}Şimdi yayınla</button>`) : ""}</section>
      <div id="ownBox">${raw(ownHtml().s || "")}</div>
      <div class="kpis" id="kpis"></div>
      ${Object.keys(live.invites).length ? "" : html`<div class="note warn" style="margin-top:14px">Henüz kimseyi davet etmedin. <a href="#/kisiler" style="text-decoration:underline">Kişiler</a> sekmesinden herkese ayrı davet bağlantısı oluştur.</div>`}
      ${raw(planHtml().s || "")}
      <section class="sec"><div class="sec-h"><h2>Uygulama istatistikleri</h2><span>mağazadan</span></div><div id="appStats"></div></section>
      <section class="sec"><div class="sec-h"><h2>Son güncellemeler</h2><a href="#/uygulamalar" style="color:var(--mut);font-size:13px">Tümü →</a></div>
        ${recent.length ? recent.map(row) : html`<div class="empty glass"><div class="em">📦</div><h3>Henüz uygulama yok</h3><p>İlk uygulamanı eklemek için + düğmesine dokun.</p><a class="btn primary" style="margin-top:16px" href="#/yeni">${raw(I.plus)}Uygulama ekle</a></div>`}
      </section></div>`.s;
    panelKpis(); appStats(); bindRows(); bindOwn();
    const pi = $("#pubInline"); if (pi) pi.onclick = publishNow;
    if (!soft) scrollTo(0, 0);
  }
  function panelKpis() {
    const k = $("#kpis"); if (!k) return;
    const vis = db.apps.filter((a) => !a.hidden).length;
    const week = Date.now() - 7 * 864e5, act = Object.values(live.members).filter((m) => m && m.last > week).length;
    const inv = Object.values(live.invites).filter((x) => x && x.active).length;
    const open = Object.values(live.reports).filter((r) => r && !r.done).length;
    k.innerHTML = html`
      <div class="kpi glass"><span>Uygulama</span><b>${db.apps.length}</b><small>${vis} görünür · ${db.apps.length - vis} gizli</small></div>
      <div class="kpi glass"><span>İndirme</span><b>${fmtNum(totalDownloads())}</b><small>kişi başına bir kez sayılır</small></div>
      <div class="kpi glass"><span>Davetli</span><b>${inv}</b><small>${act} kişi son 7 günde girdi</small></div>
      <a class="kpi glass" href="#/mesajlar"><span>Açık hata</span><b style="${open ? "color:var(--warn)" : ""}">${open}</b><small>${Object.keys(live.reports).length} bildirim toplam</small></a>`.s;
  }
  function appStats() {
    const box = $("#appStats"); if (!box) return;
    const ev = evList(), m30 = Date.now() - 30 * 864e5;
    if (!db.apps.length) { box.innerHTML = '<p class="help" style="margin:0">Uygulama ekledikçe burada indirme, puan ve sürüm bilgileri görünür.</p>'; return; }
    box.innerHTML = db.apps.map((a) => {
      const mine = ev.filter((e) => e.app === a.id), users = new Set(mine.map((e) => e.uid)).size, last30 = mine.filter((e) => e.t > m30).length;
      const r = ratingOf(a.id);
      const behind = Object.values(live.members).filter((m) => m && m.dl && m.dl[a.id] && !m.dl[a.id].beta && m.dl[a.id].v !== a.version).length;
      return html`<div class="row-app glass" style="align-items:flex-start">${appIcon(a)}<div class="t"><b>${a.name}</b>
        <small>${fmtNum(dlCount(a.id))} ${a.kind === "web" ? "kişi açtı" : "kişi indirdi"} · son 30 gün ${last30} kez</small><br>
        <small>${r ? raw(starsHtml(r.avg) + ` ${r.avg.toFixed(1).replace(".", ",")} (${r.n})`) : "puan yok"}${behind ? raw(` · <span style="color:var(--warn)">${behind} kişi eski sürümde</span>`) : ""}</small></div></div>`.s;
    }).join("");
  }
  /* ---------- zamanlama (2026-12-05) ---------- */
  const yayindaki = (id) => published.apps.find((x) => x.id === id) || null;
  // Bekleyen işler: yayın, zamanlanmış güncelleme, test başlangıcı ve bitişi (yayındaki kataloğa göre)
  function planlar() {
    const now = Date.now(), L = [];
    published.apps.forEach((a) => {
      if (a.yayin > now) L.push({ t: a.yayin, a, ne: "Yayına giriyor" + (a.yakinda ? " · “Yakında” görünüyor" : ""), ik: "🚀" });
      if (a.bekleyen && a.bekleyen.t > now) L.push({ t: a.bekleyen.t, a, ne: `v${a.bekleyen.version} güncellemesi yayına giriyor`, ik: "⬆️" });
      if (a.beta && a.beta.webUrl) { if (a.beta.bas > now) L.push({ t: a.beta.bas, a, ne: "Test başlıyor", ik: "🧪" }); if (a.beta.bit > now) L.push({ t: a.beta.bit, a, ne: "Test bitiyor", ik: "🏁" }); }
    });
    return L.sort((x, y) => x.t - y.t);
  }
  function planHtml() {
    const L = planlar();
    if (!L.length) return "";
    return html`<section class="sec"><div class="sec-h"><h2>Takvim</h2><span>zamanlanmış işler</span></div>
      ${L.map((x) => html`<a class="row-app glass" href="#/duzenle/${encodeURIComponent(x.a.id)}" style="text-decoration:none">${appIcon(x.a)}<div class="t"><b>${x.ik} ${x.a.name}</b>
        <small>${x.ne} · ${UI.fmtZaman(x.t)}</small><br><small style="color:var(--acc,#7c5cff)">kalan <span data-geri="${x.t}">${UI.geriSayim(x.t)}</span></small></div></a>`)}</section>`;
  }
  function zamanRozet(a) {
    const now = Date.now(), p = yayindaki(a.id), out = [];
    if (a.zaman && a.zaman.t > now) out.push(`<span class="badge beta">⏰ ${esc(UI.fmtZaman(a.zaman.t))}</span>`);
    const b = (p && p.beta) || a.beta, d = D.betaDurum(b, now);
    if (d === "yakinda") out.push('<span class="badge beta">TEST YAKINDA</span>'); else if (d === "acik") out.push('<span class="badge beta">TEST</span>'); else if (d === "bitti") out.push('<span class="badge hid">TEST BİTTİ</span>');
    return out.join("");
  }
  function testDurumCiz(a) {
    const el = $("#testDurum"); if (!el) return;
    const p = yayindaki(a.id), b = p && p.beta;
    if (!b || !b.webUrl) { el.innerHTML = ""; return; }
    const d = D.betaDurum(b), uz = (g) => `<button type="button" class="btn ghost sm" data-uzat="${g}">+${g} gün</button>`;
    const yazi = d === "yakinda" ? `⏳ Yayındaki test ${UI.fmtZamanDe(b.bas)} başlıyor · <span data-geri="${b.bas}">${UI.geriSayim(b.bas)}</span>`
      : d === "acik" ? (b.bit ? `🟢 Test açık · ${UI.fmtZamanDe(b.bit)} bitiyor · kalan <span data-geri="${b.bit}">${UI.geriSayim(b.bit)}</span>` : "🟢 Test açık · süresiz")
      : `⚪ Test ${UI.fmtZamanDe(b.bit)} bitti`;
    el.innerHTML = `<div class="cl-item" style="margin:0 0 12px;display:block"><small>${yazi}</small><div class="rowbtns" style="margin-top:8px;flex-wrap:wrap">`
      + (d === "yakinda" ? '<button type="button" class="btn ok sm" data-tn="basla">Şimdi başlat</button>' : "")
      + (d !== "bitti" ? '<button type="button" class="btn danger sm" data-tn="bitir">Erken bitir</button>' + uz(1) + uz(3) + uz(7) : '<button type="button" class="btn ok sm" data-tn="yeniden">7 gün yeniden aç</button>')
      + "</div></div>";
    const now = () => Date.now();
    $$("[data-tn]", el).forEach((x) => (x.onclick = () => testAyarla(a.id, x.dataset.tn === "basla" ? { bas: 0 } : x.dataset.tn === "bitir" ? { bit: now() } : { bas: 0, bit: now() + 7 * 864e5 })));
    $$("[data-uzat]", el).forEach((x) => (x.onclick = () => testAyarla(a.id, { bit: Math.max(b.bit || now(), now()) + (+x.dataset.uzat) * 864e5 })));
  }
  // Yayındaki testin aralığını hemen değiştirir (taslağı yayınlamadan): erken bitir, uzat, şimdi başlat
  async function testAyarla(id, ch) {
    const p = yayindaki(id); if (!p || !p.beta) return;
    const nb = Object.assign({}, p.beta, ch), d = D.betaDurum(nb);
    if (ch.bit && ch.bit <= Date.now() + 1000 && !(await confirmDlg("Test bitirilsin mi?", "Testteki herkes o an “Test sona erdi” görür.", "Bitir", true))) return;
    loading(true, "Test güncelleniyor…");
    try {
      const deger = { bas: nb.bas || 0, bit: nb.bit || 0 };
      if (p.adminOnly) { const oz = (await FB.get("ozel")) || []; const i = D.arr(oz).findIndex((x) => x && x.id === id); if (i >= 0) await FB.update(`ozel/${i}/beta`, deger); }
      else await FB.update(`beta/${id}`, deger);
      await FB.set(`testAcik/${id}`, d === "bitti" ? null : deger.bas || deger.bit ? deger : true);
      p.beta = Object.assign(p.beta, deger);
      const da = db.apps.find((x) => x.id === id); if (da && da.beta) Object.assign(da.beta, deger);
      isDirty() ? D.draft.set(db) : D.draft.clean(db);
      loading(false); toast(d === "bitti" ? "Test bitirildi" : "Test güncellendi", "ok");
      const f = $("#f");
      if (f && f.elements.t_sure) { f.elements.t_sure.value = deger.bas || deger.bit ? "ozel" : "0"; f.elements.t_bas.value = UI.yerelGiris(deger.bas); f.elements.t_bit.value = UI.yerelGiris(deger.bit); f.elements.t_sure.dispatchEvent(new Event("change")); }
      testDurumCiz(da || p);
    } catch (e) { loading(false); alertErr("Test güncellenemedi", e.message); }
  }
  const row = (a) => html`<div class="row-app glass ${a.hidden ? "hid" : ""}" data-id="${a.id}">
    ${appIcon(a)}<div class="t"><b>${a.name}${a.hidden ? raw('<span class="badge hid">GİZLİ</span>') : ""}${a.featured ? raw('<span class="badge new">ÖNE ÇIKAN</span>') : ""}${a.kind === "web" ? raw('<span class="badge web">WEB</span>') : ""}${raw(zamanRozet(a))}${a.adminOnly ? raw('<span class="badge adm">YÖNETİCİ</span>') : ""}${a.dev ? raw('<span class="badge web">GELİŞTİRİCİ</span>') : ""}</b>
    <small>v${a.version} · ${a.category || "—"} · ${fmtDate(a.updated)} · ${fmtNum(dlCount(a.id))} indirme</small><div class="yeni" data-yeni="${a.id}"></div></div>
    <div class="acts"><button class="icon-btn" data-vis title="${a.hidden ? "Göster" : "Gizle"}">${raw(a.hidden ? I.eyeOff : I.eye)}</button>
    <a class="icon-btn" href="#/duzenle/${encodeURIComponent(a.id)}" title="Düzenle">${raw(I.edit)}</a>
    <button class="icon-btn" data-del title="Sil" style="color:#ff8aa0">${raw(I.trash)}</button></div></div>`;
  function bindRows() {
    markNewVersions();
    $$(".row-app[data-id]").forEach((r) => {
      const a = db.apps.find((x) => x.id === r.dataset.id); if (!a) return;
      $("[data-vis]", r).onclick = () => { a.hidden = !a.hidden; save(a.hidden ? `${a.name} gizlendi` : `${a.name} görünür`); render(); };
      $("[data-del]", r).onclick = async () => { if (await confirmDlg(`${a.name} silinsin mi?`, "Uygulama katalogdan kaldırılır. Yayınlayana kadar sadece bu cihazdaki taslakta silinmiş olur.", "Sil", true)) { db.apps = db.apps.filter((x) => x !== a); save(`${a.name} silindi`); render(); } };
    });
  }

  /* ---------- geliştirici uygulamaları ----------
     Geliştiriciler onay beklemeden yayınlar; yönetici gerekirse yayından kaldırır (engel), geri açar ya da siler. */
  const PH = /^yukleniyor:/;
  function submissions() {
    const out = [];
    Object.entries(live.gapps).forEach(([code, l]) => Object.entries(l || {}).forEach(([id, x]) => x && out.push(Object.assign({ code, id, devName: (live.devs[code] || {}).name || x.devName || "Geliştirici" }, x))));
    return out.sort((x, y) => (y.t || 0) - (x.t || 0));
  }
  const subPending = (x) => [x.icon, x.video, x.apkUrl, ...(x.screenshots || [])].some((u) => u && PH.test(u));
  function subState(x) { if (x.engel) return ["YAYINDAN KALDIRILDI", "hid"]; if (x.hata) return ["HATA", "hid"]; if (subPending(x)) return ["AKTARILIYOR", "upd"]; return ["YAYINDA", "new"]; }
  function subHtml(x) {
    const d = subState(x), icon = x.icon && !PH.test(x.icon) ? x.icon : "";
    return html`<div class="dev-card" data-sub="${x.code}/${x.id}"><div class="h">${appIcon({ name: x.name, icon })}<div><b>${x.name}</b><small>${x.devName} · sürüm ${x.version || "—"} · ${x.t ? ago(x.t) : ""}</small></div><span class="badge ${d[1]}">${d[0]}</span></div>
      ${x.hata ? html`<p class="help" style="margin:8px 0 0;color:var(--bad)">${x.hata}</p>` : ""}
      <div class="rowbtns"><button class="btn ghost sm" data-sv>${raw(I.eye)}İncele</button><button class="btn ghost sm" data-sn>${raw(I.edit)}Geliştirici adı</button><span data-dyeni></span><button class="btn ${x.engel ? "ok" : "danger"} sm" data-se>${x.engel ? "Yayına al" : "Yayından kaldır"}</button><button class="btn danger sm" data-sd>${raw(I.trash)}Sil</button></div></div>`;
  }
  function bindSubs() {
    const all = submissions();
    $$("[data-sub]").forEach((el) => {
      const x = all.find((s) => s.code + "/" + s.id === el.dataset.sub); if (!x) return;
      const ok = (u) => (u && !PH.test(u) ? u : "");
      $("[data-sv]", el).onclick = () => {
        const m = modal(`<h3>${esc(x.name)}</h3><p>${esc(x.devName)} · ${x.kind === "web" ? "Web" : "APK"} · sürüm ${esc(x.version || "—")}</p>
          <p style="color:var(--txt);white-space:pre-line">${esc(x.short || "")}\n\n${esc(x.description || "")}</p>
          <div class="kv" style="margin-bottom:12px"><div><span>Dosya</span><b style="word-break:break-all">${esc((x.kind === "web" ? x.webUrl : ok(x.apkUrl)) || "aktarılıyor")}</b></div>${x.paket ? `<div><span>Paket</span><b>${esc(x.paket)}</b></div>` : ""}<div><span>Kategori</span><b>${esc(x.category || "—")}</b></div></div>
          ${ok(x.video) ? `<video src="${esc(x.video)}" controls playsinline style="width:100%;max-height:220px;border-radius:10px;background:#000;margin-bottom:10px"></video>` : ""}
          ${(x.screenshots || []).filter(ok).length ? `<div style="display:flex;gap:8px;overflow-x:auto;margin-bottom:14px">${x.screenshots.filter(ok).map((s) => `<img src="${esc(s)}" style="height:180px;width:auto;border-radius:10px">`).join("")}</div>` : ""}
          <div class="row"><button class="btn ghost" data-c>Kapat</button></div>`);
        $("[data-c]", m.el).onclick = m.close;
      };
      $("[data-sn]", el).onclick = () => {
        const m = modal(`<h3>Geliştirici adı</h3><p>Mağazada uygulama adının altında görünür.</p><input class="inp" id="dn" maxlength="40" value="${esc(x.devName || "")}"><div class="row" style="margin-top:12px"><button class="btn ghost" data-c>Vazgeç</button><button class="btn primary" data-o>Kaydet</button></div>`);
        $("[data-c]", m.el).onclick = m.close;
        $("[data-o]", m.el).onclick = async () => { if (nameClash($("#dn", m.el).value.trim(), "gel")) return; try { await FB.set(`gapps/${x.code}/${x.id}/devName`, $("#dn", m.el).value.trim() || null); m.close(); toast("Kaydedildi", "ok"); await loadLive(["gapps"]); } catch (e) { alertErr("Kaydedilemedi", e.message); } };
      };
      if (x.kaynak) D.pin.hasNew(x).then((y) => { if (!y) return; const sp = $("[data-dyeni]", el); sp.innerHTML = `<button class="btn ok sm">Güncelle (GitHub'da yeni sürüm)</button>`;
        $("button", sp).onclick = async () => { try { await D.pin.request(x.code, x.id, x.kaynak); toast("Sürüm hazırlanıyor; 1-3 dk içinde kullanıcılara açılır", "ok", 4000); sp.innerHTML = ""; } catch (e) { alertErr("Güncellenemedi", e.message); } }; });
      $("[data-se]", el).onclick = async () => {
        try { await FB.set(`gapps/${x.code}/${x.id}/engel`, x.engel ? null : true); toast(x.engel ? "Yeniden yayında" : "Mağazadan kaldırıldı", "ok"); await loadLive(["gapps"]); } catch (e) { alertErr("Kaydedilemedi", e.message); }
      };
      $("[data-sd]", el).onclick = async () => {
        if (!(await confirmDlg(`${x.name} silinsin mi?`, "Uygulama mağazadan ve geliştiricinin listesinden kalkar.", "Sil", true))) return;
        try { await FB.remove(`gapps/${x.code}/${x.id}`); toast("Silindi", "ok"); await loadLive(["gapps"]); } catch (e) { alertErr("Silinemedi", e.message); }
      };
    });
  }

  function apps() {
    setTab("uygulamalar");
    const subs = submissions();
    view.innerHTML = html`<div class="view">${subs.length ? html`<section class="sec" style="margin-top:14px"><div class="sec-h"><h2>Geliştirici uygulamaları</h2><span>${subs.length}</span></div>${subs.map(subHtml)}</section>` : ""}
      <div class="sec-h" style="margin-top:14px"><h2>Uygulamalar</h2><span>${db.apps.length} uygulama</span></div>
      <div class="search" style="margin:0 0 14px">${raw(I.search)}<input id="aq" type="search" placeholder="Ara…" autocomplete="off"></div>
      ${db.apps.length ? html`<button class="btn ghost block" id="acDoldur" style="margin:0 0 14px">Açıklamaları doldur</button>` : ""}
      <div id="list">${db.apps.length ? db.apps.map(row) : html`<div class="empty glass"><div class="em">📦</div><h3>Henüz uygulama yok</h3><p>+ düğmesiyle ilk uygulamanı ekle.</p></div>`}</div></div>`.s;
    bindRows(); bindSubs();
    const ad = $("#acDoldur"); if (ad) ad.onclick = aciklamaDoldur;
    $("#aq").oninput = (e) => { const q = e.target.value.toLocaleLowerCase("tr"); $$(".row-app").forEach((r) => r.classList.toggle("hidden", !r.textContent.toLocaleLowerCase("tr").includes(q))); };
  }

  /* (2027-01-01, kullanıcı: "ne kadar uygulama yüklüyse ilgili kısa ve uzun açıklamalarını, yenilikler dahil olacak şekilde ekle")
     Hazır metinler aciklamalar.json'da (uygulamaların kodundan çıkarıldı). Seçilenler TASLAĞA yazılır, yayını yönetici "Yayınla" ile yapar.
     Yalnızca kısa/uzun açıklama, özellikler ve yenilikler değişir; sürüm numarası ve sürüm geçmişine dokunulmaz (2026-11-29 kararı). */
  async function aciklamaDoldur() {
    let H; loading(true, "Metinler alınıyor…");
    try { const r = await fetch("aciklamalar.json?k=" + Date.now(), { cache: "no-store" }); if (!r.ok) throw new Error("Dosya okunamadı (" + r.status + ")"); H = (await r.json()).uygulamalar; }
    catch (e) { loading(false); return alertErr("Açıklamalar alınamadı", e.message); }
    loading(false);
    const sade = (v) => String(v || "").toLocaleLowerCase("tr").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/ı/g, "i").replace(/[^a-z0-9]/g, "");
    const bul = (a) => H[a.id] || Object.values(H).find((h) => (h.paket && h.paket === a.paket) || sade(h.ad) === sade(a.name));
    const ayni = (a, h) => a.short === h.short && a.description === h.description && a.whatsNew.join("\n") === h.whatsNew.join("\n") && a.features.join("\n") === h.features.join("\n");
    const hepsi = db.apps.map((a) => ({ a, h: bul(a) })), var_ = hepsi.filter((x) => x.h && !ayni(x.a, x.h)), yok = hepsi.filter((x) => !x.h).map((x) => x.a.name), tamam = hepsi.filter((x) => x.h && ayni(x.a, x.h)).length;
    if (!var_.length) return dialog({ icon: "✓", title: "Doldurulacak uygulama yok", message: (tamam ? tamam + " uygulamanın açıklaması zaten güncel." : "Hazır metni olan uygulama bulunamadı.") + (yok.length ? "\nMetni olmayanlar: " + yok.join(", ") : ""), type: "ok" });
    const m = modal(`<h3>Açıklamaları doldur</h3><p>Seçtiklerinin kısa ve uzun açıklaması, özellikleri ve yenilikleri değişir. Yayınlayana kadar kullanıcılar görmez.</p>
      <div style="max-height:52vh;overflow:auto;margin-top:8px">${var_.map((x, i) => `<div style="padding:12px 0;border-top:1px solid var(--line)"><label class="switch" style="padding:0"><span><b>${esc(x.a.name)}</b></span><input type="checkbox" data-i="${i}" checked><i></i></label>
        <p class="help" style="margin:4px 0 0">${esc(x.h.short)}</p><details style="margin-top:6px"><summary class="help" style="cursor:pointer">Tamamını oku</summary><p style="white-space:pre-line;font-size:14px;margin:8px 0">${esc(x.h.description)}</p><b style="font-size:14px">Yenilikler</b><ul style="margin:6px 0 0;padding-left:20px;font-size:14px">${x.h.whatsNew.map((v) => `<li>${esc(v)}</li>`).join("")}</ul></details></div>`).join("")}</div>
      ${yok.length ? `<p class="help">Hazır metni olmayanlar: ${esc(yok.join(", "))}</p>` : ""}
      <div class="row" style="margin-top:12px"><button class="btn ghost" data-c>Vazgeç</button><button class="btn primary" data-o>Taslağa yaz</button></div>`);
    $("[data-c]", m.el).onclick = m.close;
    $("[data-o]", m.el).onclick = () => {
      const sec = $$("[data-i]", m.el).filter((c) => c.checked).map((c) => var_[+c.dataset.i]); if (!sec.length) return toast("Uygulama seçmedin", "warn");
      sec.forEach(({ a, h }) => { a.short = h.short; a.description = h.description; a.features = h.features.slice(); a.whatsNew = h.whatsNew.slice(); });
      m.close(); if (save(sec.length + " uygulamanın açıklaması yazıldı")) apps();
    };
  }

  /* ================== KİŞİLER (davetler + istatistik) ================== */
  let peopleTab = "davet";
  function people(soft) {
    setTab("kisiler");
    const inv = Object.entries(live.invites).filter(([, x]) => x).sort(([, x], [, y]) => (y.created || 0) - (x.created || 0));
    const devs = Object.entries(live.devs).filter(([, x]) => x).sort(([, x], [, y]) => (y.created || 0) - (x.created || 0));
    view.innerHTML = html`<div class="view"><div class="sec-h" style="margin-top:14px"><h2>Kişiler</h2></div>
      <div class="chips" style="padding-top:0"><button class="chip ${peopleTab === "davet" ? "on" : ""}" data-pt="davet">Davetliler<span class="n">${inv.length}</span></button><button class="chip ${peopleTab === "gel" ? "on" : ""}" data-pt="gel">Geliştiriciler<span class="n">${devs.length}</span></button><button class="chip ${peopleTab === "aktif" ? "on" : ""}" data-pt="aktif">Aktif ve istatistik<span class="n">${aktifSay()}</span></button></div>
      ${peopleTab === "aktif" ? raw(aktifHtml()) : peopleTab === "davet" ? html`<p class="help" style="margin:4px 0 14px">Herkese ayrı bir davet bağlantısı ver. Test sürümlerini yalnızca <b>Test erişimi</b>'nden seçtiğin kişiler görür.</p>
        <button class="btn primary block" id="newInv">${raw(I.plus)}Yeni davet oluştur</button>
        <div style="margin-top:14px">${inv.length ? inv.map(([code, x]) => personCard(code, x)) : html`<div class="empty"><div class="em">${raw(I.users)}</div><h3>Henüz davet yok</h3><p>İlk davet bağlantısını oluştur ve paylaş.</p></div>`}</div>`
      : html`<p class="help" style="margin:4px 0 14px">Geliştiriciler kendi uygulamalarını yükler ve düzenler; başka hiçbir şey göremez. Gönderdikleri onay beklemeden mağazaya girer; <b>Uygulamalar</b> sekmesinden yayından kaldırabilir ya da silebilirsin.</p>
        <button class="btn primary block" id="newDev">${raw(I.plus)}Yeni geliştirici</button>
        <div style="margin-top:14px">${devs.length ? devs.map(([code, x]) => devCard(code, x)) : html`<div class="empty"><div class="em">${raw(I.users)}</div><h3>Henüz geliştirici yok</h3><p>Bir geliştirici ekle, bağlantısını ona gönder.</p></div>`}</div>`}</div>`.s;
    $$("[data-pt]").forEach((b) => b.onclick = () => { peopleTab = b.dataset.pt; people(true); });
    clearInterval(aktifSaat);
    if (peopleTab === "aktif") { bindAktif(); aktifSaat = setInterval(async () => { if (location.hash !== "#/kisiler" || peopleTab !== "aktif") return clearInterval(aktifSaat); await loadLive(["members", "events"]); people(true); }, 30000); }
    else if (peopleTab === "davet") { $("#newInv").onclick = newInvite; $$("[data-code]").forEach((c) => bindPerson(c, c.dataset.code)); }
    else { $("#newDev").onclick = newDev; $$("[data-dcode]").forEach((c) => bindDev(c, c.dataset.dcode)); }
    if (!soft) scrollTo(0, 0);
  }
  /* ---------- aktif kullanıcılar ve istatistik (2026-12-09, kullanıcı: "Yönetici aktif kullanıcıları görebilir ve çeşitli
     istatistikleri detaylı bir şekilde kontrol edebilir") ----------
     Kaynak: members/<cihaz> (son görülme, ilk görülme, açılış sayısı, gün gün giriş, dakikalık nabızla süre, açtığı uygulama sayfaları,
     mağaza APK'sı mı site mi) ve events/dl (indirmeler). Sekme açıkken 30 sn'de bir yenilenir. */
  let aktifSaat = 0, aktifSira = "son";
  const AKTIF_MS = 3 * 60e3;
  const uyeler = () => Object.entries(live.members).filter(([, m]) => m && m.code).map(([uid, m]) => Object.assign({ uid }, m));
  const aktifSay = () => uyeler().filter((m) => m.last > Date.now() - AKTIF_MS).length;
  const gunK = (t) => { const d = new Date(t); return d.getFullYear() + String(d.getMonth() + 1).padStart(2, "0") + String(d.getDate()).padStart(2, "0"); };
  const kisiAdi = (m) => m.ad || (live.invites[m.code] || {}).name || m.name || "Adsız";
  const sureYaz = (sn) => { sn = Math.round(sn || 0); if (sn < 60) return "1 dk'dan az"; const dk = Math.round(sn / 60); return dk < 60 ? dk + " dk" : Math.floor(dk / 60) + " sa " + (dk % 60) + " dk"; };
  const cihazTuru = (ua) => /iPhone|iPad/.test(ua || "") ? "iPhone/iPad" : /Android/.test(ua || "") ? "Android" : /Windows|Macintosh|Linux|CrOS/.test(ua || "") ? "Bilgisayar" : "Diğer";
  function cubuk(liste, renk) {
    const mx = Math.max(1, ...liste.map((x) => x.v));
    return `<div style="display:flex;align-items:flex-end;gap:4px;height:120px;margin-top:8px">${liste.map((x) => `<div title="${esc(x.l)}: ${x.v}" style="flex:1;display:flex;flex-direction:column;align-items:center;justify-content:flex-end;height:100%;min-width:0"><small style="font-size:10.5px;color:var(--mut)">${x.v || ""}</small><div style="width:100%;border-radius:5px 5px 2px 2px;background:${renk};height:${Math.max(x.v ? 4 : 1, Math.round((x.v / mx) * 92))}px;opacity:${x.v ? 1 : .25}"></div><small style="font-size:9.5px;color:var(--mut);margin-top:3px;white-space:nowrap">${esc(x.k)}</small></div>`).join("")}</div>`;
  }
  function yatay(liste) {
    const mx = Math.max(1, ...liste.map((x) => x.v));
    return liste.map((x) => `<div style="margin:8px 0"><div style="display:flex;justify-content:space-between;gap:8px;font-size:13.5px"><span>${esc(x.l)}</span><b>${fmtNum(x.v)}</b></div><div style="height:7px;border-radius:4px;background:var(--glass);margin-top:4px;overflow:hidden"><div style="height:100%;width:${Math.round((x.v / mx) * 100)}%;background:var(--acc,#6c8cff);border-radius:4px"></div></div></div>`).join("") || '<p class="help" style="margin:0">Henüz veri yok.</p>';
  }
  function aktifHtml() {
    const now = Date.now(), U = uyeler(), gun = 864e5;
    const say = (ms) => U.filter((m) => m.last > now - ms).length;
    const bugun = gunK(now), kisiler = new Set(U.map((m) => m.code)).size;
    const son14 = Array.from({ length: 14 }, (_, i) => { const t = now - (13 - i) * gun, k = gunK(t), d = new Date(t); return { k: i === 13 ? "bgn" : String(d.getDate()), l: d.toLocaleDateString("tr-TR"), v: U.filter((m) => (m.gun || {})[k] || gunK(m.last || 0) === k).length, gk: k }; });
    const ev = evList(), dl14 = son14.map((x) => ({ k: x.k, l: x.l, v: ev.filter((e) => gunK(e.t) === x.gk).length }));
    const gor = {}; U.forEach((m) => Object.entries(m.gor || {}).forEach(([id, n]) => (gor[id] = (gor[id] || 0) + (+n || 0))));
    const dlA = {}; ev.forEach((e) => (dlA[e.app] = (dlA[e.app] || 0) + 1));
    const cih = {}; U.forEach((m) => { const c = cihazTuru(m.ua) + (m.uyg && m.uyg.startsWith("apk") ? " · mağaza uygulaması" : " · tarayıcı"); cih[c] = (cih[c] || 0) + 1; });
    const toplamSure = U.reduce((t, m) => t + (+m.sure || 0), 0), toplamOt = U.reduce((t, m) => t + (+m.oturum || 0), 0);
    const sirala = { son: (a, b) => (b.last || 0) - (a.last || 0), sure: (a, b) => (b.sure || 0) - (a.sure || 0), oturum: (a, b) => (b.oturum || 0) - (a.oturum || 0), indirme: (a, b) => Object.keys(b.dl || {}).length - Object.keys(a.dl || {}).length }[aktifSira];
    const kart = (m) => {
      const on = m.last > now - AKTIF_MS, iv = live.invites[m.code] || {}, dls = Object.entries(m.dl || {}), gorL = Object.entries(m.gor || {}).sort((a, b) => b[1] - a[1]).slice(0, 4);
      const gunSay = Object.keys(m.gun || {}).length;
      return `<div class="form-sec glass" style="padding:14px 16px">
        <div style="display:flex;align-items:center;gap:9px;flex-wrap:wrap"><i style="width:10px;height:10px;border-radius:50%;flex:none;background:${on ? "#3ddc84" : "rgba(255,255,255,.22)"};${on ? "box-shadow:0 0 0 4px rgba(61,220,132,.18)" : ""}"></i>
          <b style="font-size:15.5px">${esc(kisiAdi(m))}</b>${iv.name && m.ad && nk(iv.name) !== nk(m.ad) ? `<span class="help" style="margin:0">davet: ${esc(iv.name)}</span>` : ""}${on ? '<span class="badge new">ŞU AN AKTİF</span>' : ""}${iv.active === false ? '<span class="badge hid">ERİŞİM KAPALI</span>' : ""}</div>
        <p class="help" style="margin:6px 0 0">${on ? "Şu an mağazada" : "Son görülme " + (ago(m.last) || "—")}${m.son ? " · son baktığı: " + esc(appName(m.son)) : ""}</p>
        <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(92px,1fr));gap:8px;margin-top:10px">
          ${[["Açılış", fmtNum(+m.oturum || 0)], ["Süre", sureYaz(m.sure)], ["Gün", gunSay || 1], ["İndirme", dls.length], ["İlk giriş", m.ilk ? fmtDate(m.ilk) : "—"]].map(([k, v]) => `<div style="background:var(--glass);border:1px solid var(--line);border-radius:12px;padding:8px 10px"><small style="color:var(--mut);font-size:11.5px">${k}</small><div style="font-weight:800;font-size:14px;margin-top:2px">${v}</div></div>`).join("")}</div>
        <p class="help" style="margin:9px 0 0">${esc(cihazTuru(m.ua))}${shortUa(m.ua) && shortUa(m.ua) !== cihazTuru(m.ua) ? " · " + esc(shortUa(m.ua)) : ""} · ${m.uyg ? esc(m.uyg.startsWith("apk") ? "mağaza uygulaması " + m.uyg.slice(4) : "tarayıcı") : "—"} · kod ${esc(m.code)}</p>
        ${gorL.length ? `<p class="help" style="margin:5px 0 0">En çok baktığı: ${gorL.map(([id, n]) => esc(appName(id)) + " (" + n + ")").join(", ")}</p>` : ""}
        ${dls.length ? `<p class="help" style="margin:5px 0 0">İndirdikleri: ${dls.map(([id, d]) => esc(appName(id)) + " v" + esc(d.v || "") + (d.beta ? " (test)" : "")).join(", ")}</p>` : ""}</div>`;
    };
    const aktifler = U.filter((m) => m.last > now - AKTIF_MS).sort(sirala);
    return `<div class="kpis" style="margin-top:6px">
        <div class="kpi glass"><span>Şu an aktif</span><b style="color:#3ddc84">${say(AKTIF_MS)}</b><small>son 3 dakikada</small></div>
        <div class="kpi glass"><span>Bugün</span><b>${U.filter((m) => (m.gun || {})[bugun] || gunK(m.last || 0) === bugun).length}</b><small>cihaz girdi</small></div>
        <div class="kpi glass"><span>7 gün</span><b>${say(7 * gun)}</b><small>30 günde ${say(30 * gun)}</small></div>
        <div class="kpi glass"><span>Toplam</span><b>${kisiler}</b><small>kişi · ${U.length} cihaz</small></div>
        <div class="kpi glass"><span>Açılış</span><b>${fmtNum(toplamOt)}</b><small>toplam</small></div>
        <div class="kpi glass"><span>Kullanım</span><b style="font-size:20px">${sureYaz(toplamSure)}</b><small>toplam süre</small></div></div>
      <section class="sec"><div class="sec-h"><h2>Şu an aktif</h2><span>30 sn'de bir yenilenir</span></div>
        ${aktifler.length ? aktifler.map(kart).join("") : '<div class="empty glass" style="padding:18px"><p style="margin:0">Şu an mağazada kimse yok.</p></div>'}</section>
      <section class="sec"><div class="sec-h"><h2>Günlük giriş</h2><span>son 14 gün · cihaz</span></div><div class="form-sec glass">${cubuk(son14, "#3ddc84")}</div></section>
      <section class="sec"><div class="sec-h"><h2>Günlük indirme</h2><span>son 14 gün</span></div><div class="form-sec glass">${cubuk(dl14, "var(--acc,#6c8cff)")}</div></section>
      <section class="sec"><div class="sec-h"><h2>En çok bakılan</h2><span>uygulama sayfası</span></div><div class="form-sec glass">${yatay(Object.entries(gor).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([id, v]) => ({ l: appName(id), v })))}</div></section>
      <section class="sec"><div class="sec-h"><h2>En çok indirilen</h2><span>tüm indirmeler</span></div><div class="form-sec glass">${yatay(Object.entries(dlA).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([id, v]) => ({ l: appName(id), v })))}</div></section>
      <section class="sec"><div class="sec-h"><h2>Cihazlar</h2><span>nereden giriyorlar</span></div><div class="form-sec glass">${yatay(Object.entries(cih).sort((a, b) => b[1] - a[1]).map(([l, v]) => ({ l, v })))}</div></section>
      <section class="sec"><div class="sec-h"><h2>Tüm kullanıcılar</h2><span>${U.length} cihaz</span></div>
        <div class="chips" style="padding-top:0">${[["son", "Son görülme"], ["sure", "Süre"], ["oturum", "Açılış"], ["indirme", "İndirme"]].map(([k, l]) => `<button class="chip ${aktifSira === k ? "on" : ""}" data-sira="${k}">${l}</button>`).join("")}</div>
        ${U.length ? U.sort(sirala).map(kart).join("") : '<div class="empty glass" style="padding:18px"><p style="margin:0">Henüz mağazaya giren olmadı.</p></div>'}</section>`;
  }
  function bindAktif() { $$("[data-sira]").forEach((b) => b.onclick = () => { aktifSira = b.dataset.sira; people(true); }); }
  /* ---------- geliştiriciler ---------- */
  const devUrl = (code) => C.siteUrl + "gelistirici.html?g=" + code;
  function devCard(code, x) {
    const apps = Object.keys(live.gapps[code] || {});
    return html`<div class="form-sec glass" data-dcode="${code}" style="${x.active ? "" : "opacity:.6"}">
      <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap"><b style="font-size:16px">${x.name || "İsimsiz"}</b>${x.active ? raw('<span class="badge new">AKTİF</span>') : raw('<span class="badge hid">KAPALI</span>')}</div>
      <p class="help" style="margin:6px 0 0">${apps.length ? apps.length + " uygulama gönderdi" : "Henüz uygulama göndermedi"} · kod ${code}</p>
      <div class="rowbtns"><button class="btn ghost sm" data-dlink>${raw(I.share)}Bağlantı</button><button class="btn ${x.active ? "danger" : "ok"} sm" data-dact>${x.active ? "Erişimi kapat" : "Erişimi aç"}</button><button class="btn danger sm" data-drm>${raw(I.trash)}Sil</button></div></div>`;
  }
  function bindDev(el, code) {
    const x = live.devs[code];
    $("[data-dlink]", el).onclick = () => showLink(devUrl(code), (x.name || "Geliştirici") + " için geliştirici bağlantısı", "Bu bağlantıyla yalnızca kendi uygulamalarını yükleyip düzenleyebilir. Kod: " + code);
    $("[data-dact]", el).onclick = async () => { try { await FB.set(`gelistirici/${code}/active`, !x.active); toast(x.active ? "Erişim kapatıldı" : "Erişim açıldı", "ok"); await loadLive(["devs"]); } catch (e) { alertErr("Kaydedilemedi", e.message); } };
    $("[data-drm]", el).onclick = async () => {
      if (!(await confirmDlg(`${x.name || "Geliştirici"} silinsin mi?`, "Kodu geçersiz olur ve gönderdiği başvurular silinir. Mağazaya alınmış uygulamalar katalogda kalır.", "Sil", true))) return;
      try { await FB.remove("gelistirici/" + code); await FB.remove("gapps/" + code); toast("Silindi", "ok"); await loadLive(["devs", "gapps"]); } catch (e) { alertErr("Silinemedi", e.message); }
    };
  }
  function newDev() {
    const m = modal(`<h3>Yeni geliştirici</h3><p>Ad mağazada uygulamasının altında “geliştirici” olarak görünür.</p><label class="field"><span>Ad</span><input class="inp" id="dname" maxlength="40" placeholder="Örn. Mehmet Yazılım"></label><div class="row" style="margin-top:12px"><button class="btn ghost" data-c>Vazgeç</button><button class="btn primary" data-o>Oluştur</button></div>`);
    $("#dname", m.el).focus(); $("[data-c]", m.el).onclick = m.close;
    $("[data-o]", m.el).onclick = async () => {
      const name = $("#dname", m.el).value.trim(); if (!name) return toast("Bir ad yaz", "warn"); if (nameClash(name, "gel")) return;
      const code = randCode();
      try { await FB.set("gelistirici/" + code, { name, active: true, created: Date.now() }); m.close(); await loadLive(["devs"]); showLink(devUrl(code), name + " için geliştirici bağlantısı", "Bu bağlantıyla yalnızca kendi uygulamalarını yükleyip düzenleyebilir. Kod: " + code); }
      catch (e) { alertErr("Oluşturulamadı", e.message); }
    };
  }
  function showLink(url, title, text) {
    const m = modal(`<h3>${esc(title)}</h3><p>${esc(text)}</p><div class="qr">${qrSvg(url)}</div><div class="linkbox"><code>${esc(url)}</code><button class="btn sm ghost" data-copy>${I.copy}Kopyala</button></div><div class="row"><button class="btn ghost" data-close>Kapat</button></div>`);
    $("[data-copy]", m.el).onclick = () => copy(url); $("[data-close]", m.el).onclick = m.close;
  }
  /* ---------- kişi bazında test erişimi ---------- */
  function testAccess(code) {
    const x = live.invites[code], betaApps = db.apps.filter((a) => a.beta && !a.adminOnly), on = Object.assign({}, x.test || {});
    if (!betaApps.length) return dialog({ title: "Test sürümü yok", message: "Önce bir uygulamanın düzenleme ekranından test sürümü ekle (test sitesi adresiyle) ve yayınla.", type: "info" });
    const m = modal(`<h3>${esc(x.name || "Kişi")} · test erişimi</h3><p>İşaretlediğin uygulamaların test sürümünü görür; diğerlerini görmez.</p>
      <div class="test-list">${betaApps.map((a) => `<label>${appIcon(a).s}<span><b>${esc(a.name)}</b><small>Test sürümü ${esc(a.beta.version)}</small></span><input type="checkbox" data-ta="${esc(a.id)}" ${on[a.id] === true || x.beta === true ? "checked" : ""}></label>`).join("")}</div>
      <div class="row" style="margin-top:14px"><button class="btn ghost" data-c>Vazgeç</button><button class="btn primary" data-o>Kaydet</button></div>`);
    $("[data-c]", m.el).onclick = m.close;
    $("[data-o]", m.el).onclick = async () => {
      const t = {}; $$("[data-ta]", m.el).forEach((c) => { if (c.checked) t[c.dataset.ta] = true; });
      try { await FB.set(`invites/${code}/test`, Object.keys(t).length ? t : null); if (x.beta) await FB.set(`invites/${code}/beta`, null); m.close(); toast("Test erişimi kaydedildi", "ok"); await loadLive(["invites"]); }
      catch (e) { alertErr("Kaydedilemedi", e.message); }
    };
  }
  /* (2026-11-28) Davetli (mağazaya giriş) adı ile geliştirici adları birbirinden farklı olmalı */
  const nk = (v) => String(v || "").toLocaleLowerCase("tr").replace(/\s+/g, " ").trim();
  const devNames = () => [db.store.owner, ...db.apps.map((a) => a.devName), ...Object.values(live.devs).map((d) => d && d.name), ...Object.values(live.gapps).flatMap((g) => Object.values(g || {}).map((a) => a && a.devName))].filter(Boolean);
  const invNames = () => Object.values(live.invites).map((x) => x && x.name).filter(Boolean);
  function nameClash(name, kind) {
    const n = nk(name); if (!n) return false;
    const list = kind === "davet" ? devNames() : invNames();
    if (!list.some((v) => nk(v) === n)) return false;
    alertErr("Bu ad kullanılamaz", kind === "davet" ? `“${name}” geliştirici adı olarak kullanılıyor. Mağazaya giriş (davetli) adı farklı olmalı.` : `“${name}” bir davetlinin giriş adı. Geliştirici adı farklı olmalı.`);
    return true;
  }
  function personCard(code, x) {
    const ms = membersOf(code), last = Math.max(0, ...ms.map((m) => m.last || 0));
    const dls = {}; ms.forEach((m) => Object.entries(m.dl || {}).forEach(([id, d]) => { if (!dls[id] || dls[id].t < d.t) dls[id] = d; }));
    const dev = [...new Set(ms.map((m) => shortUa(m.ua)).filter(Boolean))].join(", ");
    return html`<div class="form-sec glass" data-code="${code}" style="${x.active ? "" : "opacity:.6"}">
      <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap"><b style="font-size:16px">${x.name || "İsimsiz"}</b>${(() => { const a = [...new Set(ms.map((m) => m.ad).filter((v) => v && nk(v) !== nk(x.name)))]; return a.length ? raw(`<span class="help" style="margin:0">yazdığı ad: ${esc(a.join(", "))}</span>`) : ""; })()}${devNames().some((v) => nk(v) === nk(x.name)) ? raw('<span class="badge hid">AD GELİŞTİRİCİYLE AYNI</span>') : ""}
        ${x.active ? raw('<span class="badge new">AKTİF</span>') : raw('<span class="badge hid">İPTAL</span>')}${x.beta ? raw('<span class="badge beta">TÜM TESTLER</span>') : Object.keys(x.test || {}).length ? raw(`<span class="badge beta">${Object.keys(x.test).length} TEST</span>`) : ""}</div>
      <p class="help" style="margin:6px 0 0">${ms.length ? `${ms.length} cihaz · son giriş ${ago(last) || "—"}${dev ? " · " + dev : ""}` : "Henüz bağlantıyı açmadı"}</p>
      ${Object.keys(dls).length ? html`<div style="margin-top:8px;display:flex;flex-wrap:wrap;gap:6px">${Object.entries(dls).map(([id, d]) => { const cur = appCur(id), oldv = !d.beta && cur && d.v !== cur; return html`<span class="chip" style="min-height:30px;font-size:12.5px;${oldv ? "color:var(--warn);border-color:rgba(255,192,72,.35)" : ""}">${appName(id)} v${d.v}${d.beta ? " (test)" : ""}${oldv ? " · eski" : ""}</span>`; })}</div>` : ""}
      <div class="rowbtns"><button class="btn ghost sm" data-link>${raw(I.share)}Bağlantı</button>
        <button class="btn ghost sm" data-beta>${raw(I.flask)}Test erişimi</button>
        <button class="btn ${x.active ? "danger" : "ok"} sm" data-act>${x.active ? "Erişimi kapat" : "Erişimi aç"}</button>
        <button class="btn ghost sm" data-ren>${raw(I.edit)}Ad</button>
        <button class="btn danger sm" data-rm aria-label="Sil">${raw(I.trash)}Sil</button></div></div>`;
  }
  function bindPerson(el, code) {
    const x = live.invites[code];
    $("[data-link]", el).onclick = () => showInvite(code, x.name);
    $("[data-beta]", el).onclick = () => testAccess(code);
    $("[data-act]", el).onclick = async () => {
      if (x.active && !(await confirmDlg(`${x.name || "Bu kişi"} için erişim kapatılsın mı?`, "Mağazayı açamaz; yorum ve hata bildirimi gönderemez. İstersen sonra tekrar açabilirsin.", "Erişimi kapat", true))) return;
      await upd(`invites/${code}/active`, !x.active, x.active ? "Erişim kapatıldı" : "Erişim açıldı");
    };
    $("[data-ren]", el).onclick = () => {
      const m = modal(`<h3>Ad değiştir</h3><input class="inp" id="nn" maxlength="40" value="${esc(x.name || "")}"><div class="row" style="margin-top:12px"><button class="btn ghost" data-c>Vazgeç</button><button class="btn primary" data-o>Kaydet</button></div>`);
      $("[data-c]", m.el).onclick = m.close; $("[data-o]", m.el).onclick = async () => { const v = $("#nn", m.el).value.trim() || "İsimsiz"; if (nameClash(v, "davet")) return; m.close(); await upd(`invites/${code}/name`, v, "Ad değiştirildi"); people(true); };
    };
    $("[data-rm]", el).onclick = async () => {
      if (!(await confirmDlg(`${x.name || "Davet"} silinsin mi?`, "Davet bağlantısı tamamen geçersiz olur ve kayıtlarından kaldırılır.", "Sil", true))) return;
      loading(true, "Siliniyor…");
      try { await FB.remove("invites/" + code); for (const m of membersOf(code)) { await FB.remove("members/" + m.uid).catch(() => {}); await FB.remove("claims/" + m.uid).catch(() => {}); } loading(false); toast("Davet silindi", "ok"); await loadLive(["invites", "members", "claims"]); }
      catch (e) { loading(false); alertErr("Silinemedi", e.message); }
    };
  }
  async function upd(path, val, msg) {
    try { await FB.set(path, val); toast(msg, "ok"); await loadLive(["invites"]); } catch (e) { alertErr("Kaydedilemedi", e.message); }
  }
  function newInvite() {
    const m = modal(`<h3>Yeni davet</h3><p>Kimi davet ediyorsun? Ad sadece sana görünür ve yorumlarında yazar.</p>
      <label class="field"><span>Ad</span><input class="inp" id="iname" maxlength="40" placeholder="Örn. Ahmet"></label>
      <div class="row" style="margin-top:12px"><button class="btn ghost" data-c>Vazgeç</button><button class="btn primary" data-o>Oluştur</button></div>`);
    $("#iname", m.el).focus();
    $("[data-c]", m.el).onclick = m.close;
    $("[data-o]", m.el).onclick = async () => {
      const name = $("#iname", m.el).value.trim(); if (!name) return toast("Bir ad yaz", "warn"); if (nameClash(name, "davet")) return;
      const code = randCode();
      try { await FB.set("invites/" + code, { name, active: true, created: Date.now() }); m.close(); await loadLive(["invites"]); showInvite(code, name); }
      catch (e) { alertErr("Oluşturulamadı", e.message); }
    };
  }
  function showInvite(code, name) {
    const url = inviteUrl(code);
    const m = modal(`<h3>${esc(name || "Davet")} için bağlantı</h3><p>Bu bağlantıyı sadece ${esc(name || "bu kişiye")} gönder. Açtığında mağazaya girer. Kod: <b style="color:var(--txt)">${code}</b></p>
      <div class="qr">${qrSvg(url)}</div><div class="linkbox"><code>${esc(url)}</code><button class="btn sm ghost" data-copy>${I.copy}Kopyala</button></div>
      <div class="row">${navigator.share ? `<button class="btn primary" data-share>${I.share}Paylaş</button>` : ""}<button class="btn ghost" data-close>Kapat</button></div>`);
    $("[data-copy]", m.el).onclick = () => copy(url);
    $("[data-close]", m.el).onclick = m.close;
    const s = $("[data-share]", m.el); if (s) s.onclick = () => navigator.share({ title: db.store.name, text: `${name || ""}, uygulama mağazama davetlisin:`, url }).catch(() => {});
  }

  /* ================== MESAJLAR (hata bildirimleri, yorumlar, duyurular) ================== */
  let msgTab = "hata";
  function messages(soft) {
    setTab("mesajlar");
    const seg = (k, l, n) => html`<button class="chip ${msgTab === k ? "on" : ""}" data-seg="${k}">${l}${n != null ? raw(`<span class="n">${n}</span>`) : ""}</button>`;
    const open = Object.values(live.reports).filter((r) => r && !r.done).length;
    const revN = Object.values(live.reviews).reduce((s, x) => s + Object.keys(x || {}).length, 0);
    view.innerHTML = html`<div class="view"><div class="sec-h" style="margin-top:14px"><h2>Mesajlar</h2></div>
      <div class="chips" style="padding-top:0">${seg("hata", "Hata bildirimleri", open)}${seg("yorum", "Yorumlar", revN)}${seg("duyuru", "Duyuru gönder")}</div>
      <div id="msgBody" style="margin-top:12px"></div></div>`.s;
    $$("[data-seg]").forEach((b) => b.onclick = () => { msgTab = b.dataset.seg; messages(true); });
    ({ hata: reportsView, yorum: reviewsView, duyuru: announceView })[msgTab]($("#msgBody"));
    if (!soft) scrollTo(0, 0);
  }
  function reportsView(box) {
    const list = Object.entries(live.reports).filter(([, r]) => r).sort(([, x], [, y]) => (x.done - y.done) || (y.t - x.t));
    if (!list.length) { box.innerHTML = html`<div class="empty glass"><div class="em">🐞</div><h3>Hata bildirimi yok</h3><p>Davetliler uygulama sayfasındaki “Hata bildir” düğmesiyle sana yazabilir.</p></div>`.s; return; }
    box.innerHTML = list.map(([id, r]) => html`<div class="form-sec glass" data-rid="${id}" style="${r.done ? "opacity:.6" : ""}">
      <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap"><b>${r.appName || appName(r.app)}</b><span class="chip" style="min-height:24px;font-size:11.5px;padding:0 9px">v${r.v || "?"}</span>${r.done ? raw('<span class="badge new">ÇÖZÜLDÜ</span>') : raw('<span class="badge upd">AÇIK</span>')}</div>
      <p class="help" style="margin:4px 0 8px">${r.name || "Davetli"} · ${ago(r.t)} · ${shortUa(r.ua) || "cihaz bilinmiyor"}</p>
      <p style="margin:0;white-space:pre-line;font-size:14.5px">${r.text}</p>
      ${r.shot ? html`<button data-shot style="margin-top:10px"><img src="${r.shot}" alt="Ekran görüntüsü" style="max-height:200px;border-radius:12px;border:1px solid var(--line)"></button>` : ""}
      <div class="rowbtns"><button class="btn ${r.done ? "ghost" : "ok"} sm" data-done>${r.done ? "Tekrar aç" : "Çözüldü"}</button>
        <button class="btn ghost sm" data-known>Bilinen hatalara ekle</button><button class="btn danger sm" data-rdel>${raw(I.trash)}Sil</button></div></div>`.s).join("");
    $$("[data-rid]", box).forEach((el) => {
      const id = el.dataset.rid, r = live.reports[id];
      $("[data-done]", el).onclick = async () => { try { await FB.set(`reports/${id}/done`, !r.done); r.done = !r.done; updateBadge(); messages(true); } catch (e) { alertErr("Kaydedilemedi", e.message); } };
      $("[data-rdel]", el).onclick = async () => { if (!(await confirmDlg("Bildirim silinsin mi?", "Bu hata bildirimi kalıcı olarak silinir.", "Sil", true))) return; try { await FB.remove("reports/" + id); delete live.reports[id]; updateBadge(); messages(true); } catch (e) { alertErr("Silinemedi", e.message); } };
      $("[data-known]", el).onclick = () => {
        const a = db.apps.find((x) => x.id === r.app); if (!a) return alertErr("Uygulama bulunamadı", "Bu uygulama katalogda yok.");
        const m = modal(`<h3>Bilinen hatalara ekle</h3><p>${esc(a.name)} sayfasında “Bilinen hatalar” altında görünür. Kısaltıp düzenleyebilirsin.</p><textarea class="inp sm" id="kt" maxlength="200">${esc(r.text.split("\n")[0].slice(0, 200))}</textarea><div class="row" style="margin-top:12px"><button class="btn ghost" data-c>Vazgeç</button><button class="btn primary" data-o>Ekle</button></div>`);
        $("[data-c]", m.el).onclick = m.close;
        $("[data-o]", m.el).onclick = () => { const v = $("#kt", m.el).value.trim(); if (!v) return; a.knownIssues = [...a.knownIssues, v]; m.close(); save(`${a.name}: bilinen hatalara eklendi`); };
      };
      const sh = $("[data-shot]", el); if (sh) sh.onclick = () => { const lb = document.createElement("div"); lb.className = "lightbox"; lb.innerHTML = `<img src="${esc(r.shot)}" alt="">`; lb.onclick = () => lb.remove(); document.body.append(lb); };
    });
  }
  function reviewsView(box) {
    const rows = []; Object.entries(live.reviews).forEach(([app, us]) => Object.entries(us || {}).forEach(([uid, x]) => x && rows.push(Object.assign({ app, uid }, x))));
    rows.sort((x, y) => (y.t || 0) - (x.t || 0));
    if (!rows.length) { box.innerHTML = html`<div class="empty glass"><div class="em">⭐</div><h3>Henüz yorum yok</h3><p>Davetliler uygulama sayfasından puan verip yorum yazabilir.</p></div>`.s; return; }
    box.innerHTML = rows.map((x, i) => html`<div class="review" data-i="${i}"><div class="h">${raw(starsHtml(x.stars))}<b>${appName(x.app)}</b><small>${ago(x.t)}</small></div>
      <p style="color:var(--mut);margin-top:4px;font-size:13px">${x.name || "Davetli"}${x.v ? " · v" + x.v : ""}</p>${x.text ? html`<p>${x.text}</p>` : ""}
      <div class="rowbtns" style="margin-top:8px"><button class="btn danger sm" data-del>${raw(I.trash)}Yorumu sil</button></div></div>`.s).join("");
    $$("[data-i]", box).forEach((el) => { const x = rows[+el.dataset.i]; $("[data-del]", el).onclick = async () => { if (!(await confirmDlg("Yorum silinsin mi?", "Bu yorum mağazadan kaldırılır.", "Sil", true))) return; try { await FB.remove(`reviews/${x.app}/${x.uid}`); delete live.reviews[x.app][x.uid]; messages(true); } catch (e) { alertErr("Silinemedi", e.message); } }; });
  }
  function announceView(box) {
    const q = Object.entries(live.queue).filter(([, x]) => x).sort(([, x], [, y]) => (y.t || 0) - (x.t || 0)).slice(0, 12);
    const st = (x) => x.durum === "gonderildi" ? `✓ ${x.gonderilen || 0}/${x.hedef_sayisi || 0} telefona gitti${x.hata ? " · " + x.hata.slice(0, 80) : ""}` : x.durum === "hata" ? "✗ " + (x.hata || "hata") : "⏳ sırada (5 dk içinde gider)";
    box.innerHTML = html`<div class="form-sec glass"><h4><em>📣</em>Yeni duyuru</h4>
      <label class="field"><span>Başlık *</span><input class="inp" id="anT" maxlength="80" placeholder="Örn. Hafta sonu yeni oyun geliyor!"></label>
      <label class="field"><span>Mesaj</span><textarea class="inp sm" id="anB" maxlength="300"></textarea></label>
      <div class="cols"><label class="field"><span>İlgili uygulama</span><select class="inp" id="anA"><option value="">— yok —</option>${db.apps.map((a) => html`<option value="${a.id}">${a.name}</option>`)}</select></label>
        <label class="field"><span>Kime</span><select class="inp" id="anH"><option value="hepsi">Tüm davetliler</option><option value="test">Sadece testçiler</option></select></label></div>
      <label class="switch"><span>Telefonlara da bildirim gönder</span><input type="checkbox" id="anP" checked><i></i></label>
      <button class="btn primary block" id="anSend">${raw(I.bell)}Gönder</button>
      <p class="help" style="margin-bottom:0">Duyuru mağazadaki 🔔 kutusunda görünür. Telefon bildirimi yalnızca bildirimleri açmış kişilere gider; gönderim 5 dakika içinde yapılır.</p></div>
      ${q.length ? html`<div class="sec-h" style="margin-top:6px"><h2 style="font-size:16px">Son telefon bildirimleri</h2></div>${q.map(([, x]) => html`<div class="cl-item"><div><b>${x.title}</b><br><small style="color:var(--mut)">${ago(x.t)} · ${x.hedef === "test" ? "testçiler" : "herkes"} · ${st(x)}</small></div></div>`)}` : ""}`.s;
    $("#anSend").onclick = async () => {
      const title = $("#anT").value.trim(), body = $("#anB").value.trim(), app = $("#anA").value, hedef = $("#anH").value;
      if (!title) return toast("Başlık yaz", "warn");
      loading(true, "Gönderiliyor…");
      try {
        const t = Date.now();
        if (hedef === "hepsi") await FB.push("inbox", { title, body, app, t });
        if ($("#anP").checked) await FB.push("pushQueue", { title, body, link: C.siteUrl + (app ? "#/app/" + encodeURIComponent(app) : "#/bildirimler"), hedef, durum: "bekliyor", t });
        loading(false); toast("Duyuru gönderildi", "ok"); await loadLive(["queue"]);
      } catch (e) { loading(false); alertErr("Gönderilemedi", e.message); }
    };
  }

  /* ================== UYGULAMA FORMU ================== */
  function form(id) {
    setTab("uygulamalar"); $("#fab").classList.add("hidden");
    const existing = id ? db.apps.find((a) => a.id === id) : null;
    if (id && !existing) { toast("Uygulama bulunamadı", "err"); location.hash = "#/uygulamalar"; return; }
    const a = existing ? JSON.parse(JSON.stringify(existing)) : D.normApp({ id: "", updated: new Date().toISOString().slice(0, 10), minAndroid: "7.0", requirements: { android: "7.0 ve üzeri" } });
    const prevVersion = existing ? existing.version : null, prevLink = existing ? D.linkOf(existing) : "";
    const lines = (arr) => (arr || []).join("\n");
    const catOpts = [...new Set([...db.categories, a.category].filter(Boolean))];
    const b = a.beta || { version: "", apkUrl: "", webUrl: "", notes: [] };

    view.innerHTML = html`<div class="view"><div class="sec-h" style="margin-top:14px"><h2>${existing ? "Uygulamayı düzenle" : "Yeni uygulama"}</h2><a href="#/uygulamalar" style="color:var(--mut);font-size:13px">Vazgeç</a></div>
    <form id="f" novalidate>
      <section class="form-sec glass"><h4><em>${raw(I.github)}</em>GitHub'dan doldur</h4>
        <p class="help" style="margin-top:0">Depo adını yaz; son sürümdeki APK bağlantısı, sürüm, boyut, tarih ve notlar otomatik dolar. Eski sürümler de geçmişe eklenir.</p>
        <div style="display:flex;gap:8px"><input class="inp" name="ghRepo" value="${a.ghRepo}" placeholder="haykir ya da kullanici/depo" autocapitalize="none" spellcheck="false" style="flex:1;min-width:0"><button type="button" class="btn primary" id="ghFill" style="flex:none">Doldur</button></div>
      </section>

      <section class="form-sec glass"><h4><em>1</em>Temel bilgiler</h4>
        <label class="field"><span>Uygulama adı *</span><input class="inp" name="name" value="${a.name}" required maxlength="60"></label>
        <label class="field"><span>Kimlik (bağlantıda görünür)</span><input class="inp" name="id" value="${a.id}" ${existing ? "readonly" : ""} pattern="[a-z0-9-]+" maxlength="48"><small>${existing ? "Kimlik sonradan değiştirilemez (paylaşılan bağlantılar bozulmasın)." : "Addan otomatik oluşur; sadece küçük harf, rakam ve tire."}</small></label>
        <label class="field"><span>Tür</span><select class="inp" name="kind"><option value="apk" ${a.kind === "apk" ? "selected" : ""}>Android uygulaması (APK)</option><option value="web" ${a.kind === "web" ? "selected" : ""}>Web uygulaması (tarayıcıda açılır)</option></select></label>
        <label class="field"><span>Kısa açıklama *</span><input class="inp" name="short" value="${a.short}" required maxlength="140"><small>Kartlarda görünür, en fazla 140 karakter.</small></label>
        <label class="field"><span>Açıklama</span><textarea class="inp" name="description" rows="5">${a.description}</textarea></label>
        <div class="cols"><label class="field"><span>Kategori</span><select class="inp" name="category">${catOpts.map((c) => html`<option ${c === a.category ? "selected" : ""}>${c}</option>`)}<option value="__new">+ Yeni kategori…</option></select></label>
          <label class="field"><span>Vurgu rengi</span><input class="inp" type="color" name="accent" value="${a.accent}" style="padding:6px;height:48px"></label></div>
        <label class="field"><span>Geliştirici adı (mağazada uygulama adının altında)</span><input class="inp" name="devName" value="${a.devName}" maxlength="40" placeholder="${esc(db.store.owner || db.store.name)}"></label>
        <label class="switch"><span>Mağazada göster</span><input type="checkbox" name="visible" ${a.hidden ? "" : "checked"}><i></i></label>
        <label class="switch"><span>Öne çıkan (ana sayfada büyük kart)</span><input type="checkbox" name="featured" ${a.featured ? "checked" : ""}><i></i></label>
        <label class="switch"><span>Sadece yönetici (yalnızca ben görürüm; güncellemeleri yalnızca Yönetim uygulamasında çıkar)</span><input type="checkbox" name="adminOnly" ${a.adminOnly ? "checked" : ""}><i></i></label>
      </section>

      <section class="form-sec glass"><h4><em>2</em>Görseller</h4>
        <div class="field"><span>İkon (kare, en az 256×256)</span><label class="drop"><input type="file" accept="image/*" data-img="icon"><div class="pv" id="pv-icon">${a.icon ? raw(`<img src="${esc(a.icon)}">`) : raw(I.image)}</div><div><b>İkon yükle</b><small>PNG önerilir, kareye kırpılır</small></div></label></div>
        <div class="field"><span>Kapak görseli (2:1, örn. 1200×600)</span><label class="drop wide"><input type="file" accept="image/*" data-img="cover"><div class="pv" id="pv-cover">${a.cover ? raw(`<img src="${esc(a.cover)}">`) : raw(I.image)}</div><div><b>Kapak yükle</b><small>Detay sayfasının üstünde görünür</small></div></label></div>
        <div class="field"><span>Tanıtım videosu (isteğe bağlı · mağazada ilk sırada görünür)</span><label class="drop"><input type="file" accept="video/*" data-video><div class="pv" id="pv-video">${a.videoPoster ? raw(`<img src="${esc(a.videoPoster)}">`) : raw(I.video)}</div><div><b id="vidTitle">${a.video ? "Videoyu değiştir" : "Video yükle"}</b><small>MP4 önerilir, en fazla 25 MB. Seçince hemen yüklenir.</small></div></label>
          ${raw(`<button type="button" class="btn danger sm${a.video ? "" : " hidden"}" id="vidDel" style="margin-top:8px">${I.trash}Videoyu kaldır</button>`)}</div>
        <div class="field"><span>Ekran görüntüleri (en fazla 8)</span><label class="drop"><input type="file" accept="image/*" multiple data-img="shots"><div class="pv">${raw(I.upload)}</div><div><b>Ekran görüntüsü ekle</b><small>Birden fazla seçebilirsin</small></div></label><div class="thumbs" id="thumbs"></div></div>
      </section>

      <section class="form-sec glass"><h4><em>3</em>Sürüm ve dosya</h4>
        <div class="cols"><label class="field"><span>Sürüm *</span><input class="inp" name="version" value="${a.version}" required maxlength="20" placeholder="1.0.0"></label>
          <label class="field"><span>Güncelleme tarihi</span><input class="inp" type="date" name="updated" value="${(a.updated || "").slice(0, 10)}"></label></div>
        <div data-for="apk">
          <label class="field"><span>APK kaynağı (GitHub) *</span><input class="inp" name="apkUrl" value="${a.kaynak || (D.isPinned(a.apkUrl) ? "" : a.apkUrl)}" inputmode="url" placeholder="https://github.com/…/releases/download/…/Uygulama.apk"><small>GitHub'a yüklenen yeni APK kullanıcılara kendiliğinden gitmez. Kontrol edip “Güncelle”ye basınca o sürüm kullanıcılara açılır.</small></label>
          <div class="cl-item" style="margin:-4px 0 10px"><div><b>Kullanıcılara giden sürüm</b><br><small style="color:var(--mut)" id="pinInfo">${D.isPinned(a.apkUrl) ? "v" + a.version + " · " + fmtDate(a.apkMs || a.updated) + " · " + (a.size || "") : "Henüz sabitlenmedi (kaydedince hazırlanır)"}</small></div></div>
          <div class="rowbtns" style="margin:0 0 14px"><button type="button" class="btn ghost sm" id="tryNew">${raw(I.dl)}Yeni sürümü dene</button><button type="button" class="btn ok sm" id="pinNow">${raw(I.cloud)}Güncelle</button><button type="button" class="btn ghost sm" id="fetchRel">Boyutu GitHub'dan al</button></div>
          <label class="field"><span>Android paket adı</span><input class="inp" name="paket" value="${a.paket}" placeholder="com.azat.haykir" autocapitalize="none" spellcheck="false"><small>Mağaza uygulaması bununla telefonda kurulu olup olmadığını ve güncel olup olmadığını anlar; diğer uygulamaların “Güncelleme var” ekranı da bununla buraya yönlendirir. “GitHub'dan doldur” çoğu zaman kendisi bulur.</small></label>
          <div class="cols c3"><label class="field"><span>Boyut</span><input class="inp" name="size" value="${a.size}" placeholder="12 MB"></label>
            <label class="field"><span>Min. Android</span><input class="inp" name="minAndroid" value="${a.minAndroid}" placeholder="7.0"></label>
            <label class="field"><span>Ek indirme</span><input class="inp" type="number" min="0" name="downloads" value="${a.downloads}"></label></div>
          <small class="help">"Ek indirme": GitHub dışındaki indirmeleri elle eklemek içindir; GitHub'ın saydıkları otomatik eklenir.</small>
        </div>
        <div data-for="web"><label class="field"><span>Web adresi *</span><input class="inp" name="webUrl" value="${a.webUrl}" inputmode="url" placeholder="https://azataslan065-png.github.io/…/"><small>Davetliler “Aç” düğmesiyle bu adrese gider.</small></label></div>
      </section>

      <section class="form-sec glass"><h4><em>🧪</em>Test sürümü</h4>
        <label class="switch"><span>Bu uygulamanın test sürümü var</span><input type="checkbox" name="hasBeta" ${a.beta ? "checked" : ""}><i></i></label>
        <div id="betaFields">
          <p class="help" style="margin-top:0">Test sürümü yalnızca site üzerinden açılır (uygulama olarak kurulmaz). Kimlerin göreceğini <b>Kişiler → Test erişimi</b>'nden seçersin; testi açılmayan kişi bunu görmez.</p>
          <div class="cols"><label class="field"><span>Test sürümü</span><input class="inp" name="b_version" value="${b.version}" placeholder="1.3.0-test"></label>
            <label class="field"><span>Tarih</span><input class="inp" type="date" name="b_updated" value="${(b.updated || new Date().toISOString().slice(0, 10)).slice(0, 10)}"></label></div>
          <label class="field"><span>Test sitesi adresi</span><input class="inp" name="b_url" value="${b.webUrl}" inputmode="url" placeholder="https://azataslan065-png.github.io/…/test/"></label>
          ${raw(UI.testSureHtml(a.beta))}
          <div id="testDurum"></div>
          <label class="field"><span>Testçilere notlar</span><textarea class="inp sm" name="b_notes" placeholder="Her satıra bir not: neyi denesinler?">${lines(b.notes)}</textarea></label>
          <p class="help">Test sitesinin &lt;head&gt; kısmına bu satır eklenmeli (diğer betiklerden önce). Ekli değilse bağlantıyı bilen herkes test kapandıktan sonra da girebilir; ekliyse test kapanınca “Test sona erdi”, mağaza dışından gelene “Erişim kapalı” çıkar.</p>
          <div class="linkbox"><code id="kapiKod"></code><button type="button" class="btn sm ghost" id="cpKapi">${raw(I.copy)}Kopyala</button></div>
          <p class="help" id="kapiDurum"></p>
          ${a.beta ? raw('<button type="button" class="btn ok block" id="promote">Test sürümünü herkese yayınla</button>') : ""}
        </div>
      </section>

      <section class="form-sec glass"><h4><em>4</em>İçerik</h4>
        <label class="field"><span>Özellikler</span><textarea class="inp" name="features" rows="4" placeholder="Her satıra bir özellik">${lines(a.features)}</textarea></label>
        <label class="field"><span>Yenilikler (bu sürüm)</span><textarea class="inp" name="whatsNew" rows="3" placeholder="Her satıra bir değişiklik">${lines(a.whatsNew)}</textarea><small>Sürüm numarasını değiştirip kaydettiğinde bu liste sürüm geçmişine eklenir; önceki sürümün dosyası da “eski sürümü indir” için saklanır.</small></label>
        <label class="field"><span>Bilinen hatalar</span><textarea class="inp" name="knownIssues" rows="3" placeholder="Her satıra bir hata">${lines(a.knownIssues)}</textarea></label>
      </section>

      <section class="form-sec glass"><h4><em>5</em>Sürüm geçmişi</h4><div id="clList"></div>
        <button type="button" class="btn ghost sm" id="clAdd">${raw(I.plus)}Geçmişe kayıt ekle</button></section>

      <section class="form-sec glass" data-for="apk"><h4><em>6</em>Sistem gereksinimleri</h4>
        <div class="cols c3"><label class="field"><span>Android</span><input class="inp" name="r_android" value="${a.requirements.android}" placeholder="7.0 ve üzeri"></label>
          <label class="field"><span>RAM</span><input class="inp" name="r_ram" value="${a.requirements.ram}" placeholder="2 GB"></label>
          <label class="field"><span>Depolama</span><input class="inp" name="r_storage" value="${a.requirements.storage}" placeholder="50 MB"></label></div>
        <label class="field"><span>İzinler</span><textarea class="inp" name="r_perm" rows="2" placeholder="Her satıra bir izin (Kamera, Mikrofon…)">${lines(a.requirements.permissions)}</textarea></label>
      </section>

      <section class="form-sec glass"><h4><em>⏰</em>Yayın zamanı</h4>
        ${raw(UI.yayinZamanHtml(a.zaman, !published.apps.some((x) => x.id === a.id && !(x.yayin && x.yayin > Date.now()))))}
      </section>

      <div class="form-bar glass">${existing ? raw(`<button type="button" class="btn danger" id="delBtn" style="flex:0 0 46px;padding:0" aria-label="Sil">${I.trash}</button>`) : ""}
        <button type="submit" class="btn ghost" data-mode="save">Kaydet</button>
        <button type="submit" class="btn primary" data-mode="pub">${raw(I.cloud)}Kaydet ve yayınla</button></div>
    </form></div>`.s;

    const f = $("#f"), F = f.elements;
    const kindSync = () => { $$("[data-for]", f).forEach((el) => el.classList.toggle("hidden", el.dataset.for !== F.kind.value)); };
    F.kind.onchange = kindSync; kindSync();
    const betaSync = () => $("#betaFields").classList.toggle("hidden", !F.hasBeta.checked);
    // test erişim kapısı satırı ve test sitesinde ekli olup olmadığı
    const kapiKod = () => `<script src="${C.siteUrl}test-kapisi.js" data-uygulama="${(F.id && F.id.value.trim()) || a.id || "UYGULAMA-KIMLIGI"}"></script>`;
    const kapiBak = async () => {
      $("#kapiKod").textContent = kapiKod(); const d = $("#kapiDurum"), u = F.b_url.value.trim(); d.textContent = "";
      if (!/^https:\/\//.test(u)) return;
      try { const t = await (await fetch(u + (u.includes("?") ? "&" : "?") + "t=" + Date.now(), { cache: "no-store" })).text();
        d.innerHTML = /test-kapisi\.js/.test(t) ? "✅ Test sitesinde erişim kapısı ekli." : "⚠️ Test sitesinde erişim kapısı yok: test kapatılsa da bağlantıyla girilebilir.";
      } catch { d.textContent = ""; }
    };
    $("#cpKapi").onclick = () => copy(kapiKod(), "Satır kopyalandı");
    F.b_url.addEventListener("change", kapiBak); kapiBak();
    F.hasBeta.onchange = betaSync; betaSync();
    UI.testSureBagla(f); UI.yayinZamanBagla(f); testDurumCiz(a);
    if (!existing) F.name.addEventListener("input", () => { if (!F.id.dataset.touched) F.id.value = slug(F.name.value); });
    F.id.addEventListener("input", () => { F.id.dataset.touched = 1; F.id.value = slug(F.id.value); });
    F.category.addEventListener("change", async () => {
      if (F.category.value !== "__new") return;
      const m = modal(`<h3>Yeni kategori</h3><p>Kategori adını yaz.</p><input class="inp" id="nc" maxlength="24"><div class="row" style="margin-top:12px"><button class="btn ghost" data-c>Vazgeç</button><button class="btn primary" data-o>Ekle</button></div>`);
      $("#nc").focus();
      const done = (ok) => { const v = $("#nc").value.trim(); if (ok && v) { if (!db.categories.includes(v)) db.categories.push(v); const o = new Option(v, v, true, true); F.category.insertBefore(o, F.category.lastElementChild); } else F.category.selectedIndex = 0; m.close(); };
      $("[data-c]", m.el).onclick = () => done(false); $("[data-o]", m.el).onclick = () => done(true);
      $("#nc").addEventListener("keydown", (e) => e.key === "Enter" && done(true));
    });
    // görseller
    const drawThumbs = () => { $("#thumbs").innerHTML = a.screenshots.map((s, i) => `<div><img src="${esc(s)}"><button type="button" data-rm="${i}" aria-label="Kaldır">✕</button></div>`).join(""); $$("[data-rm]").forEach((x) => x.onclick = () => { a.screenshots.splice(+x.dataset.rm, 1); drawThumbs(); }); };
    drawThumbs();
    $$("[data-img]", f).forEach((inp) => inp.addEventListener("change", async () => {
      const kind = inp.dataset.img, files = [...inp.files]; inp.value = ""; if (!files.length) return;
      try {
        loading(true, "Görsel hazırlanıyor…");
        if (kind === "icon") { a.icon = await readImage(files[0], { maxW: 256, maxH: 256, type: "image/png", square: true }); $("#pv-icon").innerHTML = `<img src="${a.icon}">`; }
        else if (kind === "cover") { a.cover = await readImage(files[0], { maxW: 1200, maxH: 600, q: .8 }); $("#pv-cover").innerHTML = `<img src="${a.cover}">`; }
        else { const room = 8 - a.screenshots.length; if (room <= 0) throw new Error("En fazla 8 ekran görüntüsü eklenebilir."); for (const fl of files.slice(0, room)) a.screenshots.push(await readImage(fl, { maxW: 1080, maxH: 1080, q: .78 })); drawThumbs(); if (files.length > room) toast("En fazla 8 ekran görüntüsü; fazlası eklenmedi", "warn"); }
        loading(false); toast("Görsel eklendi", "ok", 1400);
      } catch (e) { loading(false); alertErr("Görsel eklenemedi", e.message); }
    }));
    // tanıtım videosu: kapak karesi çıkarılır, dosya hemen GitHub'a yüklenir
    const posterOf = (file) => new Promise((res) => {
      const v = document.createElement("video"), url = URL.createObjectURL(file); v.muted = true; v.playsInline = true; v.preload = "auto"; v.src = url;
      const done = (x) => { URL.revokeObjectURL(url); res(x); };
      v.onloadeddata = () => { v.currentTime = Math.min(1, (v.duration || 2) / 3); };
      v.onseeked = () => { try { const sc = Math.min(1, 1080 / Math.max(v.videoWidth, v.videoHeight)); const c = document.createElement("canvas"); c.width = Math.round(v.videoWidth * sc); c.height = Math.round(v.videoHeight * sc); c.getContext("2d").drawImage(v, 0, 0, c.width, c.height); done(c.toDataURL("image/jpeg", .8)); } catch { done(""); } };
      v.onerror = () => done(""); setTimeout(() => done(""), 8000);
    });
    $("[data-video]", f).addEventListener("change", async (e) => {
      const file = e.target.files[0]; e.target.value = ""; if (!file) return;
      if (file.type && !/^video\//.test(file.type)) return alertErr("Video değil", "Lütfen bir video dosyası seç.");
      if (file.size > 25 * 1048576) return alertErr("Video çok büyük", `Seçilen video ${fmtSize(file.size)}. En fazla 25 MB olabilir; kısaltıp ya da sıkıştırıp tekrar dene.`);
      const vid = existing ? existing.id : slug(F.id.value || F.name.value);
      if (!vid) return alertErr("Önce ad yaz", "Video uygulamanın klasörüne yüklenir; önce uygulama adını yaz.");
      try {
        loading(true, "Video hazırlanıyor…"); const poster = await posterOf(file);
        loading(true, `Video yükleniyor (${fmtSize(file.size)})…`); a.video = await D.uploadVideo(vid, file); a.videoPoster = poster;
        loading(false);
        $("#pv-video").innerHTML = poster ? `<img src="${poster}">` : I.video; $("#vidTitle").textContent = "Videoyu değiştir"; $("#vidDel").classList.remove("hidden");
        toast("Video yüklendi · kaydetmeyi unutma", "ok", 3000);
      } catch (err) { loading(false); alertErr("Video yüklenemedi", err.message); }
    });
    $("#vidDel").onclick = () => { a.video = ""; a.videoPoster = ""; $("#pv-video").innerHTML = I.video; $("#vidTitle").textContent = "Video yükle"; $("#vidDel").classList.add("hidden"); toast("Video kaldırıldı · kaydet", "info"); };
    // sürüm geçmişi
    const drawCl = () => { $("#clList").innerHTML = a.changelog.length ? a.changelog.map((c, i) => `<div class="cl-item"><div><b>v${esc(c.version)}</b> <small style="color:var(--mut)">${esc(fmtDate(c.date))}</small>${c.url ? ' <span class="badge web">DOSYA</span>' : ""}<br>${c.notes.map(esc).join(" · ") || "<i style='color:var(--mut)'>not yok</i>"}</div><button type="button" class="icon-btn" style="width:34px;height:34px;flex:none" data-cl="${i}" aria-label="Sil">${I.trash}</button></div>`).join("") : '<p class="help" style="margin:0 0 10px">Henüz kayıt yok.</p>';
      $$("[data-cl]").forEach((x) => x.onclick = () => { a.changelog.splice(+x.dataset.cl, 1); drawCl(); }); };
    drawCl();
    $("#clAdd").onclick = () => {
      const m = modal(`<h3>Sürüm geçmişine ekle</h3><div class="cols"><label class="field"><span>Sürüm</span><input class="inp" id="cv" value="${esc(F.version.value)}"></label><label class="field"><span>Tarih</span><input class="inp" type="date" id="cd" value="${new Date().toISOString().slice(0, 10)}"></label></div><label class="field"><span>Notlar</span><textarea class="inp sm" id="cn" placeholder="Her satıra bir not"></textarea></label><label class="field"><span>Dosya bağlantısı (isteğe bağlı)</span><input class="inp" id="cu" inputmode="url" placeholder="Bu sürümün APK'sı — “eski sürümü indir” için"></label><div class="row"><button class="btn ghost" data-c>Vazgeç</button><button class="btn primary" data-o>Ekle</button></div>`);
      $("[data-c]", m.el).onclick = m.close;
      $("[data-o]", m.el).onclick = () => { const v = $("#cv").value.trim(); if (!v) return toast("Sürüm gerekli", "err"); a.changelog.unshift({ version: v, date: $("#cd").value, notes: $("#cn").value.split("\n").map((s) => s.trim()).filter(Boolean), url: $("#cu").value.trim() }); a.changelog.sort((x, y) => (y.date || "").localeCompare(x.date || "")); drawCl(); m.close(); };
    };
    $("#tryNew").onclick = () => { const u = F.apkUrl.value.trim(); if (!/^https:\/\//.test(u)) return alertErr("Kaynak yok", "Önce APK kaynağını yaz."); if (Y) { Y.kur(a.id || "__dene", u); toast("Yeni sürüm bu telefona kuruluyor (yalnızca sen)", "info"); } else window.open(u, "_blank", "noopener"); };
    $("#pinNow").onclick = async () => {
      if (!existing) return alertErr("Önce kaydet", "Yeni uygulamada sürüm kaydedince hazırlanır.");
      const u = F.apkUrl.value.trim(); if (!u) return alertErr("Kaynak yok", "Önce APK kaynağını yaz.");
      a.kaynak = u;
      try { await pinApp(a); F.apkUrl.value = a.kaynak; } catch (e) { return alertErr("Güncellenemedi", e.message); }
      F.version.value = a.version; F.size.value = a.size; F.paket.value = a.paket; F.updated.value = a.updated; if (a.minAndroid) F.minAndroid.value = a.minAndroid;
      $("#pinInfo").textContent = "v" + a.version + " · " + fmtDate(a.apkMs) + " · " + (a.size || "") + " · kaydedip yayınlayınca kullanıcılara gider";
      toast("Sürüm hazır · kaydet ve yayınla", "ok", 3500);
    };
    // boyut
    $("#fetchRel").onclick = async () => {
      const url = F.apkUrl.value.trim(); if (!D.parseRelease(url)) return alertErr("GitHub sürüm bağlantısı değil", "Bağlantı github.com/<kullanıcı>/<depo>/releases/download/<etiket>/<dosya>.apk biçiminde olmalı.");
      loading(true, "GitHub'a soruluyor…"); const s = await D.releaseStats(url, { fresh: true }); loading(false);
      if (!s) return alertErr("Bilgi alınamadı", "Sürüm ya da dosya bulunamadı. Bağlantıyı ve sürümün yayınlandığını kontrol et.");
      F.size.value = fmtSize(s.size); if (s.updated) { F.updated.value = s.updated.slice(0, 10); }
      toast(`Boyut ${fmtSize(s.size)} · ${fmtNum(s.downloads)} indirme`, "ok");
    };
    // GitHub'dan doldur
    $("#ghFill").onclick = async () => {
      const repoText = F.ghRepo.value.trim(); if (!repoText) return alertErr("Depo adı gerekli", "Örnek: haykir");
      loading(true, "GitHub'dan alınıyor…");
      let info; try { info = await D.releases(repoText); } catch (e) { loading(false); return alertErr("Alınamadı", e.message); }
      loading(false);
      F.ghRepo.value = `${info.owner}/${info.repo}`;
      if (!F.name.value.trim()) { F.name.value = info.repo.replace(/[-_]+/g, " ").replace(/\b\p{L}/gu, (c) => c.toLocaleUpperCase("tr")); if (!existing && !F.id.dataset.touched) F.id.value = slug(info.repo); }
      if (!F.short.value.trim() && info.description) F.short.value = info.description.slice(0, 140);
      const withApk = info.releases.filter((r) => r.apks.length);
      if (!withApk.length) {
        // (2026-11-28, kullanıcı: "varsayılan seçenek web değil APK olsun") APK bulunamazsa tür kendiliğinden web'e çevrilmez
        return alertErr("APK bulunamadı", "Bu deponun yayınlanmış sürümlerinde (Releases) .apk dosyası yok. Web uygulamasıysa Tür'ü elle “Web uygulaması” yap.");
      }
      const pickApk = (rel) => new Promise((res) => {
        if (rel.apks.length === 1) return res(rel.apks[0]);
        const m = modal(`<h3>Hangi dosya?</h3><p>Son sürümde birden fazla APK var.</p>${rel.apks.map((x, i) => `<button class="btn ghost block" data-k="${i}" style="margin-bottom:8px">${esc(x.name)} · ${fmtSize(x.size)}</button>`).join("")}`, { onClose: () => res(null) });
        $$("[data-k]", m.el).forEach((x) => x.onclick = () => { res(rel.apks[+x.dataset.k]); m.close(); });
      });
      const rel = D.rootRelease(withApk) || withApk[0];
      const apk = await pickApk(Object.assign({}, rel, { apks: D.rootApks(rel) })); if (!apk) return;
      F.kind.value = "apk"; kindSync();
      F.apkUrl.value = apk.url; F.size.value = fmtSize(apk.size); F.version.value = D.versionFrom(rel); F.updated.value = (apk.updated || rel.date || "").slice(0, 10);
      // (2026-11-28) apkMs yalnızca sabitlenen sürümden gelir; kaynağın zamanı yazılmaz (yoksa kullanıcıya eski dosyayla "Güncelle" çıkardı)
      const pk = await D.packagesOf(info.owner, info.repo);
      const best = D.pickPackage(pk, apk.url);
      if (best) F.paket.value = best;
      else if (pk.length > 1 && !F.paket.value) toast("Bu depoda birden fazla uygulama var; paket adını elle yaz (" + pk.join(", ") + ")", "warn", 6000);
      // (2026-12-20, kullanıcı: "İkon demek istedim") İkon boşsa depodaki uygulama ikonu alınır (Godot config/icon, Android ic_launcher, icon/ikon/logo)
      let ikonNot = "";
      if (!a.icon) { const k = await D.ikonBul(info.owner, info.repo).catch(() => null); if (k) { try { a.icon = await readImage(k.blob, { maxW: 256, maxH: 256, type: "image/png", square: true }); $("#pv-icon").innerHTML = `<img src="${a.icon}">`; ikonNot = "\nİkon depodan alındı (" + k.yol + ")."; } catch (e) {} } else ikonNot = "\nDepoda uygulama ikonu bulunamadı; elle yükleyebilirsin."; }
      const notes = D.notesFrom(rel.body); if (notes.length) F.whatsNew.value = notes.join("\n");
      // eski sürümler (aynı adlı APK'yı içeren önceki sürümler) → geçmiş
      // test sürümü varsa: mağazaya APK olarak girmez, test sitesi "test sürümü" olarak bağlanır
      const tr = D.testRelease(info.releases), site = await D.testSite(info.owner, info.repo);
      if (site) { F.hasBeta.checked = true; betaSync(); F.b_url.value = site; F.b_version.value = tr ? D.versionFrom(tr) : F.b_version.value || "test"; }
      const olds = withApk.filter((r) => r !== rel && !D.isTestUrl((r.apks[0] || {}).url) && !/test|deneme/i.test(r.tag)).map((r) => ({ r, x: r.apks.find((x) => x.name === apk.name) || r.apks[0] })).filter((o) => o.x && o.x.url !== apk.url);
      let added = 0;
      olds.forEach(({ r, x }) => { const v = D.versionFrom(r); if (a.changelog.some((c) => c.version === v)) { const c = a.changelog.find((c) => c.version === v); if (!c.url) { c.url = x.url; added++; } return; } a.changelog.push({ version: v, date: r.date, notes: D.notesFrom(r.body).slice(0, 6), url: x.url }); added++; });
      a.changelog.sort((x, y) => (y.date || "").localeCompare(x.date || "")); drawCl();
      dialog({ title: "Dolduruldu", message: `v${F.version.value} · ${fmtSize(apk.size)} · ${fmtNum(apk.downloads)} indirme.${added ? `\n${added} eski sürüm geçmişe eklendi.` : rel.tag === "apk" || olds.length === 0 ? "\nBu depo her sürümde aynı dosyanın üzerine yazıyor; eski sürümler GitHub'da saklanmıyor." : ""}\n${ikonNot}\nKontrol edip kaydet.`, type: "ok" });
    };
    const pr = $("#promote"); if (pr) pr.onclick = async () => {
      if (!(await confirmDlg("Test sürümü herkese yayınlansın mı?", `v${F.b_version.value} ana sürüm olur, test sürümü kapanır. Kaydedip yayınlaman gerekir.`, "Aktar"))) return;
      const url = F.b_url.value.trim();
      F.version.value = F.b_version.value.trim(); F.updated.value = new Date().toISOString().slice(0, 10);
      if (F.kind.value === "web") F.webUrl.value = url;
      if (F.b_notes.value.trim()) F.whatsNew.value = F.b_notes.value;
      F.hasBeta.checked = false; betaSync(); toast("Aktarıldı · şimdi kaydet", "ok");
    };
    if (existing) $("#delBtn").onclick = async () => { if (await confirmDlg(`${a.name} silinsin mi?`, "Uygulama katalogdan kaldırılır.", "Sil", true)) { db.apps = db.apps.filter((x) => x.id !== existing.id); save(`${a.name} silindi`); location.hash = "#/uygulamalar"; } };

    // kaydet
    let submitMode = "save";
    $$("[data-mode]", f).forEach((x) => x.addEventListener("click", () => (submitMode = x.dataset.mode)));
    f.onsubmit = async (e) => {
      e.preventDefault();
      if (nameClash(F.devName.value.trim(), "gel")) return;
      $$(".inp.err", f).forEach((x) => x.classList.remove("err"));
      const errs = [], web = F.kind.value === "web";
      const need = (el, msg) => { if (!el.value.trim()) { el.classList.add("err"); errs.push(msg); } };
      need(F.name, "Uygulama adı"); need(F.short, "Kısa açıklama"); need(F.version, "Sürüm"); web ? need(F.webUrl, "Web adresi") : (F.ghRepo.value.trim() ? null : need(F.apkUrl, "APK kaynağı (ya da GitHub deposu)"));
      const nid = existing ? existing.id : slug(F.id.value || F.name.value);
      if (!nid) { F.id.classList.add("err"); errs.push("Kimlik"); }
      if (!existing && db.apps.some((x) => x.id === nid)) { F.id.classList.add("err"); return alertErr("Bu kimlik kullanılıyor", `"${nid}" kimlikli bir uygulama zaten var. Farklı bir kimlik yaz.`); }
      const urlEl = web ? F.webUrl : F.apkUrl;
      if (web && urlEl.value.trim() && !/^https:\/\/\S+$/i.test(urlEl.value.trim())) { urlEl.classList.add("err"); return alertErr("Bağlantı geçersiz", "Bağlantı https:// ile başlayan tam bir adres olmalı."); }
      if (F.hasBeta.checked && (!F.b_version.value.trim() || !/^https:\/\/\S+$/i.test(F.b_url.value.trim()))) { (F.b_version.value.trim() ? F.b_url : F.b_version).classList.add("err"); return alertErr("Test sürümü eksik", "Test sürümü için sürüm numarası ve https:// ile başlayan site adresi gerekli. İstemiyorsan anahtarı kapat."); }
      if (F.hasBeta.checked && /\.apk(\?|#|$)/i.test(F.b_url.value.trim())) { F.b_url.classList.add("err"); return alertErr("Test sürümü site olmalı", "Test sürümü uygulama olarak kurulmaz; APK yerine test sitesinin adresini yaz."); }
      const sure = F.hasBeta.checked ? UI.testSureOku(f) : {};
      if (sure.hata) { F.t_bit.classList.add("err"); return alertErr("Test süresi", sure.hata); }
      /* (2026-12-13, kullanıcı: "bütün akışı kontrol et") Test sayfası bu uygulamaya bağlı mı? Mağaza giriş anahtarını uygulamanın
         kimliğiyle üretir; sayfadaki kapı (test-kapisi.js data-uygulama) bu kimliği tanımazsa test hep "Test sona erdi" der.
         Admin paneli (admin-paneli) testi, yonetim-paneli'ne bağlı sayfaya yönlendirildiği için açılmıyordu. Kaydetmeden önce denetlenir. */
      if (F.hasBeta.checked) { const k = await testKapisiDenetle(F.b_url.value.trim(), nid); if (k && !(await confirmDlg(k.baslik, k.metin, "Yine de kaydet"))) { F.b_url.classList.add("err"); return; } }
      const yz = UI.yayinZamanOku(f);
      if (yz.hata) { F.y_t.classList.add("err"); return alertErr("Yayın zamanı", yz.hata); }
      // çakışma uyarısı: test sürerken (ya da başlamadan) sürüm yayınlanacaksa
      if (yz.z && F.hasBeta.checked && sure.bit && sure.bit > yz.z.t && !(await confirmDlg("Test sürerken yayın", `Test ${UI.fmtZamanDe(sure.bit)} bitiyor ama sürüm ${UI.fmtZamanDe(yz.z.t)} yayınlanacak. Böyle kalsın mı?`, "Kalsın"))) return;
      if (errs.length) { const first = $(".inp.err", f); first && first.scrollIntoView({ behavior: "smooth", block: "center" }); return alertErr("Eksik alanlar var", errs.join(", ") + " doldurulmalı."); }
      const split = (v) => v.split("\n").map((s) => s.trim()).filter(Boolean);
      Object.assign(a, {
        id: nid, paket: F.paket.value.trim(), name: F.name.value.trim(), short: F.short.value.trim(), description: F.description.value.trim(), kind: F.kind.value, ghRepo: F.ghRepo.value.trim(),
        category: F.category.value === "__new" ? "" : F.category.value, accent: F.accent.value, hidden: !F.visible.checked, featured: F.featured.checked,
        version: F.version.value.trim(), updated: F.updated.value || new Date().toISOString().slice(0, 10), kaynak: F.kind.value === "web" ? "" : F.apkUrl.value.trim(), webUrl: F.webUrl.value.trim(), devName: F.devName.value.trim(),
        size: F.size.value.trim(), minAndroid: F.minAndroid.value.trim(), downloads: Math.max(0, +F.downloads.value || 0),
        features: split(F.features.value), whatsNew: split(F.whatsNew.value), knownIssues: split(F.knownIssues.value),
        requirements: { android: F.r_android.value.trim(), ram: F.r_ram.value.trim(), storage: F.r_storage.value.trim(), permissions: split(F.r_perm.value) },
        adminOnly: F.adminOnly.checked,
        beta: F.hasBeta.checked ? { version: F.b_version.value.trim(), updated: F.b_updated.value, notes: split(F.b_notes.value), webUrl: F.b_url.value.trim(), bas: sure.bas || 0, bit: sure.bit || 0 } : null,
        zaman: yz.z
      });
      // (2026-11-29) Sürüm geçmişine otomatik kayıt eklenmez; geçmiş yalnızca "Sürüm geçmişine ekle" ile yazılır
      a.changelog.sort((x, y) => (y.date || "").localeCompare(x.date || ""));
      if (!existing) a.created = new Date().toISOString().slice(0, 10);
      // (2026-11-29) Birden fazla uygulama öne çıkabilir; ana sayfada 3,3 sn'de bir kayarak gösterilir
      // Henüz kullanıcıya giden sabit kopya yoksa şimdi hazırlanır (yeni uygulama ya da ilk kez sabitlenen)
      if (a.kind !== "web" && !D.isPinned(a.apkUrl)) {
        try { await pinApp(a); }
        catch (e) { if (!(await confirmDlg("Sürüm hazırlanamadı", e.message + "\n\nYine de kaydedilsin mi? (Sunucu hazırlayınca panel kendisi işler.)", "Kaydet"))) return; if (!a.apkUrl) a.apkUrl = a.kaynak; }
      }
      const clean = D.normApp(a);
      if (existing) db.apps[db.apps.findIndex((x) => x.id === existing.id)] = clean; else db.apps.unshift(clean);
      if (!save(existing ? `${a.name} güncellendi` : `${a.name} eklendi`)) return;
      if (submitMode === "pub") await publishNow(); else location.hash = "#/uygulamalar";
    };
  }

  const testKapisiDenetle = (url, id) => D.testKapisiDenetle(url, id);   // ortak kontrol data.js'te (geliştirici sayfası da kullanır)

  /* ================== AYARLAR ================== */
  function settings() {
    setTab("ayarlar");
    const st = db.store, tok = D.GitHub.token;
    const snippet = `<script src="${C.rootUrl || C.siteUrl}guncelle.js" data-uygulama="UYGULAMA-KIMLIGI" data-surum="1.0.0"><\/script>`;
    view.innerHTML = html`<div class="view"><div class="sec-h" style="margin-top:14px"><h2>Ayarlar</h2></div>
      <section class="form-sec glass"><h4><em>★</em>Mağaza bilgileri</h4>
        <label class="field"><span>Mağaza adı</span><input class="inp" id="sName" value="${st.name}" maxlength="40"></label>
        <label class="field"><span>Geliştirici adı (uygulama adının altında; uygulamada ayrıca yazılmadıysa)</span><input class="inp" id="sOwner" value="${st.owner}" maxlength="30"></label>
        <label class="field"><span>Slogan</span><input class="inp" id="sTag" value="${st.tagline}" maxlength="100"></label>
        <label class="field"><span>Test sürümü yazısı (mağazada test sürümü olan uygulamalarda görünür; yalnızca yönetici değiştirir)</span><input class="inp" id="sBeta" value="${st.betaNot || ""}" maxlength="80" placeholder="Bu uygulama için test sürümü mevcut"></label>
        <label class="field"><span>Kategoriler</span><input class="inp" id="sCats" value="${db.categories.join(", ")}"><small>Virgülle ayır.</small></label>
        <input type="checkbox" id="sAuto" class="hidden" ${st.autoNotify ? "checked" : ""}>
        <button class="btn primary block" id="storeSave">Kaydet</button>
      </section>

      <section class="form-sec glass"><h4><em>⚿</em>Yönetici uygulamaları</h4>
        <label class="field"><span>Mağaza kodu</span><input class="inp" id="ozKod" placeholder="Davet kodun" autocomplete="off" autocapitalize="none" spellcheck="false" maxlength="40"><small>Yalnızca yöneticiye açık uygulamalar mağazada sadece bu koddaki kişide görünür.</small></label>
        <button class="btn primary block" id="ozSave">Kaydet</button>
      </section>

      <section class="form-sec glass"><h4><em>⇪</em>GitHub (görseller ve sürüm dosyası)</h4>
        <p class="help" style="margin-top:0">Katalog artık Firebase'de; GitHub anahtarı yalnızca <b>yeni görselleri</b> ve uygulamaların okuduğu <b>sürüm dosyasını</b> yüklemek için gerekir. Daha önce girdiysen bir şey yapmana gerek yok.</p>
        <div class="help"><ol><li><a href="https://github.com/settings/personal-access-tokens/new" target="_blank" rel="noopener" style="text-decoration:underline">GitHub anahtar sayfasını</a> aç (Fine-grained token).</li>
          <li><b>Repository access</b> → <i>Only select repositories</i> → <code>${C.repo.name}</code>.</li>
          <li><b>Permissions</b> → <i>Contents</i> → <b>Read and write</b>.</li><li>Oluştur, anahtarı kopyala ve aşağıya yapıştır.</li></ol></div>
        <label class="field"><span>Erişim anahtarı</span><input class="inp" type="password" id="tok" value="${tok}" placeholder="github_pat_…" autocomplete="off"><small>Anahtar sadece bu cihazda saklanır ve sadece GitHub'a gönderilir.</small></label>
        <div class="rowbtns" style="margin-top:0"><button class="btn ghost" id="tokTest">Bağlantıyı test et</button><button class="btn primary" id="tokSave">Kaydet</button></div>
      </section>

      <section class="form-sec glass"><h4><em>📱</em>Telefon uygulamaları</h4>
        <p class="help" style="margin-top:0">Mağaza ve yönetim paneli Android uygulaması olarak da var. Uygulamalar mağaza uygulamasının içinden tarayıcı uyarısı olmadan kurulur. Davetlilere mağaza uygulamasının bağlantısını gönder; yönetim uygulaması yalnızca senin için.</p>
        <div class="rowbtns" style="margin-top:0"><a class="btn primary" href="${APK_STORE}" rel="noopener">${raw(I.dl)}Mağaza APK</a><a class="btn ghost" href="${APK_ADMIN}" rel="noopener">${raw(I.dl)}Yönetim APK</a></div>
        <button class="btn ghost block" id="cpStoreApk" style="margin-top:10px">${raw(I.copy)}Mağaza APK bağlantısını kopyala</button>
      </section>

      <section class="form-sec glass"><h4><em>⟳</em>Uygulama içi güncelleme uyarısı</h4>
        <p class="help" style="margin-top:0">Her yayında <code>${C.versionsPath}</code> dosyası güncellenir. Bir uygulamanın sayfasına aşağıdaki tek satırı eklersen, açılışta yeni sürüm varsa “Güncelleme var” uyarısı çıkar ve mağazadaki sayfasına götürür. <b>Kimlik</b> ve <b>sürüm</b> kısmını o uygulamanınkiyle değiştir.</p>
        <div class="linkbox"><code>${snippet}</code><button class="btn sm ghost" id="cpSnip">${raw(I.copy)}Kopyala</button></div>
      </section>

      <section class="form-sec glass"><h4><em>⟲</em>Yedek ve taslak</h4>
        <div class="rowbtns" style="margin-top:0"><button class="btn ghost" id="exp">Yedeği kopyala</button>
          <label class="btn ghost" style="position:relative">İçe aktar<input type="file" accept="application/json,.json" id="imp" style="position:absolute;inset:0;opacity:0"></label></div>
        <button class="btn danger block" id="discard" style="margin-top:10px" ${isDirty() ? "" : "disabled"}>Yayınlanmamış taslağı sil</button>
      </section>

      <section class="form-sec glass"><h4><em>⚿</em>Hesap</h4>
        <p class="help" style="margin-top:0">${FB.user && FB.user.email ? "Giriş yapılan hesap: " + FB.user.email : "SAHA yönetici hesabıyla giriş yapıldı."}</p>
        <button class="btn ghost block" id="chPass">Şifre sıfırlama e-postası gönder</button>
        <button class="btn ghost block" id="logoutBtn" style="margin-top:10px">${raw(I.logout)}Çıkış yap</button>
      </section></div>`.s;

    $("#tokSave").onclick = () => { D.GitHub.token = $("#tok").value.trim(); toast(D.GitHub.token ? "Anahtar kaydedildi" : "Anahtar silindi", "ok"); };
    $("#tokTest").onclick = async () => {
      const prev = D.GitHub.token; D.GitHub.token = $("#tok").value.trim();
      if (!D.GitHub.token) { D.GitHub.token = prev; return alertErr("Anahtar boş", "Önce anahtarı yapıştır."); }
      loading(true, "GitHub'a bağlanılıyor…");
      try { const r = await D.GitHub.check(); loading(false); dialog({ title: "Bağlantı başarılı", message: `${r.full_name} deposuna yazma izni var. Anahtar kaydedildi.`, type: "ok" }); }
      catch (e) { loading(false); D.GitHub.token = prev; alertErr("Bağlantı kurulamadı", e.message); }
    };
    FB.get("ozelKod").then((v) => { const i = $("#ozKod"); if (i && v && !i.value) i.value = v; }).catch(() => {});
    $("#ozSave").onclick = async () => {
      const c = $("#ozKod").value.trim();
      if (c) {
        const iv = await FB.get("invites/" + c).catch(() => null);
        if (!iv) return alertErr("Kod bulunamadı", "Bu davet kodu yok. Kişiler sekmesindeki kendi davet kodunu yaz.");
        if (iv.active !== true) return alertErr("Kod kapalı", "Bu davetin erişimi kapalı.");
      }
      loading(true, "Kaydediliyor…");
      try { await FB.set("ozelKod", c || null); loading(false); toast(c ? "Kaydedildi" : "Kod kaldırıldı", "ok"); }
      catch (e) { loading(false); alertErr("Kaydedilemedi", e.message); }
    };
    $("#storeSave").onclick = () => {
      if (nameClash($("#sOwner").value.trim(), "gel")) return;
      st.name = $("#sName").value.trim() || "Uygulama Merkezi"; st.owner = $("#sOwner").value.trim(); st.tagline = $("#sTag").value.trim(); st.betaNot = $("#sBeta").value.trim(); st.autoNotify = $("#sAuto").checked;
      const cats = $("#sCats").value.split(",").map((s) => s.trim()).filter(Boolean); if (cats.length) db.categories = [...new Set(cats)];
      save("Mağaza bilgileri kaydedildi");
      // (2026-11-28) "Sahibi" (mağazada uygulama adının altında görünen ad) ve mağaza adı yayını beklemeden hemen yansır
      FB.update("catalog/store", { name: st.name, owner: st.owner, tagline: st.tagline }).then(() => { published.store = Object.assign({}, published.store, { name: st.name, owner: st.owner, tagline: st.tagline }); toast("Mağazaya yansıdı", "ok", 1800); }).catch((e) => alertErr("Mağazaya yazılamadı", e.message));
    };
    $("#cpSnip").onclick = () => copy(snippet, "Kod kopyalandı");
    $("#cpStoreApk").onclick = () => copy(APK_STORE);
    $("#exp").onclick = () => copy(JSON.stringify(db, null, 2), "Yedek kopyalandı");
    $("#imp").onchange = async (e) => { const file = e.target.files[0]; if (!file) return;
      try { const j = D.normalize(JSON.parse(await file.text())); if (!(await confirmDlg("İçe aktarılsın mı?", `${j.apps.length} uygulama yüklenecek; mevcut taslağın yerine geçer.`, "İçe aktar", true))) return; db = j; save("Yedek içe aktarıldı"); render(); }
      catch (err) { alertErr("Dosya okunamadı", "Geçerli bir Uygulama Merkezi yedeği değil. " + err.message); } };
    $("#discard").onclick = async () => { if (await confirmDlg("Taslak silinsin mi?", "Yayınlanmamış tüm değişiklikler kaybolur.", "Sil", true)) { D.draft.clear(); db = D.toDraft(published); refreshDirty(); toast("Taslak silindi", "ok"); render(); } };
    $("#logoutBtn").onclick = logout;
    $("#chPass").onclick = async () => { const em = FB.user && FB.user.email; if (!em) return alertErr("E-posta bulunamadı", "Çıkış yapıp giriş ekranındaki “Şifremi unuttum”u kullan."); try { await FB.resetPassword(em); dialog({ title: "E-posta gönderildi", message: em + " adresine şifre sıfırlama bağlantısı gönderildi.", type: "ok" }); } catch (e) { alertErr("Gönderilemedi", e.message); } };
  }

  /* ================== YÖNLENDİRME ================== */
  function render() {
    if (!FB.user || FB.isAnon()) return authView();
    const h = location.hash || "#/panel";
    if (h.startsWith("#/uygulamalar")) apps();
    else if (h.startsWith("#/yeni")) form(null);
    else if (h.startsWith("#/duzenle/")) form(decodeURIComponent(h.slice(10)));
    else if (h.startsWith("#/kisiler")) people();
    else if (h.startsWith("#/mesajlar")) messages();
    else if (h.startsWith("#/ayarlar")) settings();
    else panel();
    scrollTo(0, 0);
  }
  addEventListener("hashchange", () => db && render());
  addEventListener("beforeunload", (e) => { if (isDirty()) { e.preventDefault(); e.returnValue = ""; } });

  async function start() {
    $("#topbar").classList.remove("hidden"); $("#tabs").classList.remove("hidden");
    await loadData(); render(); setTimeout(selfUpdate, 2000);
  }
  // statik parçalar
  $("#logoMark").innerHTML = I.logo; $("#openStore").innerHTML = I.home; $("#pubIc").innerHTML = I.cloud; $("#fab").innerHTML = I.plus;
  $('[data-t="panel"]').innerHTML = I.grid + "<span>Panel</span>";
  $('[data-t="uygulamalar"]').innerHTML = I.logo.replace('stroke="#fff"', 'stroke="currentColor"') + "<span>Uygulamalar</span>";
  $('[data-t="kisiler"]').innerHTML = I.users + "<span>Kişiler</span>";
  $('[data-t="mesajlar"]').innerHTML = I.chat + '<span>Mesajlar</span><i class="cnt hidden" id="msgCnt"></i>';
  $('[data-t="ayarlar"]').innerHTML = I.gear + "<span>Ayarlar</span>";
  $("#pubBtn").onclick = publishNow;
  addEventListener("scroll", () => $("#topbar").classList.toggle("scrolled", scrollY > 8), { passive: true });
  (async () => {
    loading(true, "Bağlanılıyor…");
    try { await FB.init({ anon: false }); loading(false); }
    catch (e) { loading(false); return authView(e.message); }
    if (FB.user && !FB.isAnon()) { try { await claimOwner(); start(); } catch (e) { if (e.code !== "owner") authView(e.message); } }
    else authView();
  })();
})();
