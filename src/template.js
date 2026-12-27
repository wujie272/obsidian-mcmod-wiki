/* 笔记模板渲染 —— 纯函数，可单独测试 */
const { cleanText } = require("./mcmod.js");

const DEFAULT_TEMPLATE = `---
title: "{{title}}"
aliases: {{aliases}}
来源: {{sourceLabel}}
{{sourceKey}}: {{url}}
类型: {{type}}
平台: {{platform}}
运作方式: {{loader}}
状态: {{status}}
标签: {{tagsYaml}}
---

# {{title}}{{titleEnSuffix}}

![cover]({{cover}})

{{lead}}
## 基本信息

| 项目 | 内容 |
| --- | --- |
{{infoTable}}

{{versionSection}}

{{bodySection}}

## 相关链接

{{links}}

## 备注
`;

const LEGACY_TEMPLATE = `---
title: "{{title}}"
aliases: {{aliases}}
mcmod: {{url}}
类型: {{type}}
平台: {{platform}}
运作方式: {{loader}}
状态: {{status}}
标签: {{tagsYaml}}
---

# {{title}}{{titleEnSuffix}}

![cover]({{cover}})

> {{description}}

## 基本信息

| 项目 | 内容 |
| --- | --- |
{{infoTable}}

## 相关链接

- [MC百科条目]({{url}})

## 备注
`;

const LEGACY_TEMPLATE_1_1 = `---
title: "{{title}}"
aliases: {{aliases}}
mcmod: {{url}}
类型: {{type}}
平台: {{platform}}
运作方式: {{loader}}
状态: {{status}}
标签: {{tagsYaml}}
---

# {{title}}{{titleEnSuffix}}

![cover]({{cover}})

{{lead}}
## 基本信息

| 项目 | 内容 |
| --- | --- |
{{infoTable}}

{{versionSection}}

{{bodySection}}

## 相关链接

- [MC百科条目]({{url}})

## 备注
`;

function fmtNum(n) {
  const v = Number(n);
  if (!Number.isFinite(v)) return "";
  if (v >= 1e8) return (v / 1e8).toFixed(1).replace(/\.0$/, "") + " 亿";
  if (v >= 1e4) return (v / 1e4).toFixed(1).replace(/\.0$/, "") + " 万";
  return String(v);
}

/** 老模板升级：只补新增的东西，用户的排版和自定义字段原样保留。
 *  认不出是官方默认骨架就返回 null，不动手。 */
function upgradeTemplate(tpl) {
  const src = String(tpl || "");
  if (!src.trim()) return null;
  let next = src;
  let touched = false;

  // 1) v1.0.0 的简介引用块 → {{lead}}（有正文时不再重复输出简介）
  if (!next.includes("{{lead}}") && /^> \{\{description\}\}[ \t]*$/m.test(next)) {
    next = next.replace(/^> \{\{description\}\}[ \t]*$/m, "{{lead}}");
    touched = true;
  }

  // 2) 硬编码的相关链接 → {{links}}（补上源码 / Wiki / 对站链接）
  if (!next.includes("{{links}}") && /^- \[MC百科条目\]\(\{\{url\}\}\)[ \t]*$/m.test(next)) {
    next = next.replace(/^- \[MC百科条目\]\(\{\{url\}\}\)[ \t]*$/m, "{{links}}");
    touched = true;
  }

  // 3) 缺正文段落 → 在基本信息表后面补
  if (!next.includes("{{bodySection}}") && next.includes("{{infoTable}}")) {
    next = next.replace(/\{\{infoTable\}\}\s*\n/, "{{infoTable}}\n\n{{bodySection}}\n");
    touched = true;
  }

  // 4) 补「支持版本」段（结构化版本表，更新笔记时按块替换）
  if (!next.includes("{{versionSection}}") && next.includes("{{infoTable}}")) {
    next = next.replace(/\{\{infoTable\}\}[ \t]*\n/, "{{infoTable}}\n\n{{versionSection}}\n");
    touched = true;
  }

  // 5) 补「来源」字段（双站笔记一眼能分出哪来的）
  if (!/^来源:/m.test(next) && /^---[ \t]*\r?\n/.test(next)) {
    if (/^title:/m.test(next)) next = next.replace(/^(title:.*\r?\n)/m, "$1来源: {{sourceLabel}}\n");
    else next = next.replace(/^---[ \t]*\r?\n/, "---\n来源: {{sourceLabel}}\n");
    touched = true;
  }

  if (!touched || next === src) return null;
  return next;
}

function yamlList(arr) {
  if (!arr || !arr.length) return "[]";
  return "[" + arr.map((x) => JSON.stringify(String(x))).join(", ") + "]";
}

function yamlScalar(v) {
  const s = cleanText(v);
  if (!s) return '""';
  return JSON.stringify(s);
}

function versionText(versions) {
  if (!versions || !versions.length) return "";
  return versions
    .map((v) => {
      const list = (v.versions || []).join(" / ");
      if (!v.platform) return list;
      return list ? v.platform + "：" + list : v.platform;
    })
    .join("；");
}

/** 结构化版本表：按加载器分行，更新笔记时整块替换 */
function versionTable(detail) {
  const groups = (detail.versions || []).filter((v) => v && v.versions && v.versions.length);
  if (!groups.length) return "";
  const rows = groups.map((v) => "| " + (v.platform || "通用") + " | " + v.versions.join("、") + " |");
  return ["| 加载器 | MC 版本 |", "| --- | --- |"].concat(rows).join("\n");
}

function infoTable(detail) {
  const rows = [];
  rows.push(["类型", detail.type || ""]);
  if (detail.categories.length) rows.push(["分类", detail.categories.join("、")]);
  for (const p of detail.infos) rows.push([p.key, p.value]);

  // infos 里没有的就用 detail 上的字段补（不同数据源 push 得不太一样，免得漏行）
  const has = (key) => detail.infos.some((p) => p.key === key);
  if (detail.downloads != null && detail.downloads !== "" && !has("下载量")) {
    rows.push(["下载量", fmtNum(detail.downloads)]);
  }
  if (detail.license && !has("许可")) rows.push(["许可", detail.license]);

  if (detail.tags.length) rows.push(["标签", detail.tags.join("、")]);
  if (detail.authors.length)
    rows.push(["作者", detail.authors.map((a) => (a.position ? a.name + "（" + a.position + "）" : a.name)).join("、")]);
  if (detail.status) rows.push(["状态", detail.status + (detail.openSource ? " / " + detail.openSource : "")]);
  return rows
    .filter((r) => r[1])
    .map((r) => "| " + String(r[0]).replace(/\|/g, "\\|") + " | " + String(r[1]).replace(/\|/g, "\\|") + " |")
    .join("\n");
}

function buildBody(detail, settings) {
  const raw = String(detail.body || "").replace(/\r\n/g, "\n").trim().replace(/\n{3,}/g, "\n\n");
  if (!raw) return "";

  const limit = settings && settings.bodyLimit != null ? Number(settings.bodyLimit) : 12000;
  if (!(limit > 0) || raw.length <= limit) return raw;

  // 截断要落在段落/句子边界，否则会把 [文字](链接) 切一半，整段渲染就废了
  let cut = raw.slice(0, limit);
  let at = cut.lastIndexOf("\n\n");
  if (at < limit * 0.5) {
    const sentence = Math.max(
      cut.lastIndexOf("。"),
      cut.lastIndexOf("！"),
      cut.lastIndexOf("？"),
      cut.lastIndexOf("\n")
    );
    at = sentence > limit * 0.3 ? sentence + 1 : cut.length;
  }
  const tail =
    "\n\n> ✂️ 正文过长，已截断（原文 " +
    raw.length +
    " 字），完整内容见 [MC百科条目](" +
    (detail.url || "") +
    ")。";
  return cut.slice(0, at).trimEnd() + tail;
}

function buildContext(detail, settings) {
  const infos = detail.infos || [];
  const bodyText = buildBody(detail, settings);
  const get = (k) => {
    const hit = infos.find((i) => i.key === k);
    return hit ? hit.value : "";
  };
  const aliases = [];
  if (detail.titleEn) aliases.push(detail.titleEn);
  const links = detail.links && detail.links.length ? detail.links : [{ label: "条目", url: detail.url }];
  const linksMd = links.map((l) => "- [" + l.label + "](" + l.url + ")").join("\n");
  const repo = (detail.links || []).find((l) => /源码|仓库|GitHub/i.test(l.label));
  const d = new Date();
  return {
    title: detail.title || "",
    titleEn: detail.titleEn || "",
    titleEnSuffix: detail.titleEn ? " · " + detail.titleEn : "",
    url: detail.url || "",
    id: detail.id || "",
    type: detail.type || "",
    status: detail.status || "",
    openSource: detail.openSource || "",
    platform: get("支持平台") || get("平台") || "",
    loader: get("运作方式") || "",
    env: get("运行环境") || "",
    categories: (detail.categories || []).join("、"),
    category: (detail.categories || [])[0] || "",
    tags: (detail.tags || []).join(", "),
    tagsYaml: yamlList(detail.tags || []),
    aliases: yamlList(aliases),
    aliasesYaml: yamlList(aliases).replace(/^\[|\]$/g, "").split(", ").filter(Boolean).map((x) => "  - " + x).join("\n") || "",
    versions: versionText(detail.versions || []),
    authors: (detail.authors || []).map((a) => a.name).join("、"),
    description: cleanText(detail.description || ""),
    cover: detail.cover || "",
    infoTable: infoTable(detail),
    versionTable: versionTable(detail),
    versionSection: versionTable(detail) ? "## 支持版本\n\n" + versionTable(detail) : "",
    source: detail.source || "",
    sourceLabel: detail.sourceLabel || (detail.source === "modrinth" ? "Modrinth" : "MC百科"),
    sourceKey: detail.sourceKey || (detail.source === "modrinth" ? "modrinth" : "mcmod"),
    mcmodUrl: detail.mcmodUrl || "",
    modrinthUrl: detail.modrinthUrl || "",
    downloads: fmtNum(detail.downloads),
    license: detail.license || "",
    links: linksMd,
    repo: repo ? repo.url : "",
    body: bodyText,
    lead: bodyText ? "" : detail.description ? "> " + cleanText(detail.description) + "\n" : "",
    bodySection: bodyText ? "## 介绍\n\n" + bodyText : "",
    bodyLength: String((detail.body || "").length),
    date: d.toISOString().slice(0, 10),
    time: d.toTimeString().slice(0, 5),
    folder: (settings && settings.noteFolder) || "",
  };
}

function renderTemplate(template, detail, settings) {
  const ctx = buildContext(detail, settings);
  const out = String(template || DEFAULT_TEMPLATE).replace(/\{\{\s*(\w+)\s*\}\}/g, (m, key) => {
    const v = ctx[key];
    return v == null ? "" : String(v);
  });
  return out.replace(/\n{3,}/g, "\n\n");
}

function fileNameFor(detail, pattern) {
  const p = pattern || "{{title}} ({{titleEn}})";
  let name = renderTemplate(p, detail, {}).replace(/\s+/g, " ").trim();
  if (/\(\)$/.test(name)) name = name.replace(/\s*\(\)$/, "");
  name = name.replace(/[\\/:*?"<>|#^\[\]]/g, " ").replace(/\s+/g, " ").trim();
  name = name.replace(/^\.+/, "").slice(0, 120).trim();
  return name || "MC百科条目";
}

/** 模板选择器里显示的名字：去掉 .md 后缀（Templater 的 FuzzySuggester 也这么显示） */
function templateFileLabel(path) {
  return String(path || "").replace(/\.md$/i, "");
}

module.exports = {
  DEFAULT_TEMPLATE,
  LEGACY_TEMPLATE,
  LEGACY_TEMPLATE_1_1,
  upgradeTemplate,
  renderTemplate,
  fileNameFor,
  templateFileLabel,
  buildContext,
  versionText,
  infoTable,
  versionTable,
};
