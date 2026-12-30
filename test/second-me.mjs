#!/usr/bin/env node
/**
 * Offline checks for the 「第二个我」 prompt layer (fork addition).
 *
 *   npm run build && node test/second-me.mjs
 *
 * No network, no model calls, no WeChat.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

process.env.CLAWBOT_STATE_DIR = mkdtempSync(join(tmpdir(), "clawbot-second-me-"));
writeFileSync(join(process.env.CLAWBOT_STATE_DIR, "memory.md"), "# 用户记忆（长期）\n\n## 基本档案\n- TEST_SENTINEL_MEMORY_MD\n");
const root = mkdtempSync(join(tmpdir(), "second-me-root-"));
mkdirSync(join(root, "记忆"), { recursive: true });
writeFileSync(join(root, "AGENTS.md"), "# 第二个我\n你是 Elon 的第二个我。TEST_SENTINEL_AGENTS\n");
writeFileSync(join(root, "记忆", "目录.md"), "# 记忆目录\n- TEST_SENTINEL_MEMORY\n");

const { loadSecondMeSection, isSecondMeEnabled } = await import("../lib/second-me.js");
const { buildWechatSystemPrompt, registerWechatGuidanceGlobal } = await import("../lib/prompt.js");
const { normalizeConfig } = await import("../lib/config.js");

function sectionsFor(config) {
  const sections = new Map();
  registerWechatGuidanceGlobal(
    { systemPrompt: { section: (s) => sections.set(s.name, s) } },
    "wechat-main",
    config,
  );
  return sections;
}
const main = { agent: { session: { id: "wechat-main" } } };
const other = { agent: { session: { id: "not-wechat" } } };

test("off = upstream prompt layer is untouched", () => {
  assert.equal(isSecondMeEnabled({}), false);
  assert.equal(loadSecondMeSection({ secondMeRoot: "" }), "");
  const sections = sectionsFor({ stripEmoji: true });
  assert.equal(sections.get("wechat-second-me").text(main), "");
  assert.match(sections.get("wechat-memory").text(main), /用户记忆/);
});

test("on: AGENTS.md + memory index become the highest-priority section", () => {
  const section = loadSecondMeSection({ secondMeRoot: root });
  assert.match(section, /最高优先级/);
  assert.match(section, /TEST_SENTINEL_AGENTS/);
  assert.match(section, /TEST_SENTINEL_MEMORY/);
  assert.match(section, /冲突/);
  assert.match(section, /send_wechat_text/);
});

test("only the wechat session sees the second-me section", () => {
  const sections = sectionsFor({ stripEmoji: true, secondMeRoot: root });
  assert.match(sections.get("wechat-second-me").text(main), /TEST_SENTINEL_AGENTS/);
  assert.equal(sections.get("wechat-second-me").text(other), "");
  assert.equal(sections.get("wechat-memory").text(main), "");
  assert.equal(sections.get("wechat-guidance").text(other), "");
});

test("old rule J no longer points at remember_user_info in second-me mode", () => {
  const plain = buildWechatSystemPrompt(false, true, 2, "wechat-main", "background");
  assert.match(plain, /remember_user_info/);
  const withMe = buildWechatSystemPrompt(false, true, 2, "wechat-main", "background", "第二个我");
  assert.match(withMe, /规则 J — 长期记忆（按第二个我）/);
  assert.doesNotMatch(withMe, /静默调用 remember_user_info/);
  assert.match(withMe, /本模式不注册 remember_user_info/);
  assert.match(withMe, /第二个我/);
});

test("paths cannot escape the root; a missing file is reported in the prompt", () => {
  const escaped = loadSecondMeSection({ secondMeRoot: root, secondMeFiles: ["../outside.md"] });
  assert.match(escaped, /越出根目录/);
  const missing = loadSecondMeSection({ secondMeRoot: root, secondMeFiles: ["no-such-file.md"] });
  assert.match(missing, /本机没读到/);
  assert.equal(loadSecondMeSection({ secondMeRoot: join(root, "missing-root") }), "");
});

test("secondMeMaxChars truncates with a visible note", () => {
  const section = loadSecondMeSection({ secondMeRoot: root, secondMeMaxChars: 500 });
  assert.match(section, /已截断/);
  assert.ok(section.length < 650, `length=${section.length}`);
});

test("normalizeConfig gives the new fields safe defaults and trims values", () => {
  const def = normalizeConfig({});
  assert.equal(def.secondMeRoot, "");
  assert.deepEqual(def.secondMeFiles, ["AGENTS.md"]);
  assert.equal(def.secondMeMemoryIndex, "记忆/目录.md");
  assert.equal(def.secondMeMaxChars, 120000);
  const set = normalizeConfig({ secondMeRoot: "  /tmp/x  ", secondMeFiles: [" AGENTS.md ", ""] });
  assert.equal(set.secondMeRoot, "/tmp/x");
  assert.equal(set.cwd, "/tmp/x");
  assert.deepEqual(set.secondMeFiles, [" AGENTS.md ", ""].filter((x) => x.length > 0));
});
