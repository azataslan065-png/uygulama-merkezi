/* Uygulama Merkezi — veri katmanı
 *
 * Katalog Firebase'de ("um/catalog"); test sürümleri "um/beta"; davetler "um/invites".
 * Arayüz kodu şu fonksiyonları bilir:
 *   UMData.loadCatalog()          → yayındaki katalog (davetli ya da sahip)
 *   UMData.loadBeta()             → test sürümleri (testçi ya da sahip)
 *   UMData.draft.get/set          → admin cihazındaki taslak (localStorage)
 *   UMData.publish(db, prev, cb)  → taslağı yayına al (görseller → GitHub, katalog → Firebase)
 *   UMData.releases(repo)         → GitHub sürümleri ("GitHub'dan doldur")
 *   UMData.releaseStats(url)      → GitHub sürümünden gerçek boyut ve indirme sayısı
 */
(function () {
  "use strict";
  const C = window.UM_CONFIG;
  const LS = {
    get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch { return false; } },
    del(k) { try { localStorage.removeItem(k); } catch {} }
  };
  const arr = (v) => (Array.isArray(v) ? v : v && typeof v === "object" ? Object.values(v) : []);
  const list = (v) => (Array.isArray(v) || (v && typeof v === "object") ? arr(v) : String(v || "").split("\n")).map((s) => String(s).trim()).filter(Boolean);
  const today = () => new Date().toISOString().slice(0, 10);

  /* ---------- şema ---------- */
  const EMPTY = { schema: 2, store: { name: "Uygulama Merkezi", owner: "", tagline: "", updatedAt: "", autoNotify: true }, categories: ["Oyun", "Araçlar"], apps: [] };
  /* (2026-12-05, kullanıcı: "test sürümünün ne zaman başlayacağını ve biteceğini tarih aralığı olarak belirleyip kaydedecek ... uygulama
     merkezine uygulama yüklerken veya güncelleme kurarken ... yayın tarihi girilecek") ZAMANLAMA:
     · Test sürümü: beta.bas / beta.bit (ms; 0 = sınırsız). Test yalnızca bu aralıkta açıktır. Sunucu da aynı aralığı uygular (Firebase
       kuralları test giriş anahtarını sunucu saatine göre yalnızca aralıkta üretir; telefon saatini değiştirmek işe yaramaz).
     · Yayın: taslaktaki app.zaman = { t, yakinda }. t gelecekteyse yayınlanan katalogda yeni uygulama "yayin: t" ile gizli bekler,
       güncellemede ise kullanıcılar eski sürümü görür ve yeni sürüm "bekleyen" içinde bekler. Zamanı gelince mağaza bunu o an uygular;
       sunucudaki görev (futbol-ligi um-gelistirici.js) de veritabanına, depo görevi (zamanlayici.yml) de sürüm dosyasına işler. */
  const num = (v) => (Number.isFinite(+v) && +v > 0 ? Math.round(+v) : 0);
  function normBeta(b) {
    if (!b || !(b.version || b.apkUrl || b.webUrl)) return null;
    return { version: String(b.version || ""), apkUrl: b.apkUrl || "", webUrl: b.webUrl || "", notes: list(b.notes), updated: b.updated || today(), bas: num(b.bas), bit: num(b.bit) };
  }
  // Test sürümünün şu anki durumu: "yakinda" (başlamadı) · "acik" · "bitti"
  function betaDurum(b, now = Date.now()) {
    if (!b || !b.webUrl) return "yok";
    if (b.bas && now < b.bas) return "yakinda";
    if (b.bit && now >= b.bit) return "bitti";
    return "acik";
  }
  // Yayında kullanıcıya giden sürüm alanları (zamanlanmış güncellemede bunlar bekler)
  const REL = ["version", "apkUrl", "apkMs", "kaynak", "size", "updated", "whatsNew", "changelog", "webUrl", "minAndroid"];
  function normZaman(z) { return z && num(z.t) ? { t: num(z.t), yakinda: !!z.yakinda } : null; }
  function normBekleyen(x) { if (!x || !num(x.t)) return null; const o = { t: num(x.t) }; REL.forEach((k) => { if (x[k] !== undefined) o[k] = x[k]; }); return o; }
  /* Zamanı gelen bekleyen sürüm ve yayın tarihi uygulanır (mağaza bunu her açılışta ve zaman sınırı geçince yapar) */
  function applyDue(a, now = Date.now()) {
    if (!a) return a;
    if (a.bekleyen && a.bekleyen.t <= now) { REL.forEach((k) => { if (a.bekleyen[k] !== undefined) a[k] = a.bekleyen[k]; }); a.bekleyen = null; }
    if (a.yayin && a.yayin <= now) { a.yayin = 0; a.yakinda = false; }
    return a;
  }
  /* Yayındaki katalog → düzenleme taslağı: bekleyen güncelleme ve yayın tarihi yeniden "zaman" alanına döner
     (yoksa taslaktan yeniden yayınlarken zamanlanmış güncelleme kaybolurdu) */
  function toDraft(db) {
    const c = JSON.parse(JSON.stringify(db)), now = Date.now();
    c.apps.forEach((a) => {
      if (a.bekleyen && a.bekleyen.t > now) { REL.forEach((k) => { if (a.bekleyen[k] !== undefined) a[k] = a.bekleyen[k]; }); a.zaman = { t: a.bekleyen.t, yakinda: false }; }
      else if (a.yayin && a.yayin > now) a.zaman = { t: a.yayin, yakinda: !!a.yakinda };
      a.bekleyen = null; a.yayin = 0; a.yakinda = false;
    });
    return c;
  }
  // Bir sonraki zaman sınırı (geri sayımlar ve yeniden çizim için)
  function nextEdge(apps, betas, now = Date.now()) {
    let n = Infinity; const al = (t) => { if (t && t > now && t < n) n = t; };
    (apps || []).forEach((a) => { if (!a) return; al(a.yayin); al(a.bekleyen && a.bekleyen.t); if (a.beta) { al(a.beta.bas); al(a.beta.bit); } });
    Object.values(betas || {}).forEach((b) => { if (b) { al(b.bas); al(b.bit); } });
    return n === Infinity ? 0 : n;
  }
  /* (2026-12-10, kullanıcı: "yayınlandıktan sonra ilgili fotoğraf ve videolar bazen yüklenme hatası verebiliyor")
     KÖK SEBEP 1: medya deponun KÖKÜNDEKİ assets/ klasörüne yazılır ama katalogda göreli yol ("assets/apps/...") olarak durur;
     test mağazası (…/uygulama-merkezi/test/) bunu kendi klasörüne göre çözüp …/test/assets/... istiyordu → hepsi 404.
     Artık göreli yollar her zaman kök site adresine göre tam adrese çevrilir (kök ve test mağazası, yönetim paneli aynı dosyayı görür). */
  const mediaUrl = (p) => !p || /^(https?:|data:|blob:)/i.test(p) ? (p || "") : (C.rootUrl || C.siteUrl) + String(p).replace(/^\.?\//, "");
  function normApp(a) {
    return {
      id: a.id, name: a.name || "", short: a.short || "", description: a.description || "",
      kind: a.kind === "web" ? "web" : "apk", webUrl: a.webUrl || "", ghRepo: a.ghRepo || "",
      paket: String(a.paket || "").trim(), apkMs: +a.apkMs || 0,
      // kaynak: GitHub'daki güncel APK (geliştirici her yüklediğinde değişir). apkUrl: kullanıcıya giden, "Güncelle" ile onaylanmış sabit kopya
      kaynak: a.kaynak || "",
      features: list(a.features), category: a.category || "", version: String(a.version || "1.0").trim().replace(/^v(?=\d)/i, ""),
      video: mediaUrl(a.video), videoPoster: mediaUrl(a.videoPoster),
      updated: a.updated || today(), created: a.created || a.updated || today(),
      size: a.size || "", minAndroid: a.minAndroid || "", downloads: +a.downloads || 0, apkUrl: a.apkUrl || "",
      icon: mediaUrl(a.icon), cover: mediaUrl(a.cover), screenshots: arr(a.screenshots).filter(Boolean).map(mediaUrl),
      whatsNew: list(a.whatsNew), knownIssues: list(a.knownIssues),
      changelog: arr(a.changelog).map((c) => ({ version: String(c.version || ""), date: c.date || "", notes: list(c.notes), url: c.url || "" })),
      requirements: Object.assign({ android: "", ram: "", storage: "" }, a.requirements || {}, { permissions: list((a.requirements || {}).permissions) }),
      hidden: !!a.hidden, featured: !!a.featured, accent: a.accent || "#01875f",
      // Sadece yönetici: herkese açık katalogda, bildirimlerde ve duyurularda yer almaz; yalnızca sahip görür (um/ozel)
      adminOnly: !!a.adminOnly,
      // Geliştirici başvurusundan geldiyse: geliştirici kodu ve görünen adı
      dev: a.dev || "", devId: a.devId || "", devName: a.devName || "",
      beta: normBeta(a.beta),
      // zamanlama: taslakta "zaman", yayındaki katalogda "yayin" (yeni uygulama) ya da "bekleyen" (güncelleme)
      zaman: normZaman(a.zaman), yayin: num(a.yayin), yakinda: !!a.yakinda, bekleyen: normBekleyen(a.bekleyen)
    };
  }
  function normalize(db) {
    db = db && typeof db === "object" ? db : {};
    return {
      schema: 2,
      store: Object.assign({}, EMPTY.store, db.store || {}),
      categories: arr(db.categories).length ? arr(db.categories) : EMPTY.categories.slice(),
      apps: arr(db.apps).filter((a) => a && a.id).map(normApp).map((a) => applyDue(a))
    };
  }
  const linkOf = (a) => (a.kind === "web" ? a.webUrl : a.apkUrl);
  // Bir uygulamanın Android paket adları ("com.a.x, com.a.y" yazılabilir: aynı uygulamanın farklı paketleri)
  const pkgsOf = (a) => String((a && a.paket) || "").split(/[\s,;]+/).map((x) => x.trim()).filter((x) => /^[A-Za-z][\w.]+$/.test(x));

  /* ---------- UTF-8 güvenli base64 ---------- */
  function b64FromText(t) { const bytes = new TextEncoder().encode(t); let s = ""; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000)); return btoa(s); }
  function b64FromBlob(blob) { return new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(",")[1]); r.onerror = rej; r.readAsDataURL(blob); }); }
  async function blobFromDataUrl(u) { return (await fetch(u)).blob(); }

  /* ---------- GitHub (görseller, sürüm dosyası, sürüm bilgileri) ---------- */
  const TOKEN_KEY = "um.admin.ghToken";
  const NO_WRITE = "GitHub anahtarının uygulama-merkezi deposuna yazma izni yok. GitHub → Settings → Developer settings → Fine-grained tokens → anahtarı aç → Edit: Repository access = Only select repositories → uygulama-merkezi; Permissions → Repositories → Contents = Read and write → Update. Anahtar aynı kalır, panele yeniden yapıştırman gerekmez.";
  const GitHub = {
    get token() { return LS.get(TOKEN_KEY, ""); },
    set token(v) { v ? LS.set(TOKEN_KEY, v) : LS.del(TOKEN_KEY); },
    headers(extra) { return Object.assign({ Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28" }, this.token ? { Authorization: "Bearer " + this.token } : {}, extra || {}); },
    api(path, opt = {}) {
      const { owner, name } = C.repo;
      return fetch(`https://api.github.com/repos/${owner}/${name}${path}`, Object.assign({}, opt, { headers: this.headers(opt.headers) }));
    },
    async check() {
      const r = await this.api("");
      if (r.status === 401) throw new Error("Anahtar geçersiz ya da süresi dolmuş.");
      if (r.status === 404) throw new Error("Depo bulunamadı ya da anahtarın bu depoya erişimi yok.");
      if (!r.ok) throw new Error("GitHub cevap vermedi (" + r.status + ").");
      const j = await r.json();
      if (j.permissions && !j.permissions.push) throw new Error(NO_WRITE);
      /* (2026-11-21) KÖK SEBEP: ince taneli anahtarlarda yukarıdaki "push" kullanıcının iznidir, anahtarınki değil; salt okunur
         anahtar testi geçiyor, yükleme sonra "Resource not accessible" ile düşüyordu. Şimdi gerçek yazma denenir: içeriksiz bir
         yazma isteği izin varsa 422 (eksik alan), yoksa 403 döner. Depoda hiçbir şey değişmez. */
      const w = await this.api("/contents/.um-yazma-denemesi", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ message: "deneme" }) });
      if (w.status === 403 || w.status === 401) throw new Error(NO_WRITE);
      return j;
    },
    async sha(path) {
      const r = await this.api(`/contents/${path}?ref=${C.repo.branch}`, { cache: "no-store" });
      if (r.status === 404) return null;
      if (!r.ok) throw new Error(`${path} okunamadı (${r.status})`);
      return (await r.json()).sha;
    },
    async put(path, b64, message) {
      const sha = await this.sha(path);
      const r = await this.api(`/contents/${path}`, { method: "PUT", headers: { "Content-Type": "application/json" },
        body: JSON.stringify(Object.assign({ message, content: b64, branch: C.repo.branch }, sha ? { sha } : {})) });
      if (!r.ok) { const j = await r.json().catch(() => ({})); if (r.status === 403 || /not accessible/i.test(j.message || "")) throw new Error(NO_WRITE); throw new Error(`${path} yazılamadı: ${j.message || r.status}`); }
      const j = await r.json(); if (j && j.commit && j.commit.sha) this.sonSha = j.commit.sha;   // yayının bekleyeceği kayıt
      return j;
    },
    /* (2026-12-10) Birden çok dosya TEK kayıtta: her dosya ayrı kayıt olunca her biri ayrı site güncellemesi başlatıyor, bunlar
       birbirini iptal edip GitHub'ın yayın kuyruğunu tıkıyordu (9 görsel = 9 güncelleme). Artık bir yayının bütün görselleri tek
       kayıtta gider; site bir kez güncellenir. Arada başka bir kayıt gelirse (ör. sürüm dosyası) en yeni hâlin üstüne yeniden kurulur. */
    async putMany(files, message) {
      if (!files.length) return null;
      if (files.length === 1) return this.put(files[0].path, files[0].b64, message);
      const js = async (path, opt) => { const r = await this.api(path, opt); const j = await r.json().catch(() => ({})); if (!r.ok) { if (r.status === 403 || /not accessible/i.test(j.message || "")) throw new Error(NO_WRITE); const e = new Error((j.message || r.status) + ""); e.status = r.status; throw e; } return j; };
      const post = (path, body, method = "POST") => js(path, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const blobs = [];
      for (const f of files) blobs.push({ path: f.path, mode: "100644", type: "blob", sha: (await post("/git/blobs", { content: f.b64, encoding: "base64" })).sha });
      for (let deneme = 0; deneme < 4; deneme++) {
        const head = (await js(`/git/ref/heads/${C.repo.branch}`, { cache: "no-store" })).object.sha;
        const base = (await js(`/git/commits/${head}`, { cache: "no-store" })).tree.sha;
        const tree = (await post("/git/trees", { base_tree: base, tree: blobs })).sha;
        const commit = (await post("/git/commits", { message, tree, parents: [head] })).sha;
        try { await post(`/git/refs/heads/${C.repo.branch}`, { sha: commit, force: false }, "PATCH"); this.sonSha = commit; return { commit: { sha: commit } }; }
        catch (e) { if (e.status !== 422 || deneme === 3) throw new Error("Görseller yazılamadı: " + e.message); }
      }
    }
  };

  /* Tanıtım videosu hemen GitHub'a yüklenir (taslağa sığmaz); dönen yol katalogda saklanır */
  async function uploadVideo(appId, file) {
    if (!GitHub.token) throw new Error("Video yüklemek için önce Ayarlar'dan GitHub erişim anahtarını gir.");
    const ext = (file.name.match(/\.(mp4|webm|mov|m4v)$/i) || [, "mp4"])[1].toLowerCase();
    const rnd = [...crypto.getRandomValues(new Uint8Array(6))].map((b) => b.toString(16).padStart(2, "0")).join("");
    const path = `${C.assetsDir}/${appId}/video-${rnd}.${ext}`;
    await GitHub.put(path, await b64FromBlob(file), `Video: ${appId}`);
    return path;
  }

  /* ---------- okuma ---------- */
  const CACHE_KEY = "um.cache.catalog";
  async function loadCatalog() {
    try { const db = normalize(await FB.get("catalog")); LS.set(CACHE_KEY, db); return { db, offline: false }; }
    catch (e) {
      if (e.code === "denied") { LS.del(CACHE_KEY); throw e; }
      const c = LS.get(CACHE_KEY, null); if (c) return { db: normalize(c), offline: true }; throw e;
    }
  }
  /* Test sürümleri: yönetici bir kişiye uygulama uygulama test erişimi açar (invites/<kod>/test/<uygulama> = true).
     Kurallar her uygulamanın test kaydını ayrı korur; kişi yalnızca kendisine açılanları okuyabilir. Eski "testçi" (beta: true) hepsini görür. */
  async function loadBeta(inv) {
    const out = {}, take = (k, v) => { const n = normBeta(v); if (n && n.webUrl) out[k] = n; };
    try {
      if (!inv || inv.owner || inv.beta === true) { const b = (await FB.get("beta")) || {}; Object.keys(b).forEach((k) => take(k, b[k])); return out; }
      /* (2026-12-13, kullanıcı: "Bazı uygulamalar için neden test sürümü aktif edildiğinde mağazada görünmüyor?") KÖK SEBEP: sahip modu
         kalkınca (2026-12-11) yönetici de mağazaya davet koduyla giriyor; yönetici davet kodunun test okuma izni yoktu, yalnızca Kişiler →
         Test erişimi'nde seçili uygulamaların testi görünüyordu. Artık sunucu yönetici koduna bütün testleri okutur: önce tüm liste denenir
         (yalnızca yönetici kodunda başarılı olur), olmazsa kişiye açılan testler tek tek okunur. */
      try { const hepsi = await FB.get("beta"); if (hepsi) { Object.keys(hepsi).forEach((k) => take(k, hepsi[k])); return out; } } catch {}
      const ids = Object.keys(inv.test || {}).filter((k) => inv.test[k] === true);
      await Promise.all(ids.map(async (k) => { try { take(k, await FB.get("beta/" + k)); } catch {} }));
    } catch {}
    return out;
  }
  // Yalnızca yöneticinin gördüğü uygulamalar (yönetici APK'ları vb.)
  async function loadOzel() { try { return arr((await FB.get("ozel")) || []).filter((a) => a && a.id).map((a) => Object.assign(normApp(a), { adminOnly: true })); } catch { return []; } }

  /* ---------- admin taslağı ---------- */
  const DRAFT_KEY = "um.admin.draft2";
  const draft = {
    get() { const d = LS.get(DRAFT_KEY, null); return d ? normalize(d.db) : null; },
    meta() { return LS.get(DRAFT_KEY, null); },
    set(db) { const ok = LS.set(DRAFT_KEY, { db, savedAt: new Date().toISOString(), dirty: true }); if (!ok) throw new Error("Taslak kaydedilemedi: tarayıcı depolaması dolu. Görselleri küçültmeyi ya da yayınlamayı dene."); },
    clean(db) { LS.set(DRAFT_KEY, { db, savedAt: new Date().toISOString(), dirty: false }); },
    clear() { LS.del(DRAFT_KEY); }
  };

  /* ---------- yayınla ---------- */
  // Yayındakiyle taslak arasındaki farktan kullanıcılara duyuru çıkarır (yeni uygulama, yeni sürüm, yeni test sürümü)
  function changes(prev, next) {
    // (2026-11-28) Kullanıcı isteği: yayınlarken otomatik bildirim (yeni uygulama, yeni sürüm, test sürümü) hiç oluşturulmaz.
    // Güncellemeler mağazada "Güncelle" düğmesiyle görünür; duyuru gerekirse yönetici Mesajlar → Duyuru'dan elle gönderir.
    if (next) return [];
    const out = [], old = new Map((prev ? prev.apps : []).map((a) => [a.id, a]));
    // (2026-11-27) "Yeni uygulama eklendi" duyurusu kaldırıldı; yalnızca kullanıcıdaki uygulamanın yeni sürümü ve test sürümü duyurulur.
    // Sadece yönetici uygulamaları hiç duyurulmaz.
    next.apps.filter((a) => !a.hidden && !a.adminOnly).forEach((a) => {
      const o = old.get(a.id);
      if (!o || o.hidden || o.adminOnly) return;
      if (o.version !== a.version) out.push({ title: `${a.name} v${a.version}`, body: a.whatsNew.length ? a.whatsNew.slice(0, 3).join(" · ") : "Yeni sürüm hazır.", app: a.id, hedef: "hepsi" });
      if (a.beta && a.beta.webUrl && (!o.beta || o.beta.version !== a.beta.version)) out.push({ title: `${a.name} test sürümü v${a.beta.version}`, body: a.beta.notes.slice(0, 3).join(" · ") || "Denemen için yeni test sürümü.", app: a.id, hedef: "test" });
    });
    return out;
  }
  const yuklenenler = new Map();
  const medyaOf = (a) => [a.icon, a.cover, a.video, a.videoPoster, ...(a.screenshots || [])].filter((v) => v && !String(v).startsWith("data:"));
  /* (2026-12-10, kullanıcı: "Bu şekil takılı kalıyor" - "Site güncelleniyor… (1/9)" bitmiyordu). KÖK SEBEP: bekleme, dosyaları
     sitede (GitHub Pages) yoklayarak yapılıyordu. Site, henüz yayınlanmamış dosya için verdiği "bulunamadı" cevabını önbelleğinde
     tuttuğundan dosyalar 17:14:55'te yayına girdiği hâlde yoklama hep eski cevabı görüyordu; üstelik bu yoklamanın kendisi o önbelleği
     dolduruyordu. Artık siteye hiç sorulmaz: GitHub'ın kendi yayın kaydına (github-pages ortamı) bakılır; son yüklenen kaydı içeren
     sürüm "başarılı" olunca hazırdır. Her istek 10 sn'de kesilir (takılı kalmaz); en fazla 4 dk beklenir, sonra yine yayınlanır. */
  async function zamanAsimli(url, opt = {}, ms = 10000) {
    const ac = new AbortController(), t = setTimeout(() => ac.abort(), ms);
    try { return await fetch(url, Object.assign({}, opt, { signal: ac.signal })); } finally { clearTimeout(t); }
  }
  async function siteHazir(sha, adet, onStep, sinirMs = 4 * 60e3) {
    const { owner, name } = C.repo, api = `https://api.github.com/repos/${owner}/${name}`, bas = Date.now();
    // Anahtarın "Deployments" izni olmayabilir: anahtarla olmazsa anahtarsız denenir (depo herkese açık)
    const al = async (y) => {
      let r = await zamanAsimli(api + y, { headers: GitHub.headers(), cache: "no-store" });
      if (!r.ok) r = await zamanAsimli(api + y, { headers: { Accept: "application/vnd.github+json" }, cache: "no-store" });
      if (!r.ok) throw new Error(r.status); return r.json();
    };
    const icerir = new Map();
    while (Date.now() - bas < sinirMs) {
      const sn = Math.round((Date.now() - bas) / 1000);
      onStep(`Site güncelleniyor, ${adet} yeni görsel yayına giriyor… ${sn ? sn + " sn" : ""}`);
      try {
        for (const d of await al("/deployments?environment=github-pages&per_page=4")) {
          if (!icerir.has(d.sha)) icerir.set(d.sha, d.sha === sha || ["ahead", "identical"].includes((await al(`/compare/${sha}...${d.sha}`)).status));
          if (!icerir.get(d.sha)) continue;
          const st = await al(`/deployments/${d.id}/statuses?per_page=1`);
          if (st[0] && st[0].state === "success") { onStep("Görseller yayında"); return true; }
        }
      } catch (e) {}
      await new Promise((r) => setTimeout(r, 7000));
    }
    onStep("Site yavaş; yine de yayınlanıyor…"); return false;
  }

  async function publish(db, prev, onStep = () => {}) {
    const out = JSON.parse(JSON.stringify(db));
    const jobs = [];
    out.apps.forEach((a) => {
      const add = (getter, setter, name) => { const v = getter(); if (typeof v === "string" && v.startsWith("data:")) jobs.push({ a, v, setter, name }); };
      add(() => a.icon, (p) => (a.icon = p), "icon");
      add(() => a.cover, (p) => (a.cover = p), "cover");
      add(() => a.videoPoster, (p) => (a.videoPoster = p), "poster");
      a.screenshots.forEach((s, i) => add(() => s, (p) => (a.screenshots[i] = p), "shot" + (i + 1)));
    });
    if (jobs.length && !GitHub.token) throw new Error("Yeni görselleri yüklemek için Ayarlar'dan GitHub erişim anahtarını gir.");
    let n = 0; const paket = [];
    for (const j of jobs) {
      n++; onStep(`Görsel hazırlanıyor ${n}/${jobs.length}`);
      const ext = j.v.startsWith("data:image/png") ? "png" : j.v.startsWith("data:image/webp") ? "webp" : "jpg";
      const rnd = [...crypto.getRandomValues(new Uint8Array(6))].map((b) => b.toString(16).padStart(2, "0")).join("");
      // Yayın yarıda kesilip yeniden basılırsa aynı görsel ikinci kez yüklenmez (bu oturumda yüklenenler hatırlanır)
      const once = yuklenenler.get(j.v); if (once) { j.setter(once); continue; }
      const path = `${C.assetsDir}/${j.a.id}/${j.name}-${rnd}.${ext}`;
      paket.push({ j, path, b64: await b64FromBlob(await blobFromDataUrl(j.v)) });
    }
    if (paket.length) {
      onStep(`${paket.length} görsel yükleniyor…`);
      const adlar = [...new Set(paket.map((x) => x.j.a.name))].join(", ");
      await GitHub.putMany(paket.map((x) => ({ path: x.path, b64: x.b64 })), `Görsel: ${adlar} (${paket.length} dosya)`);
      paket.forEach((x) => { yuklenenler.set(x.j.v, x.path); x.j.setter(x.path); });
    }
    // Her APK'nın GitHub'daki yüklenme zamanı: telefondaki kurulum bundan eskiyse "Güncelle" gösterilir
    onStep("APK bilgileri tazeleniyor…");
    await Promise.all(out.apps.filter((a) => a.kind !== "web" && parseRelease(a.apkUrl)).map(async (a) => {
      const s = await releaseStats(a.apkUrl, { fresh: true });
      if (s && s.updated) { if (isPinned(a.apkUrl) || !a.apkMs) a.apkMs = Date.parse(s.updated) || a.apkMs; if (!a.size && s.size) a.size = (s.size / 1048576).toFixed(1).replace(".", ",") + " MB"; }
    }));
    out.store.updatedAt = new Date().toISOString();
    // ZAMANLANMIŞ YAYIN: taslaktaki "zaman" gelecekteyse kullanıcıya giden sürüm alanları yayındaki eski hâlinde kalır
    const simdi = Date.now(), eskiler = new Map(((prev && prev.apps) || []).map((x) => [x.id, x]));
    out.apps.forEach((a) => {
      const z = a.zaman; a.yayin = 0; a.yakinda = false; a.bekleyen = null;
      if (!z || !z.t || z.t <= simdi) return;
      const o = eskiler.get(a.id);
      if (o && !(o.yayin && o.yayin > simdi)) {
        const yeni = { t: z.t }; REL.forEach((k) => { yeni[k] = a[k]; a[k] = o[k] !== undefined ? o[k] : a[k]; });
        a.bekleyen = JSON.parse(JSON.stringify(yeni));
      } else { a.yayin = z.t; a.yakinda = !!z.yakinda; }
    });
    const zamansiz = (a) => { const c = Object.assign({}, a); delete c.zaman; if (!c.yayin) { delete c.yayin; delete c.yakinda; } if (!c.bekleyen) delete c.bekleyen; return c; };
    out.apps = out.apps.map(zamansiz);
    /* KÖK SEBEP 2: görseller GitHub'a yüklenir yüklenmez katalog yayınlanıyordu; site (GitHub Pages) yeni dosyaları ancak 1-3 dk sonra
       (her görsel ayrı kayıt olduğundan bazen daha geç) sunar. O arada mağazayı açan kişi 404 alıyor, 404 de tarayıcıda 10 dk'ya kadar
       önbellekte kalabiliyordu. Artık katalog, yeni eklenen her fotoğraf/video sitede gerçekten açılana kadar yayınlanmaz. */
    const eskiMedya = new Set(((prev && prev.apps) || []).flatMap(medyaOf).map(mediaUrl));
    const yeniMedya = [...new Set(out.apps.flatMap(medyaOf).map(mediaUrl))].filter((u) => u && !eskiMedya.has(u) && u.startsWith(C.rootUrl || C.siteUrl));
    /* (2026-12-10, kullanıcı: "Niye bu kadar uzun sürüyor" → "Köke yükle bunu") Site (GitHub Pages) her yayında ~70 sn'de, yoğunken
       2-3 dk'da yenilenir; bu bekleme kaldırıldı. Yayın görseller GitHub'a gidince biter. Site henüz yenilenmemişken mağaza yeni görseli
       GitHub'ın dosya adresinden (raw.githubusercontent.com) gösterir (bkz. ui.js "medya yedeği"). siteHazir() artık çağrılmaz. */
    void yeniMedya;
    const beta = {};
    out.apps.forEach((a) => { if (a.beta && !a.adminOnly) beta[a.id] = a.beta; });
    const strip = (a) => { const c = Object.assign({}, a); delete c.beta; return c; };
    // Sadece yönetici uygulamaları herkese açık kataloğa hiç yazılmaz: yalnızca sahibin okuyabildiği "ozel" dalına gider
    const catalog = JSON.parse(JSON.stringify(Object.assign({}, out, { apps: out.apps.filter((a) => !a.adminOnly).map(strip) })));
    // Yönetici uygulamalarının test sürümü de "ozel" dalında kalır (genel "beta" dalına yazılırsa kurallar onu gizler, hiç görünmez)
    const ozel = JSON.parse(JSON.stringify(out.apps.filter((a) => a.adminOnly)));
    onStep("Katalog yazılıyor…");
    await FB.set("catalog", catalog);
    await FB.set("ozel", ozel.length ? ozel : null);
    await FB.set("beta", Object.keys(beta).length ? beta : null);
    // (2026-12-05) Test erişim kapısı (test-kapisi.js): testi açık uygulamalar herkese açık listede; kapanan test sayfası "Test sona erdi" der
    // (zamanlı test) aralık varsa {bas, bit} yazılır; kurallar ve kapı bu aralığı uygular. Bitmiş test listeye girmez.
    const acik = {}; out.apps.forEach((a) => { const b = a.beta; if (!b || !b.webUrl || betaDurum(b, simdi) === "bitti") return; acik[a.id] = b.bas || b.bit ? { bas: b.bas || 0, bit: b.bit || 0 } : true; });
    await FB.set("testAcik", Object.keys(acik).length ? acik : null);
    // duyurular
    const news = changes(prev, normalize(out));
    if (news.length) {
      onStep("Duyurular hazırlanıyor…");
      const t = Date.now();
      for (const x of news) {
        if (x.hedef === "hepsi") await FB.push("inbox", { title: x.title, body: x.body, app: x.app, t });
        if (out.store.autoNotify) await FB.push("pushQueue", { title: x.title, body: x.body, link: (C.rootUrl || C.siteUrl) + "#/app/" + encodeURIComponent(x.app), hedef: x.hedef, durum: "bekliyor", t });
      }
    }
    // uygulama içi güncelleme denetimi için herkese açık sürüm dosyası (yalnızca sürüm + bağlantı)
    let versionsNote = "";
    if (GitHub.token) {
      onStep("Sürüm dosyası yazılıyor…");
      /* Yönetici uygulaması da dosyada kalır (o uygulamanın kendi zorunlu güncelleme denetimi bunu okur; yalnızca o paketi kurmuş
         cihazı ilgilendirir) ama "yonetici" işaretlidir: mağaza onu kimseye göstermez, yönlendirmeyi Yönetim uygulamasına yapar. */
      /* (zamanlı yayın) Yayın tarihi gelmemiş yeni uygulama dosyaya girmez; zamanlanmış güncelleme eski sürümle girer, yenisi "bekleyen"de
         durur ve depodaki zamanlayıcı görevi (uygulama-merkezi/.github/workflows/zamanlayici.yml) zamanı gelince dosyaya işler. */
      const v = {}; out.apps.filter((a) => !a.hidden && !(a.yayin && a.yayin > simdi)).forEach((a) => (v[a.id] = Object.assign({ name: a.name, version: a.version, updated: a.updated, paket: pkgsOf(a)[0] || "", apkMs: a.apkMs || 0, url: linkOf(a), store: (C.rootUrl || C.siteUrl) + "#/app/" + encodeURIComponent(a.id) }, a.adminOnly ? { yonetici: true } : {},
        a.bekleyen ? { bekleyen: { t: a.bekleyen.t, version: a.bekleyen.version, updated: a.bekleyen.updated, apkMs: a.bekleyen.apkMs || 0, url: a.kind === "web" ? a.bekleyen.webUrl : a.bekleyen.apkUrl } } : {})));
      try { await GitHub.put(C.versionsPath, b64FromText(JSON.stringify({ updatedAt: out.store.updatedAt, apps: v }, null, 2) + "\n"), "Sürüm dosyası güncellendi"); }
      catch (e) { versionsNote = "Sürüm dosyası yazılamadı: " + e.message; }
    } else versionsNote = "GitHub anahtarı olmadığı için uygulama içi güncelleme dosyası yazılmadı.";
    return { db: normalize(out), news, versionsNote };
  }

  /* ---------- GitHub sürümleri ---------- */
  function parseRepo(s) {
    s = String(s || "").trim().replace(/^https?:\/\/github\.com\//i, "").replace(/\.git$/, "").replace(/\/+$/, "");
    const m = s.match(/^([\w.-]+)\/([\w.-]+)/); if (m) return { owner: m[1], repo: m[2] };
    return /^[\w.-]+$/.test(s) ? { owner: C.ghOwner, repo: s } : null;
  }
  async function releases(repoText) {
    const p = parseRepo(repoText); if (!p) throw new Error("Depo adı anlaşılmadı. Örnek: haykir ya da kullanici/haykir");
    const [rr, ri] = await Promise.all([
      fetch(`https://api.github.com/repos/${p.owner}/${p.repo}/releases?per_page=30`, { headers: GitHub.headers() }),
      fetch(`https://api.github.com/repos/${p.owner}/${p.repo}`, { headers: GitHub.headers() })
    ]);
    if (rr.status === 404) throw new Error(`${p.owner}/${p.repo} deposu bulunamadı.`);
    if (rr.status === 403) throw new Error("GitHub şu an çok fazla istek aldı. Birkaç dakika sonra tekrar dene ya da Ayarlar'a GitHub anahtarı ekle.");
    if (!rr.ok) throw new Error("GitHub cevap vermedi (" + rr.status + ").");
    const info = ri.ok ? await ri.json() : {};
    const rels = (await rr.json()).filter((r) => !r.draft).map((r) => ({
      tag: r.tag_name, name: r.name || r.tag_name, date: (r.published_at || r.created_at || "").slice(0, 10), body: r.body || "", pre: !!r.prerelease,
      apks: (r.assets || []).filter((x) => /\.apk$/i.test(x.name)).map((x) => ({ name: x.name, url: x.browser_download_url, size: x.size, downloads: x.download_count, updated: x.updated_at }))
    }));
    return { owner: p.owner, repo: p.repo, description: info.description || "", homepage: info.homepage || "", pages: info.has_pages ? `https://${p.owner}.github.io/${p.repo}/` : "", releases: rels };
  }
  // Depodaki android/app/build.gradle'dan paket adı(ları) (applicationId)
  /* (2026-12-20, kullanıcı: "Uygulama yüklü ama buton böyle görünüyor" - Saha Futbol'da "Yükle") KÖK SEBEP: paket adı yalnızca
     android/app/build.gradle'dan okunuyordu; Saha Futbol Godot ile yapıldığından adı oyun/export_presets.cfg'de
     (package/unique_name="com.azat.sahafutbol"). Paket adı boş kalınca mağaza telefondaki kurulu uygulamayı göremiyordu.
     Artık önce eski yol denenir, olmazsa deponun dosya listesinden export_presets.cfg ve başka klasördeki build.gradle(.kts) okunur.
     Sonuç cihazda 12 saat saklanır (mağaza her açılışta GitHub'a sormaz). */
  async function repoTree(owner, repo) {
    const u = `https://api.github.com/repos/${owner}/${repo}/git/trees/HEAD?recursive=1`;
    let r = await fetch(u, { headers: GitHub.headers() }).catch(() => null);
    if (!r || !r.ok) r = await fetch(u).catch(() => null);
    if (!r || !r.ok) return [];
    const j = await r.json(); return (j.tree || []).filter((x) => x.type === "blob").map((x) => x.path).filter((p) => !/(^|\/)(node_modules|\.git|build|\.godot)\//.test(p));
  }
  const ham = (owner, repo, yol) => `https://raw.githubusercontent.com/${owner}/${repo}/HEAD/${yol.split("/").map(encodeURIComponent).join("/")}`;
  function paketAyikla(t) {
    const ids = [...t.matchAll(/applicationId\s*[=(]?\s*['"]([\w.]+)['"]/g), ...t.matchAll(/package\/unique_name\s*=\s*"([\w.]+)"/g)].map((m) => m[1]);
    const ek = [...t.matchAll(/applicationIdSuffix\s*[=(]?\s*['"]([\w.]+)['"]/g)].map((m) => m[1]);
    return ids.concat(...ids.map((i) => ek.map((e) => i + e)));
  }
  async function packagesOf(owner, repo) {
    const key = owner + "/" + repo, onb = LS.get("um.pkgs3", {});
    if (onb[key] && Date.now() - onb[key].t < 12 * 3600e3) return onb[key].v;
    let v = [];
    try {
      const r = await fetch(ham(owner, repo, "android/app/build.gradle"), { cache: "no-store" });
      if (r.ok) v = paketAyikla(await r.text());
      if (!v.length) {
        const yollar = (await repoTree(owner, repo)).filter((p) => /(^|\/)export_presets\.cfg$/.test(p) || /(^|\/)app\/build\.gradle(\.kts)?$/.test(p)).slice(0, 4);
        for (const y of yollar) { const q = await fetch(ham(owner, repo, y), { cache: "no-store" }).catch(() => null); if (q && q.ok) v = v.concat(paketAyikla(await q.text())); }
      }
    } catch {}
    v = [...new Set(v)];
    if (v.length) { onb[key] = { t: Date.now(), v }; LS.set("um.pkgs3", onb); }
    return v;
  }
  /* (2026-12-20, kullanıcı: "Yeni bir uygulama yüklenirken uygulama [ikonu] GitHub'dan alınsın" - önce "kapak" yazmış, "İkon demek
     istedim" diye düzeltti). Depodaki uygulama ikonu sırayla aranır:
     1. Godot: project.godot içindeki config/icon (ör. oyun/ikon.png)
     2. Android: res/mipmap-xxxhdpi → xxhdpi → xhdpi içindeki ic_launcher(.png/.webp) (yalnızca ön plan katmanı olan *_foreground hariç)
     3. Adı icon / ikon / logo olan KARE görsel (oyun içi doku/model klasörleri hariç; en büyüğü)
     Bulunursa Blob döner; yönetim formu bunu kareye kırpıp 256×256 PNG yapar. */
  async function ikonBul(owner, repo) {
    const tum = await repoTree(owner, repo), resim = /\.(png|webp|jpe?g)$/i, varlik = /(^|\/)(varlik\w*|assets?|textures?|karakter|models?|sprites?|addons|node_modules)\//i;
    const al = async (y, kare) => {
      const r = await fetch(ham(owner, repo, y), { cache: "no-store" }).catch(() => null); if (!r || !r.ok) return null;
      const b = await r.blob(); if (b.size < 500) return null;
      let en = 0; try { const im = await createImageBitmap(b); en = Math.min(im.width, im.height); const ok = !kare || Math.abs(im.width - im.height) <= Math.max(im.width, im.height) * 0.1; im.close && im.close(); if (!ok || en < 48) return null; } catch { return null; }
      return { blob: b, yol: y, en };
    };
    // 1. Godot
    for (const pg of tum.filter((p) => /(^|\/)project\.godot$/.test(p)).slice(0, 2)) {
      const r = await fetch(ham(owner, repo, pg), { cache: "no-store" }).catch(() => null); if (!r || !r.ok) continue;
      const m = (await r.text()).match(/config\/icon\s*=\s*"res:\/\/([^"]+)"/); if (!m) continue;
      const kok = pg.includes("/") ? pg.slice(0, pg.lastIndexOf("/") + 1) : "", x = await al(kok + m[1], false); if (x) return x;
    }
    // 2. Android
    for (const d of ["xxxhdpi", "xxhdpi", "xhdpi", "hdpi"]) {
      const l = tum.filter((p) => new RegExp(`res\\/mipmap-${d}\\/ic_launcher(_round)?\\.(png|webp)$`).test(p) && !/\/test\//i.test(p)).sort((a, b) => a.length - b.length);
      for (const y of l.slice(0, 2)) { const x = await al(y, false); if (x) return x; }
    }
    // 3. icon / ikon / logo adlı kare görsel
    const l3 = tum.filter((p) => resim.test(p) && !varlik.test(p) && /(^|\/)[^/]*(icon|ikon|logo)[^/]*$/i.test(p) && !/foreground|background|favicon/i.test(p))
      .sort((a, b) => a.split("/").length - b.split("/").length || a.length - b.length).slice(0, 5);
    let en = null; for (const y of l3) { const x = await al(y, true); if (x && (!en || x.en > en.en)) en = x; }
    return en;
  }



  /* APK dosya adına göre doğru paket: "...Test.apk" / "apk-test" → test soneki taşıyan kimlik; değilse soneksiz kimlik */
  function pickPackage(cands, apkUrl) {
    if (cands.length <= 1) return cands[0] || "";
    const test = /test|deneme/i.test(String(apkUrl || "").split("/").slice(-2).join("/"));
    const ts = cands.filter((c) => /\.(test|deneme|beta)$/i.test(c)), kok = cands.filter((c) => !/\.(test|deneme|beta)$/i.test(c));
    const l = test ? ts : kok; return l.length === 1 ? l[0] : "";
  }
  /* Paket adı boşsa tahmin: futbol-ligi'nin bilinen APK'ları, yoksa deponun build.gradle'ındaki tek applicationId */
  const KNOWN_PKG = { "futbol-ligi/SAHA.apk": "com.azat.saha", "futbol-ligi/Puan-Tablosu.apk": "com.azat.puantablosu", "futbol-ligi/SAHA-Admin.apk": "com.azat.sahaadmin",
    "futbol-ligi/Puan-Tablosu-Kok.apk": "com.azat.puantablosukok", "futbol-ligi/Admin-Kok.apk": "com.azat.adminkok" };
  async function guessPackage(a) {
    if (a.paket || a.kind === "web") return a.paket || "";
    const p = parseRelease(a.apkUrl); if (!p) return "";
    const k = KNOWN_PKG[p.repo + "/" + p.file]; if (k) return k;
    const cache = LS.get("um.pkgGuess2", {}), key = p.owner + "/" + p.repo + "/" + p.tag + "/" + p.file;
    if (cache[key] !== undefined) return cache[key];
    const pk = await packagesOf(p.owner, p.repo), v = pickPackage(pk, a.apkUrl);
    if (pk.length) { cache[key] = v; LS.set("um.pkgGuess2", cache); }
    return v;
  }
  /* (2026-11-28) Mağazaya her zaman KÖK (kararlı) APK girer; test APK'sı uygulama olarak dağıtılmaz, test yalnızca sitesinden açılır.
     Önceden "son yayınlanan sürüm" alınıyordu; Skorbord'da en yeni sürüm "apk-test" olduğu için test APK'sı mağazaya girmişti. */
  const TESTRE = /test|deneme/i;
  const isTestRel = (r) => TESTRE.test(r.tag + " " + r.name);
  function rootRelease(rels) { const w = rels.filter((r) => r.apks.some((x) => !TESTRE.test(x.name)) && !isTestRel(r)); return w.find((r) => !r.pre) || w[0] || null; }
  const rootApks = (rel) => { const l = rel.apks.filter((x) => !TESTRE.test(x.name)); return l.length ? l : rel.apks; };
  const testRelease = (rels) => rels.find((r) => isTestRel(r) || (r.apks.length && r.apks.every((x) => TESTRE.test(x.name)))) || null;
  // Deponun test sitesi (…/<depo>/test/) varsa adresi
  async function testSite(owner, repo) {
    try { const r = await fetch(`https://api.github.com/repos/${owner}/${repo}/contents/test`, { headers: GitHub.headers() }); if (r.ok) return `https://${owner}.github.io/${repo}/test/`; } catch {}
    return "";
  }
  const isTestUrl = (u) => { const p = parseRelease(u); return !!(p && TESTRE.test(p.tag + " " + p.file)); };
  // sürüm adından okunabilir numara: "v1.2.0" → "1.2.0"; numarasız etiketlerde ("apk") tarih kullanılır
  function versionFrom(rel) {
    const m = `${rel.name} ${rel.tag}`.match(/v?(\d+(?:\.\d+){0,3}(?:[-.][\w]+)?)/i);
    return m ? m[1] : rel.date ? rel.date.replace(/-/g, ".") : rel.tag;
  }
  const notesFrom = (body) => String(body || "").split("\n").map((s) => s.replace(/^\s*(?:[-*•]|\d+[.)])\s*/, "").replace(/[#*_`>]/g, "").trim()).filter((s) => s && s.length < 200).slice(0, 12);

  /* ---------- GitHub sürüm istatistikleri (boyut, indirme sayısı) ---------- */
  const STATS_KEY = "um.cache.stats";
  function parseRelease(url) {
    const m = String(url || "").match(/github\.com\/([^/]+)\/([^/]+)\/releases\/download\/([^/]+)\/([^/?#]+)/);
    return m ? { owner: m[1], repo: m[2], tag: decodeURIComponent(m[3]), file: decodeURIComponent(m[4]) } : null;
  }
  async function releaseStats(url, { fresh = false } = {}) {
    const p = parseRelease(url); if (!p) return null;
    const cache = LS.get(STATS_KEY, {}); const hit = cache[url];
    if (!fresh && hit && Date.now() - hit.t < C.statsTtlMs) return hit.v;
    try {
      const r = await fetch(`https://api.github.com/repos/${p.owner}/${p.repo}/releases/tags/${encodeURIComponent(p.tag)}`, { headers: { Accept: "application/vnd.github+json" } });
      if (!r.ok) return hit ? hit.v : null;
      const j = await r.json(); const asset = (j.assets || []).find((x) => x.name === p.file);
      if (!asset) return null;
      const v = { size: asset.size, downloads: asset.download_count, updated: asset.updated_at };
      cache[url] = { t: Date.now(), v }; LS.set(STATS_KEY, cache);
      return v;
    } catch { return hit ? hit.v : null; }
  }

  /* ---------- davetli oturumu ---------- */
  const member = {
    code() { return LS.get("um.invite", ""); },
    async claim(code) {
      code = String(code || "").trim().toLowerCase();
      if (!/^[a-z0-9-]{4,40}$/.test(code)) { const e = new Error("Kod geçersiz."); e.code = "badcode"; throw e; }
      try { await FB.set("claims/" + FB.uid, code); }
      catch (e) { const x = new Error("Bu davet kodu geçerli değil ya da iptal edilmiş."); x.code = "badcode"; throw x; }
      LS.set("um.invite", code); return code;
    },
    async invite() { const c = this.code() || (await FB.get("claims/" + FB.uid).catch(() => null)); if (!c) return null; LS.set("um.invite", c); const iv = await FB.get("invites/" + c).catch(() => null); return iv ? Object.assign({ code: c }, iv) : null; },
    /* (2026-12-09, kullanıcı: "referans kodunu girince isim zorunluluğunu da karşılamak zorundadır") kişinin kendi yazdığı ad.
       Davet adı (yöneticinin verdiği) "name" alanında ayrı durur. */
    adKontrol(ad) {
      ad = String(ad || "").replace(/\s+/g, " ").trim();
      if (ad.length < 2) { const e = new Error("Adını yaz (en az 2 harf)."); e.code = "ad"; throw e; }
      if (ad.length > 40 || !/\p{L}/u.test(ad)) { const e = new Error("Geçerli bir ad yaz."); e.code = "ad"; throw e; }
      return ad;
    },
    async ad() {
      const l = LS.get("um.ad", ""); if (l) return l;
      const v = await FB.get("members/" + FB.uid + "/ad").catch(() => null);
      if (v) LS.set("um.ad", v); return v || "";
    },
    async adKaydet(ad) { ad = this.adKontrol(ad); await FB.update("members/" + FB.uid, { ad }); LS.set("um.ad", ad); return ad; },
    /* Etkinlik istatistiği (yönetici panelinde "Aktif ve istatistik"): açılış sayısı, ilk/son görülme, gün gün giriş,
       uygulamada geçen süre (dakikalık nabız) ve açılan uygulama sayfaları */
    _inc(n) { try { return firebase.database.ServerValue.increment(n); } catch (e) { return n; } },
    gunKey(t) { const d = new Date(t || Date.now()); return d.getFullYear() + String(d.getMonth() + 1).padStart(2, "0") + String(d.getDate()).padStart(2, "0"); },
    async touch(inv) {
      const ua = navigator.userAgent.replace(/\s+/g, " ").slice(0, 190), now = Date.now();
      let surum = ""; try { if (window.UMYerel && UMYerel.surum) surum = String(UMYerel.surum() || "").slice(0, 30); } catch (e) {}
      const u = { code: inv.code, name: String(inv.name || "").slice(0, 60), last: now, ua, oturum: this._inc(1), ["gun/" + this.gunKey(now)]: true, uyg: surum ? "apk " + surum : "site" };
      if (!LS.get("um.ilk", "")) { u.ilk = now; LS.set("um.ilk", "1"); }
      await FB.update("members/" + FB.uid, u).catch(() => {});
      this._nabizKur();
    },
    _nabiz: 0,
    _nabizKur() {
      if (this._nabiz) return;
      this._nabiz = setInterval(() => {
        if (document.hidden) return;
        FB.update("members/" + FB.uid, { last: Date.now(), sure: this._inc(60), ["gun/" + this.gunKey()]: true }).catch(() => {});
      }, 60000);
    },
    gor(appId) { if (!appId) return; FB.update("members/" + FB.uid, { son: String(appId).slice(0, 60), ["gor/" + appId]: this._inc(1) }).catch(() => {}); },
    /* Test sayfasına tek seferlik giriş jetonu (kurallar: yalnızca o testi açılmış davetli ya da sahip yazabilir; test kapalıysa yazılamaz) */
    async testGiris(appId) {
      const harf = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789", r = crypto.getRandomValues(new Uint8Array(32));
      let tok = ""; r.forEach((x) => { tok += harf[x % harf.length]; });
      const t = window.firebase && firebase.database && firebase.database.ServerValue ? firebase.database.ServerValue.TIMESTAMP : Date.now();
      await FB.set("testGiris/" + tok, { app: appId, t });
      return tok;
    },
    async download(app, version, beta) {
      const t = Date.now();
      await Promise.all([
        FB.push("events/dl", { uid: FB.uid, app: app.id, v: version, t, beta: !!beta }),
        FB.update("members/" + FB.uid + "/dl/" + app.id, { v: version, t, beta: !!beta }),
        // (2026-11-28) indirme sayısı: her kişi (davet kodu) bir uygulama için yalnızca bir kez sayılır; tekrar indirmek ya da
        // başka cihazdan indirmek sayıyı artırmaz
        beta ? null : FB.set(`sayac/${app.id}/${this.code()}`, true)
      ]).catch(() => {});
    }
  };

  /* ---------- geliştiriciler: kendi uygulamasını yükler ve düzenler (yönetici onaylayınca mağazaya girer) ----------
     Yönetici bir geliştirici kodu oluşturur (um/gelistirici/<kod>); geliştirici kodu girince oturumu ona bağlanır (um/gclaims/<uid>).
     Başvurular um/gapps/<kod>/<uygulama> altında durur. */
  const dev = {
    code() { return LS.get("um.devCode", ""); },
    async claim(code) {
      code = String(code || "").trim().toLowerCase();
      if (!/^[a-z0-9-]{4,40}$/.test(code)) { const e = new Error("Kod geçersiz."); e.code = "badcode"; throw e; }
      try { await FB.set("gclaims/" + FB.uid, code); }
      catch { const x = new Error("Bu geliştirici kodu geçerli değil ya da kapatılmış."); x.code = "badcode"; throw x; }
      LS.set("um.devCode", code); return code;
    },
    async me() { const c = this.code() || (await FB.get("gclaims/" + FB.uid).catch(() => null)); if (!c) return null; LS.set("um.devCode", c); const d = await FB.get("gelistirici/" + c).catch(() => null); return d ? Object.assign({ code: c }, d) : null; },
    async apps(code) { const v = (await FB.get("gapps/" + code)) || {}; return Object.keys(v).map((k) => Object.assign({ id: k }, v[k])); },
    save(code, id, app) { return FB.set(`gapps/${code}/${id}`, app); },
    remove(code, id) { return FB.remove(`gapps/${code}/${id}`); },
    /* Dosya yükleme (2026-11-27): geliştiricide GitHub anahtarı yoktur. Dosya telefondan parçalar hâlinde Firebase'e yazılır
       (um/parca/<kod>/<dosya>/<n>), en son künyesi (um/yukleme/<kod>/<dosya>) eklenir. Sunucudaki GitHub görevi
       (futbol-ligi/.github/workflows/um-gelistirici.yml) dosyayı GitHub'a aktarır, uygulama kaydındaki "yukleniyor:<dosya>"
       yer tutucusunu gerçek adresle değiştirir ve parçaları siler. */
    PARCA: 512 * 1024,
    newId() { return [...crypto.getRandomValues(new Uint8Array(8))].map((b) => b.toString(16).padStart(2, "0")).join(""); },
    async uploadAs(code, appId, alan, blob, name, id, onProg = () => {}) {
      const n = Math.ceil(blob.size / this.PARCA) || 1;
      const meta = { app: appId, alan, ad: String(name || alan).slice(0, 120), tur: blob.type || "", boyut: blob.size, parca: n, t: Date.now(), durum: "yukleniyor" };
      await FB.set(`yukleme/${code}/${id}`, meta);   // yarıda kalırsa sunucu 6 saat sonra temizler
      for (let i = 0; i < n; i++) {
        const b64 = await b64FromBlob(blob.slice(i * this.PARCA, (i + 1) * this.PARCA));
        await FB.set(`parca/${code}/${id}/${i}`, b64);
        onProg((i + 1) / n);
      }
      await FB.set(`yukleme/${code}/${id}`, Object.assign(meta, { durum: "hazir" }));
      return id;
    }
  };
  const PH = /^yukleniyor:/;
  /* ---------- sürüm sabitleme (2026-11-28) ----------
     GitHub'a yüklenen yeni APK kullanıcıya kendiliğinden gitmez. Yönetici ya da geliştirici "Güncelle"ye basınca sunucu
     o anki APK'nın kopyasını alır (bkz. futbol-ligi/.github/scripts/um-gelistirici.js) ve kullanıcılar o kopyayı indirir. */
  const isPinned = (u) => /\/releases\/download\/um-gelistirici\/s-[^/]+\.apk$/i.test(String(u || ""));
  const pin = {
    async request(kod, app, kaynak) { await FB.set(`sabitle/${kod}/${app}`, { kaynak, t: Date.now(), durum: "bekliyor" }); },
    async wait(kod, app, onTick = () => {}, maxMs = 12 * 60e3) {
      const son = Date.now() + maxMs;
      while (Date.now() < son) {
        const x = await FB.get(`sabitle/${kod}/${app}`).catch(() => null);
        if (x && x.durum === "tamam") return x;
        if (x && x.durum === "hata") throw new Error(x.mesaj || "Sabitlenemedi.");
        onTick(x && x.durum);
        await new Promise((r) => setTimeout(r, 5000));
      }
      throw new Error("Sunucu henüz yanıt vermedi. Birkaç dakika sonra tekrar dene (GitHub görevleri bazen gecikir).");
    },
    // kaynakta yeni bir APK var mı? (GitHub'daki dosyanın yüklenme zamanı yayındaki kopyadan yeni mi)
    async hasNew(a) { if (!a.kaynak) return false; const s = await releaseStats(a.kaynak, { fresh: true }); return !!(s && s.updated && Date.parse(s.updated) > (a.apkMs || 0) + 120000); }
  };
  /* Mağaza için geliştirici uygulamaları: yönetici yayından kaldırmadıysa ve dosyaları hazırsa görünür */
  async function loadDevApps() {
    let v; try { v = (await FB.get("gapps")) || {}; } catch { return []; }
    const out = [];
    Object.entries(v).forEach(([code, l]) => Object.entries(l || {}).forEach(([id, x]) => {
      if (!x || x.engel) return;
      const web = x.kind === "web", main = web ? x.webUrl : x.apkUrl;
      if (!main || PH.test(main)) return;
      const ok = (u) => (u && !PH.test(u) ? u : "");
      out.push(Object.assign(applyDue(normApp({
        id: "g-" + code + "-" + id, name: x.name, short: x.short, description: x.description, category: x.category, kind: web ? "web" : "apk",
        webUrl: web ? x.webUrl : "", apkUrl: web ? "" : x.apkUrl, paket: x.paket, apkMs: x.apkMs, size: x.size, minAndroid: x.minAndroid,
        version: x.version || "1.0", updated: x.updated || (x.t ? new Date(x.t).toISOString().slice(0, 10) : ""), created: x.created || "",
        features: x.features, whatsNew: x.whatsNew, icon: ok(x.icon), video: ok(x.video), screenshots: arr(x.screenshots).map(ok).filter(Boolean),
        dev: code, devId: id, devName: x.devName || "",
        yayin: x.yayin, yakinda: x.yakinda, bekleyen: x.bekleyen, beta: x.beta
      })), { fromDev: true }));
    }));
    return out;
  }

  /* ---------- kullanıcıya özel yerel veriler ---------- */
  const user = {
    favs() { return LS.get("um.favs", []); },
    toggleFav(id) { const f = new Set(this.favs()); f.has(id) ? f.delete(id) : f.add(id); LS.set("um.favs", [...f]); return f.has(id); },
    installed() { return LS.get("um.installed", {}); },
    markInstalled(id, version) { const m = this.installed(); m[id] = version; LS.set("um.installed", m); },
    seen() { return LS.get("um.seen", {}); },
    markSeen(map) { LS.set("um.seen", map); },
    inboxSeen() { return LS.get("um.inboxSeen", 0); },
    setInboxSeen(t) { LS.set("um.inboxSeen", t); }
  };

  /* (2026-12-26) Test sayfasının kapısı bu uygulamaya bağlı mı? Yönetim paneli ve geliştirici sayfası test adresini kaydederken kullanır.
     Kimlikler kapıdaki gibi hoşgörüyle karşılaştırılır (harf büyüklüğü, tire/alt çizgi/nokta, "azataslan065-png" öneki yok sayılır). */
  const kimlikNk = (x) => String(x || "").toLowerCase().replace(/[^a-z0-9]/g, "").replace(/^azataslan065png/, "");
  async function testKapisiDenetle(url, id) {
    let html = "";
    try { const u = /\/$/.test(url) ? url + "index.html" : url; const r = await fetch(u + (u.includes("?") ? "&" : "?") + "k=" + Date.now(), { cache: "no-store" }); if (!r.ok) return null; html = await r.text(); }
    catch (e) { return null; }   // başka alan adı (CORS) ya da bağlantı yok: denetlenemez, engellenmez
    const m = html.match(/test-kapisi\.js["'][^>]*data-uygulama=["']([^"']*)["']/i) || html.match(/data-uygulama=["']([^"']*)["'][^>]*test-kapisi\.js/i);
    if (!m) return { baslik: "Test sayfasında erişim kapısı yok", metin: "Bu adresteki sayfada Uygulama Merkezi test kapısı (test-kapisi.js) bulunamadı. Bağlantıyı bilen herkes testi açabilir ve test kapatıldığında sayfa kapanmaz." };
    const ids = m[1].split(/[\s,]+/).filter(Boolean);
    if (ids.some((x) => x === id || kimlikNk(x) === kimlikNk(id))) return null;
    return { baslik: "Test sayfası başka uygulamaya bağlı", metin: `Bu sayfadaki test kapısı "${ids.join(", ")}" kimliğine bağlı, bu uygulamanın kimliği ise "${id}". Böyle kaydedilirse mağazadan girenler "Test sona erdi" görür. Sayfadaki satıra bu kimlik eklenmeli: data-uygulama="${ids.concat(id).join(" ")}"` };
  }
  window.UMData = { testKapisiDenetle, ikonBul, toDraft, betaDurum, applyDue, nextEdge, REL, rootRelease, rootApks, testRelease, testSite, isTestUrl, pin, isPinned, pickPackage, loadDevApps, dev, pkgsOf, loadOzel, guessPackage, uploadVideo, packagesOf, normalize, normApp, normBeta, linkOf, loadCatalog, loadBeta, draft, publish, changes, GitHub, releases, versionFrom, notesFrom, parseRepo, releaseStats, parseRelease, member, user, LS, arr };
})();
