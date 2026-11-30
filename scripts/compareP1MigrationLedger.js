"use strict";

const { execFileSync } = require("node:child_process");
const { createHash } = require("node:crypto");
const { readFileSync } = require("node:fs");

const NAME = /^\d{14}_[a-zA-Z0-9_]{1,100}$/;
const SHA = /^[a-f0-9]{40}$/;
const digest = bytes => createHash("sha256").update(bytes).digest("hex");
const git = (...args) => execFileSync("git", args, { stdio: ["ignore", "pipe", "ignore"] });

function matchingBytes(bytes, checksum) {
  if (digest(bytes) === checksum) return "exact";
  const lf = bytes.toString("utf8").replace(/\r\n/g, "\n");
  if (digest(lf) === checksum) return "LF";
  if (digest(lf.replace(/\n/g, "\r\n")) === checksum) return "CRLF";
  return null;
}

function compareLedger(rows, candidate, recordedProduction) {
  if (!Array.isArray(rows) || rows.length > 1000 || !SHA.test(candidate) || !SHA.test(recordedProduction)) {
    throw new Error("INVALID_LEDGER_COMPARISON_INPUT");
  }
  for (const sha of [candidate, recordedProduction]) git("cat-file", "-e", sha + "^{commit}");
  const manifest = new Set(git("ls-tree", "-r", "--name-only", candidate, "--", "prisma/migrations/")
    .toString().split("\n").map(file => /^prisma\/migrations\/([^/]+)\/migration\.sql$/.exec(file)?.[1]).filter(Boolean));
  const differences = [];
  let unknown = 0;
  let unfinished = 0;
  for (const row of rows) {
    if (!row.finished) unfinished++;
    if (!NAME.test(row.name) || !manifest.has(row.name)) { unknown++; continue; }
    const filename = "prisma/migrations/" + row.name + "/migration.sql";
    const candidateMatch = matchingBytes(git("show", candidate + ":" + filename), row.checksum);
    if (candidateMatch === "exact") continue;
    let recordedMatch = null;
    try { recordedMatch = matchingBytes(git("show", recordedProduction + ":" + filename), row.checksum); }
    catch { /* The migration may postdate the recorded production commit. */ }
    let historyMatch = null;
    if (!candidateMatch && !recordedMatch) {
      for (const sha of git("log", "--all", "--format=%H", "--", filename).toString().trim().split("\n").filter(value => SHA.test(value))) {
        try {
          const format = matchingBytes(git("show", sha + ":" + filename), row.checksum);
          if (format) { historyMatch = { sha, format }; break; }
        } catch { /* A historical deletion has no file to compare. */ }
      }
    }
    differences.push({ migration: row.name, candidateMatch, recordedMatch, historyMatch });
  }
  return { candidate, recordedProduction, checked: rows.length, unknown, unfinished, differences };
}

if (require.main === module) {
  try {
    console.log(JSON.stringify(compareLedger(JSON.parse(readFileSync(0, "utf8")), ...process.argv.slice(2))));
  } catch {
    console.error("P1_LEDGER_COMPARISON_FAILED");
    process.exitCode = 1;
  }
}
module.exports = { compareLedger, matchingBytes };
