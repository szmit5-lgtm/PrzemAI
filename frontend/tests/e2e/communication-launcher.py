"""Offline smoke for floating communication button. No real API or messages."""
import os,re
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright,expect
BASE="http://127.0.0.1:"+os.environ.get("NAV_TEST_PORT","3219")
A={"id":"fixture-dekonica","name":"Dekonica TEST","displayName":"Dekonica TEST","status":"ACTIVE","role":"OWNER","slug":"dekonica","domains":[]}
B={"id":"fixture-deherus","name":"Deherus TEST","displayName":"Deherus TEST","status":"ACTIVE","role":"ADMIN","slug":"deherus","domains":[]}
ORGS={o["id"]:o for o in (A,B)}
def run(browser,w,h):
 ctx=browser.new_context(viewport={"width":w,"height":h})
 calls=[]; errors=[]
 def fixture(route):
  u=urlparse(route.request.url);p=u.path
  if p.startswith("/api/"):
   calls.append((route.request.method,p))
   if route.request.method!="GET":return route.fulfill(status=405,json={"success":False})
   if p=="/api/auth/me": result={"success":True,"user":{"id":"fixture-user","email":"fixture@example.test"}}
   elif p=="/api/organizations":result={"success":True,"data":[A,B]}
   elif p.startswith("/api/organizations/"):
    parts=p.split("/");org=ORGS.get(parts[3]);suffix="/".join(parts[4:])
    if not org:return route.fulfill(status=403,json={"success":False,"error":"synthetic forbidden"})
    if not suffix:value=org
    elif suffix=="workspace":value={"company":org,"tasks":[]}
    elif suffix=="finance/status":value={"linked":False,"canView":False,"canManage":False}
    elif suffix=="finance/summary":value={"count":0,"amounts":[]}
    elif suffix.startswith("finance/report/"):value={"rows":[]}
    elif suffix=="bank/summary":value={"accounts":[]}
    elif suffix=="investments":value={"scope":"ORGANIZATION_PROJECTS_ONLY","items":[]}
    else:value=[]
    result={"success":True,"data":value}
   else:result={"success":True,"data":[],"items":[]}
   return route.fulfill(status=200,json=result)
  if u.hostname not in ("127.0.0.1","localhost"):return route.abort()
  route.continue_()
 ctx.route("**/*",fixture);ctx.add_init_script("localStorage.setItem('token','fixture-token');")
 page=ctx.new_page();page.on("pageerror",lambda e: errors.append(str(e)))
 button=page.get_by_role("button",name="Komunikacja: Telegram i WhatsApp")
 dialog=page.get_by_role("dialog",name="Komunikacja")
 select=lambda:page.get_by_role("combobox",name="Przełącz firmę")
 def open_for(name,id=None):
  before=page.url;button.click();expect(dialog).to_be_visible(timeout=12000)
  expect(dialog.get_by_text(name,exact=True)).to_be_visible()
  assert page.url==before
  base=("/company/"+id if id else "")+"/communication"
  expect(dialog.get_by_role("link",name=re.compile("Telegram"))).to_have_attribute("href",base+"#telegram")
  expect(dialog.get_by_role("link",name=re.compile("WhatsApp"))).to_have_attribute("href",base+"#whatsapp")
  rect=dialog.bounding_box();assert rect["x"]>=0 and rect["y"]>=0 and rect["x"]+rect["width"]<=w+1 and rect["y"]+rect["height"]<=h+1,rect
  assert page.evaluate("document.documentElement.scrollWidth <= window.innerWidth + 2")
 page.goto(BASE+"/login");expect(page.get_by_role("heading",name="Witaj ponownie",exact=False)).to_be_visible(timeout=12000) if page.get_by_role("heading",name="Witaj ponownie",exact=False).count() else None
 expect(button).to_have_count(0)
 page.goto(BASE+"/");expect(button).to_be_visible();open_for("Konto osobiste")
 page.keyboard.press("Escape");expect(dialog).to_have_count(0);expect(button).to_be_focused()
 select().select_option(A["id"]);expect(select()).to_have_value(A["id"]);open_for(A["name"],A["id"])
 # An explicit company switch on the same dashboard closes old links.
 select().select_option(B["id"]);expect(select()).to_have_value(B["id"]);expect(dialog).to_have_count(0)
 open_for(B["name"],B["id"])
 dialog.get_by_role("link",name=re.compile("WhatsApp")).click()
 expect(page).to_have_url(re.compile("/company/fixture-deherus/communication#whatsapp$"))
 expect(dialog).to_have_count(0);expect(select()).to_have_value(B["id"])
 page.goto(BASE+"/company/fixture-dekonica/finance");expect(select()).to_have_value(A["id"])
 open_for(A["name"],A["id"])
 if os.environ.get("QA_DIR"):page.screenshot(path=os.path.join(os.environ["QA_DIR"],f"bubble-{w}.png"))
 dialog.get_by_role("button",name="Zamknij komunikację").click();expect(dialog).to_have_count(0);expect(button).to_be_focused()
 # Explicitly unauthorized company never falls back to personal or other company.
 page.goto(BASE+"/company/forbidden/communication");expect(button).to_be_visible();button.click();expect(dialog.get_by_role("alert")).to_be_visible()
 expect(dialog.get_by_role("link")).to_have_count(0)
 assert not [c for c in calls if c[1].startswith("/api/whatsapp/") or c[0]!="GET"],calls
 assert not errors,errors
 print(f"PASS {w}x{h}: authenticated only; personal/A/B and nested finance; no navigation until link chosen; Escape, close, company switch, denied scope; zero POST or inbox requests")
 ctx.close()
with sync_playwright() as pw:
 browser=pw.chromium.launch(executable_path=os.environ.get("CHROMIUM_PATH","/usr/bin/chromium"),args=["--no-sandbox"])
 for viewport in [(1440,900),(390,844)]:run(browser,*viewport)
 browser.close()
