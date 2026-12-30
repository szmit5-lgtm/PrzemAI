"""Offline desktop/mobile verification for communication navigation and the
owner-only message preview. No actual accounts, messages or provider requests."""
import os,re
from urllib.parse import urlparse,parse_qs
from playwright.sync_api import sync_playwright,expect
BASE="http://127.0.0.1:"+os.environ.get("NAV_TEST_PORT","3219")
A={"id":"fixture-dekonica","name":"Dekonica TEST","displayName":"Dekonica TEST","status":"ACTIVE","role":"OWNER","slug":"dekonica","domains":[]}
B={"id":"fixture-deherus","name":"Deherus TEST","displayName":"Deherus TEST","status":"ACTIVE","role":"ADMIN","slug":"deherus","domains":[]}
orgs={o["id"]:o for o in (A,B)}
def run(browser,w,h):
 ctx=browser.new_context(viewport={"width":w,"height":h})
 calls=[]; errors=[]; inbox_queries=[]
 def fixture(route):
  u=urlparse(route.request.url); p=u.path
  if p.startswith("/api/"):
   calls.append((route.request.method,p))
   if route.request.method!="GET": return route.fulfill(status=405,json={"success":False})
   if p=="/api/auth/me": result={"success":True,"user":{"id":"fixture-user","email":"fixture@example.test"}}
   elif p=="/api/organizations":result={"success":True,"data":[A,B]}
   elif p.startswith("/api/organizations/"):
    parts=p.split("/"); org=orgs.get(parts[3]); suffix="/".join(parts[4:])
    if not org: return route.fulfill(status=403,json={"success":False,"error":"synthetic forbidden"})
    if not suffix: value=org
    elif suffix=="workspace": value={"company":org,"tasks":[]}
    elif suffix=="finance/summary": value={"count":0,"amounts":[]}
    elif suffix.startswith("finance/report/"): value={"rows":[]}
    elif suffix=="bank/summary": value={"accounts":[]}
    elif suffix=="investments": value={"scope":"ORGANIZATION_PROJECTS_ONLY","items":[]}
    else: value=[]
    result={"success":True,"data":value}
   elif p=="/api/whatsapp/organizations/fixture-dekonica/messages":
    q=parse_qs(u.query);inbox_queries.append(q)
    assert q.get("limit")==["100"]
    first={"id":"fixture-message","contactWaId":"10000000000","direction":"INBOUND","text":"SYNTHETIC-DEKONICA-ONLY","messageType":"text","receivedAt":"2026-12-29T10:00:00Z"}
    if q.get("contact"):
     assert q["contact"]==["10000000000"]
     rows=[first,{**first,"id":"older-message","text":"CONTACT-OLDER-EVIDENCE"}]
    else:
     rows=[first]+[{**first,"id":f"message-{i}","contactWaId":"20000000000","text":f"test row {i}"} for i in range(1,100)]
    result={"success":True,"data":rows}
   else: result={"success":True,"data":[],"items":[]}
   return route.fulfill(status=200,json=result)
  if u.hostname not in ("127.0.0.1","localhost"):return route.abort()
  route.continue_()
 ctx.route("**/*",fixture)
 ctx.add_init_script("localStorage.setItem('token','fixture-token');")
 page=ctx.new_page();page.on("pageerror",lambda e: errors.append(str(e)))
 select=lambda:page.get_by_role("combobox",name="Przełącz firmę")
 def open_channel(name):
  page.get_by_role("button",name="Komunikacja: Telegram i WhatsApp").click()
  page.get_by_role("dialog",name="Komunikacja").get_by_role("link",name=re.compile(name)).click()
 def check_hub(name):
  expect(page.get_by_role("heading",name="Telegram i WhatsApp",exact=True)).to_be_visible(timeout=12000)
  expect(page.get_by_text("Centrum komunikacji · "+name,exact=True)).to_be_visible()
  expect(page.get_by_text("Połączenie niepotwierdzone.",exact=True)).to_be_visible()
  assert page.evaluate("document.documentElement.scrollWidth <= window.innerWidth + 2"), "horizontal overflow"
 page.goto(BASE+"/")
 expect(page.get_by_text("PrzemAI · Konto osobiste",exact=True)).to_be_visible()
 open_channel("Telegram")
 expect(page).to_have_url(re.compile("/communication#telegram$"))
 check_hub("Konto osobiste")
 expect(page.get_by_text("Prywatna historia WhatsApp i grupy",exact=False)).to_be_visible()
 expect(page.get_by_role("button",name="Pokaż wiadomości")).to_have_count(0)
 select().select_option(A["id"])
 expect(page).to_have_url(re.compile("/company/fixture-dekonica$"));expect(select()).to_have_value(A["id"])
 open_channel("WhatsApp")
 expect(page).to_have_url(re.compile("/company/fixture-dekonica/communication#whatsapp$"));check_hub(A["name"])
 expect(select()).to_have_value(A["id"])
 assert not [c for c in calls if c[1].startswith("/api/whatsapp/")],calls
 page.get_by_role("button",name="Pokaż wiadomości").click()
 expect(page.get_by_text("SYNTHETIC-DEKONICA-ONLY",exact=True)).to_be_visible()
 expect(page.get_by_role("button",name="Odśwież",exact=True)).to_be_visible()
 expect(page.get_by_text("Wyniki: 100 z 100 pobranych",exact=False)).to_be_visible()
 expect(page.get_by_text("Pobrano maksymalną partię.",exact=False)).to_be_visible()
 page.get_by_role("searchbox",name="Szukaj w pobranych wiadomościach").fill("test row 99")
 expect(page.get_by_text("test row 99",exact=True)).to_be_visible()
 expect(page.get_by_text("Wyniki: 1 z 100 pobranych",exact=False)).to_be_visible()
 expect(page.get_by_text("SYNTHETIC-DEKONICA-ONLY",exact=True)).to_have_count(0)
 page.get_by_role("searchbox",name="Szukaj w pobranych wiadomościach").fill("")
 page.get_by_role("button",name="Pokaż rozmowę z +10000000000",exact=True).click()
 expect(page.get_by_text("CONTACT-OLDER-EVIDENCE",exact=True)).to_be_visible()
 expect(page.get_by_text("Wyniki: 2 z 2 pobranych",exact=False)).to_be_visible()
 expect(page.get_by_text("test row 99",exact=True)).to_have_count(0)
 page.get_by_role("button",name="Wszystkie kontakty").click()
 expect(page.get_by_text("Wyniki: 100 z 100 pobranych",exact=False)).to_be_visible()
 expect(page.get_by_text("CONTACT-OLDER-EVIDENCE",exact=True)).to_have_count(0)
 assert page.evaluate("document.documentElement.scrollWidth <= window.innerWidth + 2"), "horizontal overflow"
 select().select_option(B["id"]);expect(page).to_have_url(re.compile("/company/fixture-deherus$"));expect(select()).to_have_value(B["id"])
 open_channel("WhatsApp")
 expect(page).to_have_url(re.compile("/company/fixture-deherus/communication#whatsapp$"));check_hub(B["name"])
 expect(select()).to_have_value(B["id"]);expect(page.get_by_text("SYNTHETIC-DEKONICA-ONLY")).to_have_count(0)
 expect(page.get_by_role("button",name="Pokaż wiadomości")).to_have_count(0)
 expect(page.get_by_text("Podgląd jest dostępny wyłącznie dla właściciela tej spółki.")).to_be_visible()
 # Direct forbidden link cannot open a generic inbox or reveal former company.
 page.goto(BASE+"/company/forbidden/communication");expect(page.locator("p[role=alert]")).to_contain_text("Nie można potwierdzić dostępu",timeout=12000)
 expect(page.get_by_role("heading",name="Telegram i WhatsApp")).to_have_count(0)
 # Old URL aliases safe guide and does not issue a pairing code.
 page.goto(BASE+"/agents/telegram");expect(page).to_have_url(re.compile("/communication#telegram$"));check_hub("Konto osobiste")
 assert [c for c in calls if c[1].startswith("/api/whatsapp/")]==[("GET","/api/whatsapp/organizations/fixture-dekonica/messages")]*3,calls
 assert inbox_queries==[{"limit":["100"]},{"limit":["100"],"contact":["10000000000"]},{"limit":["100"]}],inbox_queries
 assert not [c for c in calls if c[0]!="GET"],calls
 assert not errors,errors
 print(f"PASS {w}x{h}: personal -> owner -> 100 scoped messages, local search and contact filter -> admin denied -> foreign denied -> legacy guide; no POST or external request")
 ctx.close()
with sync_playwright() as pw:
 browser=pw.chromium.launch(executable_path=os.environ.get("CHROMIUM_PATH","/usr/bin/chromium"),args=["--no-sandbox"])
 for viewport in [(1440,900),(390,844)]:run(browser,*viewport)
 browser.close()
