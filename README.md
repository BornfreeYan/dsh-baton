# 任务板（dsh-baton）

DeepSeek Harness 的插件：管一批带时间的一次性任务。在对话里让 agent 建，到点在页面弹提醒，需要动手的交给 agent 自己跑。

## 装

```bash
git clone https://github.com/BornfreeYan/dsh-baton
```

然后 **插件 → 添加插件**，选这个目录（或 `dsh` 里用 `install_bundle`）。装完侧栏多一个「任务板」入口。

## 用

- **提醒类**：到点只在页面右下角弹卡，可选系统通知；不占对话、不烧模型调用。
- **代干类**：到点用 Schedule 建一条一次性触发，投到一个新会话（cwd 是绑定的工作区，不绑就用宿主默认目录），agent 按「内容」去做。

对话里直接说就行：「明天 19:30 读第三章，提醒我」「周五 18:00 帮我整理本周笔记」。给 agent 的工具是 `baton_create` / `baton_update` / `baton_list`。

## 这一版的边界

- 只做一次性任务，没有重复规则。
- 提醒只在页面开着时弹。
- 已完成是终态，状态不能改回去（内容、时间等仍可改）。
- 视图有列表 / 周 / 月；周和月能拖动改期，但还不能在空白格上拉一条出来。
- 列表可换列顺序、开关列、按分类或状态分组；详情左边缘可拖宽。
- 界面浅色 / 深色跟随宿主主题。

详细说明见 [docs/DETAIL.md](docs/DETAIL.md)，决策记录见 [docs/prd.md](docs/prd.md)。

## 结构

| 文件 | 作用 |
| --- | --- |
| `index.js` | Host 半边：自建域 `baton`、三个工具、Schedule 同步、`/baton/api` |
| `client.js` | 浏览器半边：`main` 面板、侧栏入口、提醒 overlay |
| `cordis.patch.yml` | bundle 插入的插件行 |
| `locale/*.json` | 插件页的标题、描述、详情文档指针 |
| `docs/DETAIL.md` | 插件详情页 |
| `docs/prd.md` | 需求与决策记录 |
| `docs/baton-ui-mock.html` | UI 初稿（浏览器直接打开可点） |
