/* MC百科 (mcmod.cn) 抓取与解析 —— 不依赖 Obsidian，纯数据层 */

const { extractBody, stripThumb } = require("./body.js");

const SITE = "https://www.mcmod.cn";
const SEARCH_HOST = "https://search.mcmod.cn";

const FILTERS = [
  { value: "0", label: "全部" },
  { value: "1", label: "模组" },
  { value: "2", label: "整合包" },
  { value: "3", label: "资料" },
  { value: "4", label: "教程" },
];

function absolutize(href) {
  if (!href) return "";
  if (href.startsWith("//")) return "https:" + href;
  if (href.startsWith("/")) return SITE + href;
  return href;
}

function cleanText(s) {
  return String(s || "")
    .replace(/\u00a0/g, " ")
    .replace(/[\s\u3000]+/g, " ")
    .trim();
}

/** 去掉 MC百科 正文里的 BBCode 标记，如 [h1=简介] [ban:title_menu] [img] */
function stripMarkup(s) {
  return cleanText(
    String(s || "")
      .replace(/\[[a-z][a-z0-9]{0,9}[:=][^\]\n]{0,80}\]/gi, " ")
  );
}

/** 搜索摘要：正文常以新闻/画廊开头，优先从第一个 h1 小节开始截取 */
function snippetFrom(raw) {
  let s = String(raw || "");
  const m = s.match(/\[h1[:=][^\]]*\]/i);
  if (m && m.index < 240) {
    const after = s.slice(m.index + m[0].length).trim();
    if (after) s = after;
  }
  return stripMarkup(s);
}

function detectType(url) {
  if (/\/item\//.test(url)) return "资料";
  if (/\/modpack\//.test(url)) return "整合包";
  if (/\/class\//.test(url)) return "模组";
  if (/\/post\//.test(url)) return "教程";
  if (/\/author\//.test(url)) return "作者";
  return "";
}

function detectId(url) {
  const m = String(url || "").match(/\/(\d+)(?:\.html)?(?:[?#]|$)/);
  return m ? m[1] : "";
}

function isMcmodUrl(s) {
  return /(^|\/\/)([\w-]+\.)?mcmod\.cn\//i.test(String(s || "").trim());
}

/** 物品图标路径可预测：/item/icon/128x128/{id/10000}/{id}.png */
function guessItemIcon(url) {
  const m = /\/item\/(\d+)/.exec(String(url || ""));
  if (!m) return "";
  const id = m[1];
  return "https://i.mcmod.cn/item/icon/128x128/" + Math.floor(Number(id) / 10000) + "/" + id + ".png";
}

/* ---------- 搜索结果页 ---------- */

function parseSearch(html) {
  const doc = new DOMParser().parseFromString(html, "text/html");
  const bodyText = doc.body ? doc.body.textContent || "" : "";
  const totalMatch = bodyText.match(/找到约\s*([\d,]+)\s*条结果/);
  const items = [];
  const nodes = doc.querySelectorAll(".result-item");
  for (const el of nodes) {
    const a = el.querySelector(".head > a");
    if (!a) continue;
    const url = absolutize(a.getAttribute("href"));
    const title = cleanText(a.textContent);
    const snippet = snippetFrom(el.querySelector(".body") ? el.querySelector(".body").textContent : "");
    const type = detectType(url);
    const enMatch = /^(.*?)\s*\(([^()]+)\)\s*$/.exec(title);
    items.push({
      title,
      titleEn: enMatch ? cleanText(enMatch[2]) : "",
      url,
      snippet,
      type,
      id: detectId(url),
      cover: guessItemIcon(url),
      category: [...el.querySelectorAll(".class-category li a")]
        .map((x) => cleanText(x.textContent))
        .filter(Boolean)
        .join("/"),
    });
  }
  return {
    items,
    total: totalMatch ? Number(totalMatch[1].replace(/,/g, "")) : items.length,
  };
}

/* ---------- 模组列表页（按关键词检索，排序比全站搜索靠谱） ---------- */

function parseModList(html) {
  const doc = new DOMParser().parseFromString(html, "text/html");
  const bodyText = doc.body ? doc.body.textContent || "" : "";
  const totalMatch = bodyText.match(/共计\s*([\d,]+)\s*条/);
  const items = [];
  for (const block of doc.querySelectorAll(".modlist-block")) {
    const a = block.querySelector(".title p.name a");
    if (!a) continue;
    const url = absolutize(a.getAttribute("href"));
    const zh = cleanText(a.textContent);
    const enEl = block.querySelector(".title p.ename a");
    const en = cleanText(enEl ? enEl.textContent : "");
    const introEl = block.querySelector(".intro-content");
    const coverEl = block.querySelector(".cover img");
    items.push({
      title: en ? zh + " (" + en + ")" : zh,
      titleEn: en,
      url,
      type: "模组",
      id: detectId(url),
      snippet: stripMarkup(introEl ? introEl.textContent : ""),
      cover: coverEl ? absolutize(coverEl.getAttribute("src")) : "",
      category: "",
    });
  }
  return {
    items,
    total: totalMatch ? Number(totalMatch[1].replace(/,/g, "")) : items.length,
  };
}

/* ---------- 条目详情页 ---------- */

function pairsFromLi(li) {
  const t = cleanText(li.textContent);
  if (!t) return null;
  const i = t.indexOf(":");
  const j = t.indexOf("：");
  const cut = i >= 0 && (j < 0 || i < j) ? i : j;
  if (cut <= 0) return null;
  const key = t.slice(0, cut).trim();
  const value = t.slice(cut + 1).trim();
  if (!key || !value) return null;
  return { key, value };
}

function parseVersions(doc) {
  const out = [];
  for (const block of doc.querySelectorAll(".mcver .platform-block")) {
    let cur = null;
    for (const el of block.children) {
      if (el.classList.contains("mcver-title")) {
        const platform = cleanText(el.textContent)
          .replace(/\(共.*?\)/, "")
          .replace(/[:：]\s*$/, "")
          .trim();
        cur = { platform: platform || "未知", versions: [] };
        out.push(cur);
      } else if (el.classList.contains("mcver-row")) {
        if (!cur) {
          cur = { platform: "未知", versions: [] };
          out.push(cur);
        }
        for (const btn of el.querySelectorAll(".mcver-btn")) {
          const v = cleanText(btn.textContent).replace(/\(\d+\)$/, "").trim();
          if (v && !cur.versions.includes(v)) cur.versions.push(v);
        }
        for (const child of el.children) {
          if (child.tagName === "A") {
            const v = cleanText(child.textContent);
            if (v && !cur.versions.includes(v)) cur.versions.push(v);
          }
        }
      }
    }
  }
  return out;
}

function parseDetail(html, url) {
  const doc = new DOMParser().parseFromString(html, "text/html");
  const type = detectType(url);
  const info = {
    url,
    id: detectId(url),
    type,
    title: "",
    titleEn: "",
    cover: "",
    description: "",
    status: "",
    openSource: "",
    categories: [],
    tags: [],
    infos: [],
    versions: [],
    authors: [],
    body: "",
  };

  const titleTag = doc.querySelector("title") ? cleanText(doc.querySelector("title").textContent) : "";
  const metaDesc = doc.querySelector('meta[name="description"]');

  if (type === "模组" || type === "整合包") {
    const h3 = doc.querySelector(".class-title h3");
    const h4 = doc.querySelector(".class-title h4");
    info.title = cleanText(h3 ? h3.textContent : "");
    info.titleEn = cleanText(h4 ? h4.textContent : "");
    const st = doc.querySelector(".class-status");
    const src = doc.querySelector(".class-source");
    info.status = cleanText(st ? st.textContent : "");
    info.openSource = cleanText(src ? src.textContent : "");

    const coverEl = doc.querySelector(".class-cover-image img");
    // 页面上的 src 带 @480x300.jpg 缩放后缀，写进笔记要去掉，否则只能拿到缩略图
    if (coverEl) info.cover = stripThumb(absolutize(coverEl.getAttribute("src")));

    const mainCat = doc.querySelector(".common-nav a#MoldLink");
    if (mainCat) info.categories.push(cleanText(mainCat.textContent));
    for (const a of doc.querySelectorAll(".common-class-category a")) {
      const t = cleanText(a.textContent);
      if (t && !info.categories.includes(t)) info.categories.push(t);
    }

    for (const li of doc.querySelectorAll(".class-info-left ul > li")) {
      const c = li.classList;
      if (c.contains("tag") || c.contains("mcver") || c.contains("author") || c.contains("modpack") || c.contains("infolist")) continue;
      const p = pairsFromLi(li);
      // 只认「短标签: 值」这种元数据行，别把「有 7 个整合包使用了 XXX」这类整句当成字段
      if (p && p.key.length <= 12 && !/^(收录时间|最后编辑|最后推荐|编辑次数)$/.test(p.key)) info.infos.push(p);
    }

    for (const li of doc.querySelectorAll(".tag ul li a")) {
      const t = cleanText(li.textContent);
      if (t && !info.tags.includes(t)) info.tags.push(t);
    }

    info.versions = parseVersions(doc);

    for (const li of doc.querySelectorAll(".author .frame li")) {
      const nameEl = li.querySelector(".member .name a, .name a, .member .name");
      const name = cleanText(nameEl ? nameEl.textContent : "");
      const posEl = li.querySelector(".position");
      const pos = cleanText(posEl ? posEl.textContent : "");
      if (name) info.authors.push({ name, position: pos });
    }
  } else if (type === "资料") {
    const h5 = doc.querySelector(".item-info span.name h5, span.name h5");
    info.title = cleanText(h5 ? h5.textContent : "");
    const icon = doc.querySelector('.item-info-table img[src*="/icon/128"]') || doc.querySelector('.item-info-table img[src*="/icon/"]');
    if (icon) info.cover = absolutize(icon.getAttribute("src"));
    for (const tr of doc.querySelectorAll(".item-info-table table.group-2 tr")) {
      const tds = tr.querySelectorAll("td");
      if (tds.length < 2) continue;
      const k = cleanText(tds[0].textContent).replace(/[:：]\s*$/, "");
      const v = cleanText(tds[1].textContent);
      if (k && v && k !== v) {
        if (k === "主要名称") info.title = v;
        else if (k === "次要名称") info.titleEn = v;
        else info.infos.push({ key: k, value: v });
      }
    }
    const breadcrumb = [...doc.querySelectorAll(".common-nav li a.item")].map((a) => cleanText(a.textContent));
    if (breadcrumb.length) info.categories = breadcrumb;
    if (info.titleEn && info.titleEn === info.title) info.titleEn = "";
  } else if (type === "教程") {
    const h = doc.querySelector(".post-title h3, .class-title h3, h1");
    info.title = cleanText(h ? h.textContent : "");
  }

  if (!info.title) {
    const head = titleTag.split(" - ")[0];
    if (head) info.title = cleanText(head);
  }
  if (!info.titleEn) {
    const m = info.title.match(/^(.*?)\s*\(([^)]+)\)\s*$/);
    if (m) {
      info.title = cleanText(m[1]);
      info.titleEn = cleanText(m[2]);
    }
  }
  info.body = extractBody(doc, type);
  info.source = "mcmod";
  info.sourceLabel = "MC百科";
  info.sourceKey = "mcmod";
  info.mcmodUrl = url;
  info.modrinthUrl = "";
  info.links = [{ label: "MC百科条目", url }];
  info.downloads = null;
  info.license = "";

  if (metaDesc) {
    info.description = cleanText(metaDesc.getAttribute("content") || "")
      .replace(/，我的世界.*$/, "")
      .replace(/^模组/, "");
  }
  return info;
}

/* ---------- 结果排序：同名条目优先 ---------- */

function normTitle(t) {
  return cleanText(t)
    .replace(/^\[[^\]]{1,12}\]\s*/, "")
    .replace(/\s*\([^)]*\)\s*$/, "")
    .toLowerCase();
}

function rankItems(items, query) {
  const q = cleanText(query).toLowerCase();
  const qn = normTitle(query);
  const scored = items.map((it, idx) => {
    const t = it.title.toLowerCase();
    const tn = normTitle(it.title);
    let score = 0;
    if (tn === q || tn === qn) score = 100;
    else if (t.includes(q)) score = 80;
    else if (tn.startsWith(qn)) score = 60;
    else score = 10;
    return { it, score, idx };
  });
  scored.sort((a, b) => b.score - a.score || a.idx - b.idx);
  return scored.map((x) => x.it);
}

/* ---------- 客户端 ---------- */

class McmodClient {
  /** @param {(url:string)=>Promise<{status:number,text:string}>} request */
  constructor(request) {
    this.request = request;
    this.cache = new Map();
    this.ttl = 10 * 60 * 1000;
  }

  async fetchText(url) {
    const hit = this.cache.get(url);
    if (hit && Date.now() - hit.time < this.ttl) return hit.text;
    const res = await this.request(url);
    if (!res || res.status !== 200) throw new Error("MC百科返回 HTTP " + (res ? res.status : "无响应"));
    const text = res.text;
    if (!text || text.length < 500) throw new Error("MC百科返回了空页面");
    this.cache.set(url, { time: Date.now(), text });
    return text;
  }

  async search(keyword, opts) {
    const o = opts || {};
    const filter = o.filter == null ? "0" : String(o.filter);
    const page = o.page || 1;
    const listMode = filter === "1" && o.listMode !== false;
    const url = listMode
      ? SITE + "/modlist.html?key=" + encodeURIComponent(keyword) + (page > 1 ? "&page=" + page : "")
      : SEARCH_HOST + "/s?key=" + encodeURIComponent(keyword) + "&filter=" + filter +
        (page > 1 ? "&page=" + page : "");
    const html = await this.fetchText(url);
    let r = listMode ? parseModList(html) : parseSearch(html);
    if (listMode && !r.items.length) r = parseSearch(html);
    if (!o.noRank) r.items = rankItems(r.items, keyword);
    r.query = keyword;
    r.page = page;
    r.moreUrl = url;
    return r;
  }

  async detail(url) {
    const clean = String(url || "").trim().replace(/[?#].*$/, "");
    const html = await this.fetchText(clean);
    return parseDetail(html, clean);
  }
}

module.exports = {
  SITE,
  SEARCH_HOST,
  FILTERS,
  absolutize,
  cleanText,
  stripMarkup,
  snippetFrom,
  detectType,
  detectId,
  isMcmodUrl,
  parseSearch,
  parseModList,
  parseDetail,
  rankItems,
  guessItemIcon,
  McmodClient,
};
