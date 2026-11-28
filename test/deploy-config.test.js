import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { fullDeployChanges, parseJsonc } from "../scripts/deploy-config.ts";

const WRANGLER = readFileSync(new URL("../wrangler.jsonc", import.meta.url), "utf8");

test("parseJsonc reads the repository's wrangler.jsonc, comments and trailing commas included", () => {
  const config = parseJsonc(WRANGLER);
  assert.equal(config.name, "centrifuge-protocol-registry");
  assert.equal(config.workflows[0].class_name, "RegistryRun");
});

test("parseJsonc refuses text that is not JSONC", () => {
  assert.throws(() => parseJsonc('{ "name": }'), /wrangler\.jsonc/);
});

test("a release (SOURCE_BRANCH, PUBLISH_MODE) and comment changes need no full deploy", () => {
  const release = WRANGLER.replace(/"SOURCE_BRANCH": "[^"]*"/, '"SOURCE_BRANCH": "live-v9.9"')
    .replace(/"PUBLISH_MODE": "[^"]*"/, '"PUBLISH_MODE": "shadow"')
    .replace("// One run at a time", "// A rewritten comment");
  assert.notEqual(release, WRANGLER);
  assert.deepEqual(fullDeployChanges(WRANGLER, release), []);
});

test("key order inside a full-deploy setting is not a change", () => {
  const base = '{ "workflows": [{ "name": "w", "binding": "B", "class_name": "C" }] }';
  const head = '{ "workflows": [{ "class_name": "C", "name": "w", "binding": "B", }] }';
  assert.deepEqual(fullDeployChanges(base, head), []);
});

const CHANGES = [
  ["triggers", (t) => t.replace('"17 */6 * * *"', '"0 * * * *"')],
  ["workflows", (t) => t.replace('"class_name": "RegistryRun"', '"class_name": "RegistryRun2"')],
  [
    "migrations",
    (t) =>
      t.replace('"migrations": [', '"migrations": [{ "tag": "v2", "deleted_classes": ["X"] }, '),
  ],
  ["workers_dev", (t) => t.replace('"workers_dev": true', '"workers_dev": false')],
  ["preview_urls", (t) => t.replace('"preview_urls": false', '"preview_urls": true')],
  [
    "routes",
    (t) =>
      t.replace('"workers_dev": true,', '"workers_dev": true, "routes": ["registry.example/*"],'),
  ],
];

for (const [key, change] of CHANGES) {
  test(`a change to ${key} needs a full deploy`, () => {
    const head = change(WRANGLER);
    assert.notEqual(head, WRANGLER);
    assert.deepEqual(fullDeployChanges(WRANGLER, head), [key]);
  });
}
