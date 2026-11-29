"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { mediaReference, readMedia } = require("../api/services/WhatsAppMediaService");

const photo = { id: "123", kind: "image", mime: "image/jpeg" };

test("WhatsApp validates attachment type against the signed message kind", () => {
  assert.deepEqual(mediaReference({ type: "image", image: { id: "123", mime_type: "image/jpeg" } }), photo);
  assert.equal(mediaReference({ type: "document", document: { id: "123", mime_type: "image/jpeg" } }), null);
});

test("WhatsApp rejects untrusted media hosts before sharing the access token", async () => {
  let requests = 0;
  await assert.rejects(readMedia(photo, {
    token: "fixture",
    fetchRequest: async (_url, options) => {
      requests++;
      assert.equal(options.redirect, "error");
      return Response.json({ url: "https://lookaside.fbsbx.com.example.test/file", mime_type: photo.mime, file_size: 12 });
    }
  }), /WHATSAPP_MEDIA_INVALID/);
  assert.equal(requests, 1);
});

test("WhatsApp rejects downloads larger than their signed-provider metadata before parsing", async () => {
  await assert.rejects(readMedia(photo, {
    token: "fixture",
    fetchRequest: async (url) => url.startsWith("https://graph.facebook.com/")
      ? Response.json({ url: "https://lookaside.fbsbx.com/file", mime_type: photo.mime, file_size: 12 })
      : new Response(Buffer.alloc(13)),
    extractor: () => assert.fail("Oversized media reached the extraction service")
  }), /WHATSAPP_MEDIA_INVALID/);
});
