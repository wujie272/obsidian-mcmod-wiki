/* CurseForge
 * 主站被 Cloudflare 挡（403 challenge），官方 API 需要 key。所以分两条路：
 *  - 详情：api.cfwidget.com（第三方只读镜像，无需 key，按 slug 或数字 ID 取）
 *  - 搜索：只能用官方 API，必须用户自己填 key（不给 key 就只能粘链接生成笔记）
 * 有 key 时详情也优先走官方 API，字段更全。
 */

const { htmlToMarkdownMixed } = require("./body.js");
const { guessOpenSource } = require("./opensource.js");

const WIDGET = "https://api.cfwidget.com";
const API = "https://api.curseforge.com/v1";
const SITE = "https://www.curseforge.com";

const KIND_LABEL = {
  "mc-mods": "模组",
  modpacks: "整合包",
  "texture-packs": "资源包",
  shaders: "光影",
  worlds: "世界",
  "bukkit-plugins": "插件",
  datapacks: "数据包",
  customization: "自定义",
};

/** 官方 API 的 classId */
const CLASS_ID = {
  "mc-mods": 6,
  modpacks: 4471,
  "texture-packs": 12,
  shaders: 6552,
  worlds: 17,
  "bukkit-plugins": 5,
};

const CATEGORY_LABEL = {
  Technology: "科技",
  Redstone: "红石",
  Cosmetic: "装饰",
  "Armor, Tools, and Weapons": "装备",
  Adventure: "冒险",
  "API and Library": "前置库",
  Energy: "能源",
  Food: "食物",
  Storage: "存储",
  "World Gen": "世界生成",
  "Map and Information": "地图信息",
  Miscellaneous: "杂项",
  Magic: "魔法",
  Automation: "自动化",
  "Player Transport": "玩家交通",
  "Server Utility": "服务端工具",
  "Twitch Integration": "直播整合",
  Education: "教育",
  "Create": "机械动力",
};

function isCurseforgeUrl(s) {
  return /curseforge\.com\/minecraft\/(mc-mods|modpacks|texture-packs|shaders|worlds|bukkit-plugins|datapacks|customization)\//i.test(
    String(s || "").trim()
  );
}

function parseCurseforgeUrl(url) {
  const m = /curseforge\.com\/minecraft\/([a-z-]+)\/([^/?#]+)/i.exec(String(url || ""));
  if (!m) return null;
  return { kind: m[1].toLowerCase(), slug: m[2] };
}

/** CurseForge 官方 API 的 modLoader 是数字 */
const MODLOADER = {
  0: "",
  1: "Forge",
  2: "Cauldron",
  3: "LiteLoader",
  4: "Fabric",
  5: "Quilt",
  6: "NeoForge",
};

function loaderName(l) {
  if (typeof l === "number") return MODLOADER[l] || String(l);
  return String(l || "");
}

function fmtNum(n) {
  const v = Number(n);
  if (!Number.isFinite(v)) return "";
  if (v >= 1e8) return (v / 1e8).toFixed(1).replace(/\.0$/, "") + " 亿";
  if (v >= 1e4) return (v / 1e4).toFixed(1).replace(/\.0$/, "") + " 万";
  return String(v);
}

function dateOnly(iso) {
  return String(iso || "").slice(0, 10);
}

/** 从 files 里聚合「加载器 → MC 版本」 */
function aggregateVersions(container) {
  const files = [];
  const src = (container && container.versions) || null;
  if (src && !Array.isArray(src) && typeof src === "object") {
    for (const list of Object.values(src)) {
      if (Array.isArray(list)) files.push(...list);
    }
  }
  if (Array.isArray(container && container.files)) files.push(...container.files);
  if (!files.length && Array.isArray(src)) files.push(...src);

  const map = new Map();
  for (const f of files) {
    const arr = Array.isArray(f && f.versions) ? f.versions : [];
    const loader = arr.find((v) => /^[A-Za-z]/.test(v)) || "";
    const mc = arr.find((v) => /^\d/.test(v)) || f.version || "";
    if (!mc) continue;
    const key = loader || "通用";
    if (!map.has(key)) map.set(key, []);
    const list = map.get(key);
    if (!list.includes(mc)) list.push(mc);
  }
  return [...map.entries()].map(([platform, versions]) => ({ platform, versions: versions.slice(0, 30) }));
}

class CurseforgeClient {
  /** @param {(url:string, opts?:{headers?:object})=>Promise<{status:number,text:string}>} request
   *  @param {()=>string} getKey */
  constructor(request, getKey) {
    this.request = request;
    this.getKey = getKey || (() => "");
    this.cache = new Map();
    this.ttl = 10 * 60 * 1000;
  }

  hasKey() {
    return !!String(this.getKey() || "").trim();
  }

  async json(url) {
    const hit = this.cache.get(url);
    if (hit && Date.now() - hit.time < this.ttl) return hit.data;
    const headers = {};
    if (/api\.curseforge\.com/.test(url)) {
      const key = String(this.getKey() || "").trim();
      if (!key) throw new Error("CurseForge 需要 API Key");
      headers["x-api-key"] = key;
    }
    const res = await this.request(url, { headers });
    if (res.status === 404) throw new Error("CurseForge 上找不到这个项目");
    if (res.status === 403) throw new Error("CurseForge 拒绝了请求（API Key 无效或额度用尽）");
    if (!res || res.status !== 200) throw new Error("CurseForge 返回 HTTP " + (res ? res.status : "无响应"));
    let data;
    try {
      data = JSON.parse(res.text);
    } catch (e) {
      throw new Error("CurseForge 返回的不是 JSON");
    }
    this.cache.set(url, { time: Date.now(), data });
    return data;
  }

  async search(keyword, opts) {
    if (!this.hasKey()) {
      const err = new Error("需要 CurseForge API Key");
      err.needKey = true;
      throw err;
    }
    const kind = (opts && opts.kind) || "mc-mods";
    const classId = CLASS_ID[kind] || 6;
    const url =
      API +
      "/mods/search?gameId=432&classId=" + classId +
      "&searchFilter=" + encodeURIComponent(keyword) +
      "&pageSize=20&sortField=2&sortOrder=desc";
    const data = await this.json(url);
    const items = (data.data || []).map((m) => ({
      title: m.name,
      titleEn: "",
      url: SITE + "/minecraft/" + kind + "/" + m.slug,
      type: KIND_LABEL[kind] || kind,
      snippet: m.summary || "",
      cover: (m.logo && m.logo.thumbnailUrl) || "",
      downloads: m.downloadCount,
      source: "curseforge",
      id: String(m.id),
      slug: m.slug,
    }));
    return { items, total: (data.pagination && data.pagination.totalCount) || items.length, query: keyword };
  }

  /** @param {string} input URL / slug / 数字 ID */
  async detail(input) {
    const raw = String(input || "").trim();
    let kind = "mc-mods";
    let slug = raw;
    const parsed = parseCurseforgeUrl(raw);
    if (parsed) {
      kind = parsed.kind;
      slug = parsed.slug;
    } else {
      slug = raw.replace(/[?#].*$/, "").replace(/\/+$/, "").replace(/^.*\//, "");
    }
    if (!slug) throw new Error("没看出 CurseForge 的 slug");

    return this.hasKey() ? this.officialDetail(kind, slug) : this.widgetDetail(kind, slug);
  }

  baseDetail(kind, slug, url) {
    return {
      source: "curseforge",
      sourceLabel: "CurseForge",
      sourceKey: "curseforge",
      url,
      curseforgeUrl: url,
      mcmodUrl: "",
      modrinthUrl: "",
      id: "",
      type: KIND_LABEL[kind] || "模组",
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
      links: [{ label: "CurseForge", url }],
      downloads: null,
      license: "",
      body: "",
    };
  }

  /** 无 key：第三方只读镜像，信息够建笔记 */
  async widgetDetail(kind, slug) {
    const url = SITE + "/minecraft/" + kind + "/" + slug;
    const data = await this.json(WIDGET + "/minecraft/" + kind + "/" + encodeURIComponent(slug));
    const info = this.baseDetail(kind, slug, url);

    info.id = data.id ? String(data.id) : "";
    info.title = data.title || slug;
    info.description = data.summary || "";
    info.cover = data.thumbnail || "";
    info.categories = (data.categories || []).map((c) => CATEGORY_LABEL[c] || c);
    info.tags = data.categories || [];
    info.downloads = (data.downloads && data.downloads.total) || null;
    info.versions = aggregateVersions(data);

    const infos = info.infos;
    infos.push({ key: "支持平台", value: "JAVA版 (JAVA Edition)" });
    const loaders = [...new Set(info.versions.map((v) => v.platform).filter((p) => p && p !== "通用"))];
    if (loaders.length) infos.push({ key: "运作方式", value: loaders.join(" / ") });
    if (info.downloads != null) infos.push({ key: "下载量", value: fmtNum(info.downloads) });
    const monthly = data.downloads && data.downloads.monthly;
    if (monthly) infos.push({ key: "月下载", value: fmtNum(monthly) });
    const latest = (data.files || [])[0];
    if (latest && latest.uploaded_at) infos.push({ key: "最后更新", value: dateOnly(latest.uploaded_at) });
    if (data.created_at) infos.push({ key: "发布", value: dateOnly(data.created_at) });

    info.authors = (data.members || [])
      .filter((m) => m && m.username)
      .map((m) => ({ name: m.username, position: m.title === "Owner" ? "所有者" : m.title === "Member" ? "" : m.title }));
    if (data.license) info.license = String(data.license);
    info.openSource = guessOpenSource({ description: data.description, licenseName: info.license });

    if (data.description) {
      const doc = new DOMParser().parseFromString("<div id='cf-body'>" + data.description + "</div>", "text/html");
      const root = doc.getElementById("cf-body");
      info.body = root ? htmlToMarkdownMixed(root, { base: SITE }) : "";
    }
    return info;
  }

  /** 有 key：官方 API */
  async officialDetail(kind, slug) {
    const base = SITE + "/minecraft/" + kind + "/" + slug;
    const found = await this.json(
      API + "/mods/search?gameId=432&slug=" + encodeURIComponent(slug) + "&pageSize=1"
    );
    const hit = (found.data || [])[0];
    if (!hit) throw new Error("CurseForge 上找不到这个项目");

    const mod = await this.json(API + "/mods/" + hit.id);
    // 官方 API 的单体响应是 { data: {...} }，忘了脱这层就会什么都读不到（作者/许可/下载量全空）
    const payload = mod && mod.data ? mod.data : mod || {};
    const info = this.baseDetail(kind, payload.slug || slug, base);
    Object.assign(info, {
      id: String(payload.id != null ? payload.id : hit.id || ""),
      title: payload.name || hit.name || slug,
      description: payload.summary || hit.summary || "",
      cover: (payload.logo && payload.logo.thumbnailUrl) || "",
      downloads: payload.downloadCount != null ? payload.downloadCount : null,
      license: (payload.license && (payload.license.name || payload.license.id)) || "",
    });

    info.categories = (payload.categories || []).map((c) => CATEGORY_LABEL[c.name] || c.name);
    info.tags = (payload.categories || []).map((c) => c.name);

    // 按加载器分组，别把 Forge 的版本和 Fabric 的版本混成一堆
    const verMap = new Map();
    for (const f of payload.latestFilesIndexes || []) {
      const platform = loaderName(f.modLoader) || "通用";
      const mc = f.gameVersion;
      if (!mc) continue;
      if (!verMap.has(platform)) verMap.set(platform, []);
      const list = verMap.get(platform);
      if (!list.includes(mc)) list.push(mc);
    }
    const loaders = [...verMap.keys()].filter((p) => p !== "通用");
    if (verMap.size) {
      info.versions = [...verMap.entries()].map(([platform, versions]) => ({
        platform,
        versions: versions.slice(0, 30),
      }));
    }

    info.infos.push({ key: "支持平台", value: "JAVA版 (JAVA Edition)" });
    if (loaders.length) {
      info.infos.push({
        key: "运作方式",
        value: loaders.join(" / "),
      });
    }
    if (info.downloads != null) info.infos.push({ key: "下载量", value: fmtNum(info.downloads) });
    if (info.license) info.infos.push({ key: "许可", value: info.license });
    if (payload.dateModified) info.infos.push({ key: "最后更新", value: dateOnly(payload.dateModified) });
    if (payload.dateCreated) info.infos.push({ key: "发布", value: dateOnly(payload.dateCreated) });

    info.authors = (payload.authors || []).map((a) => ({ name: a.name, position: "" }));

    const links = payload.links || {};
    for (const [label, href] of [["源码", links.sourceUrl], ["Wiki", links.wikiUrl]]) {
      if (href) info.links.push({ label, url: href });
    }
    info.openSource = guessOpenSource({
      sourceUrl: links.sourceUrl,
      licenseId: payload.license ? payload.license.id : "",
      licenseName: payload.license ? payload.license.name : "",
    });

    try {
      const desc = await this.json(API + "/mods/" + hit.id + "/description");
      if (desc && desc.data) {
        const doc = new DOMParser().parseFromString("<div id='cf-body'>" + desc.data + "</div>", "text/html");
        const root = doc.getElementById("cf-body");
        info.body = root ? htmlToMarkdownMixed(root, { base: SITE }) : "";
      }
    } catch (e) {
      /* 正文拿不到不算失败 */
    }
    return info;
  }
}

module.exports = {
  API,
  WIDGET,
  SITE,
  KIND_LABEL,
  CLASS_ID,
  CurseforgeClient,
  isCurseforgeUrl,
  parseCurseforgeUrl,
  aggregateVersions,
  fmtNum,
  loaderName,
};
