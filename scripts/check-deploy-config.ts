/**
 * Refuses to deploy with `wrangler versions` when wrangler.jsonc changed something only a full
 * `wrangler deploy` applies (FULL_DEPLOY_KEYS in deploy-config.ts) since the live deployment.
 *
 *   node scripts/check-deploy-config.ts [<wrangler args>]
 *
 * The live deployment's versions are tagged with the short sha of the commit they were deployed
 * from (scripts/deploy.sh). Each tag must name a commit in this checkout; one that does not (an
 * untagged version, a rollback from the dashboard) fails the check, since nothing then says which
 * config is live. Extra arguments go to wrangler (e.g. --profile centrifuge-prod). Needs a token
 * that can read the Worker's deployments and versions.
 */

import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

import { fullDeployChanges } from "./deploy-config.ts";

const wranglerArgs = process.argv.slice(2);
const inActions = Boolean(process.env.GITHUB_ACTIONS);

function fail(message: string): never {
  console.error(inActions ? `::error::${message}` : `error: ${message}`);
  process.exit(1);
}

function run(command: string, args: string[]): string {
  return execFileSync(command, args, { encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] });
}

function wranglerJson<T>(args: string[]): T {
  return JSON.parse(run("pnpm", ["exec", "wrangler", ...args, "--json", ...wranglerArgs])) as T;
}

interface Deployment {
  versions: { version_id: string; percentage: number }[];
}
interface Version {
  annotations?: { "workers/tag"?: string };
}

const FULL_DEPLOY =
  "Run `scripts/deploy.sh --full` from a clean checkout of main with the operator's account-wide token " +
  "(docs/operations.md, Deploys).";

const head = readFileSync("wrangler.jsonc", "utf8");
const deployment = wranglerJson<Deployment>(["deployments", "status"]);

for (const { version_id: versionId } of deployment.versions) {
  const tag = wranglerJson<Version>(["versions", "view", versionId]).annotations?.["workers/tag"];
  if (!tag) {
    fail(
      `The live version ${versionId} has no tag, so its commit and config are unknown. ${FULL_DEPLOY}`,
    );
  }
  let commit: string;
  try {
    commit = run("git", ["rev-parse", "--verify", "--quiet", `${tag}^{commit}`]).trim();
  } catch {
    fail(
      `The live version ${versionId} is tagged ${tag}, which names no commit here. ${FULL_DEPLOY}`,
    );
  }
  const changed = fullDeployChanges(run("git", ["show", `${commit}:wrangler.jsonc`]), head);
  if (changed.length > 0) {
    fail(
      `wrangler.jsonc changed ${changed.join(", ")} since ${tag}, the live commit. ` +
        `CI deploys with \`wrangler versions\`, which does not apply them, and its token cannot. ${FULL_DEPLOY}`,
    );
  }
  console.error(`>>> wrangler.jsonc: no full-deploy change since ${tag} (version ${versionId})`);
}
