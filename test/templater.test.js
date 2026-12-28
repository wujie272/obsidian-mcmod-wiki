// 模板里的 <% %> 交给 Templater 处理（方案 B）
const Plugin = require("../dist/main.js");
const assert = require("assert");

function makeApp(templater) {
  const calls = { create_config: [], parse: 0 };
  const app = {
    vault: {
      create: async () => ({}),
      modify: async (file, content) => { file.content = content; },
      read: async (file) => file.content,
    },
    plugins: { plugins: {} },
  };
  if (templater !== undefined) {
    app.plugins.plugins["templater-obsidian"] = {
      templater: templater || {
        create_running_config: (tpl, target, mode) => { calls.create_config.push([tpl, target, mode]); return { target_file: target, run_mode: mode }; },
        parse_template: async (config, content) => {
          calls.parse += 1;
          return content.replace(/<% tp\.file\.path\(true\) %>/g, config.target_file.path);
        },
      },
    };
  }
  return { app, calls };
}

(async () => {
  const file = { path: "Minecraft/模组/Create (Create).md", content: "" };
  const content = "---\nnote: <% tp.file.path(true) %>\n---\n# Create\n";

  // 1. 装了 Templater：<%%> 被换成刚建好那篇的路径
  const a = makeApp(null);
  const p1 = new Plugin();
  p1.app = a.app;
  await p1.applyTemplater(file, content);
  assert.strictEqual(a.calls.create_config.length, 1);
  assert.strictEqual(a.calls.create_config[0][0], undefined, "template_file 传 undefined");
  assert.strictEqual(a.calls.create_config[0][1], file, "target_file 是刚建好的笔记");
  assert.strictEqual(a.calls.create_config[0][2], 0, "RunMode.CreateNewFromTemplate = 0");
  assert.strictEqual(file.content, "---\nnote: Minecraft/模组/Create (Create).md\n---\n# Create\n");

  // 2. 没装 Templater：什么都不动
  const b = makeApp(undefined);
  const p2 = new Plugin();
  p2.app = b.app;
  const f2 = { path: "x.md", content: "" };
  await p2.applyTemplater(f2, content);
  assert.strictEqual(f2.content, "", "没装就该原样留着");

  // 3. 内容里没有 <% %>：连 Templater 都不找（省一次调用）
  const c = makeApp(null);
  const p3 = new Plugin();
  p3.app = c.app;
  const f3 = { path: "y.md", content: "" };
  await p3.applyTemplater(f3, "纯文本 {{title}}");
  assert.strictEqual(c.calls.parse, 0);

  // 4. Templater 版本对不上（没 parse_template）：跳过，不炸
  const d = makeApp({});
  const p4 = new Plugin();
  p4.app = d.app;
  const f4 = { path: "z.md", content: "" };
  await p4.applyTemplater(f4, content);
  assert.strictEqual(f4.content, "");

  // 5. Templater 解析抛错：吞掉并提示，原内容保留
  const e = makeApp({
    create_running_config: () => ({}),
    parse_template: async () => { throw new Error("bad syntax"); },
  });
  const p5 = new Plugin();
  p5.app = e.app;
  const f5 = { path: "w.md", content: "" };
  await p5.applyTemplater(f5, content);
  assert.strictEqual(f5.content, "", "失败不该改文件");

  console.log("Templater 交接测试全过 ✓");
})().catch((e) => { console.error("FAIL", e.message); process.exit(1); });
