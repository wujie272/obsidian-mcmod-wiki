const assert = require("assert");
const { JSDOM } = require("jsdom");
global.DOMParser = new JSDOM("").window.DOMParser;
const { CurseforgeClient, isCurseforgeUrl, parseCurseforgeUrl } = require("../src/curseforge.js");

// --- URL 识别 ---
assert(isCurseforgeUrl("https://www.curseforge.com/minecraft/mc-mods/create"));
assert(isCurseforgeUrl("https://www.curseforge.com/minecraft/modpacks/all-of-fabric-5"));
assert(isCurseforgeUrl("https://www.curseforge.com/minecraft/texture-packs/x/files"));
assert(!isCurseforgeUrl("https://modrinth.com/mod/create"));
assert(!isCurseforgeUrl("https://www.mcmod.cn/class/2021.html"));
console.log("URL 识别 ✓", JSON.stringify(parseCurseforgeUrl("https://www.curseforge.com/minecraft/mc-mods/create/files/1")));

const http = async (u, opts) => {
  const headers = Object.assign({ "User-Agent": "Mozilla/5.0" }, (opts && opts.headers) || {});
  const r = await fetch(u, { headers });
  return { status: r.status, text: await r.text() };
};

(async () => {
  console.log("\n== 无 key 搜索 ==");
  const noKey = new CurseforgeClient(http, () => "");
  await noKey.search("create").then(
    () => { throw new Error("应该抛错"); },
    (e) => console.log("  抛出:", e.message, "| needKey:", e.needKey)
  );

  console.log("\n== 无 key 详情（cfwidget）==");
  const cf = new CurseforgeClient(http, () => "");
  const d = await cf.detail("https://www.curseforge.com/minecraft/mc-mods/create");
  console.log("  标题:", d.title, "| 类型:", d.type, "| 下载:", d.downloads);
  console.log("  分类:", d.categories.join("、"));
  console.log("  版本组:", d.versions.map((v) => v.platform + ":" + v.versions.length).join(" "));
  console.log("  作者:", d.authors.map((a) => a.name + "(" + a.position + ")").join(", "));
  console.log("  正文:", d.body.length, "字 |", d.body.split("\n")[0].slice(0, 60));
  assert(d.title === "Create");
  assert(d.type === "模组");
  assert(d.versions.length > 0);
  assert(d.body.length > 100);

  console.log("\n== 有 key：搜索（mock 官方 API）==");
  const fake = async (u) => {
    if (u.includes("/mods/search")) {
      return { status: 200, text: JSON.stringify({ data: [{ id: 1, name: "Create", slug: "create", summary: "Aesthetic tech", downloadCount: 12345, logo: { thumbnailUrl: "https://x/y.png" } }], pagination: { totalCount: 1 } }) };
    }
    if (u.includes("/mods/1/description")) return { status: 200, text: JSON.stringify({ data: "<p>hello <strong>world</strong></p>" }) };
    if (u.endsWith("/mods/1")) {
      return { status: 200, text: JSON.stringify({ id: 1, name: "Create", slug: "create", summary: "Aesthetic tech", downloadCount: 999, logo: { thumbnailUrl: "https://x/z.png" }, categories: [{ name: "Technology" }], authors: [{ name: "simibubi" }], links: { sourceUrl: "https://github.com/x", wikiUrl: "https://wiki.x" }, latestFilesIndexes: [{ gameVersion: "1.21.1", modLoader: 1 }, { gameVersion: "1.20.1", modLoader: 4 }], dateCreated: "2020-01-01T00:00:00Z", dateModified: "2026-01-01T00:00:00Z" }) };
    }
    return { status: 404, text: "{}" };
  };
  const withKey = new CurseforgeClient(fake, () => "fake-key");
  const sr = await withKey.search("create");
  console.log("  搜索:", sr.items[0].title, sr.items[0].url, "| total:", sr.total);
  assert.strictEqual(sr.items[0].url, "https://www.curseforge.com/minecraft/mc-mods/create");

  const dd = await withKey.detail("https://www.curseforge.com/minecraft/mc-mods/create");
  console.log("  详情:", dd.title, "| 分类:", dd.categories.join("、"), "| 链接:", dd.links.map((l) => l.label).join(","));
  console.log("  版本表:", JSON.stringify(dd.versions));
  console.log("  正文:", dd.body);
  assert(dd.categories.includes("科技"));
  assert(dd.body.includes("hello **world**"));

  console.log("\n✅ 全部通过");
})().catch((e) => { console.error("FAIL", e); process.exit(1); });
