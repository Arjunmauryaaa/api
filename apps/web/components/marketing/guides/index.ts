import type { ComponentType } from "react";
import type { GuideSlug } from "@/lib/guides";
import type { ToolSlug } from "@/lib/tools/registry";
import MonitorRestApi, { toc as monitorToc } from "./how-to-monitor-a-rest-api";
import ValidateJson, { toc as validateToc } from "./how-to-validate-json-api-responses";
import BreakingChanges, { toc as breakingToc } from "./how-to-detect-breaking-api-changes";
import Http429, { toc as http429Toc } from "./what-is-http-429-error";

export type TocItem = { id: string; label: string };

export const GUIDE_CONTENT: Record<GuideSlug, { Body: ComponentType; toc: TocItem[]; tools: ToolSlug[] }> = {
  "how-to-monitor-a-rest-api": {
    Body: MonitorRestApi,
    toc: monitorToc,
    tools: ["api-status-checker", "response-time-checker", "http-status-code-lookup"],
  },
  "how-to-validate-json-api-responses": {
    Body: ValidateJson,
    toc: validateToc,
    tools: ["api-response-validator", "json-schema-generator", "json-validator"],
  },
  "how-to-detect-breaking-api-changes": {
    Body: BreakingChanges,
    toc: breakingToc,
    tools: ["json-diff", "openapi-viewer", "json-schema-generator"],
  },
  "what-is-http-429-error": {
    Body: Http429,
    toc: http429Toc,
    tools: ["http-status-code-lookup", "api-status-checker", "response-time-checker"],
  },
};
