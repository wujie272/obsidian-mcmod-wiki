const assert = require("assert");
const fs = require("fs");
const { JSDOM } = require("jsdom");
global.DOMParser = new JSDOM("").window.DOMParser;
const { parseDetail } = require("../src/mcmod.js");
const { mergeNote } = require("../src/merge.js");

const detail = parseDetail(fs.readFileSync(__dirname + "/fixtures/mcclass.html", "utf8"), "https://www.mcmod.cn/class/1595.html");

const note = `---
title: "机械动力"
aliases: ["Create"]
mcmod: https://www.mcmod.cn/class/2021.html
类型: 模组
状态: 停更
标签:
  - 旧标签A
  - 旧标签B
created: 2025-04-27
modified: 2026-04-25T23:38:47+08:00
---

# 机械动力 · Create

## 基本信息

| 项目 | 内容 |
| --- | --- |
| 类型 | 模组（旧数据） |
| 状态 | 停更 |

## 介绍

这是我自己整理的正文，**不要动我**。

- 我的备注列表
- 第二条

## 备注

手写笔记。
`;

const r = mergeNote(note, detail);
console.log("改动:", r.changed.join(" / "));
console.log("=".repeat(50));
console.log(r.content);

// 断言
const c = r.content;
assert(c.includes("created: 2025-04-27"), "自定义键 created 必须保留");
assert(c.includes("modified: 2026-04-25T23:38:47+08:00"), "modified 必须保留");
assert(c.includes("这是我自己整理的正文"), "正文必须保留");
assert(c.includes("- 我的备注列表"), "用户列表必须保留");
assert(c.includes("手写笔记。"), "备注必须保留");
assert(!c.includes("旧标签A"), "旧标签应被替换");
assert(!c.includes("模组（旧数据）"), "旧基本信息应被替换");
assert(c.includes("## 支持版本"), "应补上版本表");
assert(c.includes("| Forge |"), "版本表内容应在");
assert(c.includes('mcmod: https://www.mcmod.cn/class/1595.html'), "mcmod 来源地址应更新为实际条目");

// 幂等
const r2 = mergeNote(c, detail);
assert.strictEqual(r2.content, c, "二次更新应当没有变化");

// 已有版本段 → 替换而不是重复插入
const withVer = c.replace("## 支持版本", "## 支持版本\n\n| 加载器 | MC 版本 |\n| --- | --- |\n| Forge | 1.0 |");
const r3 = mergeNote(withVer, detail);
assert.strictEqual((r3.content.match(/## 支持版本/g) || []).length, 1, "版本段不应重复");
assert(!r3.content.includes("| Forge | 1.0 |"), "旧版本表应被替换");

// 封面：旧笔记里的缩略图后缀 / 旧 URL 都要刷新为原图
const EXPECT = "![cover](https://i.mcmod.cn/class/cover/20210306/1615003507_10167_FDkc.jpg)";
const withOldCover = note.replace(
  "# 机械动力 · Create\n",
  "# 机械动力 · Create\n\n![cover](https://i.mcmod.cn/class/cover/2020/old.jpg@480x300.jpg)\n"
);
const r4 = mergeNote(withOldCover, detail);
assert(r4.content.includes(EXPECT), "封面应换成站点给的原图: " + detail.cover);
assert(!r4.content.includes("@480x300.jpg"), "旧缩放后缀应被清掉");
assert(r4.changed.includes("封面"), "changed 应记录封面");
assert(r4.content.includes("这是我自己整理的正文"), "换封面不能动正文");
// 幂等
const r5 = mergeNote(r4.content, detail);
assert.strictEqual(r5.content, r4.content, "封面已是最新时不应再改");
// 没有封面行的笔记不乱插
assert(!r.content.includes("![cover]"), "没封面行就别硬塞一行");


// 模板里不要「基本信息 / 支持版本」两段时，刷新笔记不能把它们硬塞回来
const lean = `---
title: "机械动力"
mcmod: https://www.mcmod.cn/class/2021.html
类型: 模组
---

# 机械动力 · Create

> 简介块

这是我自己写的正文。

## 相关链接

- [MC百科](https://www.mcmod.cn/class/1595.html)

## 备注
`;
const r6 = mergeNote(lean, detail);
assert(!r6.content.includes("## 基本信息"), "没有基本信息段就别插回去");
assert(!r6.content.includes("## 支持版本"), "没有支持版本段就别插回去");
assert(!r6.content.includes("| 项目 | 内容 |"), "别偷偷塞表格");
assert(r6.content.includes("这是我自己写的正文"), "正文不能动");
assert(r6.changed.includes("frontmatter"), "frontmatter 还是要更新");


// 刷新时「运作方式」也写成 YAML 列表，和模板生成的保持一致
const r7 = mergeNote(note, detail);
assert.ok(/^运作方式: \[/m.test(r7.content), "运作方式应是列表: " + (r7.content.match(/^运作方式.*$/m) || [""])[0]);

console.log("\n✅ 全部断言通过");
