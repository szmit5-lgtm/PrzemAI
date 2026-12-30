"""Offline browser regression against a local production Next build.
Run from repo with Chromium + playwright installed: python frontend/tests/e2e/company-navigation.py.
All API responses are synthetic. No external calls, writes or AI."""
import json,re,os
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright,expect
PORT=os.environ.get("NAV_TEST_PORT","3219")
BASE=f"http://127.0.0.1:{PORT}"
A={"id":"fixture-dekonica","name":"Dekonica TEST","displayName":"Dekonica TEST","status":"ACTIVE","role":"OWNER","slug":"dekonica","domains":[]}
B={"id":"fixture-deherus","name":"Deherus TEST","displayName":"Deherus TEST","status":"ACTIVE","role":"ADMIN","slug":"deherus","domains":[]}
ALLOWED={o["id"]:o for o in (A,B)}
def run(browser, width,height):
 ctx=browser.new_context(viewport={"width":width,"height":height})
 calls=[]; errors=[]
 def fixture(route):
  u=urlparse(route.request.url)
  p=u.path
  if p.startswith("/api/"):
   calls.append((route.request.method,p))
   if route.request.method!="GET": return route.fulfill(status=405,json={"success":False})
   if p=="/api/auth/me": data={"success":True,"user":{"id":"fixture-user","email":"fixture@example.test"}}
   elif p=="/api/organizations": data={"success":True,"data":[A,B]}
   elif p in ("/api/organizations/invitations", "/api/organizations/invitations/pending"): data={"success":True,"data":[]}
   elif p.startswith("/api/organizations/"):
    parts=p.split("/"); org=ALLOWED.get(parts[3]); suffix="/".join(parts[4:])
    if not org: return route.fulfill(status=403,json={"success":False,"error":"synthetic forbidden"})
    if not suffix: value=org
    elif suffix=="workspace": value={"company":org,"tasks":[]}
    elif suffix=="finance/status": value={"linked":False,"canView":False,"canManage":False}
    elif suffix=="finance/summary": value={"count":0,"amounts":[]}
    elif suffix.startswith("finance/report/"): value={"rows":[]}
    elif suffix=="bank/summary": value={"accounts":[]}
    elif suffix=="investments": value={"scope":"ORGANIZATION_PROJECTS_ONLY","items":[]}
    else: value=[]
    data={"success":True,"data":value}
   else: data={"success":True,"data":[],"items":[]}
   return route.fulfill(status=200,json=data,headers={"access-control-allow-origin":"*","access-control-allow-headers":"authorization,content-type"})
  if u.hostname not in ("127.0.0.1","localhost"):
   return route.abort()
  route.continue_()
 ctx.route("**/*",fixture)
 ctx.add_init_script("localStorage.setItem('token','fixture-token'); localStorage.setItem('przemai-dashboard-mode','full');")
 page=ctx.new_page()
 page.on("pageerror",lambda e: errors.append(str(e)))
 select=lambda:page.get_by_role("combobox",name="Przełącz firmę")
 def menu_link(label):
  # Both nav layouts share source, but only one is visible.
  if width<1024 and label in ("Spółki",):
   page.get_by_role("button",name="Więcej opcji").click()
   return page.get_by_role("navigation",name="Pozostałe moduły").get_by_role("link",name=label,exact=True)
  if width<1024:
   return page.get_by_role("navigation",name="Nawigacja mobilna").get_by_role("link",name=label,exact=True)
  nav=page.get_by_role("navigation",name=re.compile("Nawigacja główna"))
  return nav.get_by_role("link",name=label,exact=True).filter(visible=True)
 # Start personal, select company, exercise every reported menu entry.
 page.goto(BASE+"/");expect(page.get_by_text("PrzemAI · Konto osobiste",exact=True)).to_be_visible(timeout=12000)
 expect(select()).to_be_visible();select().select_option(A["id"])
 expect(select()).to_have_value(A["id"]);expect(page.get_by_role("heading",name="Co chcesz dziś załatwić?")).to_be_visible()
 for org,other in [(A,B),(B,A)]:
  id=org["id"]
  if org==B:
   select().select_option(id)
   expect(page).to_have_url(re.compile("/company/"+id+"$"));expect(select()).to_have_value(id)
  # Navigate through full menu from dashboard/workspace, verify context.
  menu_link("Finanse").click()
  expect(page).to_have_url(re.compile("/company/"+id+"/finance$"));expect(select()).to_have_value(id)
  expect(page.get_by_role("heading",name="Finanse "+org["name"],exact=True)).to_be_visible()
  page.reload();expect(select()).to_have_value(id)
  menu_link("Sprzedaż").click()
  expect(page).to_have_url(re.compile("/company/"+id+"/sales$"));expect(select()).to_have_value(id)
  expect(page.get_by_role("heading",name="Sprzedaż — "+org["name"],exact=True)).to_be_visible()
  if org==A: expect(page.get_by_text("Wycena pompy ciepła",exact=True)).to_be_visible()
  else: expect(page.get_by_text("Wycena pompy ciepła",exact=True)).to_have_count(0)
  menu_link("Spółki").click()
  expect(page).to_have_url(re.compile(r"/company/setup\?firma="+id+"$"));expect(select()).to_have_value(id)
  page.reload();expect(select()).to_have_value(id)
  menu_link("Finanse").click()
  expect(page).to_have_url(re.compile("/company/"+id+"/finance$"));expect(select()).to_have_value(id)
  assert page.evaluate("localStorage.getItem('przemai-primary-organization')")==id
  assert page.evaluate("localStorage.getItem('przemai-active-organization')")==id
 # Personal explicitly selected: neither company scope nor data gets requested.
 select().select_option("")
 expect(page.get_by_text("PrzemAI · Konto osobiste",exact=True)).to_be_visible()
 expect(select()).to_have_value("")
 assert page.evaluate("localStorage.getItem('przemai-primary-organization')")==None
 assert not [c for c in calls if c[1].startswith(("/api/finance","/api/agents","/api/tasks"))],calls
 assert not [c for c in calls if c[0]!="GET"],calls
 assert not errors,errors
 # A forbidden direct nested route cannot silently link to personal finance/sales.
 page.goto(BASE+"/company/forbidden/sales")
 expect(page.locator("p[role=alert]")).to_contain_text("Nie można potwierdzić dostępu",timeout=12000)
 expect(select()).to_have_value("__unavailable")
 assert page.locator("a[href='/finance'],a[href='/agents/sales']").count()==0
 print(f"PASS {width}x{height}: A and B → finance → sales → companies → finance, reload, personal, unauthorized; {len(calls)} mock GETs")
 ctx.close()
with sync_playwright() as pw:
 browser=pw.chromium.launch(executable_path=os.environ.get("CHROMIUM_PATH","/usr/bin/chromium"),args=["--no-sandbox"])
 for viewport in [(1440,900),(390,844)]:run(browser,*viewport)
 browser.close()
