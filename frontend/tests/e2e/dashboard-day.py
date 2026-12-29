"""Browser regression for calendar/search with synthetic data only."""
import os,re
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright,expect
BASE="http://127.0.0.1:"+os.environ.get("NAV_TEST_PORT","3219")
A={"id":"fixture-dekonica","name":"Dekonica TEST","status":"ACTIVE","role":"OWNER","slug":"dekonica"}
B={"id":"fixture-deherus","name":"Deherus TEST","status":"ACTIVE","role":"MEMBER","slug":"deherus"}
ORGS={o["id"]:o for o in (A,B)}
def run(browser,w,h):
 ctx=browser.new_context(viewport={"width":w,"height":h},timezone_id="America/New_York")
 calls=[]; errors=[]; broken=[False]
 def row(org,id,name): return {"id":id,"name":name,"organizationId":org["id"],"status":"IN_PROGRESS"}
 def fixture(route):
  u=urlparse(route.request.url);p=u.path
  if p.startswith("/api/"):
   calls.append((route.request.method,p))
   if route.request.method!="GET":return route.fulfill(status=405,json={"success":False})
   if p=="/api/auth/me": result={"success":True,"user":{"id":"fixture-user","email":"fixture@example.test"}}
   elif p=="/api/organizations":result={"success":True,"data":[A,B]}
   elif p.startswith("/api/organizations/"):
    parts=p.split("/");org=ORGS.get(parts[3]);suffix="/".join(parts[4:])
    if not org:return route.fulfill(status=403,json={"success":False})
    if not suffix:value=org
    elif suffix=="workspace":
     value={"scope":"ORGANIZATION_ONLY","company":org,"tasks":[{"id":"task","title":"Fixture termin","metadata":{"organizationId":org["id"]},"status":"TODO","priority":"HIGH","dueDate":"2027-01-01T10:00:00.000Z"}]}
    elif suffix=="finance/status":value={"linked":False,"canView":False,"canManage":False}
    elif suffix=="finance/summary":value={"count":0,"amounts":[]}
    elif suffix.startswith("finance/report/"):value={"rows":[]}
    elif suffix=="bank/summary":value={"accounts":[]}
    elif suffix=="investments":
     if broken[0]:return route.fulfill(status=503,json={"success":False})
     value={"scope":"ORGANIZATION_PROJECTS_ONLY","items":[row(A,"fixture-mielno","Żłobek Mielno TEST"),row(B,"foreign","Foreign secret TEST")] if org==A else [row(B,"fixture-lodz","Łódź TEST")]}
    elif suffix=="investments/fixture-mielno":
     value={"investment":row(A,"fixture-mielno","Żłobek Mielno TEST"),"documents":[],"reports":[],"tasks":[],"canManage":True}
    else:value=[]
    result={"success":True,"data":value}
   else:result={"success":True,"data":[],"items":[]}
   return route.fulfill(status=200,json=result)
  if u.hostname not in ("127.0.0.1","localhost") and u.scheme!="data":return route.abort()
  route.continue_()
 ctx.route("**/*",fixture);ctx.add_init_script("localStorage.setItem('token','fixture-token');")
 page=ctx.new_page();page.on("pageerror",lambda e: errors.append(str(e)))
 page.clock.set_fixed_time(__import__("datetime").datetime.fromisoformat("2026-12-31T23:10:00+00:00"))
 select=lambda:page.get_by_role("combobox",name="Przełącz firmę")
 search=lambda:page.get_by_role("searchbox",name="Szukaj projektu w tej spółce")
 page.goto(BASE+"/");expect(select()).to_be_visible(timeout=12000)
 expect(page.locator("time[datetime='2027-01-01']")).to_be_visible()
 expect(page.get_by_role("listitem").filter(has_text="Pt")).to_have_attribute("aria-current","date")
 expect(search()).to_have_count(0)
 assert not [c for c in calls if c[1].startswith("/api/organizations/fixture-")],calls
 select().select_option(A["id"])
 expect(page.get_by_text("Fixture termin",exact=True)).to_be_visible()
 expect(page.get_by_text("Dzisiaj · 01.01.2027",exact=True)).to_be_visible()
 expect(page.get_by_text("Foreign secret TEST",exact=True)).to_have_count(0)
 expect(search()).to_be_visible();search().fill("zlobek mielno")
 result=page.get_by_role("search").get_by_role("link",name="Żłobek Mielno TEST")
 expect(result).to_have_attribute("href","/company/fixture-dekonica/investments/fixture-mielno")
 assert page.get_by_role("search").get_by_role("link").count()==1
 if os.environ.get("DAY_SCREENSHOT"):
  search().press("Escape");page.screenshot(path=f"/tmp/przemai-day-{w}.png",full_page=False);search().fill("zlobek mielno")
 search().press("Escape");expect(search()).to_have_value("")
 search().fill("foreign");expect(page.get_by_role("search").get_by_role("link")).to_have_count(0)
 search().fill("mielno");expect(result).to_be_visible()
 select().select_option(B["id"]);expect(search()).to_have_value("")
 expect(page.get_by_text("Żłobek Mielno TEST",exact=True)).to_have_count(0)
 expect(page.get_by_text("Fixture termin",exact=True)).to_have_count(0)
 search().fill("lodz");expect(page.get_by_role("search").get_by_role("link",name="Łódź TEST")).to_be_visible()
 assert not [c for c in calls if c[1]=="/api/organizations/fixture-deherus/workspace"],calls
 select().select_option(A["id"]);search().fill("mielno");expect(result).to_be_visible()
 broken[0]=True
 page.get_by_role("button",name="Odśwież dane").click()
 expect(search()).to_have_value("");search().fill("mielno")
 expect(page.get_by_text("Nie można potwierdzić listy projektów.",exact=True)).to_be_visible()
 expect(page.get_by_role("search").get_by_role("link")).to_have_count(0)
 broken[0]=False
 page.get_by_role("button",name="Odśwież dane").click()
 search().fill("mielno");expect(result).to_be_visible()
 assert page.evaluate("document.documentElement.scrollWidth <= window.innerWidth+1")
 result.click();expect(page).to_have_url(re.compile("/company/fixture-dekonica/investments/fixture-mielno$"))
 assert not [c for c in calls if c[0]!="GET"],calls
 assert not errors,errors
 print(f"PASS {w}x{h}: Warsaw calendar, role/scope isolation, accent-insensitive search, stale/failure reset, navigation, no writes")
 ctx.close()
with sync_playwright() as pw:
 browser=pw.chromium.launch(executable_path=os.environ.get("CHROMIUM_PATH","/usr/bin/chromium"),args=["--no-sandbox"])
 for viewport in [(1440,900),(390,844)]:run(browser,*viewport)
 browser.close()
