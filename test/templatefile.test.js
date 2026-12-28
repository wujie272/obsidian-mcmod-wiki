// 笔记模板只认库里选的 .md：读文件 / 改文件即生效 / 文件没了 / 没选都报错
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

  // 1. 没选模板文件 → 直接报错（内置默认模板已去掉）
  p.settings = { templateFile: "" };
  p.app = { vault: fakeVault({}) };
  await assert.rejects(() => p.resolveTemplateText(), /还没选模板文件/);

  // 2. 选了模板文件 → 读那个文件；改文件立刻生效（不用重开设置）
  const files = { "Templates/模组.md": { path: "Templates/模组.md", extension: "md", body: "# {{title}}\n" } };
  p.app = { vault: fakeVault(files) };
  p.settings = { templateFile: "Templates/模组.md" };
  assert.strictEqual(await p.resolveTemplateText(), "# {{title}}\n");
  files["Templates/模组.md"].body = "# 改过了 {{title}}\n";
  assert.strictEqual(await p.resolveTemplateText(), "# 改过了 {{title}}\n", "改文件要立刻生效");

  // 3. 文件被删了 → 报错，别默默生成一堆空壳笔记
  p.settings = { templateFile: "Templates/已删除.md" };
  await assert.rejects(() => p.resolveTemplateText(), /模板文件不存在/);

  // 4. 指向的不是 .md（文件夹 / data.json 之类）→ 同样拒
  p.app = { vault: { getAbstractFileByPath: () => ({ path: "x.json", extension: "json" }) } };
  await assert.rejects(() => p.resolveTemplateText(), /模板文件不存在/);

  // 5. 老版本 data.json 里还留着 template 文本 → 也不拿它兜底，加载时顺手删掉
  const q = new Plugin();
  q.settings = { templateFile: "", template: "老的自定义模板-{{title}}" };
  q.app = { vault: fakeVault({}) };
  await assert.rejects(() => q.resolveTemplateText(), /还没选模板文件/);
  q.loadData = async () => ({ template: "老的自定义模板-{{title}}" });
  q.saveData = async () => {};
  await q.loadSettings();
  assert.strictEqual(q.settings.template, undefined, "旧 template 字段应该被清掉");
  const tpl = require("../src/template.js");
  assert.strictEqual(tpl.DEFAULT_TEMPLATE, undefined, "内置默认模板已删除");
  assert.strictEqual(tpl.upgradeTemplate, undefined, "模板升级逻辑已删除");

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


  // 9. {{loader}} 输出 YAML 列表，{{loaderText}} 还是原来那行文本
  const { renderTemplate } = require("../src/template.js");
  const detail = {
    title: "机械动力", titleEn: "Create", type: "模组",
    categories: [], tags: [], authors: [],
    infos: [{ key: "运作方式", value: "Forge / Fabric / NeoForge" }],
    versions: [], links: [], body: "", description: "",
    url: "https://www.mcmod.cn/class/1595.html", source: "mcmod",
    sourceLabel: "MC百科", sourceKey: "mcmod",
  };
  const out = renderTemplate("运作方式: {{loader}}\n文本: {{loaderText}}", detail, {});
  assert.ok(out.includes('运作方式: ["Forge", "Fabric", "NeoForge"]'), out);
  assert.ok(out.includes("文本: Forge / Fabric / NeoForge"), out);
  const out2 = renderTemplate("运作方式: {{loader}}", { ...detail, infos: [] }, {});
  assert.strictEqual(out2.trim(), "运作方式: []", "没加载器就空列表，别吐空串");


  // 10. YAML 安全版占位符：描述里带 ": " / "#" / 引号也不会把 frontmatter 写坏
  const risky = {
    title: 'Create: Steam \'n\' Rails', titleEn: "x", type: "模组",
    categories: ["科技", "运输"], tags: ["Technology"],
    authors: [{ name: "The Railways Team" }, { name: "A&B" }],
    infos: [], versions: [], links: [], body: "",
    description: "Aesthetic tech: addons & #1 tracks - more",
    url: "https://x", source: "curseforge",
  };
  const y = renderTemplate(
    "title: {{titleYaml}}\nauthors: {{authorsYaml}}\ncategories: {{categoriesYaml}}\ndesc: {{descriptionYaml}}\n",
    risky, {}
  );
  assert.strictEqual(y, [
    'title: "Create: Steam \'n\' Rails"',
    'authors: ["The Railways Team", "A&B"]',
    'categories: ["科技", "运输"]',
    'desc: "Aesthetic tech: addons & #1 tracks - more"',
    "",
  ].join("\n"));
  // 空值也给一对引号，省得属性类型时有时无
  const empty = renderTemplate("t: {{titleYaml}} d: {{descriptionYaml}} a: {{authorsYaml}} c: {{categoriesYaml}}",
    { title: "", description: null, authors: [], categories: [], tags: [], infos: [], versions: [], links: [] }, {});
  assert.strictEqual(empty, 't: "" d: "" a: [] c: []');

  console.log("模板文件测试全过 ✓");
})().catch((e) => {
  console.error("FAIL", e.message);
  process.exit(1);
});
