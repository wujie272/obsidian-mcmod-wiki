# MC百科助手 (mcmod-wiki) for Obsidian

把 [MC百科](https://www.mcmod.cn)、[Modrinth](https://modrinth.com) 和 [CurseForge](https://www.curseforge.com) 塞进 Obsidian：搜条目、插链接、把模组/资料一键抓成结构化笔记。

## 安装

**BRAT**：Add Beta plugin → `wujie272/obsidian-mcmod-wiki`

**手动**：下载 release 里的 `main.js` / `manifest.json` / `styles.css`，放进 `<vault>/.obsidian/plugins/mcmod-wiki/`，重启后在第三方插件里启用。

## 功能

| 命令 | 说明 |
| --- | --- |
| `搜索并插入链接` | 弹窗搜索，结果带缩略图（懒加载，失败回退首字），分源显示，选中后插入 `[名称](链接)` |
| `生成条目笔记` | 搜索或直接粘贴 mcmod 链接 → 抓取标题/英文名/分类/版本/作者/封面/**正文** → 按模板建 md |
| `从剪贴板链接生成笔记` | 剪贴板里是 mcmod / modrinth 链接时直接抓 |
| `刷新当前笔记的站点信息` | 已有笔记原地更新：只刷新 frontmatter 站点字段、基本信息表、版本表，**正文和你的笔记不动** |
| 编辑器右键菜单 | 选中文字 → 「MC百科：搜索」 |

## 三个数据源

| 来源 | 取数方式 | 说明 |
| --- | --- | --- |
| MC百科 | 解析 HTML（搜索页 / 模组列表页 / 条目页） | 有中文名、分类体系、整合关系；正文是 HTML |
| Modrinth | 官方 v2 API（JSON） | 英文为主，字段规整：loader、客户端/服务端、许可、下载量、源码/Wiki/Discord；正文是 **HTML + Markdown 混排** |
| CurseForge | 详情走 `api.cfwidget.com`（第三方只读镜像）；搜索走官方 API（需自备 key） | 主站被 Cloudflare 挡、官方 API 要 key。**没 key：只能粘贴链接生成笔记；有 key：搜索也支持**。正文是编辑器导出的 HTML |

- 搜索来源在设置里用三个开关自由组合（MC百科 / Modrinth / CurseForge），一个站挂了不影响其他。
- 粘贴 `modrinth.com/mod/xxx` 或 `mcmod.cn/class/xxx` 都能直接生成笔记。
- 生成笔记时会**互相挂链**：MC百科条目按英文名去 Modrinth 找同名项目，反之亦然，两边笔记都有对向链接（`modrinth:` / `mcmod:` 字段各存各的）。
- CurseForge 的 API Key 在 `console.curseforge.com` 免费申请，填进设置才启用搜索；只贴链接的话不用。
- Modrinth 搜索会跟随设置里的「默认搜索范围」：模组 → `project_type:mod`，整合包 → `modpack`。

## 更新已有笔记

生成笔记时如果库里已经有同一条目（frontmatter 的 `mcmod` / `modrinth` 等于目标 URL），不会再造一份副本，而是**原地刷新**：

| 内容 | 处理 |
| --- | --- |
| frontmatter | 只更新站点字段（来源 / url / 类型 / 平台 / 运作方式 / 状态 / 标签），`created` `modified` 和你自己加的键保留 |
| `## 基本信息` | 整段替换为最新表格 |
| `## 支持版本` | 整段替换；老笔记没有这段就补一个（插在基本信息后面）|
| 正文、备注、相关链接 | **完全不动** |

设置里可以关掉「条目已存在时更新」，回到每次新建副本的行为。更新是幂等的，连点两次不会把文件搅乱。

## 正文抓取

正文不是异步接口，就藏在条目页的 tab 里（`.class-menu-main[data-frame="2"]`），
`src/merge.js     已有笔记的原地刷新（frontmatter / 基本信息 / 版本表）
src/ui.js        搜索列表的缩略图（懒加载 + 首字占位）
src/body.js` 负责把它转成 Markdown：

- 懒加载图读 `data-src`（`src` 只是 loading 占位图）
- `span.common-text-title-N` → `##` / `###`
- 站内 `/item/xxx.html` 内链转绝对链接，保留延伸阅读
- 编辑器导出的排版表格：简单表转 Markdown 表格，图片宫格逐格成段（手机上更好读）
- 丢弃反爬 `script`、`common-tag-mark` 锚点、`/edit/` `/add/` 维护链接
- 相邻 / 嵌套的 `strong`、`em` 先合并片段再套标记，避免拼出 `****`
- 正文超长按设置截断（默认 12000 字），截断落在段落或句子边界

## 实现要点

- 纯前端抓取，**不需要 API Token**：搜索走 `search.mcmod.cn/s` 或 `www.mcmod.cn/modlist.html?key=`，详情走条目页。
- 用 Obsidian 的 `requestUrl` 发请求，绕开 CORS，桌面/移动端都能用。
- 页面解析用 `DOMParser`，不依赖 jQuery 或第三方库。
- 请求结果内存缓存 10 分钟；同一条目反复用不会重复打站点。
- 笔记模板 / 文件夹 / 文件名格式 / 默认搜索范围都能在设置里改。

## 目录

```
src/mcmod.js     数据层：请求 + 解析（搜索页 / 模组列表页 / 模组页 / 资料页）
src/merge.js     已有笔记的原地刷新（frontmatter / 基本信息 / 版本表）
src/ui.js        搜索列表的缩略图（懒加载 + 首字占位）
src/body.js      正文 HTML → Markdown（表格、懒加载图、内链、样式合并；支持 HTML/MD 混排）
src/modrinth.js  Modrinth v2 API 客户端，输出结构与 mcmod 对齐
src/curseforge.js CurseForge 客户端（cfwidget 详情 / 官方 API 搜索）
src/template.js  模板渲染与文件名处理（纯函数）
src/main.js      Obsidian 插件主体：弹窗、命令、设置面板
styles.css       弹窗与结果列表样式
build.sh         esbuild 打包 → dist/
test/            jsdom 解析测试、端到端测试（stub 掉 obsidian 模块）
```

## 构建

```bash
./build.sh ./dist              # 产出 main.js / manifest.json / styles.css
./test/fixtures/fetch.sh       # 抓解析测试用的页面快照（不进仓库）
npm test
```

安装：把 `dist/` 三个文件丢进 `<vault>/.obsidian/plugins/mcmod-wiki/`，重启 Obsidian 后在「第三方插件」里启用。

## 模板占位符

`{{title}} {{titleEn}} {{titleEnSuffix}} {{url}} {{id}} {{type}} {{status}} {{openSource}} {{platform}} {{loader}} {{env}} {{categories}} {{category}} {{tags}} {{tagsYaml}} {{aliases}} {{versions}} {{authors}} {{description}} {{cover}} {{infoTable}} {{lead}} {{body}} {{bodySection}} {{bodyLength}} {{date}} {{time}}`

其中 `{{bodySection}}` = 有正文时的「## 介绍 + 正文」整块（没正文就整块消失），
`{{lead}}` = 没有正文时才输出的简介引用块，避免和正文第一段重复。

## 注意

- MC百科是社区站点，别拿它当压力测试对象：已做缓存，搜索是手动触发的，不会自动轮询。
- 抓取依赖于站点当前的 HTML 结构，改版后可能需要在 `src/mcmod.js` 里调整选择器。

## 更新日志

- **1.6.4** 图片 URL 去掉 MC百科 CDN 的 `@宽x高.格式` 缩放后缀，封面与正文图都改抓原图；「更新已有笔记」现在也会刷新模板里的 `![cover](...)` 那一行。
- **1.6.0** 搜索结果加缩略图：MC百科模组列表封面 / Modrinth 图标 / CurseForge logo，MC百科全站搜索的物品按 ID 推算图标；懒加载 + 加载失败首字占位。
- **1.5.0** 接入 CurseForge：粘贴链接即可生成笔记（cfwidget），搜索需在设置里填官方 API Key；搜索来源改为三个独立开关；测试改用 `test/fixtures/` 快照。
- **1.4.0** 更新已有笔记：生成时按 URL 查重并原地刷新，新增「刷新当前笔记的站点信息」命令与独立「支持版本」表；模板新增 `{{versionTable}}` `{{versionSection}}`。
- **1.3.0** 设置里可选搜索来源（both / mcmod / modrinth），旧的「同时搜索 Modrinth」开关自动迁移。
- **1.2.0** 支持 Modrinth：并行搜索分组显示、API 取详情、跨站互链；模板新增 `{{sourceLabel}}` `{{sourceKey}}` `{{links}}` `{{downloads}}` `{{license}}` `{{repo}}` `{{mcmodUrl}}` `{{modrinthUrl}}`。
- **1.1.0** 抓取正文并转 Markdown（表格 / 宫格图 / 内链 / 样式合并），新增 `{{lead}}` `{{body}}` `{{bodySection}}` `{{bodyLength}}` 与「正文长度上限」设置；老版本的默认模板会自动升级。
- **1.0.0** 搜索插入链接、条目生成笔记、剪贴板建笔记、右键搜索。
