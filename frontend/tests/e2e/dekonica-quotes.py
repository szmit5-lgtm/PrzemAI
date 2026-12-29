"""Offline desktop/mobile commercial calculator check, entirely fictional values."""
import os,re
from urllib.parse import urlparse,unquote
from playwright.sync_api import sync_playwright,expect
BASE="http://127.0.0.1:"+os.environ.get("NAV_TEST_PORT","3219")
A={"id":"fixture-dekonica","name":"Dekonica TEST","displayName":"Dekonica TEST","status":"ACTIVE","role":"OWNER","slug":"dekonica","domains":[]}
B={"id":"fixture-deherus","name":"Deherus TEST","displayName":"Deherus TEST","status":"ACTIVE","role":"ADMIN","slug":"deherus","domains":[]}
ORGS={o["id"]:o for o in (A,B)}
def run(browser,w,h):
 ctx=browser.new_context(viewport={"width":w,"height":h},accept_downloads=True)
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
    elif suffix=="investments":value={"items":[{"id":"fixture-mielno","name":"Mielno TEST"},{"id":"fixture-other","name":"Inny projekt TEST"}] if org==A else []}
    else:value=[]
    result={"success":True,"data":value}
   else:result={"success":True,"data":[],"items":[]}
   return route.fulfill(status=200,json=result)
  if u.hostname not in ("127.0.0.1","localhost") and u.scheme!="data":return route.abort()
  route.continue_()
 ctx.route("**/*",fixture);ctx.add_init_script("localStorage.setItem('token','fixture-token');")
 page=ctx.new_page();page.on("pageerror",lambda e: errors.append(str(e)))
 select=lambda:page.get_by_role("combobox",name="Przełącz firmę")
 page.goto(BASE+"/");expect(select()).to_be_visible(timeout=12000)
 expect(page.get_by_role("navigation",name="Nawigacja uproszczona")).to_have_count(0)
 select().select_option(A["id"])
 nav=page.get_by_role("navigation",name="Nawigacja uproszczona")
 expect(nav).to_be_visible()
 sale=nav.get_by_role("link",name="Sprzedaż",exact=True)
 expect(sale).to_have_count(1)
 assert page.locator("a[href='/company/fixture-dekonica/sales']").count()==1
 expect(page.locator("a[href='/company/fixture-dekonica/investments/fixture-mielno']")).to_have_count(1)
 expect(page.locator("a[href='/company/fixture-dekonica/investments/fixture-other']")).to_have_count(1)
 assert page.get_by_role("link",name="Komunikacja",exact=True).count()==0
 sale.click()
 expect(page).to_have_url(re.compile("/company/fixture-dekonica/sales$"));expect(select()).to_have_value(A["id"])
 page.get_by_role("button",name=re.compile("Wyceń magazyn energii")).click()
 storage=page.locator("#company-energy-storage-quote");pc=page.locator("#company-heat-pump-quote")
 expect(storage).to_be_visible();expect(pc).to_be_hidden()
 storage.get_by_label("Pojemność magazynu (kWh)",exact=True).fill("56")
 storage.get_by_label("Moc magazynu (kW)",exact=True).fill("39")
 storage.get_by_label(re.compile("Stawka VAT")).fill("23")
 storage.get_by_label("Zakres prac",exact=True).fill("TEST montaż i uruchomienie")
 storage.get_by_role("button",name="Szczegółowy kosztorys").click()
 expect(storage.get_by_text("Do uzupełnienia: 8 pozycji")).to_be_visible()
 storage.get_by_label("Urządzenie / jednostka główna – ilość",exact=True).fill("2")
 storage.get_by_label("Urządzenie / jednostka główna – cena jednostkowa netto",exact=True).fill("12000")
 for row in storage.locator("fieldset").all()[1:]:row.get_by_label("Nie dotyczy").check()
 expect(storage.get_by_text(re.compile(r"Pełny koszt netto: 24\s000,00"))).to_be_visible()
 storage.get_by_label("Docelowa marża (%)",exact=True).fill("20")
 storage.get_by_role("button",name="Użyj wyliczonej ceny netto").click()
 expect(storage.get_by_label("Cena sprzedaży netto (zł)",exact=True)).to_have_value("30000,00")
 expect(storage.get_by_label("Pełny koszt realizacji netto (zł)",exact=True)).to_have_value("24000,00")
 expect(storage.get_by_text(re.compile(r"36\s900,00"))).to_be_visible()
 print_url=storage.get_by_role("link",name="Pobierz projekt do druku / PDF").get_attribute("href")
 html=unquote(print_url.split(",",1)[1]);assert "Magazyn energii z montażem" in html and "56,00 kWh" in html and "39,00 kW" in html
 assert "24\xa0000,00" not in html and "6\xa0000,00" not in html and "marża" not in html
 # Change detailed cost, ensure old-cost mismatch cannot produce draft and no zero default.
 storage.get_by_label("Urządzenie / jednostka główna – cena jednostkowa netto",exact=True).fill("")
 expect(storage.get_by_label("Pełny koszt realizacji netto (zł)",exact=True)).to_have_value("")
 expect(storage.get_by_role("link",name="Pobierz projekt do druku / PDF")).to_have_count(0)
 storage.get_by_label("Urządzenie / jednostka główna – cena jednostkowa netto",exact=True).fill("12000")
 expect(storage.get_by_role("link",name="Pobierz projekt do druku / PDF")).to_be_visible()
 # Switch tabs, independent manual quote remains distinct.
 page.get_by_role("button",name=re.compile("Wyceń pompę ciepła")).click();expect(pc).to_be_visible();expect(storage).to_be_hidden()
 estimate=pc.get_by_role("region",name="Dobór mocy z danych budynku")
 expect(estimate).to_be_visible()
 estimate.get_by_label("Powierzchnia ogrzewana (m²)").fill("150")
 estimate.get_by_label("Stan ocieplenia budynku").select_option("good")
 expect(estimate.get_by_text("6–7,5 kW",exact=True)).to_be_visible()
 expect(pc.get_by_label("Moc pompy (kW)",exact=True)).to_have_value("")
 estimate.get_by_role("button",name="Dodaj oszacowanie do projektu oferty").click()
 expect(pc.get_by_text("Do wydruku dołączono aktualne oszacowanie",exact=False)).to_be_visible()
 estimate.get_by_label("Stan ocieplenia budynku").select_option("uninsulated")
 expect(estimate.get_by_text("16,5–30 kW",exact=True)).to_be_visible()
 expect(pc.get_by_text("Do wydruku dołączono aktualne oszacowanie",exact=False)).to_have_count(0)
 estimate.get_by_role("button",name="Mam wynik OZC").click()
 estimate.get_by_label("Projektowe obciążenie cieplne z OZC (kW)").fill("8,65")
 expect(estimate.get_by_text("8,65 kW",exact=True)).to_be_visible()
 estimate.get_by_role("button",name="Dodaj oszacowanie do projektu oferty").click()
 pc.get_by_label("Moc pompy (kW)",exact=True).fill("12")
 pc.get_by_label("Cena sprzedaży netto (zł)",exact=True).fill("42900")
 pc.get_by_label("Pełny koszt realizacji netto (zł)",exact=True).fill("30200")
 pc.get_by_label(re.compile("Stawka VAT")).fill("8")
 pc.get_by_label("Zakres prac",exact=True).fill("TEST pompa z montażem")
 expect(pc.get_by_role("link",name="Pobierz projekt do druku / PDF")).to_be_visible()
 pc_html=unquote(pc.get_by_role("link",name="Pobierz projekt do druku / PDF").get_attribute("href").split(",",1)[1])
 assert "8,65 kW" in pc_html and "12,00 kW" in pc_html and "6–7,5 kW" not in pc_html
 estimate.get_by_role("button",name="Usuń z projektu").click()
 assert "8,65 kW" not in unquote(pc.get_by_role("link",name="Pobierz projekt do druku / PDF").get_attribute("href").split(",",1)[1])
 if os.environ.get("QA_DIR"):page.screenshot(path=os.path.join(os.environ["QA_DIR"],f"pc-sizing-{w}.png"))
 page.get_by_role("button",name=re.compile("Wyceń magazyn energii")).click()
 expect(storage.get_by_label("Cena sprzedaży netto (zł)",exact=True)).to_have_value("30000,00")
 assert page.evaluate("document.documentElement.scrollWidth <= window.innerWidth + 2")
 if os.environ.get("QA_DIR"):page.screenshot(path=os.path.join(os.environ["QA_DIR"],f"storage-{w}.png"))
 select().select_option(B["id"]);expect(page).to_have_url(re.compile("/company/fixture-deherus$"));expect(select()).to_have_value(B["id"])
 expect(page.get_by_role("group",name="Wybierz typ wyceny")).to_have_count(0)
 page.goto(BASE+"/company/fixture-deherus/sales?wycena=magazyn");expect(page.get_by_text("Brak dostępnego kalkulatora ofert dla tej spółki lub roli.")).to_be_visible()
 expect(page.get_by_label("Wybierz typ wyceny")).to_have_count(0)
 page.goto(BASE+"/company/forbidden/sales?wycena=magazyn");expect(page.locator("p[role=alert]")).to_contain_text("Nie można potwierdzić dostępu",timeout=12000)
 assert not [c for c in calls if c[0]!="GET"],calls
 assert not errors,errors
 print(f"PASS {w}x{h}: single dashboard Sales entry; storage detailed cost 24k / target 20% / net 30k / gross 36.9k; missing row blocks print; PC independent; no unauthorized access, no POST")
 ctx.close()
with sync_playwright() as pw:
 browser=pw.chromium.launch(executable_path=os.environ.get("CHROMIUM_PATH","/usr/bin/chromium"),args=["--no-sandbox"])
 for viewport in [(1440,900),(390,844)]:run(browser,*viewport)
 browser.close()
