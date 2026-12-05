# 会话内搜索

会话顶栏最左侧的放大镜按钮打开查找栏。它是 `@ryuu-64/dsh-find-all` 的替代品：范围筛选、结果列表、正文高亮都在同一个面板里。

## 三种搜索范围

| 按钮 | 数据来源 | 能力 |
|---|---|---|
| 本会话 | 页面 DOM | 即时、随流式输出更新，命中在正文里就地高亮 |
| 本会话全文 | Host FTS5 索引 | 能搜到尚未滚动加载出来的历史，结果为列表 |
| 全部会话 | Host FTS5 索引 | 跨所有会话检索，每条带会话标题、"时段"与上下文片段 |

角色筛选 `全部` / `我的消息`（`user/message`）/ `你的回复`（`assistant/message`）作用于三种范围。

## 交互

- `↑` `↓` 或 `Enter` / `Shift+Enter` 循环命中，`Esc` 关闭。
- 列表行点击：本会话模式跳转并高亮该处；全部会话模式打开对应会话后关闭面板。
- 索引模式 320 ms 防抖，支持 `加载更多` 翻页与错误码提示。

## 实现

- 客户端 `client.js`：挂在 `conversation.header.leading` 插槽；面板 `createPortal` 到 `document.body`，`position: fixed` 贴合滚动容器，打开时给滚动容器加顶部内边距。
- 本会话模式的消息定位依赖宿主 DOM 契约：`[data-conversation-scroll]` → `[data-chat-flow-kind="user"|"assistant-step"]` → 文本节点，跳过 `button`、`svg`、`[data-variant="think"]`、`aria-hidden`、`[data-shimmer-decoration]` 子树。高亮用 CSS Custom Highlight API。
- 索引模式：客户端 `POST /message-search/query`（`{ mode: 'sessions' | 'events', query, role, sessionId?, limit?, cursor? }`），宿主 `index.js` 在 `webServer` 上注册 exact 路由，用 `ctx.connection.requestRejection(req)` 做同源与登录态校验，再调用 `ctx.sessionQuery.searchSessions()/searchEvents()` 投影成 JSON。
- 索引实例由本 bundle 的 `cordis.patch.yml` 用 `cordis:group` + `isolate: { sessionQuery: true }` 自建，库文件在 `$DSH_HOME/storages/message-search/index.sqlite`，`openAt: first-search`。

## 边界

- 本会话模式只覆盖已渲染的消息，最多 400 条命中，超出显示 `结果已截断`。
- 跨会话结果点击只打开会话，不能定位到具体那条消息：宿主历史按需分页加载，没有"滚到第 N 条"的接口。
- FTS5 用 `unicode61` 分词，中文按字切分，召回偏宽；短词可能召回过量。
- 索引在第一次查询时打开；首次全量扫描会比之后慢。

## 踩坑记录

- `ctx.connection.rpc.handle(channel, handler)` 在宿主插件里不可用：它用服务自身 ctx 访问 `owner.webServer`，而 connection 服务没有声明 `webServer` 依赖，抛 `cannot get property "webServer" without inject`；通道注册失败后 POST 会落到 SPA 兜底资源，返回 405。改用 `ctx.webServer.register()` + `requestRejection()` 后正常。
- 宿主插件改动后要 `plugin_manager set_bundle` 关闭再开启才会重新 import；纯客户端改动用 `unlag_refresh`。
