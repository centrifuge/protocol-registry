/**
 * The parts of `wrangler.jsonc` that `wrangler versions upload` and `versions deploy` do not apply.
 * Only a full `wrangler deploy` applies them, and it needs an account-wide token, so CI refuses a
 * commit that changes one of them since the live deployment (scripts/check-deploy-config.ts).
 */

import ts from "typescript";

/**
 * Applied by a full deploy only: the cron, the Workflow registration, Durable Object migrations, and
 * where the Worker is served. `vars` is not here: a version carries its vars, and SOURCE_BRANCH and
 * PUBLISH_MODE change at every release.
 */
export const FULL_DEPLOY_KEYS = [
  "triggers",
  "workflows",
  "migrations",
  "workers_dev",
  "preview_urls",
  "routes",
  "route",
] as const;

/** Parses JSONC (comments and trailing commas) the way TypeScript reads tsconfig.json. */
export function parseJsonc(text: string, name = "wrangler.jsonc"): Record<string, unknown> {
  const { config, error } = ts.parseConfigFileTextToJson(name, text);
  if (error) {
    throw new Error(`${name}: ${ts.flattenDiagnosticMessageText(error.messageText, "\n")}`);
  }
  if (config === null || typeof config !== "object" || Array.isArray(config)) {
    throw new Error(`${name}: not a JSON object`);
  }
  return config as Record<string, unknown>;
}

/** The FULL_DEPLOY_KEYS whose values differ between two wrangler.jsonc texts. */
export function fullDeployChanges(baseText: string, headText: string): string[] {
  const base = parseJsonc(baseText, "wrangler.jsonc (deployed)");
  const head = parseJsonc(headText, "wrangler.jsonc");
  return FULL_DEPLOY_KEYS.filter((key) => canonical(base[key]) !== canonical(head[key]));
}

/** JSON with object keys sorted, so key order does not count as a change. Absent is undefined. */
function canonical(value: unknown): string | undefined {
  return JSON.stringify(value, (_key, v: unknown) =>
    v !== null && typeof v === "object" && !Array.isArray(v)
      ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))
      : v,
  );
}
