import { McpServer } from "@modelcontextprotocol/server";
import { SERVER_NAME, SERVER_VERSION } from "./constants.js";
import { registerWorkTools } from "./tools/works.js";
import { registerReferenceTools } from "./tools/references.js";
import { registerRegistryTools } from "./tools/registry.js";
import { registerCitationTools } from "./tools/citations.js";
import { registerExportTools } from "./tools/export.js";
import { registerCheckTools } from "./tools/checks.js";
import { registerExploreTools } from "./tools/explore.js";
import { registerAllUiResources } from "./resources/ui-resources.js";
import { INSTRUCTIONS, registerSkill } from "./resources/skill.js";

/** Builds a server with every tool and view registered. Used by both transports and by the tests. */
export function createServer(): McpServer {
  const server = new McpServer({ name: SERVER_NAME, version: SERVER_VERSION }, { instructions: INSTRUCTIONS });
  registerWorkTools(server);
  registerReferenceTools(server);
  registerRegistryTools(server);
  registerCitationTools(server);
  registerExportTools(server);
  registerCheckTools(server);
  registerExploreTools(server);
  registerAllUiResources(server);
  registerSkill(server);
  return server;
}
