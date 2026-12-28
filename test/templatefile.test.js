// 笔记模板改成「选库里的 .md」：读文件 / 改文件即生效 / 文件没了要报错
const Plugin = require("../dist/main.js");
const assert = require("assert");

function fakeVault(files) {
  return {
    getAbstractFileByPath: (p) => files[p] || null,
    read: async (f) => files[f.path].body,
    getMarkdownFiles: () => Object.values(files).filter((f) => f.extension === "md"),
  };
}

(async () => {
  const p = new Plugin();

  // 1. 没选模板文件 → 用 settings.template（默认或老版本的自定义文本）
  p.settings = { templateFile: "", template: "自定义-{{title}}" };
  p.app = { vault: fakeVault({}) };
  assert.strictEqual(await p.resolveTemplateText(), "自定义-{{title}}");

  // 2. 选了模板文件 → 读那个文件；改文件立刻生效（不用重开设置）
  const files = { "Templates/模组.md": { path: "Templates/模组.md", extension: "md", body: "# {{title}}\n" } };
  p.app = { vault: fakeVault(files) };
  p.settings = { templateFile: "Templates/模组.md", template: "不该被用到" };
  assert.strictEqual(await p.resolveTemplateText(), "# {{title}}\n");
  files["Templates/模组.md"].body = "# 改过了 {{title}}\n";
  assert.strictEqual(await p.resolveTemplateText(), "# 改过了 {{title}}\n", "改文件要立刻生效");

  // 3. 文件被删了 → 报错，别默默生成一堆空壳笔记
  p.settings = { templateFile: "Templates/已删除.md" };
  await assert.rejects(() => p.resolveTemplateText(), /模板文件不存在/);

  // 4. 指向的不是 .md（文件夹 / data.json 之类）→ 同样拒
  p.app = { vault: { getAbstractFileByPath: () => ({ path: "x.json", extension: "json" }) } };
  await assert.rejects(() => p.resolveTemplateText(), /模板文件不存在/);

  // 5. 既没选文件、也没老 template → 兜回内置默认模板
  const q = new Plugin();
  q.settings = {};
  q.app = { vault: fakeVault({}) };
  const tpl = await q.resolveTemplateText();
  assert.ok(tpl.includes("{{title}}") && tpl.includes("{{bodySection}}"), "应兜回内置默认模板");
  assert.ok(!tpl.includes("{{infoTable}}") && !tpl.includes("{{versionSection}}"), "默认模板不再带基本信息表和支持版本段");

  // 6. 选了模板文件时，启动不再弹「模板已升级」（内置 template 已经不用了）
  const r = new Plugin();
  r.app = { vault: fakeVault({}) };
  r.loadData = async () => {
    // 塞一个老版本「原样默认模板」，正常会触发 upgrade
    const { LEGACY_TEMPLATE_1_1 } = require("../src/template.js");
    return { templateFile: "Templates/模组.md", template: LEGACY_TEMPLATE_1_1 };
  };
  r.saveData = async () => {};
  await r.loadSettings();
  assert.strictEqual(r.settings.template, require("../src/template.js").LEGACY_TEMPLATE_1_1, "选了文件就不动内置模板");


  // 7. 模板选择器（Templater 的 FuzzySuggester 路子）：全库 .md、去 .md 后缀、模糊匹配交给 Obsidian
  const { templateFileLabel } = require("../src/template.js");
  assert.strictEqual(templateFileLabel("Templates/模组模板.md"), "Templates/模组模板");
  assert.strictEqual(templateFileLabel("a.B.MD"), "a.B", "只去末尾的 .md，大小写不敏感");

  const Modal = Plugin.TemplateFileSuggestModal;
  const app = {
    vault: {
      getMarkdownFiles: () => [
        { path: "Templates/模组模板.md" },
        { path: ".obsidian/配置.md" },
        { path: "Notes/整合包模板.md" },
      ],
    },
  };
  let picked = null;
  const modal = new Modal(app, (f) => { picked = f.path; });
  const items = modal.getItems();
  assert.strictEqual(items.length, 2, "隐藏目录里的 .md 不该出现");
  assert.deepStrictEqual(items.map((f) => f.path), ["Notes/整合包模板.md", "Templates/模组模板.md"], "按路径排序");
  assert.strictEqual(modal.getItemText(items[1]), "Templates/模组模板");
  modal.onChooseItem(items[1]);
  assert.strictEqual(picked, "Templates/模组模板.md", "回调拿到的应该是带 .md 的真路径");
  modal.open();
  assert.strictEqual(modal.opened, true, "应该是个弹窗");

  // 8. infoTable：infos 里没 push 的下载量 / 许可也要补上行（CurseForge 官方那条路之前就是这么丢的）
  const { infoTable } = require("../src/template.js");
  const table = infoTable({
    type: "模组",
    categories: ["科技"],
    infos: [{ key: "支持平台", value: "JAVA版 (JAVA Edition)" }],
    tags: ["Technology"],
    authors: [{ name: "simibubi", position: "" }],
    status: "",
    openSource: "",
    downloads: 12345,
    license: "MIT License",
  });
  assert.ok(table.includes("| 下载量 | 1.2 万 |"), table);
  assert.ok(table.includes("| 许可 | MIT License |"), table);
  assert.ok(table.includes("| 作者 | simibubi |"), table);
  // infos 自带了就不重复
  const table2 = infoTable({
    type: "模组", categories: [], tags: [], authors: [], status: "", openSource: "",
    infos: [{ key: "下载量", value: "999" }], downloads: 999, license: "",
  });
  assert.strictEqual(table2.match(/下载量/g).length, 1, "不该出现两行下载量");

  console.log("模板文件测试全过 ✓");
})().catch((e) => {
  console.error("FAIL", e.message);
  process.exit(1);
});
