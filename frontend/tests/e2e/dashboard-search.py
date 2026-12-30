"""Browser E2E for scoped counterparty search, synthetic data only."""
import os,re
from urllib.parse import urlparse,parse_qs
from playwright.sync_api import sync_playwright,expect
BASE="http://127.0.0.1:"+os.environ.get("NAV_TEST_PORT","3219")
A={"id":"fixture-dekonica","name":"Dekonica TEST","status":"ACTIVE","role":"OWNER","slug":"dekonica"}
B={"id":"fixture-deherus","name":"Deherus TEST","status":"ACTIVE","role":"MEMBER","slug":"deherus"}
ORGS={o["id"]:o for o in (A,B)}
def run(browser,w,h):
 ctx=browser.new_context(viewport={"width":w,"height":h})
 calls=[]; errors=[]; broken=[False]
 def row(i):
  return {"id":"fixture-"+str(i),"invoiceNumber":"TEST/"+str(i),"direction":"INCOMING","sellerName":"TADMAR TEST" if i in (0,104) else "Other TEST","sellerNip":"1234567890","buyerName":"Fixture company","grossAmount":"100.00","netAmount":"80.00","currency":"PLN","issueDate":"2026-11-02T00:00:00.000Z"}
 invoices=[row(i) for i in range(105)]
 file={"id":"file-tadmar","name":"Umowa Tadmar TEST.pdf","size":1000,"createdAt":"2026-12-01T00:00:00.000Z"}
 def fixture(route):
  u=urlparse(route.request.url);p=u.path
  if p.startswith("/api/"):
   calls.append((route.request.method,p,u.query))
   if route.request.method!="GET":return route.fulfill(status=405,json={"success":False})
   if p=="/api/auth/me": result={"success":True,"user":{"id":"fixture-user","email":"fixture@example.test"}}
   elif p=="/api/organizations":result={"success":True,"data":[A,B]}
   elif p.startswith("/api/organizations/"):
    parts=p.split("/");org=ORGS.get(parts[3]);suffix="/".join(parts[4:])
    if not org:return route.fulfill(status=403,json={"success":False})
    if not suffix:value=org
    elif suffix=="workspace":value={"scope":"ORGANIZATION_ONLY","company":org,"tasks":[]}
    elif suffix=="finance/status":value={"linked":True,"canView":org==A,"canManage":org==A}
    elif suffix=="finance/summary":value={"count":105,"amounts":[]}
    elif suffix.startswith("finance/report/"):value={"rows":[]}
    elif suffix.startswith("finance/investments/"):value={"investments":[]}
    elif suffix=="finance/documents":
     if org!=A:return route.fulfill(status=403,json={"success":False})
     q=parse_qs(u.query);limit=int(q.get("limit",["50"])[0]);offset=int(q.get("offset",["0"])[0])
     if broken[0] and offset>=100:return route.fulfill(status=403,json={"success":False})
     value={"items":invoices[offset:offset+limit],"limit":limit,"offset":offset,"hasMore":offset+limit<len(invoices)}
    elif suffix=="documents":
     if org!=A:return route.fulfill(status=403,json={"success":False})
     return route.fulfill(json={"success":True,"items":[file]})
    elif suffix=="finance/projects":value={"items":[]}
    elif suffix=="bank/summary":value={"accounts":[]}
    elif suffix=="investments":value={"scope":"ORGANIZATION_PROJECTS_ONLY","items":[{"organizationId":org["id"],"id":"mielno","name":"Mielno TEST"}]}
    else:value=[]
    result={"success":True,"data":value}
   else:result={"success":True,"data":[],"items":[]}
   return route.fulfill(status=200,json=result)
  if u.hostname not in ("127.0.0.1","localhost") and u.scheme!="data":return route.abort()
  route.continue_()
 ctx.route("**/*",fixture);ctx.add_init_script("localStorage.setItem('token','fixture-token');")
 page=ctx.new_page();page.on("pageerror",lambda e: errors.append(str(e)))
 select=lambda:page.get_by_role("combobox",name="Przełącz firmę")
 search=lambda:page.get_by_role("searchbox",name="Szukaj w tej spółce")
 box=lambda:page.get_by_role("search",name="Wyszukiwanie w wybranej spółce")
 def enter(text):
  search().fill(text);search().press("Enter")
 page.goto(BASE+"/");expect(select()).to_be_visible(timeout=12000);expect(search()).to_have_count(0)
 select().select_option(A["id"]);expect(search()).to_be_visible()
 search().fill("Tadmar")
 assert not [c for c in calls if c[1].endswith("/finance/documents") or c[1].endswith("/documents")],calls
 search().press("Enter")
 expect(box().get_by_text("Znalezione: 2 · sprawdzono 105 pozycji.",exact=True)).to_be_visible()
 expect(box().get_by_role("link",name=re.compile(r"TEST\/104 TADMAR TEST"))).to_have_attribute("href","/company/fixture-dekonica/finance?strona=3&faktura=fixture-104#faktura-fixture-104")
 expect(box().get_by_role("link",name="Umowa Tadmar TEST.pdf")).to_be_visible()
 assert not [c for c in calls if "tadmar" in c[2].lower()],calls
 assert page.evaluate("document.documentElement.scrollWidth <= window.innerWidth+1")
 if os.environ.get("SEARCH_SCREENSHOT"):page.screenshot(path=f"/tmp/przemai-search-{w}.png",full_page=False)
 broken[0]=True;enter("Tadmar") # same query Enter triggers a fresh scan
 expect(box().get_by_text("Nie udało się potwierdzić wyników faktur.",exact=False)).to_be_visible()
 expect(box().get_by_role("link",name=re.compile(r"TEST\/0 TADMAR TEST"))).to_have_count(0)
 broken[0]=False
 enter("Tadmar");expect(box().get_by_text("Znalezione: 2 · sprawdzono 105 pozycji.",exact=True)).to_be_visible()
 select().select_option(B["id"]);expect(search()).to_have_value("")
 enter("Tadmar");expect(box().get_by_text("Brak uprawnienia do finansów tej spółki.",exact=True)).to_be_visible()
 expect(box().get_by_role("link",name=re.compile("TADMAR TEST"))).to_have_count(0)
 assert not [c for c in calls if c[1] in ("/api/organizations/fixture-deherus/finance/documents","/api/organizations/fixture-deherus/documents")],calls
 select().select_option(A["id"]);enter("Tadmar");expect(box().get_by_role("link",name=re.compile(r"TEST\/104 TADMAR TEST"))).to_be_visible()
 box().get_by_role("link",name=re.compile(r"TEST\/104 TADMAR TEST")).click()
 expect(page).to_have_url(re.compile("finance\\?strona=3&faktura=fixture-104#faktura-fixture-104"))
 expect(page.locator("#faktura-fixture-104")).to_be_visible(timeout=15000)
 expect(page.locator("#faktura-fixture-104")).to_contain_text("TADMAR TEST")
 expect(page.get_by_text("Strona 3 · do 50 dokumentów",exact=True)).to_be_visible()
 page.goto(BASE+"/");expect(search()).to_be_visible()
 enter("Tadmar");expect(box().get_by_role("link",name="Umowa Tadmar TEST.pdf")).to_be_visible()
 box().get_by_role("link",name="Umowa Tadmar TEST.pdf").click()
 expect(page).to_have_url(re.compile("documents#plik-file-tadmar$"));expect(page.locator("#plik-file-tadmar")).to_be_visible(timeout=15000)
 assert not [c for c in calls if c[0]!="GET"],calls
 assert not errors,errors
 print(f"PASS {w}x{h}: Tadmar hits across 2 pages, invoice exact link, document deep link, denial and mid-scan failure, scope isolation, no writes")
 ctx.close()
with sync_playwright() as pw:
 browser=pw.chromium.launch(executable_path=os.environ.get("CHROMIUM_PATH","/usr/bin/chromium"),args=["--no-sandbox"])
 for viewport in [(1440,900),(390,844)]:run(browser,*viewport)
 browser.close()
