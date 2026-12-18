# Canlı mağaza ve yönetim panelini gerçek tarayıcıda açar; konsol/JS/istek hatalarını ve ekran görüntülerini kaydeder. Yalnızca okur.
import asyncio, subprocess
from playwright.async_api import async_playwright
DB="https://superlig-208e3-default-rtdb.europe-west1.firebasedatabase.app"
for y in ["/um/testAcik.json","/.json?shallow=true","/um/catalog.json"]:
  print("REST",y,subprocess.run(["curl","-s","-m","20","-o","/dev/null","-w","%{http_code}",DB+y],capture_output=True,text=True).stdout,
        subprocess.run(["curl","-s","-m","20",DB+y],capture_output=True,text=True).stdout[:160].replace("\n"," "))
async def main():
  async with async_playwright() as p:
    b=await p.chromium.launch()
    for ad,u in [("magaza","https://azataslan065-png.github.io/uygulama-merkezi/"),("yonetim","https://azataslan065-png.github.io/uygulama-merkezi/admin.html"),("test-magaza","https://azataslan065-png.github.io/uygulama-merkezi/test/")]:
      c=await b.new_context(viewport={"width":412,"height":880}); pg=await c.new_page(); L=[]
      pg.on("pageerror", lambda e: L.append("JS: "+str(e)[:200]+" || YIĞIN: "+(getattr(e,"stack","") or "")[:500].replace("\n"," / ")))
      pg.on("console", lambda m: m.type in ("error","warning") and L.append(m.type+": "+m.text[:300]))
      pg.on("requestfailed", lambda r: L.append("istek başarısız: "+r.url[:140]+" "+str(r.failure)))
      pg.on("response", lambda r: r.status>=400 and L.append(f"HTTP {r.status}: {r.url[:140]}"))
      try: await pg.goto(u, wait_until="domcontentloaded", timeout=45000)
      except Exception as e: L.append("açılış: "+str(e)[:200])
      await pg.wait_for_timeout(15000)
      t=(await pg.evaluate("document.body?document.body.innerText:''"))[:300].replace("\n"," | ")
      ek=await pg.evaluate("""async()=>{const o={};o.UM_CONFIG=typeof window.UM_CONFIG;o.betikler=[...document.scripts].map(s=>s.src||('satır içi:'+s.textContent.slice(0,60))).slice(0,14);
        for(const f of ['js/config.js','js/fb.js']){try{const r=await fetch(f+'?x='+Date.now(),{cache:'no-store'});const t=await r.text();o[f]=r.status+' '+r.headers.get('content-type')+' '+t.length+'b: '+t.slice(0,140)}catch(e){o[f]='HATA '+e}}
        try{o.sw=(await navigator.serviceWorker.getRegistrations()).length}catch(e){};
        try{o.fb_uid=window.FB&&FB.uid; o.fb_anon=window.FB&&FB.user&&FB.user.isAnonymous; o.fb_mock=window.FB&&FB.mock}catch(e){o.fb='HATA '+e}
        try{const r=await Promise.race([FB.get('testAcik').then(v=>'okundu '+JSON.stringify(v).slice(0,60),e=>'HATA '+(e.code||'')+' '+e.message), new Promise(r=>setTimeout(()=>r('ZAMAN AŞIMI 15sn'),15000))]); o.db_testAcik=r}catch(e){o.db='HATA '+e}
        try{const r=await Promise.race([FB.get('catalog').then(v=>'okundu',e=>'HATA '+(e.code||'')+' '+e.message), new Promise(r=>setTimeout(()=>r('ZAMAN AŞIMI 15sn'),15000))]); o.db_catalog=r}catch(e){o.db2='HATA '+e}
        return o}""")
      for k,v in ek.items(): print("  >",k,":",v)
      print("\n=====",ad,"\nMETİN:",t); [print("  ",x) for x in L[:25]]
      await pg.screenshot(path=f"canli_{ad}.png"); await c.close()
    await b.close()
asyncio.run(main())
