# dsh-message-search

DeepSeek Harness 会话内搜索：左上角放大镜打开查找框，可按用户/助手筛选，列出命中结果，并在正文中就地高亮。

English: an in-conversation search bar for DeepSeek Harness — opens from a magnifier in the conversation header, filters by role, lists matches, and highlights them in place.

## 功能

- **三个搜索范围**
  - `本会话`：遍历当前页面上已渲染的消息，边打字边搜，流式输出时会跟着更新。
  - `本会话全文`：走宿主 SQLite FTS5 索引，包含尚未滚动加载的历史。
  - `全部会话`：跨所有会话检索，结果带会话标题、时间与上下文片段。
- **角色筛选**：`全部` / `我的消息`（user/message）/ `你的回复`（assistant/message），三种范围都可用。
- **结果列表**：显示角色徽章与前后文片段，点击跳转；`本会话` 模式下在正文里高亮命中（当前命中为橘色，其余为黄色）。
- **键位**：`Enter` 下一个、`Shift+Enter` 上一个、`↑`/`↓` 按钮、`Esc` 关闭。

## 安装

```sh
dsh plugin add https://github.com/lazboy4/dsh-message-search/releases/download/v0.1.0/dsh-message-search-0.1.0.tgz
```

也可以手动下载 [Release](https://github.com/lazboy4/dsh-message-search/releases) 里的 `dsh-message-search-0.1.0.tgz`，再安装这个文件。未发布到 npm，因此不能 `dsh plugin add dsh-message-search`。

## 索引

`本会话全文` 与 `全部会话` 使用 `@deepseek-ai/dsh-session-query-sqlite` 建一份**独立**索引（用 `cordis:group` + `isolate: { sessionQuery: true }` 隔离，不干扰宿主默认的元数据服务）：

- 位置：`$DSH_HOME/storages/message-search/index.sqlite`
- 首次查询时才建索引（`openAt: first-search`），会等一会儿；之后是增量。

## 已知边界

- `本会话` 只搜已渲染的消息；`本会话全文` 才会覆盖未加载的历史。
- 跨会话结果点击后只能打开对应会话，无法定位到具体那条消息（会话历史按需分页加载）。
- FTS5 使用 `unicode61` 分词：中文按字切分，短词召回偏宽。
- `本会话` 模式最多高亮 400 处命中。

## 许可

MIT
