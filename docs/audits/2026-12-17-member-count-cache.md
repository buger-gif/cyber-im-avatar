# 2026-12-17 值守分诊人数缓存：`sweep` 用旧人数放行 `watch`（未实施）

> 一次性检查，结论与证据按当时状态留档。未改代码或 state，未向群发送消息。

## 结论

只读复核显示：平台实时返回某飞书群 **14 个用户、0 个机器人、无分页截断**，但值守分诊按
非零的历史缓存人数 **8** 判断并放行 `watch`。根因是自动重判（`trigger=sweep`）走只读路径、
不重新获取群人数；采纳决策时又用同一旧缓存校验上限（8 ≤ 10）。不是把机器人算漏，也不是
10 人显示上限造成的误解。

证据边界：已确认「首次显示 8、后续复用 8」；首次为何只得到 8 未定位，不能用本次 14 人反推
历史每次都是 14。

## 代码路径（2026-12-17 运行代码）

1. `dsh-plugin/lib/poller.js` 的 `memberCountFor(chat)` 拉取并写 `chat.duty.member_count`。
2. `startTriage()` 只有缓存人数为 0 时才调用它：`if (!count) count = await this.memberCountFor(chat);`。
3. `probeForDuty(chat, { review, readOnly: review || d.trigger === "sweep" })` 让 `sweep` /
   `review` 走只读；`if (!readOnly) await this.memberCountFor(chat);` 于是自动重判不刷新人数。
4. 分诊提示展示旧缓存 8，`duty.js` 采纳决策时校验的仍是 8（≤ 10），最终写入 `watch` 并已消费。

## 影响与修复方向（尚未实施）

- 历史错误决策不会因改代码自动纠正；是否停盯并改判 `ignore` 须另行授权，本次未动 `state.json`。
- 至少所有自动触发分诊（尤其 `sweep`）应在判断前实时取群人数，不因缓存非零而跳过；上限校验
  用本轮新值，接口失败时不得把旧缓存当已验证人数放行。
- 回归测试覆盖「缓存 8、实时 14、自动重判 → 必须按 14 判 `ignore`，不得写 `watch`」；也要覆盖
  实时获取失败时不沿用旧值通过上限。

## 关联

- `docs/specs/archive/0078-值守分诊不漏点名.md`（分诊候选与 `sweep_epoch`，与本问题根因不重叠）。
- 当前挂账见 `docs/implementation/PROGRESS.md §挂账（按优先级）` 第 22 条。
