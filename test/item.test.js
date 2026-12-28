const { JSDOM } = require("jsdom");
global.DOMParser = new JSDOM("").window.DOMParser;
const Plugin = require("../dist/main.js");
const { McmodClient } = require("../src/mcmod.js");
const MINI_TEMPLATE = require("./minitemplate.js");
const files = {}, p = new Plugin();
p.client = new McmodClient(async (u) => { const r = await fetch(u, { headers: { "User-Agent": "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/131.0 Mobile Safari/537.36" } }); return { status: r.status, text: await r.text() }; });
p.settings = { noteFolder: "Minecraft/资料", filenamePattern: "{{title}} ({{titleEn}})", searchFilter: "3", openAfterCreate: false };
p.resolveTemplateText = async () => MINI_TEMPLATE;
let out = null;
p.app = { vault: { getAbstractFileByPath: (x) => files[x] || null, createFolder: async (x) => { files[x] = 1; }, create: async (path, content) => { out = { path, content }; files[path] = 1; return { path }; } }, workspace: { getLeaf: () => ({ openFile: async () => {} }), getActiveViewOfType: () => null } };
(async () => {
  const r = await p.client.search("传送门", { filter: "3" });
  console.log("search 资料:", r.total, "items:", r.items.length);
  console.log(r.items.slice(0, 3).map((i) => i.title + " | " + i.url).join("\n"));
  await p.createNoteFromItem(r.items[0]);
  console.log("\n=== " + out.path + " ===\n" + out.content);
})().catch((e) => { console.error("FAIL", e); process.exit(1); });
