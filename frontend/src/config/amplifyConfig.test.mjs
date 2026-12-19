import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const FRONTEND_DIR = path.resolve(__dirname, "../..");
const ROOT_DIR = path.resolve(FRONTEND_DIR, "..");

test("amplify.yml configures frontend subfolder build, artifacts, and dependencies", () => {
  const amplifyYml = fs.readFileSync(path.join(ROOT_DIR, "amplify.yml"), "utf-8");
  assert.match(amplifyYml, /version:\s*1/);
  assert.match(amplifyYml, /appRoot:\s*frontend/);
  assert.match(amplifyYml, /npm ci/);
  assert.match(amplifyYml, /npm run build/);
  assert.match(amplifyYml, /baseDirectory:\s*dist/);
});

test("infra/amplify-rewrites.json defines valid SPA 200 rewrite to /index.html", () => {
  const raw = fs.readFileSync(path.join(ROOT_DIR, "infra", "amplify-rewrites.json"), "utf-8");
  const rules = JSON.parse(raw);
  assert.equal(Array.isArray(rules), true);
  assert.equal(rules.length, 1);
  assert.equal(rules[0].target, "/index.html");
  assert.equal(rules[0].status, "200");
  assert.match(rules[0].source, /css\|gif\|ico\|jpg/);
  assert.match(rules[0].source, /\|js\|/);
});

test("frontend/.env.example documents required production env vars without hardcoded AWS IDs", () => {
  const envExample = fs.readFileSync(path.join(FRONTEND_DIR, ".env.example"), "utf-8");
  for (const key of [
    "VITE_API_URL=",
    "VITE_COGNITO_REGION=",
    "VITE_COGNITO_USER_POOL_ID=",
    "VITE_COGNITO_CLIENT_ID=",
  ]) {
    assert.equal(envExample.includes(key), true, `Missing ${key} in .env.example`);
  }
  assert.equal(/execute-api\.[a-z0-9-]+\.amazonaws\.com/.test(envExample), false);
});

test("vite.config.js uses root base path so nested SPA routes resolve assets on refresh", () => {
  const viteConfig = fs.readFileSync(path.join(FRONTEND_DIR, "vite.config.js"), "utf-8");
  assert.match(viteConfig, /base:\s*["']\/["']/);
});
