# 0084 SKILL 分层与口径治理

> 状态: 实施中
> 编号: 0084
> 版本: 0.40.0
> 关联: `docs/AGENTS.md §5`、`references/memory.md`、`references/cross-workspace.md`、`SKILL.md`

## 背景

`SKILL.md` 已涨到 393 行：运行形态、记忆文件、值守日报、发言权、跨工作区、心跳、富媒体全
写在一份常驻文件里，且与 `references/`、载荷、插件 README 存在重复与相反口径。2026-12-11
本人要求：这个 skill 默认就是 DSH 壳内，删掉独立形态的旧表述与适配，做分层渐进索引和冲突
表述治理，省 token。

## 目标与非目标

- **目标**
  1. `SKILL.md` 变成薄 L0（≤180 行）：只留每轮都可能用到的判据与索引；细则按需读。
  2. 新增/整理 L1 `references/`：记忆、日报、发言权、跨工作区、壳内机制、媒体，一主题一份，
     开头写「什么时候读」，全部被 SKILL 索引表列出。
  3. 删除独立形态：`references/standalone.md` 与 skill 包内的脚本安装/打包；仓库内的旧版
     监听引擎与测试暂留（不占 skill token），README 标注为旧版。
  4. 修掉跨文件相反口径：自 @ 回环例外、投递边界、跨工作区读/执行、外部群、发送方式归属、
     术语（值守 / 值班）、载荷硬门的 IM 边界。
- **非目标**
  - 不改运行时、state、路由、配置键；不新增载荷行；不改跨工作区工具行为。
  - 不删除仓库里的 Python 监听引擎与 `tests/run_tests.py` 的引擎用例（旧版 Skill 脚本形态
    仍可跑），只把它从 skill 包与文档里摘掉。

## 方案

### 分层与索引

| 层 | 文件 | 读的时机 |
| --- | --- | --- |
| L0 | `SKILL.md`（常驻） | 每轮 |
| L1 | `references/memory.md` | 起草 / 回复、读写记忆 |
| L1 | `references/digest.md` | 一轮结束写日报 |
| L1 | `references/speech.md` | 群发言权判断 |
| L1 | `references/cross-workspace.md` | 改别的项目 |
| L1 | `references/shell.md` | 发送方式 / 进度卡 / 子任务 / 插话 / 心跳 |
| L1 | `references/media.md` | 图片 / 文件 / 语音 / 视频 |
| L2 | `references/<platform>.md` / `troubleshooting.md` | 平台操作 / 故障 |

SKILL 顶部放索引表（场景 → 文件）；`tests/run_tests.py` 校验 `references/*.md` 每一份都被
索引列出，防止新文件漏挂。

### 冲突清单与修法

| 冲突 | 修法 |
| --- | --- |
| 「回复里不要 @ 本人」与跨工作区确认请求要 @ 本人 | 铁律「防回环」写唯一例外；载荷「本人指令」行补「跨工作区确认请求除外」 |
| 「只对值守会话发消息」与 `workspace_open` 建任务会话 | 铁律改「投递边界」：IM 回复只落当前会话；DSH 同宿主走 `session_send`；跨工作区走 `workspace_open`（须同意） |
| 载荷「不发到别的会话」与任务会话 | 改「不发到别的会话（IM）」；任务会话由 SKILL 跨工作区节解释，不新增行 |
| 跨工作区「只读不用问」与「所有跨区执行都要同意」 | 定义：读不算；写 / 构建 / 测试 / 装依赖 / git 写 / 改配置才算执行 |
| 外部群默认只提醒 vs 跨工作区在 IM 公开请示 | 跨工作区节：外部群 / 客户私聊不在 IM 问，改 DSH 会话确认 |
| 发送方式在 shell 与铁律各写一套 | 行为判据留 SKILL 一处；声明时机 / 草稿放行 / 回显细节归 `references/shell.md` |
| 记忆路径在 shell 与记忆节各写一套 | 路径 / 四段 / 归属归 `references/memory.md`；SKILL 只留「载荷给路径、读写规则见它」 |
| 「值班」/「值守」混用 | SKILL 与 references 统一「值守」；README 用户可见文案可保留「值班」 |
| 独立形态的监听 / 重挂 / doctor 说明 | 删除；skill 只服务 DSH 壳内；仓库旧版脚本在 README 标旧版 |

### 载荷影响

- `运行形态` 行去掉「不挂监听、不跑 listen_cli」：净省约 18 字，行数不变。
- 硬门「不发到别的会话」→「不发到别的会话（IM）」：+4 字，行数不变；不新增规则。
- 本人指令行补「跨工作区确认请求除外，见 skill」：+16 字，行数不变。
- 快照同步更新；`prompt-rules` 的行数 / 字数预算不变（实测仍在预算内）。

### 实施步骤

1. 写 6 份 L1 `references/`，从 SKILL 原文搬迁并去重。
2. 重写 `SKILL.md`（薄 L0 + 索引），删独立形态分支。
3. 删 `references/standalone.md`；`skill-install.js` / `bundle-skill.mjs` 不再装 / 打包脚本。
4. 修 `prompt.js` 两处口径 + 重生成快照；平台 refs / 排障去掉监听与脚本命令。
5. `docs/AGENTS.md §5` 补口径分层；README 标注旧版 Skill 脚本形态。
6. 测试：`run_tests.py` 的 skill 文档检查改为「SKILL + 全部 references」，加索引覆盖检查；
   删独立形态专属的文档断言；插件测试全绿。

## 验收

- `SKILL.md` ≤180 行；6 份新 refs 均被索引；`references/standalone.md` 不存在。
- `node --test` 全绿；`python3 tests/run_tests.py` 全绿；`bash scripts/gate.sh --quick` 全绿。
- 载荷快照显示仅上述三处变化；无新增 state / 路由 / 配置键。

## 风险与回滚

- 细则移出常驻文件后，若索引没被读到，行为可能退化；用「每轮一次」的触发句和索引表兜底，
  测试校验覆盖。
- 回滚：恢复 `SKILL.md` / `references/standalone.md` 与载荷快照即可；无数据迁移。