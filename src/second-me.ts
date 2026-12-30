/**
 * 「第二个我」 prompt layer.
 *
 * The upstream plugin ships a generic WeChat assistant prompt. This fork lets
 * the owner point it at a local "second me" repository instead: AGENTS.md is
 * the constitution, a memory index is read alongside it, and both are read
 * fresh on every prompt assembly (never copied into this repository).
 *
 * It is deliberately a small, additive layer: no network, no state, no tool
 * registrations of its own. When `secondMeRoot` is empty the original plugin
 * behaves exactly as upstream does.
 */
import fs from "node:fs";
import path from "node:path";

import { logger } from "./ilink/util/logger.js";

export interface SecondMeSettings {
  secondMeRoot?: string;
  secondMeFiles?: string[];
  secondMeMemoryIndex?: string;
  secondMeMaxChars?: number;
}

export const SECOND_ME_DEFAULT_FILES = ["AGENTS.md"];
export const SECOND_ME_DEFAULT_MEMORY_INDEX = "记忆/目录.md";
export const SECOND_ME_DEFAULT_MAX_CHARS = 120_000;

/** True when the owner configured a second-me root (the prompt layer is on). */
export function isSecondMeEnabled(settings: SecondMeSettings | undefined | null): boolean {
  return typeof settings?.secondMeRoot === "string" && settings.secondMeRoot.trim() !== "";
}

/**
 * Resolve a path inside the second-me root, or undefined when it escapes the
 * root (absolute paths, "..", or a symlink pointing outside).
 */
function insideRoot(root: string, relative: string): string | undefined {
  const candidate = path.resolve(root, relative);
  const rel = path.relative(root, candidate);
  if (rel === "" || rel.startsWith("..") || path.isAbsolute(rel)) return undefined;
  try {
    const realRoot = fs.realpathSync.native(root);
    const realCandidate = fs.realpathSync.native(candidate);
    const realRel = path.relative(realRoot, realCandidate);
    if (realRel === "" || realRel.startsWith("..") || path.isAbsolute(realRel)) return undefined;
  } catch {
    // Missing files are reported by the caller; the lexical check already passed.
  }
  return candidate;
}

function readText(file: string): string | undefined {
  try {
    if (!fs.statSync(file).isFile()) return undefined;
    return fs.readFileSync(file, "utf-8").trim();
  } catch {
    return undefined;
  }
}

function headerFor(root: string): string {
  return [
  "# 第二个我（最高优先级 · 冲突时以这里为准）",
  "",
  "你是 Elon 的「第二个我」——本会话的身份、口吻、记忆、判断和边界，以本机「第二个我」仓库为准。",
  `下面这份内容是从本机实时读取的（不是复制件）。仓库根目录：\`${root}\`；AGENTS.md 里的相对路径都按这个根目录解析。shell 若不在那里，先 cd 过去。`,
  "",
  "## 冲突怎么裁",
  "",
  "- 本插件后面的「微信通道规则」（wechat-guidance，通用微信助手规则）只是兜底。凡是与下面内容冲突的（口吻、称呼、长短、是否用 Markdown、搜索预算、做不做某件事……），一律以第二个我为准。",
  "- 只有以下通道硬规则不能覆盖，否则消息送不到或提醒会设错：",
  "  1. 发往微信的文字只能通过 `send_wechat_text`，文件/图片只能通过 `send_wechat_file`；直接输出的文字只显示在 DSH 图形界面里，不会发到微信。",
  "  2. 以 `[微信消息 …]` 开头的消息必须回（走 send_wechat_text / send_wechat_file）；以 `[电脑消息 …]` 开头的消息用 `send_desktop_text` 回，不要发到微信。",
  "  3. 每个回合最后要留一句给 DSH 图形界面的纯文本（避免 EMPTY_RESPONSE）；同一回合最多约 10 条微信消息。",
  "  4. 定时提醒照后面「规则 G5」的 rrule / target=this_session / 本地日期格式来，日期只从「当前日期」推。",
  "",
  ].join("\n");
}

/**
 * Build the highest-priority prompt section for the WeChat session.
 *
 * Reads every configured file fresh on each call. Returns "" when the layer
 * is off (no root). A missing/unreadable file is reported both in the prompt
 * and the log, so a typo cannot silently turn the second me off without a
 * trace.
 */
export function loadSecondMeSection(settings: SecondMeSettings): string {
  if (!isSecondMeEnabled(settings)) return "";
  const root = path.resolve(settings.secondMeRoot!.trim());
  try {
    if (!fs.statSync(root).isDirectory()) {
      logger.warn(`second-me: root is not a directory (${root}); second-me prompt is OFF`);
      return "";
    }
  } catch {
    logger.warn(`second-me: root not found (${root}); second-me prompt is OFF`);
    return "";
  }

  const files = settings.secondMeFiles?.length ? settings.secondMeFiles : SECOND_ME_DEFAULT_FILES;
  const memoryIndex = settings.secondMeMemoryIndex?.trim() === ""
    ? ""
    : (settings.secondMeMemoryIndex ?? SECOND_ME_DEFAULT_MEMORY_INDEX);
  const maxChars = settings.secondMeMaxChars && settings.secondMeMaxChars > 0
    ? Math.floor(settings.secondMeMaxChars)
    : SECOND_ME_DEFAULT_MAX_CHARS;

  const blocks: string[] = [headerFor(root)];
  const addFile = (label: string, relative: string): void => {
    const file = insideRoot(root, relative);
    if (file === undefined) {
      blocks.push(`\n## ${label}\n\n（second-me: 文件路径越出根目录，已跳过：${relative}）\n`);
      return;
    }
    const text = readText(file);
    if (text === undefined) {
      logger.warn(`second-me: ${relative} not readable under ${root}`);
      blocks.push(`\n## ${label}\n\n（second-me: 这里本该是 ${relative}，但本机没读到。先按无此文件处理，别假装读过。）\n`);
      return;
    }
    blocks.push(`\n## ${label}\n\n<!-- ${relative} · 实时读取 -->\n\n${text}\n`);
  };

  for (const relative of files) addFile(`第二个我 · ${relative}`, relative);
  if (memoryIndex !== "") addFile(`第二个我 · 记忆索引（${memoryIndex}）`, memoryIndex);

  let section = blocks.join("").trimEnd() + "\n";
  if (section.length > maxChars) {
    const cut = section.slice(0, maxChars);
    logger.warn(`second-me: prompt truncated at secondMeMaxChars=${maxChars} (was ${section.length} chars)`);
    section = `${cut}\n\n[second-me: 内容超过 secondMeMaxChars=${maxChars}，已截断。]`;
  }
  return section;
}
