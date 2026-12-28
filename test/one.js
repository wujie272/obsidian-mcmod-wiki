// 用法: node test/one.js "关键词" [filter]
const { JSDOM } = require("jsdom");
global.DOMParser = new JSDOM("").window.DOMParser;
const Plugin = require("../dist/main.js");
const { McmodClient } = require("../src/mcmod.js");
const MINI_TEMPLATE = require("./minitemplate.js");
const files = {}, p = new Plugin();
p.client = new McmodClient(async (u) => { const r = await fetch(u, { headers: { "User-Agent": "Mozilla/5.0 (Linux; Android 14)" } }); return { status: r.status, text: await r.text() }; });
p.settings = { noteFolder: "Minecraft/模组", filenamePattern: "{{title}} ({{titleEn}})", searchFilter: process.argv[3] || "1", openAfterCreate: false, bodyLimit: 12000 };
p.resolveTemplateText = async () => MINI_TEMPLATE;
let out = null;
p.app = { vault: { getAbstractFileByPath: () => null, createFolder: async () => {}, create: async (path, content) => { out = { path, content }; return { path }; } }, workspace: { getLeaf: () => ({ openFile: async () => {} }), getActiveViewOfType: () => null } };
(async () => {
  const r = await p.client.search(process.argv[2], { filter: process.argv[3] || "1" });
  const item = r.items[0];
  await p.createNoteFromItem(item);
  console.log("### " + out.path + "  (" + out.content.length + " 字符)");
  console.log(out.content);
})().catch((e) => { console.error("FAIL", e); process.exit(1); });
