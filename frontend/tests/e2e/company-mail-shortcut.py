"""Real local UI against fixture only; no external calls or mailbox reads."""
import os,re
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright,expect
BASE="http://127.0.0.1:"+os.environ.get("NAV_TEST_PORT","3223")
A={"id":"fixture-dekonica","name":"Dekonica","displayName":"Dekonica","slug":"dekonica","status":"ACTIVE","role":"OWNER","domains":[]}
B={**A,"id":"fixture-deherus","name":"Deherus","displayName":"Deherus","slug":"deherus"}
C={**A,"id":"fixture-member","role":"MEMBER"}
orgs={o["id"]:o for o in (A,B,C)}
def run(browser,w,h):
 c=browser.new_context(viewport={"width":w,"height":h},device_scale_factor=1)
 calls=[]; denied=False
 def handle(route):
  u=urlparse(route.request.url);p=u.path
  if p.startswith("/api/"):
   calls.append((route.request.method,p))
   if route.request.method!="GET":return route.fulfill(status=405,json={"success":False})
   if p=="/api/auth/me": result={"success":True,"user":{"id":"fixture","email":"uzytkownik@test.invalid"}}
   elif p=="/api/organizations":result={"success":True,"data":[A,B,C]}
   elif p.startswith("/api/organizations/"):
    parts=p.split("/");org=orgs.get(parts[3]);rest="/".join(parts[4:])
    if not org:return route.fulfill(status=403,json={"success":False})
    if not rest:data=org
    elif rest=="workspace":data={"company":org,"tasks":[]}
    elif rest=="mail/setup":data={"ready":False,"domains":[],"accounts":[],"provider":"HOME_PL","mode":"READ_ONLY"}
    else:data=[]
    result={"success":True,"data":data}
   elif p.endswith("/mail/setup"):
    result={"success":True,"data":{"ready":False,"domains":[],"accounts":[],"provider":"HOME_PL","mode":"READ_ONLY"}}
   elif p=="/api/agents/mail/status":
    if denied:return route.fulfill(status=403,json={"success":False,"error":"Nie masz dostępu do poczty Dekonica."})
    result={"success":True,"data":{"mailbox":"office@dekonica.com","state":"DISABLED","enabled":False,"integrationId":"fixture-mail","agentEnabled":True,"savedAlerts":0}}
   elif p=="/api/agents/mail/alerts":
    if denied:return route.fulfill(status=403,json={"success":False,"error":"Nie masz dostępu do poczty Dekonica."})
    result={"success":True,"data":{"items":[]}}
   else:result={"success":True,"data":[],"items":[]}
   return route.fulfill(status=200,json=result)
  if u.hostname not in ("127.0.0.1","localhost"):return route.abort()
  route.continue_()
 c.route("**/*",handle);c.add_init_script("localStorage.setItem('token','fixture-token')")
 p=c.new_page(); errors=[];p.on("pageerror",lambda e: errors.append(str(e)))
 p.goto(BASE+"/company/"+A["id"])
 # Main workspace direct link uses the company ID and stays scoped.
 direct=p.get_by_role("link",name=re.compile("Poczta"))
 expect(direct).to_be_visible(timeout=20000)
 assert direct.get_attribute("href") == "/company/"+A["id"]+"/communication/mail"
 assert not [x for x in calls if x[1].startswith("/api/agents/mail/")]
 if w==1280:
  expect(direct).to_be_in_viewport()
  p.screenshot(path="poczta-dashboard-test.png")
 direct.click();expect(p.get_by_role("button",name="Włącz monitorowanie poczty")).to_be_visible(timeout=20000)
 expect(p.get_by_role("combobox",name="Przełącz firmę")).to_have_value(A["id"])
 assert p.url.endswith("/company/"+A["id"]+"/communication/mail")
 if w==1280:p.screenshot(path="poczta-monitoring-test.png")
 p.get_by_role("link",name="Komunikacja · Dekonica").click()
 expect(p.get_by_role("link",name="Poczta",exact=True)).to_be_visible()
 p.get_by_role("button",name="Komunikacja: Telegram i WhatsApp").click()
 pop=p.get_by_role("dialog",name="Komunikacja")
 expect(pop.get_by_role("link",name=re.compile("Poczta"))).to_be_visible()
 if w==1280:p.screenshot(path="poczta-chmurka-test.png")
 denied=True
 pop.get_by_role("link",name=re.compile("Poczta")).click()
 expect(p.get_by_text("Nie masz dostępu do poczty Dekonica.",exact=True).first).to_be_visible(timeout=20000)
 expect(p.get_by_role("button",name="Włącz monitorowanie poczty")).to_have_count(0)
 if w==1280:p.screenshot(path="poczta-brak-dostepu-test.png")
 before=len([x for x in calls if x[1].startswith("/api/agents/mail/")])
 p.goto(BASE+"/company/"+B["id"]+"/communication")
 expect(p.get_by_role("link",name="Poczta",exact=True)).to_be_visible(timeout=20000)
 p.get_by_role("link",name="Poczta",exact=True).click()
 expect(p.get_by_role("button",name="Dodaj konto")).to_be_disabled()
 expect(p.get_by_text("Konfigurator wymaga aktywacji",exact=False)).to_be_visible()
 expect(p.get_by_role("button",name="Włącz monitorowanie poczty")).to_have_count(0)
 p.goto(BASE+"/company/"+C["id"]+"/communication/mail")
 expect(p.get_by_text("Nie można potwierdzić dostępu do ustawień poczty tej spółki.")).to_be_visible()
 assert len([x for x in calls if x[1].startswith("/api/agents/mail/")])==before
 assert not [x for x in calls if x[0]!="GET"]
 assert not errors,errors
 print(f"PASS {w}x{h}: visible shortcuts, owner path, same company, underlying 403, foreign/member denied; no writes.")
 c.close()
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path=os.environ.get("CHROMIUM_PATH","/tmp/chromium"),args=["--no-sandbox"])
 for viewport in [(1280,920),(390,844)]:run(b,*viewport)
 b.close()
