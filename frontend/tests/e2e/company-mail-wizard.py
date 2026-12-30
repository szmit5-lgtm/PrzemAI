"""Browser UI against synthetic fixtures: no real credential/provider calls."""
import os,re
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright,expect
BASE="http://127.0.0.1:"+os.environ.get("NAV_TEST_PORT","3230")
A={"id":"test-a","name":"Dekonica TEST","displayName":"Dekonica TEST","slug":"dekonica","role":"OWNER","status":"ACTIVE"}
B={**A,"id":"test-b","slug":"deherus","name":"Deherus TEST","displayName":"Deherus TEST"}
def run(browser,w,h):
 c=browser.new_context(viewport={"width":w,"height":h},device_scale_factor=1)
 calls=[];accounts=[];ready=True;deny_test=False
 def handle(route):
  u=urlparse(route.request.url);p=u.path;m=route.request.method
  if p.startswith("/api/"):
   if p=="/api/auth/me": result={"success":True,"user":{"id":"fixture","email":"uzytkownik@test.invalid"}}
   elif p=="/api/organizations":result={"success":True,"data":[A,B]}
   elif p=="/api/organizations/test-a":result={"success":True,"data":A}
   elif p=="/api/organizations/test-b":result={"success":True,"data":B}
   elif p=="/api/organizations/test-a/mail/setup":
    calls.append((m,p));result={"success":True,"data":{"ready":ready,"domains":["dekonica.example"] if ready else [],"accounts":accounts.copy() if ready else [],"mode":"READ_ONLY","provider":"HOME_PL"}}
   elif p=="/api/organizations/test-b/mail/setup":
    result={"success":True,"data":{"ready":False,"domains":[],"accounts":[],"mode":"READ_ONLY","provider":"HOME_PL"}}
   elif p=="/api/organizations/test-a/mail/test":
    calls.append((m,p));assert route.request.post_data_json=={"email":"office@dekonica.example","imapHost":"serwer1234.home.pl","password":"TEST-ONLY-SECRET"}
    if deny_test:return route.fulfill(status=502,json={"success":False,"error":"Test nieudany."})
    result={"success":True,"data":{"tested":True,"mode":"READ_ONLY"}}
   elif p=="/api/organizations/test-a/mail/connect":
    calls.append((m,p));assert route.request.post_data_json.get("confirmStore") is True
    assert route.request.post_data_json.get("password")=="TEST-ONLY-SECRET"
    row={"id":"fixture-account","email":"office@dekonica.example","imapHost":"serwer1234.home.pl","state":"CONNECTED","testedAt":"2026-12-30T10:00:00Z"}
    accounts.append(row);result={"success":True,"data":row}
   elif p=="/api/organizations/test-a/mail/fixture-account/inbox":
    calls.append((m,p));result={"success":True,"data":{"mode":"READ_ONLY","limit":50,"items":[{"uid":1,"subject":"WIADOMOSC TESTOWA","from":"fixture@sender.invalid","receivedAt":None}]}}
   elif p=="/api/organizations/test-a/mail/fixture-account/disconnect":
    calls.append((m,p));assert route.request.post_data_json=={"confirmDisconnect":True}
    accounts[0]["state"]="DISCONNECTED";result={"success":True,"data":{"disconnected":True}}
   elif p=="/api/agents/mail/status" or p=="/api/agents/mail/alerts":return route.fulfill(status=403,json={"success":False,"error":"Brak dostępu do starego monitoringu."})
   else:result={"success":True,"data":[],"items":[]}
   return route.fulfill(status=200,json=result)
  if u.hostname not in ("127.0.0.1","localhost"):return route.abort()
  route.continue_()
 c.route("**/*",handle);c.add_init_script("localStorage.setItem('token','fixture-token')")
 p=c.new_page();errors=[];p.on("pageerror",lambda e: errors.append(str(e)))
 p.goto(BASE+"/company/test-a/communication/mail")
 add=p.get_by_role("button",name="Dodaj konto")
 expect(add).to_be_enabled(timeout=20000)
 assert all(m=="GET" for m,_ in calls)
 add.click()
 expect(p.get_by_role("heading",name="Dodaj konto e-mail")).to_be_visible()
 p.get_by_label("Adres e-mail").fill("office@dekonica.example")
 p.get_by_label("Hasło skrzynki").fill("TEST-ONLY-SECRET")
 p.get_by_label("Adres serwera IMAP").fill("serwer1234.home.pl")
 expect(p.get_by_role("button",name="Połącz",exact=True)).to_be_disabled()
 if w==1280:p.screenshot(path="poczta-formularz-kandydat.png",full_page=False)
 deny_test=True;p.get_by_role("button",name="Test połączenia").click()
 expect(p.get_by_text("Test nieudany.",exact=True)).to_be_visible()
 expect(p.get_by_role("button",name="Połącz",exact=True)).to_be_disabled()
 deny_test=False;p.get_by_role("button",name="Test połączenia").click()
 expect(p.get_by_text("Test udany",exact=True)).to_be_visible()
 expect(p.get_by_role("button",name="Połącz",exact=True)).to_be_disabled()
 p.get_by_role("checkbox").check();expect(p.get_by_role("button",name="Połącz",exact=True)).to_be_enabled()
 p.get_by_label("Adres serwera IMAP").fill("serwer4321.home.pl");expect(p.get_by_role("button",name="Połącz",exact=True)).to_be_disabled()
 p.get_by_label("Adres serwera IMAP").fill("serwer1234.home.pl")
 p.get_by_role("button",name="Test połączenia").click();expect(p.get_by_text("Test udany",exact=True)).to_be_visible()
 p.get_by_role("checkbox").check();p.get_by_role("button",name="Połącz",exact=True).click()
 expect(p.get_by_text("Konto podłączone.",exact=False)).to_be_visible()
 expect(p.get_by_label("Hasło skrzynki")).to_have_count(0)
 expect(p.get_by_text("office@dekonica.example",exact=True)).to_be_visible()
 assert not [x for x in calls if x[1].endswith("/inbox")]
 p.get_by_role("button",name="Pokaż wiadomości",exact=True).click();expect(p.get_by_text("WIADOMOSC TESTOWA")).to_be_visible()
 if w==1280:p.screenshot(path="poczta-inbox-kandydat.png")
 p.once("dialog",lambda d:d.accept());p.get_by_role("button",name="Odłącz").click()
 expect(p.get_by_text("Skrzynka odłączona.",exact=True)).to_be_visible()
 expect(p.get_by_text("WIADOMOSC TESTOWA")).to_have_count(0)
 assert "TEST-ONLY-SECRET" not in p.evaluate("JSON.stringify(localStorage)+JSON.stringify(sessionStorage)")
 p.goto(BASE+"/company/test-b/communication/mail");expect(p.get_by_role("button",name="Dodaj konto")).to_be_disabled()
 expect(p.get_by_text("office@dekonica.example",exact=True)).to_have_count(0)
 expect(p.get_by_label("Hasło skrzynki")).to_have_count(0)
 p.goto(BASE+"/company/test-a/communication/mail");ready=False;p.reload();expect(p.get_by_role("button",name="Dodaj konto")).to_be_disabled()
 assert not errors,errors
 print(f"PASS {w}x{h}: gated setup, masked input, failed & successful test, changed-value invalidation, explicit consent, connect, on-demand headers, disconnect, no stored password, disabled other company.")
 c.close()
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path=os.environ.get("CHROMIUM_PATH","/tmp/chromium"),args=["--no-sandbox"])
 for viewport in [(1280,920),(390,844)]:run(b,*viewport)
 b.close()
