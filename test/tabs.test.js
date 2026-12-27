// 搜索弹窗的分段控件：来源过滤 + 排序（纯函数，不用 DOM）
const assert = require("assert");
const { filterGroups, sortItems } = require("../src/ui.js");

const groups = [
  { source: "mcmod", label: "MC百科", total: 1, items: [{ title: "机械动力", downloads: null }] },
  { source: "modrinth", label: "Modrinth", total: 2, items: [{ title: "Create", downloads: 5000 }, { title: "Create Plus", downloads: 1200000 }] },
  { source: "curseforge", label: "CurseForge", total: 1, items: [{ title: "Create", downloads: 226000000 }] },
];

// 「全部」/ 不传 → 原样全给
assert.strictEqual(filterGroups(groups, "all").length, 3);
assert.strictEqual(filterGroups(groups, "").length, 3);
assert.strictEqual(filterGroups(groups, undefined).length, 3);

// 单源 tab → 只剩那一组
assert.deepStrictEqual(filterGroups(groups, "modrinth").map((g) => g.label), ["Modrinth"]);
assert.deepStrictEqual(filterGroups(groups, "curseforge").map((g) => g.label), ["CurseForge"]);
assert.deepStrictEqual(filterGroups(groups, "mcmod").map((g) => g.label), ["MC百科"]);

// 没这个源 / 垃圾输入 → 空数组，不抛
assert.deepStrictEqual(filterGroups(groups, "nope"), []);
assert.deepStrictEqual(filterGroups(null, "mcmod"), []);

// 相关度 = 原顺序，且不动原数组
const src = groups[1].items;
const rel = sortItems(src, "relevance");
assert.deepStrictEqual(rel.map((i) => i.title), ["Create", "Create Plus"]);
rel.reverse();
assert.deepStrictEqual(src.map((i) => i.title), ["Create", "Create Plus"], "不能原地改原数组");

// 下载量 → 倒序；没有下载量的沉底，同分保持原顺序
const dl = sortItems(
  [...src, { title: "无名", downloads: null }, { title: "零", downloads: 0 }],
  "downloads"
);
assert.deepStrictEqual(dl.map((i) => i.title), ["Create Plus", "Create", "零", "无名"]);
assert.deepStrictEqual(sortItems(null, "downloads"), []);

console.log("分段控件（过滤/排序）测试全过 ✓");
