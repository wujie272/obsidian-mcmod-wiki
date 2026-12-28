// 生成笔记时「已存在 → 更新」，而不是新建副本
const assert = require("assert");
const { JSDOM } = require("jsdom");
global.DOMParser = new JSDOM("").window.DOMParser;
const Plugin = require("../dist/main.js");
const { McmodClient } = require("../src/mcmod.js");
const { ModrinthClient } = require("../src/modrinth.js");
const MINI_TEMPLATE = require("./minitemplate.js");

const OLD = `---
title: "工业复兴"
mcmod: https://www.mcmod.cn/class/1595.html
类型: 模组
状态: 停更
created: 2025-04-27
---

# 工业复兴

## 基本信息

| 项目 | 内容 |
| --- | --- |
| 类型 | 旧数据 |

## 介绍

我手写的正文，不能动。
`;

const http = async (u) => {
  const r = await fetch(u, { headers: { "User-Agent": "obsidian/1.7.7" } });
  return { status: r.status, text: await r.text() };
};

function makePlugin(updateExisting) {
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
    sourceMode: "both",
    updateExisting,
  };
  p.resolveTemplateText = async () => MINI_TEMPLATE;
  const file = { path: "Minecraft/模组/工业复兴.md", basename: "工业复兴" };
  const calls = { created: [], modified: [], opened: [] };
  let current = OLD;
  p.app = {
    vault: {
      getMarkdownFiles: () => [file],
      read: async () => current,
      modify: async (f, c) => { current = c; calls.modified.push(c); },
      create: async (path, content) => { calls.created.push(path); return { path }; },
      getAbstractFileByPath: (x) => (x === "Minecraft/模组" ? { path: x } : null),
      createFolder: async () => {},
    },
    metadataCache: {
      getFileCache: () => ({ frontmatter: { title: "工业复兴", mcmod: "https://www.mcmod.cn/class/1595.html", created: "2025-04-27" } }),
    },
    workspace: {
      getLeaf: () => ({ openFile: async (f) => calls.opened.push(f.path) }),
      getActiveFile: () => file,
      getActiveViewOfType: () => null,
    },
  };
  return { p, file, calls, getContent: () => current };
}

(async () => {
  const detail = await new McmodClient(http).detail("https://www.mcmod.cn/class/1595.html");

  console.log("== 场景 1：已存在 + updateExisting=true ==");
  {
    const { p, calls, getContent } = makePlugin(true);
    await p.createNoteFromDetail(detail);
    const c = getContent();
    console.log("  新建文件数:", calls.created.length, "| 修改次数:", calls.modified.length);
    assert.strictEqual(calls.created.length, 0, "不应新建副本");
    assert.strictEqual(calls.modified.length, 1, "应原地修改");
    assert(c.includes("我手写的正文，不能动。"), "正文必须保留");
    assert(c.includes("created: 2025-04-27"), "自定义键必须保留");
    assert(c.includes("## 支持版本"), "应补版本表");
    assert(!c.includes("| 类型 | 旧数据 |"), "旧基本信息应替换");
    assert.strictEqual(c.match(/^## 基本信息$/gm).length, 1, "基本信息段不应重复");
    console.log("  文件头:\n" + c.split("\n").slice(0, 10).join("\n"));
  }

  console.log("\n== 场景 2：updateExisting=false → 走新建 ==");
  {
    const { p, calls } = makePlugin(false);
    await p.createNoteFromDetail(detail);
    console.log("  新建文件:", calls.created[0], "| 修改次数:", calls.modified.length);
    assert.strictEqual(calls.created.length, 1);
  }

  console.log("\n== 场景 3：命令刷新当前笔记 ==");
  {
    const { p, calls } = makePlugin(true);
    await p.refreshActiveNote();
    console.log("  修改次数:", calls.modified.length);
    assert.strictEqual(calls.modified.length, 1);
  }

  console.log("\n✅ 全部通过");
})().catch((e) => { console.error("FAIL", e); process.exit(1); });
