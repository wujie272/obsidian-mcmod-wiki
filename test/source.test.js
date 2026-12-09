// 三种来源模式 + 旧设置迁移
const { JSDOM } = require("jsdom");
global.DOMParser = new JSDOM("").window.DOMParser;
const Plugin = require("../dist/main.js");
const { McmodClient } = require("../src/mcmod.js");
const { ModrinthClient } = require("../src/modrinth.js");
const { CurseforgeClient } = require("../src/curseforge.js");

let calls = { mcmod: 0, modrinth: 0 };
const p = new Plugin();
p.client = new McmodClient(async () => { calls.mcmod++; return { status: 200, text: "<html></html>" }; });
p.mr = new ModrinthClient(async () => { calls.modrinth++; return { status: 200, text: '{"hits":[],"total_hits":0}' }; });
p.cf = new CurseforgeClient(async () => {
  calls.curseforge++;
  return { status: 200, text: '{"data":[],"pagination":{"totalCount":0}}' };
}, () => p.settings.curseforgeKey);

(async () => {
  const combos = [
    ["全开", { srcMcmod: true, srcModrinth: true, srcCurseforge: true }],
    ["仅 MC百科", { srcMcmod: true, srcModrinth: false, srcCurseforge: false }],
    ["仅 Modrinth", { srcMcmod: false, srcModrinth: true, srcCurseforge: false }],
    ["MC+CF", { srcMcmod: true, srcModrinth: false, srcCurseforge: true }],
  ];
  for (const [name, flags] of combos) {
    calls = { mcmod: 0, modrinth: 0, curseforge: 0 };
    p.settings = Object.assign({ searchFilter: "1", curseforgeKey: "" }, flags);
    const groups = await p.searchAll("create");
    console.log(
      name.padEnd(11),
      "→ 组:",
      groups.map((g) => g.label + (g.error ? "(" + g.error + ")" : "")).join(" + ") || "(无)",
      "| 请求:",
      JSON.stringify(calls)
    );
  }

  console.log("\n== 旧设置迁移 ==");
  const cases = [
    { enableModrinth: true },
    { enableModrinth: false },
    {},
    { sourceMode: "both" },
    { sourceMode: "mcmod" },
    { sourceMode: "modrinth" },
  ];
  for (const old of cases) {
    const q = new Plugin();
    q.loadData = async () => JSON.parse(JSON.stringify(old));
    q.saveData = async () => {};
    await q.loadSettings();
    console.log(
      JSON.stringify(old).padEnd(24),
      "→ mc:", q.settings.srcMcmod, "mr:", q.settings.srcModrinth, "cf:", q.settings.srcCurseforge,
      "| 残留 sourceMode:", "sourceMode" in q.settings
    );
  }
})().catch((e) => { console.error("FAIL", e); process.exit(1); });
