// 用真实网络数据跑一遍「生成笔记」全流程（stub 掉 Obsidian API）
const { JSDOM } = require("jsdom");
global.DOMParser = new JSDOM("").window.DOMParser;
const Plugin = require("../dist/main.js");
const { McmodClient } = require("../src/mcmod.js");
const { ModrinthClient } = require("../src/modrinth.js");
const MINI_TEMPLATE = require("./minitemplate.js");

const files = {};
const fetcher = async (url) => {
  const r = await fetch(url, { headers: { "User-Agent": "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/131.0 Mobile Safari/537.36" } });
  return { status: r.status, text: await r.text() };
};

(async () => {
  const p = new Plugin();
  p.mr = new ModrinthClient(async (u) => {
    const r = await fetcher(u);
    return r;
  });
  p.client = new McmodClient(async (u) => {
    const r = await fetcher(u);
    return r;
  });
  p.settings = {
    noteFolder: "Minecraft/模组",
    filenamePattern: "{{title}} ({{titleEn}})",
    searchFilter: "1",
    openAfterCreate: true,
    enableModrinth: true,
  };
  p.resolveTemplateText = async () => MINI_TEMPLATE;
  let created = null;
  p.app = {
    vault: {
      getAbstractFileByPath: (x) => files[x] || null,
      createFolder: async (x) => { files[x] = { dir: true }; },
      create: async (path, content) => { files[path] = { path, content }; created = { path, content }; return { path }; },
    },
    workspace: {
      getLeaf: () => ({ openFile: async () => {} }),
      getActiveViewOfType: () => null,
    },
  };

  const res = await p.client.search("机械动力", { filter: "1" });
  const item = res.items[0];
  console.log("pick:", item.title, item.url);
  await p.createNoteFromItem(item);
  console.log("\n=== 生成路径 ===\n" + created.path);
  console.log("\n=== 笔记内容 ===\n" + created.content);
})().catch((e) => { console.error("FAIL", e); process.exit(1); });
