// Tek kayıtta çoklu dosya yükleme denemesi: test/js/data.js içindeki GitHub.putMany'yi geçici "um-deneme" dalında gerçek API ile çalıştırır.
const fs = require('fs'), vm = require('vm');
const store = {}; const ls = { getItem: k => store[k] ?? null, setItem: (k, v) => { store[k] = String(v); }, removeItem: k => { delete store[k]; } };
const window = { UM_CONFIG: { repo: { owner: 'azataslan065-png', name: 'uygulama-merkezi', branch: 'um-deneme' }, assetsDir: 'assets/apps', rootUrl: 'https://x/', siteUrl: 'https://x/' } };
const ctx = vm.createContext({ window, localStorage: ls, sessionStorage: ls, fetch, crypto: globalThis.crypto, console, setTimeout, clearTimeout, AbortController, URL, Blob, atob, btoa, navigator: { userAgent: 'node' }, document: { hidden: false }, FB: {}, location: { href: '' } });
vm.runInContext(fs.readFileSync('test/js/data.js', 'utf8'), ctx);
const G = window.UMData.GitHub; G.token = process.env.GH_TOKEN; if (G.setToken) G.setToken(process.env.GH_TOKEN);
(async () => {
  const b = s => Buffer.from(s).toString('base64');
  const r = await G.putMany([{ path: 'deneme/a.txt', b64: b('bir') }, { path: 'deneme/b.txt', b64: b('iki') }, { path: 'deneme/c.txt', b64: b('üç') }], 'Deneme: tek kayıtta 3 dosya');
  console.log('kayıt', r.commit.sha, 'sonSha', G.sonSha);
  const res = await fetch('https://api.github.com/repos/azataslan065-png/uygulama-merkezi/commits/' + r.commit.sha, { headers: { Authorization: 'Bearer ' + process.env.GH_TOKEN } }).then(x => x.json());
  console.log('dosyalar:', res.files.map(f => f.filename).join(', '), '| ebeveyn sayısı', res.parents.length);
})().catch(e => { console.log('HATA', e.message); process.exit(1); });
