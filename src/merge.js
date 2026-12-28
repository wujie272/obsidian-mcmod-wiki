/* 已有笔记的「原地刷新」：只动站点数据，正文和用户自己的东西一概不碰。
 * - frontmatter：只更新站点元数据键，自定义键（created / modified / 自己的字段）保留
 * - 正文：替换「## 基本信息」与「## 支持版本」两段；没有版本段就补一个
 *   （外加模板里的 `![cover](...)` 封面行，同样属于站点数据）
 * 纯函数，不依赖 Obsidian，方便单测。
 */

const { infoTable, versionTable } = require("./template.js");

function escapeRe(s) {
  return String(s).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function yamlValue(v) {
  if (Array.isArray(v)) {
    if (!v.length) return "[]";
    return "[" + v.map((x) => JSON.stringify(String(x))).join(", ") + "]";
  }
  const s = String(v == null ? "" : v);
  if (!s) return '""';
  // 只有真会破坏 YAML 的才加引号：开头特殊字符、": "、" #"、首尾空格
  if (/^[\s\-?:,\[\]{}&*!|>'"%@`#]/.test(s) || /: | #/.test(s) || /\s$/.test(s)) {
    return JSON.stringify(s);
  }
  return s;
}

/** 把 content 拆成 frontmatter 区段和正文 */
function splitNote(content) {
  const text = String(content || "").replace(/\r\n/g, "\n");
  const m = /^---\n([\s\S]*?)\n---[ \t]*(?:\n|$)/.exec(text);
  if (!m) return { fm: null, body: text };
  return { fm: m[1], body: text.slice(m[0].length) };
}

function updateFrontmatter(fm, updates) {
  const lines = String(fm || "").split("\n");
  for (const { key, value } of updates) {
    const re = new RegExp("^" + escapeRe(key) + "\\s*:");
    const idx = lines.findIndex((l) => re.test(l));
    const serialized = key + ": " + yamlValue(value);
    if (idx >= 0) {
      let end = idx + 1;
      // 吃掉属于这个键的缩进子行（多行数组 / 嵌套对象）
      while (end < lines.length && /^\s+\S/.test(lines[end])) end++;
      lines.splice(idx, end - idx, serialized);
    } else {
      while (lines.length && lines[lines.length - 1].trim() === "") lines.pop();
      lines.push(serialized);
    }
  }
  return lines.join("\n");
}

/** 找二/一级标题段的起止行号 */
function findSection(lines, heading) {
  const target = "## " + heading;
  const start = lines.findIndex((l) => l.trim() === target);
  if (start < 0) return null;
  let end = lines.length;
  for (let i = start + 1; i < lines.length; i++) {
    if (/^#{1,2}\s+\S/.test(lines[i].trim())) {
      end = i;
      break;
    }
  }
  return { start, end };
}

function spliceSection(lines, heading, block) {
  const sec = findSection(lines, heading);
  const blockLines = String(block).trim().split("\n");
  if (!sec) return null;
  const rest = lines.slice(sec.end);
  const next = lines.slice(0, sec.start).concat(["## " + heading, ""], blockLines, [""], rest);
  return dropExtraBlank(next);
}

function dropExtraBlank(lines) {
  const out = [];
  for (const line of lines) {
    if (line.trim() === "" && out.length && out[out.length - 1].trim() === "") continue;
    out.push(line);
  }
  while (out.length && out[out.length - 1].trim() === "") out.pop();
  return out;
}

function insertSectionAfter(lines, anchorHeading, heading, block) {
  const sec = findSection(lines, anchorHeading);
  if (!sec) return null;
  const blockLines = String(block).trim().split("\n");
  const next = lines.slice(0, sec.end).concat(["## " + heading, ""], blockLines, [""], lines.slice(sec.end));
  return dropExtraBlank(next);
}

function siteUpdates(detail) {
  const updates = [];
  const push = (key, value) => {
    if (value === undefined || value === null || value === "") return;
    updates.push({ key, value });
  };
  push("来源", detail.sourceLabel || (detail.source === "modrinth" ? "Modrinth" : "MC百科"));
  push(detail.sourceKey || (detail.source === "modrinth" ? "modrinth" : "mcmod"), detail.url);
  push("类型", detail.type);
  push("平台", (detail.infos || []).find((i) => i.key === "支持平台") ? (detail.infos || []).find((i) => i.key === "支持平台").value : "");
  const loaderInfo = (detail.infos || []).find((i) => i.key === "运作方式");
  const loaders = String((loaderInfo && loaderInfo.value) || "")
    .split("/")
    .map((x) => x.trim())
    .filter(Boolean);
  push("运作方式", loaders.length ? loaders : "");
  push("状态", detail.status);
  if (detail.tags && detail.tags.length) updates.push({ key: "标签", value: detail.tags });
  return updates;
}

const BOM = "\uFEFF";

/**
 * @returns {{content: string, changed: string[]}} changed 为空表示没动
 */
function mergeNote(content, detail) {
  const { fm, body } = splitNote(content);
  const changed = [];
  if (!fm) return { content, changed, reason: "没有 frontmatter，无法确定来源" };

  const updates = siteUpdates(detail);
  const nextFm = updateFrontmatter(fm, updates);

  let lines = body.split("\n");

  // 封面：模板里的 ![cover](...) 属于站点数据，跟着换；其余正文一字不动
  const cover = detail.cover || "";
  if (cover) {
    const idx = lines.findIndex((l) => /^!\[cover\]\(.*\)\s*$/.test(l));
    const next = "![cover](" + cover + ")";
    if (idx >= 0 && lines[idx].trim() !== next) {
      lines[idx] = next;
      changed.push("封面");
    }
  }

  const rows = infoTable(detail);
  const it = rows ? "| 项目 | 内容 |\n| --- | --- |\n" + rows : "";
  if (it) {
    const spliced = spliceSection(lines, "基本信息", it);
    if (spliced) {
      lines = spliced;
      changed.push("基本信息");
    }
  }

  const vt = versionTable(detail);
  if (vt) {
    const spliced = spliceSection(lines, "支持版本", vt);
    if (spliced) {
      lines = spliced;
      changed.push("版本表");
    } else {
      const inserted = insertSectionAfter(lines, "基本信息", "支持版本", vt);
      if (inserted) {
        lines = inserted;
        changed.push("版本表（新增）");
      }
    }
  }

  const nextBody = dropExtraBlank(lines).join("\n") + "\n";
  const next = "---\n" + nextFm + "\n---\n" + (nextBody.startsWith("\n") ? "" : "\n") + nextBody;
  if (nextFm !== fm) changed.push("frontmatter");
  return { content: next.replace(BOM, ""), changed };
}

module.exports = { mergeNote, splitNote, updateFrontmatter, findSection, siteUpdates };
