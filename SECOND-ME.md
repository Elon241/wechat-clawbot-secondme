# 第二个我（本 fork 新增的提示词层）

这是 `Alphainfix/wechat-clawbot` v2.0.0 的一个 fork：**协议、工具、界面都不变**，只给
WeChat 会话加一层最高优先级的「第二个我」提示词——从本机一个仓库实时读取
`AGENTS.md` 和 `记忆/目录.md`，而不是把文字复制到插件里。

默认关闭（`secondMeRoot` 为空时和上游逐字节一致）。

## 配置

用的是插件本来那一行 `clawbot`（`~/.dsh/profiles/<profile>/cordis.patch.yml`）。
注意 loader 对 `config` 是**整块替换**，不是深合并——把原来那行需要的字段一起写上：

```yaml
- id: clawbot
  name: wechat-clawbot
  config:
    autoStart: true
    allowFrom: []
    sessionId: wechat-main
    forwardQuestions: false
    approvalTimeoutMs: 600000
    logLevel: info

    # 第二个我 fork 的设置
    secondMeRoot: /Users/you/Downloads/第二个我
    secondMeFiles:
      - AGENTS.md
    secondMeMemoryIndex: 记忆/目录.md
    secondMeMaxChars: 120000
```

| 字段 | 默认 | 说明 |
|---|---|---|
| `secondMeRoot` | `""` | 第二个我仓库的路径。空 = 上游行为；填了 = 开启。 |
| `secondMeFiles` | `["AGENTS.md"]` | 相对 `secondMeRoot`，每轮从磁盘读。 |
| `secondMeMemoryIndex` | `记忆/目录.md` | 记忆索引（不是正文）。设 `""` 关闭。 |
| `secondMeMaxChars` | `120000` | 这一整段的安全上限，超了截断并告警。 |

**改完要重启 DSH**，这几个都是 cold 字段（不走设置页的热更新）；设置页里的其他字段照旧能热改。
`cwd` 留空时，解析后的 `secondMeRoot` 会成为**新建会话**的工作目录（原来的默认是用户 home）。已经存在的 session 的 workingDirectory 写在 session 里，不会因配置改；本机实装时把 `sessionId` 换成了 `wechat-secondme`，开了一个 cwd 正确的新会话（旧的 `wechat-main` 只有三条测试寒暄）。
`workspaceInstructions` 在 second-me 模式下自动不注入 DSH 那份 AGENTS.md，避免同一份文档被塞两遍。

## 生效后的 prompt 结构

| order | section | 来源 |
|---|---|---|
| 79 | `wechat-memory` | **本模式不注入**（见下） |
| 80 | `wechat-guidance` | 上游 15.2k 字通用微信规则，保留作「通道手册」；冲突时它让位 |
| 81 | `wechat-second-me` | 本 fork 新增：最高优先级，实时读第二个我 |

`wechat-second-me` 的开头写明了裁法：

- 身份、口吻、记忆、判断、边界、搜索预算……凡是与上游通用微信规则冲突，**以第二个我为准**。
- 只有通道硬规则不被覆盖：微信只能走 `send_wechat_text` / `send_wechat_file`；`[微信消息]`
  必须回，`[电脑消息]` 用 `send_desktop_text`；每回合最后一句给 GUI 的纯文本；
  `schedule_create` 的 `rrule` / `target=this_session` / 本地日期格式。

替掉的东西（与第二个我模式不兼容，均只在 second-me 开启时）：

- 不注入 `~/.dsh/clawbot/memory.md`，也不注册 `remember_user_info` 工具；
  长期记忆统一走第二个我的 `记忆/`（AGENTS.md 里那套 `wxmem` / 记事件卡的规矩）。
- 不开 `autoMemory` 的分类器（它只会写 `memory.md`）。
- `weixinRules` 里原来的「规则 J」被替换成一句“按第二个我记忆规则来”，不再提一个没注册的工具。

## 代码在哪

| 文件 | 改动 |
|---|---|
| `src/second-me.ts` | 新增：读盘、根目录越界保护、120k 字上限、最高优先级文案 |
| `src/prompt.ts` | 新增 section 81；second-me 时跳过旧 memory / 替换旧规则 J |
| `src/config.ts` | 新增 4 个字段 + 默认值 + schema + normalize（默认 `cwd = secondMeRoot`） |
| `src/tool.ts` | second-me 时不注册 `remember_user_info` |
| `src/bridge.ts` | second-me 时不跑 autoMemory 分类器 |
| `src/index.ts` | second-me 时关闭自动 workspaceInstructions |
| `test/second-me.mjs` | 7 条离线单测（开关、session 隔离、截断、越界、normalize） |

## 验证

```bash
npm run build
node test/second-me.mjs        # 7 passed
node test/regression.mjs       # 与上游对比：882 通过 / 9 失败，9 条全是「本机找不到 DSH 宿主包」的环境项
```

（这 9 条环境项在**未修改的 v2.0.0**上同样是 882 通过 / 9 失败，不是 fork 引入的。）

## 隐私

`secondMeRoot` 里的内容（AGENTS.md、记忆）只在本机读，**不进这个仓库**。这个 fork 里只有通用
代码。不要把 `第二个我` 的 AGENTS.md / memory 贴进 GitHub。

## 和上游同步

改动尽量只落在：新文件 `src/second-me.ts`、`prompt.ts` 的一个新 section 和 3 个小判断。
上游改了 prompt 文字时自动 merge；只有 `prompt.ts` 的 section 注册和 `config.ts` 的字段可能冲突，
以「保留我们的 4 个字段和 section 81」为原则手工合。协议层 `src/ilink/` 没有改。
