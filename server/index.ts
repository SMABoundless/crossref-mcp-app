#!/usr/bin/env node
import { StdioServerTransport } from "@modelcontextprotocol/server/stdio";
import { NodeStreamableHTTPServerTransport } from "@modelcontextprotocol/node";
import express from "express";
import { createServer } from "./create-server.js";
import { MCP_AUTH_TOKEN, isAuthorized } from "./auth.js";
import { SERVER_NAME } from "./constants.js";
import { describeFullTextConfig, fullTextConfig } from "./services/full-text.js";
import { mailto, plusToken } from "./services/client.js";
import { viewSettings } from "./services/view-settings.js";
import { citingSettings } from "./services/opencitations.js";

// ============================================
// Stdio transport (default, for Claude Desktop)
// ============================================

async function runStdio(): Promise<void> {
  const server = createServer();
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error("Crossref MCP App running on stdio");
}

// ============================================
// HTTP transport
// ============================================

const LOOPBACK = new Set(["127.0.0.1", "localhost", "::1", "[::1]"]);

async function runHTTP(): Promise<void> {
  const port = parseInt(process.env.PORT || "3000");
  const host = process.env.HOST?.trim() || "127.0.0.1";
  const local = LOOPBACK.has(host);

  // Crossref's limits are shared by everyone the server answers, and the
  // contact address (and any Metadata Plus token) belongs to one person, so the
  // server is not opened to other machines without a secret.
  if (!local && !MCP_AUTH_TOKEN) {
    console.error(`HOST is ${host}, which other computers can reach, but MCP_AUTH_TOKEN is not set. Set MCP_AUTH_TOKEN to a secret, or leave HOST unset to serve this machine only.`);
    process.exit(1);
  }

  const app = express();
  // No CORS headers are sent, so a web page open in a browser cannot call the
  // server. On this machine the Host header must also name this machine,
  // which stops DNS-rebinding pages.
  app.use((req, res, next) => {
    const name = (req.headers.host ?? "").replace(/:\d+$/, "");
    if (local && !LOOPBACK.has(name)) {
      res.status(403).json({ error: "This server answers only requests addressed to this machine." });
      return;
    }
    next();
  });
  app.use(express.json());

  app.get("/health", (_req, res) => {
    res.json({ status: "ok", server: SERVER_NAME });
  });

  app.post("/mcp", async (req, res) => {
    if (!isAuthorized(req.headers.authorization, req.query.key)) {
      res.status(401).set("WWW-Authenticate", "Bearer").json({
        jsonrpc: "2.0",
        error: { code: -32001, message: "Unauthorized: this server requires its shared secret." },
        id: null,
      });
      return;
    }
    const server = createServer();
    const transport = new NodeStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    res.on("close", () => transport.close());
    await server.connect(transport);
    await transport.handleRequest(req, res, req.body);
  });

  app.listen(port, host, () => {
    console.error(`Crossref MCP App running on http://${host}:${port}/mcp`);
  });
}

// ============================================
// Entry point
// ============================================

const transport = process.env.TRANSPORT || "stdio";

if (!mailto() && !plusToken()) {
  console.error(
    "Note: CROSSREF_MAILTO is not set. Crossref serves requests without a contact address from its public pool, " +
    "which allows one search a second. Set CROSSREF_MAILTO to an email address to use the polite pool, which allows three."
  );
} else if (process.env.CROSSREF_MAILTO?.trim() && !mailto()) {
  console.error("Warning: CROSSREF_MAILTO does not look like an email address, so it is not sent.");
}

// Where "Full text" links go. A setting that cannot be used is ignored, and said so here.
const fullText = fullTextConfig();
for (const warning of fullText.warnings) console.error(`Warning: ${warning}`);
if (fullText.mode !== "libkey" || fullText.libraryId) console.error(describeFullTextConfig(fullText));

// Whether views start folded or open
const views = viewSettings();
if (views.warning) console.error(`Warning: ${views.warning}`);

// Whether citing works are fetched from OpenCitations
const citing = citingSettings();
if (citing.warning) console.error(`Warning: ${citing.warning}`);
if (!citing.enabled) console.error("Citing works are off (CITING_WORKS=off): OpenCitations is never asked.");

if (transport === "http") {
  runHTTP().catch(error => {
    console.error("Server error:", error);
    process.exit(1);
  });
} else {
  runStdio().catch(error => {
    console.error("Server error:", error);
    process.exit(1);
  });
}
