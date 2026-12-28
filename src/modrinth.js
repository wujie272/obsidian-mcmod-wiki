/* Modrinth (modrinth.com) v2 API 客户端
 * 官方 API 是 JSON，不用抓网页；正文 body 是 HTML / Markdown 混排。
 * 输出结构与 mcmod 的 detail 对齐，模板层不用关心来源。
 */

const { htmlToMarkdownMixed } = require("./body.js");
const { guessOpenSource } = require("./opensource.js");

const API = "https://api.modrinth.com/v2";
const SITE = "https://modrinth.com";

const TYPE_LABEL = {
  mod: "模组",
  plugin: "插件",
  modpack: "整合包",
  resourcepack: "资源包",
  shader: "光影",
  datapack: "数据包",
};

const CATEGORY_LABEL = {
  technology: "科技",
  decoration: "装饰",
  utility: "实用",
  adventure: "冒险",
  magic: "魔法",
  storage: "存储",
  optimization: "优化",
  equipment: "装备",
  mobs: "生物",
  worldgen: "世界生成",
  library: "前置库",
  food: "食物",
  "game-mechanics": "机制",
  transportation: "交通",
  management: "管理",
  economy: "经济",
  minigame: "小游戏",
  cursed: "整活",
  social: "社交",
  combat: "战斗",
};

const SIDE_LABEL = { required: "需装", optional: "可选", unsupported: "不支持", unknown: "未知" };

const LOADER_LABEL = {
  forge: "Forge",
  neoforge: "NeoForge",
  fabric: "Fabric",
  quilt: "Quilt",
  liteloader: "LiteLoader",
  rift: "Rift",
  modloader: "ModLoader",
};

function isModrinthUrl(s) {
  return /(^|\/\/)(www\.)?modrinth\.com\/(mod|plugin|modpack|resourcepack|shader|datapack)\//i.test(
    String(s || "").trim()
  );
}

function parseModrinthUrl(url) {
  const m = /modrinth\.com\/(mod|plugin|modpack|resourcepack|shader|datapack)\/([A-Za-z0-9!_-]+)/i.exec(
    String(url || "")
  );
  return m ? { pathType: m[1].toLowerCase(), slug: m[2] } : null;
}

function fmtNum(n) {
  if (n == null) return "";
  if (n >= 1e8) return (n / 1e8).toFixed(1).replace(/\.0$/, "") + " 亿";
  if (n >= 1e4) return (n / 1e4).toFixed(1).replace(/\.0$/, "") + " 万";
  return String(n);
}

function loaderName(id) {
  return LOADER_LABEL[id] || id;
}

function dateOnly(iso) {
  return String(iso || "").slice(0, 10);
}

class ModrinthClient {
  constructor(request) {
    this.request = request;
    this.cache = new Map();
    this.ttl = 10 * 60 * 1000;
  }

  async getJson(url) {
    const hit = this.cache.get(url);
    if (hit && Date.now() - hit.time < this.ttl) return hit.data;
    const res = await this.request(url);
    if (res.status === 404) throw new Error("Modrinth 上找不到这个项目");
    if (!res || res.status !== 200) throw new Error("Modrinth 返回 HTTP " + (res ? res.status : "无响应"));
    let data;
    try {
      data = JSON.parse(res.text);
    } catch (e) {
      throw new Error("Modrinth 返回的不是 JSON");
    }
    this.cache.set(url, { time: Date.now(), data });
    return data;
  }

  async search(keyword, opts) {
    const limit = (opts && opts.limit) || 20;
    const params = [
      "query=" + encodeURIComponent(keyword),
      "limit=" + limit,
      "index=relevance",
    ];
    if (opts && opts.projectType) {
      params.push("facets=" + encodeURIComponent(JSON.stringify([["project_type:" + opts.projectType]])));
    }
    const data = await this.getJson(API + "/search?" + params.join("&"));
    const items = (data.hits || []).map((h) => ({
      title: h.title,
      titleEn: "",
      url: SITE + "/" + (h.project_type || "mod") + "/" + h.slug,
      type: TYPE_LABEL[h.project_type] || h.project_type,
      snippet: h.description || "",
      cover: h.icon_url || h.featured_gallery || "",
      downloads: h.downloads,
      source: "modrinth",
      id: h.project_id,
      slug: h.slug,
    }));
    return { items, total: data.total_hits || items.length, query: keyword };
  }

  async detail(input) {
    const raw = String(input || "").trim();
    let slug = raw;
    let pathType = "";
    const parsed = parseModrinthUrl(raw);
    if (parsed) {
      slug = parsed.slug;
      pathType = parsed.pathType;
    }
    slug = slug.replace(/[?#].*$/, "").replace(/\/+$/, "").replace(/^.*\//, "");
    if (!slug) throw new Error("没看出 Modrinth 的 slug");

    const p = await this.getJson(API + "/project/" + encodeURIComponent(slug));
    const type = p.project_type || pathType || "mod";
    const typeLabel = TYPE_LABEL[type] || type;
    const url = SITE + "/" + type + "/" + (p.slug || slug);

    const infos = [];
    infos.push({ key: "支持平台", value: "JAVA版 (JAVA Edition)" });
    const loaders = (p.loaders || []).map(loaderName);
    if (loaders.length) infos.push({ key: "运作方式", value: loaders.join(" / ") });
    if (p.client_side || p.server_side) {
      infos.push({
        key: "运行环境",
        value: "客户端" + (SIDE_LABEL[p.client_side] || p.client_side || "?") +
          "，服务端" + (SIDE_LABEL[p.server_side] || p.server_side || "?"),
      });
    }
    if (p.license) {
      const lic = p.license.id && p.license.id !== "arr" ? p.license.id : p.license.name || "未指定";
      infos.push({ key: "许可", value: lic });
    }
    if (p.downloads != null) infos.push({ key: "下载量", value: fmtNum(p.downloads) });
    if (p.followers != null) infos.push({ key: "关注", value: fmtNum(p.followers) });
    if (p.published) infos.push({ key: "发布", value: dateOnly(p.published) });
    if (p.updated) infos.push({ key: "最后更新", value: dateOnly(p.updated) });

    const links = [{ label: "Modrinth", url }];
    if (p.source_url) links.push({ label: "源码", url: p.source_url });
    if (p.issues_url) links.push({ label: "问题反馈", url: p.issues_url });
    if (p.wiki_url) links.push({ label: "Wiki", url: p.wiki_url });
    if (p.discord_url) links.push({ label: "Discord", url: p.discord_url });

    let authors = [];
    if (p.team) {
      try {
        const members = await this.getJson(API + "/team/" + encodeURIComponent(p.team) + "/members");
        authors = (members || [])
          .filter((m) => m && m.user)
          .map((m) => ({ name: m.user.username, position: m.role === "Owner" ? "所有者" : m.role === "Member" ? "" : m.role }));
      } catch (e) {
        /* 拿不到作者不影响建笔记 */
      }
    }

    // body 是 HTML + Markdown 混排，走 mixed 转换
    let body = "";
    if (p.body) {
      const doc = new DOMParser().parseFromString("<div id='mcmod-mr-body'>" + p.body + "</div>", "text/html");
      const root = doc.getElementById("mcmod-mr-body");
      body = htmlToMarkdownMixed(root, { base: SITE });
    }

    return {
      source: "modrinth",
      sourceLabel: "Modrinth",
      sourceKey: "modrinth",
      url,
      modrinthUrl: url,
      mcmodUrl: "",
      id: p.id || "",
      type: typeLabel,
      title: p.title || slug,
      titleEn: "",
      cover: p.icon_url || "",
      description: p.description || "",
      status: p.status === "approved" ? "" : p.status || "",
      openSource: guessOpenSource({
        sourceUrl: p.source_url,
        licenseId: p.license ? p.license.id : "",
        licenseName: p.license ? p.license.name : "",
      }),
      categories: (p.categories || []).map((c) => CATEGORY_LABEL[c] || c),
      tags: p.categories || [],
      infos,
      versions: [{ platform: "", versions: (p.game_versions || []).slice(0, 24) }],
      authors,
      links,
      downloads: p.downloads,
      license: p.license ? p.license.id || p.license.name || "" : "",
      body,
    };
  }
}

module.exports = {
  API,
  SITE,
  TYPE_LABEL,
  CATEGORY_LABEL,
  ModrinthClient,
  isModrinthUrl,
  parseModrinthUrl,
  fmtNum,
};
