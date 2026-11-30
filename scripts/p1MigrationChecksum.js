"use strict";

const { createHash } = require("node:crypto");

function digest(bytes) {
  return createHash("sha256").update(bytes).digest("hex");
}

function matchingBytes(bytes, checksum) {
  if (typeof checksum !== "string" || !/^[a-f0-9]{64}$/.test(checksum)) return null;
  if (digest(bytes) === checksum) return "exact";
  let script;
  try {
    script = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
  } catch {
    return null;
  }
  // Prisma accepts checksums across Windows and Unix line endings. Preserve every
  // other character, including a BOM, standalone CRs and SQL whitespace.
  const lf = script.replace(/\r\n/g, "\n");
  if (digest(lf) === checksum) return "LF";
  if (digest(lf.replace(/\n/g, "\r\n")) === checksum) return "CRLF";
  return null;
}

module.exports = { matchingBytes };
