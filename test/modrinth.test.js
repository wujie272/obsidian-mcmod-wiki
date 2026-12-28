// Modrinth 全流程：搜索 → 详情 → 生成笔记（stub 掉 Obsidian）
const { JSDOM } = require("jsdom");
global.DOMParser = new JSDOM("").window.DOMParser;
const Plugin = require("../dist/main.js");
const { McmodClient } = require("../src/mcmod.js");
const { ModrinthClient } = require("../src/modrinth.js");
const MINI_TEMPLATE = require("./minitemplate.js");

const http = async (url) => {
  const r = await fetch(url, { headers: { "User-Agent": "obsidian/1.7.7" } });
  return { status: r.status, text: await r.text() };
};
const files = {};
const p = new Plugin();
p.http = http;
p.client = new McmodClient(http);
p.mr = new ModrinthClient(http);
p.settings = {
  noteFolder: "Minecraft/模组",
  filenamePattern: "{{title}} ({{titleEn}})",
  searchFilter: "1",
  openAfterCreate: false,
  bodyLimit: 12000,
  enableModrinth: true,
  srcMcmod: true,
  srcModrinth: true,
  srcCurseforge: false,
};
  p.resolveTemplateText = async () => MINI_TEMPLATE;
let out = null;
p.app = {
  vault: {
    getAbstractFileByPath: (x) => files[x] || null,
    createFolder: async () => {},
    create: async (path, content) => { out = { path, content }; files[path] = 1; return { path }; },
  },
  workspace: { getLeaf: () => ({ openFile: async () => {} }), getActiveViewOfType: () => null },
};

(async () => {
  const groups = await p.searchAll("机械动力");
  console.log("== 并行搜索 ==");
  groups.forEach((g) => console.log(` ${g.label}: total=${g.total} items=${g.items.length} ${g.error ? "ERR " + g.error : ""}`));
  const mrItem = groups.find((g) => g.source === "modrinth").items[0];
  console.log(" Modrinth 首条:", mrItem && mrItem.title, mrItem && mrItem.url);

  console.log("\n== URL 分发 ==");
  const d1 = await p.getDetail("https://modrinth.com/mod/create");
  const d2 = await p.getDetail("https://www.mcmod.cn/class/2021.html");
  console.log(" modrinth →", d1.title, "| source:", d1.source, "| body:", d1.body.length);
  console.log(" mcmod    →", d2.title, "| source:", d2.source, "| body:", d2.body.length);

  console.log("\n== 生成 Modrinth 笔记 ==");
  await p.createNoteFromDetail(d1);
  console.log(out.path);
  console.log(out.content.slice(-500));
})().catch((e) => { console.error("FAIL", e); process.exit(1); });
