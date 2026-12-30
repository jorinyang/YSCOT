# MCP 内容导入标准

> 当前界面和分工请看[协作流程图](https://yscot.clawshell.online/flow)。操作步骤见[作业与考试](12-作业考试与模型协作.md)，角色、接口及兼容变更见[功能复核](13-全功能复核.md)。

> 适用于 YSCOT（Yice Strategy Course Operation Tool）课堂运营系统。MCP 服务端地址：`https://yscot.clawshell.online/mcp`（本地 `http://127.0.0.1:8899/mcp`）。

## 一、接入

- 传输：HTTP POST，JSON-RPC 2.0；
- 鉴权：`Authorization: Bearer <讲师个人 token>`；token 在工作台「模型与MCP → MCP 接入令牌」查看，可重置；
- 房间：所有工具都接受 `room`（4 位大写场次码），不传时使用默认房间；
- 返回：`result.content[0].text` 是 JSON 字符串；失败时带 `isError: true`。

```bash
curl -s https://yscot.clawshell.online/mcp \
  -H "Authorization: Bearer $MCP_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'
```

## 二、内容导入工具

| 工具 | 用途 | 对应后台位置 |
| --- | --- | --- |
| `votebank.put` | 导入投票题库 | 课堂后台 → 课堂管理 → 投票题库 |
| `material.put` | 导入课程素材（文件或外链） | 课堂后台 → 课堂管理 → 课程素材 |
| `card.put` | 导入行动卡 / 场景卡 | 课堂后台 → 课堂管理 → 行动卡 / 场景卡配置 |
| `rubric.put` | 导入作业评分标准 | 课堂后台 → 作业评分 → 评分标准 |

### 2.1 投票题库

```json
{
  "name": "votebank.put",
  "arguments": {
    "room": "6YCJ",
    "mode": "append",
    "presets": [
      {"question": "你从什么时候开始接触 AI？", "options": ["今天第一次", "半年内", "一到三年", "三年以上"]},
      {"question": "今天最想带走什么？", "options": ["方法", "工具", "案例", "同学"]}
    ]
  }
}
```

标准：

- `question` 必填，去除首尾空白后不能为空；
- `options` 至少 2 项、建议不超过 8 项，空选项会被忽略；
- `mode=append` 追加，`mode=replace` 清空后导入；
- 返回 `ids` 与当前题库总数；无效题目跳过，全部无效时返回错误；
- 同一道题重复导入会生成新 ID，不会自动去重。

### 2.2 课程素材

**方式 A：base64 文件**（≤ 10MB，写入房间素材库）

```json
{
  "name": "material.put",
  "arguments": {
    "room": "6YCJ",
    "name": "客户画像模板.xlsx",
    "filename": "customer-profile-template.xlsx",
    "type": "xlsx",
    "data_base64": "UEsDBBQAAAAI..."
  }
}
```

**方式 B：外链素材**

```json
{
  "name": "material.put",
  "arguments": {
    "room": "6YCJ",
    "name": "课程参考案例",
    "url": "https://example.com/case.pdf",
    "type": "pdf",
    "description": "课前阅读"
  }
}
```

标准：

- `name` 必填，是学员端显示的素材名；
- `data_base64` 与 `url` 二选一；`url` 只接受 `http(s)`；
- `filename` 可省略，默认使用 `name`；文件名中的特殊字符会被替换；
- 文件写入 `data/rooms/<ROOM>/uploads/`，返回可直接下载的 `url`；
- 外链素材保存在房间状态的 `materials` 中，学员端与文件素材合并展示；
- 单个文件超过 10MB 返回错误，不会截断。

### 2.3 行动卡 / 场景卡

```json
{
  "name": "card.put",
  "arguments": {
    "room": "6YCJ",
    "theme": "客户访谈复盘",
    "type": "行动卡",
    "content": "用 10 分钟写下今天访谈中最反常识的一句话，并说明它改变了什么判断。",
    "attrs": "10 分钟 / 个人 / 产出：一句话复盘"
  }
}
```

标准：

- `theme` 必填；
- `type` 建议使用 `行动卡` 或 `场景卡`，也允许自定义字符串；
- `content` 是卡片正文，支持换行；
- `attrs` 是自由文本属性，建议写清时长、参与方式、产出物；
- 不带 `id` 为新增，带 `id` 为更新；更新不存在的 ID 会报错；
- 导入后不会自动推送，需要在遥控器点名卡片中选择并推送。

### 2.4 作业评分标准

```json
{
  "name": "rubric.put",
  "arguments": {
    "room": "6YCJ",
    "task": "T1",
    "items": [
      {"t": "结构完整（六要素）", "pts": 6, "desc": "每缺一项扣 1 分"},
      {"t": "内容贴合业务场景", "pts": 4, "desc": "使用真实场景与数据"},
      {"t": "可执行性", "pts": 4, "desc": "分工、时间、预算可落地"},
      {"t": "风险预案", "pts": 3, "desc": "有具体应对动作"},
      {"t": "迭代过程", "pts": 3, "desc": "体现至少两轮指令链"}
    ]
  }
}
```

新场默认 0 项作业。先通过 `homework.list` 读取本场任务，必要时 `homework.add`。示例中的 `T1` 要替换成真实编号。`items[].t` 是评分项，`pts` 是分值，`desc` 是评分说明。改动已开放或已收件任务会创建新版本。使用应答中的 `task`，留存旧版评分依据。

## 三、保存待发卷与公布成绩

先在课堂后台导入考试题库。`votebank.put` 仅准备投票。调用 `quiz.plan` 读取本场库存、题库版本 `revision` 和待发卷版本 `planRevision`。初次没有待发卷时后者为空串。

```json
{
  "name": "quiz.plan",
  "arguments": {
    "room": "6YCJ",
    "action": "save",
    "revision": "替换为当前题库版本",
    "planRevision": "",
    "mode": "seq",
    "counts": {"choice": 3, "judge": 2, "blank": 2, "short": 1},
    "scores": {"choice": 4, "judge": 3, "blank": 5, "short": 12},
    "results": "manual"
  }
}
```

以上为 8 题 40 分。`seq` 使用统一顺序，`random` 按学员各自抽题，题目可能重合。可选 `pool` 指定本场题号列表。题量不足时应先减少数量或补题，再核对总分。`manual` 在收卷、复核后由教师另行公布，`auto` 使用自动公布方式。

1. 核对 `plan.count`、`plan.points`、`plan.mode` 和 `plan.stale`。保存方案不会发卷。
2. 只在授课人确认开考时调用 `quiz.publish`，传 `room` 和刚核对的 `planRevision`。遥控器也使用这份本场方案。题库变化后须重新核题。
3. 用 `remote.control` 的 `quiz.close` 收卷，回到后台整理待阅与公布事项。`report.export` 默认当前任务摘要，`scope=all` 包含往期。需要逐人明细时由有导出权限者指定 `details=true`。

## 四、错误与校验

| 情况 | 返回 |
| --- | --- |
| 缺少 token / token 错误 | HTTP 401 |
| 必填字段为空 | `isError: true` + 错误文本 |
| 素材超过 10MB | `isError: true` + 大小提示 |
| 文件与 URL 都未提供 | 报错，不落库 |
| 题目选项不足 2 个 | 跳过该题；全部无效则报错 |
| 更新不存在的卡片 ID | 报错，不新增 |

## 五、建议的导入顺序

1. `votebank.put` 导入投票题库；
2. `material.put` 导入课程素材；
3. `card.put` 导入行动卡 / 场景卡；
4. `rubric.put` 导入作业评分标准；
5. 课堂开始前用 `room.state` 或后台页面核对内容是否齐全。

素材上传、指定发放和开放领取相互独立。先核对发放清单，再向学员开放。作业、考试、反馈均按对应的开放或公布条件显示。
