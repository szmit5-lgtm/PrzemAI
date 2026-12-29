"""Investment workflow with synthetic data; all writes intercepted locally."""
import os,re,json
from urllib.parse import urlparse,parse_qs
from playwright.sync_api import sync_playwright,expect
BASE="http://127.0.0.1:"+os.environ.get("NAV_TEST_PORT","3219")
A={"id":"fixture-dekonica","name":"Dekonica TEST","status":"ACTIVE","role":"OWNER","slug":"dekonica"}
B={"id":"fixture-deherus","name":"Deherus TEST","status":"ACTIVE","role":"MEMBER","slug":"deherus"}
ORGS={o["id"]:o for o in (A,B)}
def run(browser,w,h):
 ctx=browser.new_context(viewport={"width":w,"height":h},accept_downloads=True)
 calls=[]; errors=[]; writes=[]
 def project(org):return {"id":"fixture-project","organizationId":org["id"],"name":org["name"]+" Budowa TEST","status":"IN_PROGRESS","progress":42,"assignedUserIds":["member-a"]}
 tasks={"fixture-dekonica":[{"id":"task-a","title":"Próba TEST","status":"TODO","dueDate":"2026-12-30T12:00:00Z"}],"fixture-deherus":[{"id":"task-b","title":"Zadanie B TEST","status":"TODO","dueDate":None}]}
 reports={id:[] for id in ORGS}
 files=[{"id":"file-a","name":"Rysunek TEST R01.pdf","createdAt":"2026-12-01T00:00:00Z","isInvestmentReport":False,"size":1000}]
 def fixture(route):
  u=urlparse(route.request.url);p=u.path;m=route.request.method
  if p.startswith("/api/"):
   calls.append((m,p,u.query))
   if p=="/api/auth/me": result={"success":True,"user":{"id":"fixture-user","email":"fixture@example.test"}}
   elif p=="/api/organizations":result={"success":True,"data":[A,B]}
   elif p.startswith("/api/organizations/"):
    parts=p.split("/");org=ORGS.get(parts[3]);suffix="/".join(parts[4:])
    if not org:return route.fulfill(status=403,json={"success":False})
    id=org["id"]
    if m=="POST" and suffix=="investments/fixture-project/tasks":
     body=route.request.post_data_json;writes.append((id,"task",body));tasks[id].append({"id":"new-"+str(len(writes)),"title":body["title"],"status":"TODO","dueDate":body.get("dueDate")+"T12:00:00Z" if body.get("dueDate") else None})
     return route.fulfill(json={"success":True,"data":tasks[id][-1]})
    if m=="POST" and suffix=="documents" and org==A:
     body=route.request.post_data or "";assert "SZKIC RAPORTU DZIENNEGO" in body;assert "Wykonano próbę TEST" in body
     q=parse_qs(u.query);assert q=={"investmentId":["fixture-project"],"report":["true"]},q
     writes.append((id,"report",q));reports[id].append({"id":"report-new","name":"Szkic-raportu-dziennego-2026-12-29.txt","createdAt":"2026-12-29T12:00:00Z","isInvestmentReport":True})
     return route.fulfill(status=201,json={"success":True,"item":reports[id][-1]})
    if m!="GET":return route.fulfill(status=405,json={"success":False})
    if not suffix:value=org
    elif suffix=="investments": value={"scope":"ORGANIZATION_PROJECTS_ONLY","items":[project(org)]}
    elif suffix=="members":
     assert org==A
     value=[{"status":"ACTIVE","role":"MEMBER","user":{"id":"member-a","email":"assigned@example.test"}},{"status":"ACTIVE","role":"MEMBER","user":{"id":"unassigned","email":"notassigned@example.test"}}]
    elif suffix=="investments/fixture-project":
     value={"investment":project(org),"tasks":tasks[id],"documents":files if org==A else [],"reports":reports[id],"canManage":org==A,"moreTasks":False}
    elif suffix=="investments/fixture-project/finance":
     if org!=A:return route.fulfill(status=403,json={"success":False})
     year=int(parse_qs(u.query)["year"][0]);value={"year":year,"mapping":"EXACT_NAME","totals":[{"currency":"PLN","direction":"INCOMING","net":"100.00","gross":"123.00","vat":"23.00","count":1}] if year==2026 else [],"invoices":[]}
    else:value=[]
    result={"success":True,"data":value}
   else:result={"success":True,"data":[],"items":[]}
   return route.fulfill(status=200,json=result)
  if u.hostname not in ("127.0.0.1","localhost") and u.scheme!="data":return route.abort()
  route.continue_()
 ctx.route("**/*",fixture);ctx.add_init_script("localStorage.setItem('token','fixture-token');")
 page=ctx.new_page();page.on("pageerror",lambda e: errors.append(str(e)))
 def nav(label):return page.get_by_role("navigation",name="Sekcje inwestycji").get_by_role("button",name=label,exact=True)
 page.goto(BASE+"/company/fixture-dekonica/investments/fixture-project")
 expect(page.get_by_role("heading",name="Dekonica TEST Budowa TEST",exact=True)).to_be_visible(timeout=12000)
 assert page.get_by_role("navigation",name="Sekcje inwestycji").get_by_role("button").count()==6
 expect(nav("Przegląd")).to_have_attribute("aria-pressed","true")
 expect(page.get_by_role("button",name="Podsumuj projekt")).to_be_visible()
 assert not [c for c in calls if c[1].endswith("/finance")],calls
 nav("Projekt").click();expect(page.get_by_text("Rysunek TEST R01.pdf",exact=True)).to_be_visible()
 expect(page.get_by_text("Brak rejestru rewizji",exact=False)).to_be_visible()
 nav("Zadania").click();expect(page.get_by_text("Próba TEST",exact=True)).to_be_visible()
 page.get_by_label("Tytuł zadania").fill("Nieszczelność TEST")
 page.get_by_label("Termin (opcjonalnie)").fill("2026-12-31")
 page.get_by_role("button",name="Zgłoś problem",exact=True).click()
 expect(page.get_by_text("Usterka: Nieszczelność TEST",exact=True)).to_be_visible()
 assert writes[-1]==("fixture-dekonica","task",{"title":"Usterka: Nieszczelność TEST","dueDate":"2026-12-31","priority":"HIGH"}),writes
 nav("Koszty").click();expect(page.get_by_text("Zatwierdzony kosztorys",exact=False)).to_be_visible()
 expect(page.get_by_text("Netto 100,00 PLN",exact=True)).to_be_visible()
 nav("Raporty").click()
 page.get_by_label("Dzień raportu").fill("2026-12-29")
 page.get_by_label("Wykonane prace i ilości").fill("Wykonano próbę TEST")
 page.get_by_role("button",name="Przygotuj szkic").click()
 expect(page.get_by_text("SZKIC RAPORTU DZIENNEGO",exact=False)).to_be_visible()
 expect(page.locator("pre")).to_contain_text("Usterka: Nieszczelność TEST")
 assert len(writes)==1,writes
 with page.expect_download() as downloaded:page.get_by_role("button",name="Pobierz szkic TXT").click()
 assert downloaded.value.suggested_filename=="Szkic-raportu-dziennego-2026-12-29.txt"
 page.get_by_role("button",name="Zapisz szkic w projekcie").click()
 expect(page.get_by_text("Szkic raportu zapisany w tym projekcie. Nie został wysłany.",exact=True)).to_be_visible()
 expect(page.get_by_text("Szkic-raportu-dziennego-2026-12-29.txt",exact=True)).to_be_visible()
 assert len(writes)==2,writes
 nav("Zespół").click();expect(page.get_by_text("assigned@example.test",exact=True)).to_be_visible()
 expect(page.get_by_text("notassigned@example.test",exact=True)).to_have_count(0)
 assert page.evaluate("document.documentElement.scrollWidth <= window.innerWidth+1")
 if os.environ.get("PROJECT_SCREENSHOT"):
  nav("Przegląd").click();expect(nav("Przegląd")).to_have_attribute("aria-pressed","true");expect(page.get_by_role("button",name="Podsumuj projekt")).to_be_visible();page.screenshot(path=f"/tmp/przemai-project-{w}.png");nav("Zespół").click()
 page.get_by_role("link",name="Zarządzaj przypisaniami projektu").click()
 expect(page.get_by_role("heading",name="Przypisz pracowników do inwestycji")).to_be_visible(timeout=12000)
 page.goto(BASE+"/company/fixture-deherus/investments/fixture-project#sprawozdania")
 expect(page.get_by_role("heading",name="Deherus TEST Budowa TEST",exact=True)).to_be_visible(timeout=12000)
 expect(nav("Raporty")).to_have_attribute("aria-pressed","true")
 page.get_by_label("Dzień raportu").fill("2026-12-29")
 page.get_by_label("Wykonane prace i ilości").fill("Praca B TEST")
 page.get_by_role("button",name="Przygotuj szkic").click()
 expect(page.get_by_role("button",name="Zapisz szkic w projekcie")).to_have_count(0)
 expect(page.locator("pre")).not_to_contain_text("Usterka: Nieszczelność TEST")
 nav("Zespół").click();expect(page.get_by_text("Masz dostęp do tej inwestycji.",exact=False)).to_be_visible()
 assert not [c for c in calls if c[1].endswith("fixture-deherus/members")],calls
 page.goto(BASE+"/company/forbidden/investments/fixture-project")
 expect(page.get_by_role("alert")).to_be_visible(timeout=12000)
 expect(page.get_by_role("navigation",name="Sekcje inwestycji")).to_have_count(0)
 assert not errors,errors
 print(f"PASS {w}x{h}: six sections, scoped issue+due date, daily draft/download/save, permissions, team link, finance and verified member/denied project; writes mocked only")
 ctx.close()
with sync_playwright() as pw:
 browser=pw.chromium.launch(executable_path=os.environ.get("CHROMIUM_PATH","/usr/bin/chromium"),args=["--no-sandbox"])
 for viewport in [(1440,900),(390,844)]:run(browser,*viewport)
 browser.close()
