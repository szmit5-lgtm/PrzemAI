"use strict";

const http = require("node:http");
const { createRequire } = require("node:module");
const { join } = require("node:path");

const controlPrefix = "/__przemai_maintenance/";
const internalPort = 18080;
const internalReadRoutes = [
  /^\/health$/,
  /^\/api\/(?:chat|organizations|whatsapp\/status)$/,
  /^\/api\/organizations\/[a-zA-Z0-9_-]+\/(?:finance\/summary|investments)$/,
  /^\/api\/organizations\/[a-zA-Z0-9_-]+\/investments\/[a-zA-Z0-9_-]+$/
];

function createFence(app, windowId, { fenceOnly = false } = {}) {
  if (!/^[a-zA-Z0-9._-]{8,80}$/.test(windowId)) throw new Error("INVALID_MAINTENANCE_WINDOW");
  let closed = true;
  let active = 0;

  function publicRequest(req, res, expectContinue = false) {
    if (closed) {
      res.writeHead(503, {
        "Cache-Control": "no-store",
        "Content-Type": "application/json",
        "Connection": "close",
        "Retry-After": "60",
        "X-PrzemAI-Maintenance": windowId
      });
      return res.end('{"status":"maintenance"}');
    }
    if (req.url.startsWith(controlPrefix)) {
      res.writeHead(404, { "Cache-Control": "no-store" });
      return res.end();
    }
    active++;
    let completed = false;
    const finish = () => {
      if (!completed) { completed = true; active--; }
    };
    res.once("finish", finish);
    res.once("close", finish);
    if (expectContinue) res.writeContinue();
    return app(req, res);
  }

  function internalRequest(req, res) {
    if (req.url === controlPrefix + "status" && req.method === "GET") {
      res.writeHead(200, { "Content-Type": "application/json", "Cache-Control": "no-store" });
      return res.end(JSON.stringify({ windowId, closed, active }));
    }
    if (req.method === "POST" && [controlPrefix + "open", controlPrefix + "close"].includes(req.url)) {
      if (fenceOnly && req.url.endsWith("/open")) {
        res.writeHead(409, { "Cache-Control": "no-store" });
        return res.end();
      }
      closed = req.url.endsWith("/close");
      res.writeHead(204, { "Cache-Control": "no-store" });
      return res.end();
    }
    if (!fenceOnly && req.method === "GET" && internalReadRoutes.some(route => route.test(req.url))) {
      return app(req, res);
    }
    res.writeHead(404, { "Cache-Control": "no-store" });
    return res.end();
  }

  const publicServer = http.createServer(publicRequest);
  publicServer.on("checkContinue", (req, res) => publicRequest(req, res, true));
  for (const event of ["upgrade", "connect"]) {
    publicServer.on(event, (_req, socket) => socket.destroy());
  }
  return { publicServer, internalServer: http.createServer(internalRequest) };
}

function readPort() {
  const port = Number(process.env.PORT);
  if (!Number.isInteger(port) || port < 1 || port > 65535 ||
      port === internalPort) throw new Error("INVALID_MAINTENANCE_PUBLIC_PORT");
  return port;
}

function start(windowId, mode) {
  const configuredPort = readPort();
  if (mode === "fence-only") {
    const { publicServer, internalServer } = createFence(null, windowId, { fenceOnly: true });
    internalServer.listen(internalPort, "127.0.0.1", () => publicServer.listen(configuredPort, "0.0.0.0"));
    return;
  }
  if (mode !== undefined && mode !== "guarded-api") throw new Error("INVALID_MAINTENANCE_START_MODE");
  const appRequire = createRequire(join(process.cwd(), "package.json"));
  const express = appRequire("express");
  // Set these before loading server.js. They remain off for the entire guarded deployment.
  for (const flag of [
    "TELEGRAM_NOTIFICATIONS_ENABLED", "TELEGRAM_WEBHOOK_AUTO_REGISTER",
    "WHATSAPP_SEND_ENABLED", "WHATSAPP_OUTBOUND_ENABLED", "WHATSAPP_AUTO_REPLY_ENABLED"
  ]) process.env[flag] = "false";

  let started = false;
  express.application.listen = function listen(port, host, callback) {
    if (started || Number(port) !== configuredPort || host !== "0.0.0.0") {
      throw new Error("UNEXPECTED_MAINTENANCE_LISTEN");
    }
    started = true;
    const { publicServer, internalServer } = createFence(this, windowId);
    // Do not open the public port until the loopback binding succeeds.
    internalServer.listen(internalPort, "127.0.0.1", () => {
      publicServer.listen(configuredPort, host, callback);
    });
    return publicServer;
  };
  appRequire("./server.js");
  if (!started) throw new Error("MAINTENANCE_DID_NOT_WRAP_SERVER");
}

module.exports = { createFence, start };
