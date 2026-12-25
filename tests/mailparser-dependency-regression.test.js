"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { simpleParser } = require("mailparser");
const HomePlMailConnector = require("../connectors/mail/HomePlMailConnector");

const headers = ["From: Anna <sender@example.invalid>", "To: Test <recipient@example.invalid>", "Date: Fri, 25 Dec 2026 08:00:00 +0100", "Message-ID: <synthetic@example.invalid>", "Subject: Syntetyczna faktura", "MIME-Version: 1.0"];
function message(lines) { return Buffer.from([...headers, ...lines, ""].join("\r\n"), "utf8"); }
const plain = message(["Content-Type: text/plain; charset=UTF-8", "Content-Transfer-Encoding: 8bit", "", "Zażółć gęślą jaźń. Faktura nr TEST-1."]);
const html = message(["Content-Type: text/html; charset=UTF-8", "Content-Transfer-Encoding: 8bit", "", "<!doctype html><html><body><h1>Termin płatności</h1><p>Zażółć gęślą jaźń &amp; gotowe.</p><ul><li>Pierwsza</li><li>Druga</li></ul><ol start=\"4\"><li>Czwarta</li></ol><table><tr><td>Pozycja</td><td>100 PLN</td></tr></table><a href=\"https://example.invalid/invoice\">Dokument</a><script>doNotIncludeMe()</script><img src=\"https://example.invalid/img.png\" alt=\"Obraz\"></body></html>"]);
const nested = message(["Content-Type: multipart/mixed; boundary=outer", "", "--outer", "Content-Type: multipart/alternative; boundary=inner", "", "--inner", "Content-Type: text/plain; charset=UTF-8", "Content-Transfer-Encoding: quoted-printable", "", "Faktura TEST-2 =C5=BC=C3=B3=C5=82=C4=87", "--inner", "Content-Type: text/html; charset=UTF-8", "", "<p>Faktura TEST-2</p><p><strong>Kwota</strong> 123 PLN</p>", "--inner--", "--outer", "Content-Type: application/octet-stream; name=invoice.bin", "Content-Disposition: attachment; filename=invoice.bin", "Content-Transfer-Encoding: base64", "", "QUJDREVG", "--outer--"]);
const deep = message(["Content-Type: text/html; charset=UTF-8", "", "<div>".repeat(200) + "Głęboka wiadomość" + "</div>".repeat(200)]);

test("real mailparser decodes plain, HTML fallback, nested MIME and attachments", async () => {
  const p = await simpleParser(plain);
  assert.match(p.text, /Zażółć gęślą jaźń/);
  assert.equal(p.messageId, "<synthetic@example.invalid>");
  const h = await simpleParser(html, { skipHtmlToText: false, skipImageLinks: true });
  for (const token of [/Termin płatności/i, /Zażółć gęślą jaźń & gotowe/, /Pierwsza/, /Druga/, /Czwarta/, /100 PLN/, /Dokument/, /https:\/\/example\.invalid\/invoice/]) assert.match(h.text, token);
  assert.doesNotMatch(h.text, /doNotIncludeMe/);
  const n = await simpleParser(nested);
  assert.match(n.text, /Faktura TEST-2 żółć/);
  assert.equal(n.attachments.length, 1);
  assert.equal(n.attachments[0].filename, "invoice.bin");
  assert.deepEqual(n.attachments[0].content, Buffer.from("ABCDEF"));
  assert.match((await simpleParser(deep)).text, /Głęboka wiadomość/);
});

test("HomePlMailConnector parses real MIME without network and returns metadata only", async () => {
  let released = 0, loggedOut = 0;
  const sources = [plain, html, nested];
  const connector = new HomePlMailConnector({});
  // Replace only IMAP transport. No credentials, real service, or DB are touched.
  connector.createClient = () => ({
    mailbox: { exists: sources.length, uidValidity: 42 },
    async connect() {},
    async getMailboxLock(name) { assert.equal(name, "INBOX"); return { release() { released++; } }; },
    async *fetch(range, options) {
      assert.equal(range, "1:*"); assert.equal(options.source, true);
      for (let i = 0; i < sources.length; i++) yield { uid: i+1, source: sources[i], internalDate: new Date("2026-12-25") };
    },
    async logout() { loggedOut++; }
  });
  const rows = await connector.fetchRecentMessages(3);
  assert.equal(rows.length, 3);
  assert.match(rows[1].preview, /Zażółć gęślą jaźń & gotowe/);
  assert.equal(rows[2].from, "sender@example.invalid");
  assert.equal(rows[2].uidValidity, "42");
  assert.deepEqual(rows[2].attachments, [{ filename: "invoice.bin", contentType: "application/octet-stream", size: 6 }]);
  for (const row of rows) {
    assert.ok(row.preview.length <= 600);
    assert.equal(Object.hasOwn(row, "text"), false);
    assert.equal(Object.hasOwn(row, "html"), false);
    for (const attachment of row.attachments) assert.equal(Object.hasOwn(attachment, "content"), false);
  }
  assert.equal(released, 1);
  assert.equal(loggedOut, 1);
});
