/* MC百科正文 → Markdown
 * 正文在 .class-menu-main[data-frame="2"] li[data-id="1"]（模组）
 * 或 .item-content（资料）。HTML 是编辑器导出的，脏但结构稳定：
 * 懒加载图走 data-src，标题是 span.common-text-title-N，另有反爬 script 需要跳过。
 */

const SITE = "https://www.mcmod.cn";
const BLOCK_TAGS = new Set([
  "P", "DIV", "SECTION", "ARTICLE", "HEADER", "FOOTER", "ASIDE", "MAIN",
  "UL", "OL", "TABLE", "PRE", "BLOCKQUOTE", "FIELDSET", "FIGURE", "HR", "TR",
  "H1", "H2", "H3", "H4", "H5", "H6",
]);

let ABS_BASE = SITE;

function absUrl(href, base) {
  if (!href) return "";
  const h = String(href).trim();
  const b = base || ABS_BASE;
  if (/^javascript:/i.test(h) || h === "#") return "";
  // robots 里 Disallow 的编辑类页面，正文里常以「编辑」「添加」出现，直接丢弃
  if (/\/(edit|add)\//.test(h)) return "";
  if (h.startsWith("//")) return "https:" + h;
  if (h.startsWith("/")) return b + h;
  return h;
}

/** MC百科图片 CDN 的缩放后缀：xxx.jpg@480x300.jpg → xxx.jpg（原图） */
function stripThumb(url) {
  return String(url || "").replace(/@\d+x\d+\.(?:jpe?g|png|webp|gif)$/i, "");
}

function imgSrc(img) {
  const raw = img.getAttribute("data-src") || img.getAttribute("src") || "";
  if (!raw || /loading-colourful|loadfail|blank\.png|static\/public\/images/.test(raw)) return "";
  return stripThumb(absUrl(raw));
}

function squash(s) {
  return String(s || "").replace(/\u00a0/g, " ").replace(/[ \t]{2,}/g, " ").trim();
}

function isBlock(el) {
  return el.nodeType === 1 && BLOCK_TAGS.has(el.tagName);
}

function hasBlockChild(el) {
  for (const c of el.children) if (isBlock(c)) return true;
  return false;
}

function skip(el) {
  if (el.tagName === "SCRIPT" || el.tagName === "STYLE" || el.tagName === "NOSCRIPT") return true;
  const cls = typeof el.className === "string" ? el.className : "";
  // common-tag-mark 是标题锚点，uknowtoomuch 是防爬占位
  return /common-tag-mark|uknowtoomuch/.test(cls);
}

function headingLevel(el) {
  const cls = typeof el.className === "string" ? el.className : "";
  const m = /common-text-title-(\d)/.exec(cls);
  if (m) return Math.min(Number(m[1]) + 1, 6);
  const h = /^H(\d)$/.exec(el.tagName);
  if (h) return Math.min(Number(h[1]) + 1, 6);
  return 2;
}

function iframeLink(el) {
  const src = absUrl(el.getAttribute("src"));
  if (!src) return "";
  const yt = /youtube\.com\/embed\/([\w-]+)/.exec(src);
  if (yt) return "[▶ 视频](https://www.youtube.com/watch?v=" + yt[1] + ")";
  const bili = /player\.bilibili\.com\/player\.html\?bvid=([\w]+)/.exec(src);
  if (bili) return "[▶ 视频](https://www.bilibili.com/video/" + bili[1] + ")";
  return "[嵌入内容](" + src + ")";
}

/* ---------- 行内 ----------
 * 不直接拼字符串：先收集「带样式的片段」，合并相邻同样式片段后再套标记。
 * 这样 <strong>a</strong><strong>b</strong> / <strong><em>c</em></strong>
 * 都不会拼出 **** 或 ****** 这种残废语法。
 */

const STYLE_TAGS = { STRONG: "b", B: "b", EM: "i", I: "i" };

function collectParts(node, bold, italic, parts) {
  for (const child of node.childNodes) {
    if (child.nodeType === 3) {
      const t = child.nodeValue.replace(/\u00a0/g, " ").replace(/\s+/g, " ").replace(/\*/g, "\\*");
      if (t) parts.push({ text: t, b: bold, i: italic, plain: true });
      continue;
    }
    if (child.nodeType !== 1) continue;
    if (skip(child)) continue;

    const tag = child.tagName;
    if (tag === "BR") { parts.push({ text: "  \n", plain: false }); continue; }
    if (tag === "IMG") {
      const src = imgSrc(child);
      if (src) parts.push({ text: `![](${src})`, plain: false });
      continue;
    }
    if (tag === "CODE") {
      const t = child.textContent.trim();
      if (t) parts.push({ text: "`" + t + "`", plain: false });
      continue;
    }
    if (tag === "IFRAME") {
      const vid = iframeLink(child);
      if (vid) parts.push({ text: vid, plain: false });
      continue;
    }
    if (tag === "A") {
      const rawHref = child.getAttribute("href");
      // 维护类链接整段丢弃
      if (rawHref && /\/(edit|add)\//.test(rawHref)) continue;
      const href = absUrl(rawHref);
      // 没有可跳转的地址（javascript 弹窗、空锚点）→ 当普通文字处理，让它和上下文正常合并
      if (!href) { collectParts(child, bold, italic, parts); continue; }
      const inner = inlineString(child, bold, italic).trim();
      if (!inner) continue;
      if (/^!\[/.test(inner)) { parts.push({ text: inner, plain: false }); continue; }
      parts.push({ text: `[${inner}](${href})`, plain: false });
      continue;
    }
    if (STYLE_TAGS[tag]) {
      collectParts(child, bold || STYLE_TAGS[tag] === "b", italic || STYLE_TAGS[tag] === "i", parts);
      continue;
    }
    collectParts(child, bold, italic, parts);
  }
}

function mergeParts(parts) {
  const out = [];
  for (const p of parts) {
    const last = out[out.length - 1];
    if (last && p.plain && last.plain && last.b === p.b && last.i === p.i) last.text += p.text;
    else out.push({ text: p.text, b: p.b, i: p.i, plain: p.plain });
  }
  return out;
}

function wrapStyle(text, b, i) {
  if (!text) return "";
  const lead = /^\s*/.exec(text)[0];
  const trail = /\s*$/.exec(text)[0];
  const core = text.slice(lead.length, text.length - trail.length);
  if (!core) return text;
  if (b && i) return lead + "***" + core + "***" + trail;
  if (b) return lead + "**" + core + "**" + trail;
  if (i) return lead + "*" + core + "*" + trail;
  return text;
}

function renderParts(parts) {
  const text = mergeParts(parts)
    .map((p) => (p.plain ? wrapStyle(p.text, p.b, p.i) : p.text))
    .join("");
  // 并排的两张图之间补个空格，否则 ![](a)![](b) 挤成一坨
  return text.replace(/\)!\[/g, ") ![");
}

function inlineString(node, bold, italic) {
  const parts = [];
  collectParts(node, !!bold, !!italic, parts);
  return renderParts(parts);
}

function inline(node) {
  return inlineString(node, false, false);
}

/* ---------- 块级 ---------- */

function pushHeading(el, out) {
  const text = squash(el.textContent);
  if (text) out.push("#".repeat(headingLevel(el)) + " " + text);
}

function cellLine(cell) {
  return squash(inline(cell).replace(/\s*\n\s*/g, " ")).replace(/\|/g, "\\|");
}

function renderTable(el, out) {
  const rows = [];
  for (const tr of el.querySelectorAll("tr")) {
    if (tr.closest("table") !== el) continue;
    const cells = Array.from(tr.children).filter((c) => c.tagName === "TD" || c.tagName === "TH");
    if (cells.length) rows.push(cells);
  }
  if (!rows.length) return;

  const merged = rows.some((cells) =>
    cells.some((c) => Number(c.getAttribute("colspan")) > 1 || Number(c.getAttribute("rowspan")) > 1)
  );
  const widths = new Set(rows.map((r) => r.length));
  const sameWidth = widths.size === 1 && rows[0].length >= 2;
  const gallery = rows.every((cells) => cells.every((c) => c.querySelector("img")));

  if (sameWidth && !merged && !gallery) {
    const head = rows[0].map(cellLine);
    const lines = ["| " + head.join(" | ") + " |", "| " + head.map(() => "---").join(" | ") + " |"];
    for (const cells of rows.slice(1)) lines.push("| " + cells.map(cellLine).join(" | ") + " |");
    out.push(lines.join("\n"));
    return;
  }

  // 排版用的宫格（图片方阵）：每格单独成段，移动端更好读
  if (gallery) {
    for (const cells of rows) {
      for (const c of cells) {
        const t = squash(inline(c));
        if (t) out.push(t);
      }
    }
    return;
  }

  // 带真合并的表格：逐行平铺，保信息不保形状
  const flat = rows.map((cells) => cells.map(cellLine).filter(Boolean).join(" | ")).filter(Boolean);
  if (flat.length) out.push(flat.map((l) => "- " + l).join("\n"));
}

function renderList(el, out, ordered) {
  const lines = [];
  let i = 1;
  for (const li of el.children) {
    if (li.tagName !== "LI") continue;
    const text = squash(inline(li));
    if (!text) continue;
    lines.push((ordered ? i++ + ". " : "- ") + text);
  }
  if (lines.length) out.push(lines.join("\n"));
}

function renderBlock(el, out) {
  if (skip(el)) return;
  const cls = typeof el.className === "string" ? el.className : "";

  if (/common-text-title/.test(cls)) { pushHeading(el, out); return; }

  switch (el.tagName) {
    case "P": {
      const h = el.querySelector(".common-text-title");
      if (h && squash(el.textContent) === squash(h.textContent)) { pushHeading(h, out); return; }
      if (hasBlockChild(el)) { renderChildren(el, out); return; }
      const t = squash(inline(el)).replace(/^!\[\]\(([^)]+)\)\s*$/, "![]($1)");
      if (t) out.push(t);
      return;
    }
    case "H1": case "H2": case "H3": case "H4": case "H5": case "H6":
      pushHeading(el, out);
      return;
    case "UL": renderList(el, out, false); return;
    case "OL": renderList(el, out, true); return;
    case "TABLE": renderTable(el, out); return;
    case "PRE": {
      const code = el.textContent.replace(/\s+$/, "");
      if (code.trim()) out.push("```\n" + code + "\n```");
      return;
    }
    case "FIELDSET": {
      const legend = el.querySelector("legend");
      const quote = legend ? squash(inline(legend)) : "";
      // 资料页的整篇正文会被包在 fieldset.quote_text 里，套引用会让整篇变灰，拆掉
      if (/quote_text/.test(cls)) {
        if (quote) out.push("> " + quote);
        for (const child of el.children) {
          if (child.tagName === "LEGEND") continue;
          renderBlock(child, out);
        }
        return;
      }
      const bodyPieces = [];
      for (const child of el.children) {
        if (child.tagName === "LEGEND") continue;
        renderBlock(child, bodyPieces);
      }
      const body = bodyPieces.join("\n\n").trim();
      const lines = [];
      if (quote) lines.push("> " + quote);
      if (body) lines.push(...body.split("\n").map((l) => (l ? "> " + l : ">")));
      if (lines.length) out.push(lines.join("\n"));
      return;
    }
    case "BLOCKQUOTE": {
      const pieces = [];
      renderChildren(el, pieces);
      const t = pieces.join("\n\n").trim();
      if (t) out.push(t.split("\n").map((l) => (l ? "> " + l : ">")).join("\n"));
      return;
    }
    case "IFRAME": {
      const link = iframeLink(el);
      if (link) out.push(link);
      return;
    }
    case "HR": out.push("---"); return;
    case "IMG": {
      const src = imgSrc(el);
      if (src) out.push(`![](${src})`);
      return;
    }
    case "FIGURE": {
      const img = el.querySelector("img");
      const src = img ? imgSrc(img) : "";
      if (src) out.push(`![](${src})`);
      const cap = el.querySelector("figcaption");
      if (cap) { const t = squash(cap.textContent); if (t) out.push("*" + t + "*"); }
      return;
    }
    default:
      if (hasBlockChild(el)) { renderChildren(el, out); return; }
      {
        const t = squash(inline(el));
        if (t) out.push(t);
      }
  }
}

function renderChildren(el, out) {
  for (const child of el.children) renderBlock(child, out);
}

function cleanup(blocks) {
  const lines = [];
  for (const raw of blocks) {
    const block = String(raw);
    if (!block.trim()) continue;
    if (lines.length) lines.push("");
    lines.push(block.trim());
  }
  return lines.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

/** @param {Element} root */
function htmlToMarkdown(root) {
  if (!root) return "";
  const out = [];
  // 根上若有图/标题本身是块
  if (/common-text-title/.test(typeof root.className === "string" ? root.className : "")) {
    pushHeading(root, out);
  } else {
    renderChildren(root, out);
  }
  return cleanup(out);
}

/** HTML / Markdown 混排的正文（Modrinth 就是这种）
 *  顶层文本节点是作者手写的 Markdown，原样保留；元素继续走转换器。 */
function htmlToMarkdownMixed(root, opts) {
  if (!root) return "";
  const prev = ABS_BASE;
  ABS_BASE = (opts && opts.base) || SITE;
  try {
    const out = [];
    for (const node of root.childNodes) {
      if (node.nodeType === 3) {
        const t = String(node.nodeValue || "")
          .replace(/\u00a0/g, " ")
          .replace(/[ \t]+\n/g, "\n")
          .trim();
        if (t) out.push(t);
        continue;
      }
      if (node.nodeType !== 1) continue;
      renderBlock(node, out);
    }
    return cleanup(out);
  } finally {
    ABS_BASE = prev;
  }
}

/** 从条目页里抠出正文 */
function extractBody(doc, type) {
  if (!doc) return "";
  if (type === "资料") {
    const el = doc.querySelector(".item-content");
    return el ? htmlToMarkdown(el) : "";
  }
  if (type === "教程") {
    const el = doc.querySelector(".post-content, .class-menu-main[data-frame=\"2\"] li[data-id=\"1\"]");
    return el ? htmlToMarkdown(el) : "";
  }
  const pane = doc.querySelector('.class-menu-main[data-frame="2"]');
  if (pane) {
    const li = pane.querySelector('li[data-id="1"]');
    if (li) return htmlToMarkdown(li);
  }
  return "";
}

module.exports = { htmlToMarkdown, htmlToMarkdownMixed, extractBody, absUrl, imgSrc, stripThumb };
