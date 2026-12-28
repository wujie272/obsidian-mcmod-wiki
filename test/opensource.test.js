// 「开源 / 闭源」猜测：Modrinth / CurseForge 没现成字段，只能看源码链接和许可证
const assert = require("assert");
const { guessOpenSource } = require("../src/opensource.js");

// 有源码链接 → 开源
assert.strictEqual(guessOpenSource({ sourceUrl: "https://github.com/a/b" }), "开源");
// 正文里贴了 GitHub / GitLab / Gitee / Codeberg → 开源
assert.strictEqual(guessOpenSource({ description: '<a href="https://github.com/x/y/issues">bug</a>' }), "开源");
assert.strictEqual(guessOpenSource({ description: "repo: https://gitlab.com/x/y" }), "开源");
assert.strictEqual(guessOpenSource({ description: "https://gitee.com/x/y" }), "开源");

// 明确保留所有权利 → 闭源
assert.strictEqual(guessOpenSource({ licenseName: "All Rights Reserved" }), "闭源");
assert.strictEqual(guessOpenSource({ licenseId: "arr" }), "闭源");
// 但挂了源码链接的以源码为准
assert.strictEqual(guessOpenSource({ sourceUrl: "https://github.com/a/b", licenseName: "All Rights Reserved" }), "开源");

// 常见开源许可证
[
  { licenseId: "mit" },
  { licenseName: "MIT License" },
  { licenseId: "apache-2.0" },
  { licenseName: "GNU General Public License v3.0" },
  { licenseId: "lgpl-3.0" },
  { licenseName: "BSD 3-Clause" },
  { licenseId: "mpl-2.0" },
].forEach((x) => assert.strictEqual(guessOpenSource(x), "开源", JSON.stringify(x)));

// 什么都不给 / 认不出的许可证 → 空串，别瞎标
assert.strictEqual(guessOpenSource({}), "");
assert.strictEqual(guessOpenSource({ licenseName: "Custom License" }), "");
assert.strictEqual(guessOpenSource(null), "");
// 普通网址（不是代码托管）不算
assert.strictEqual(guessOpenSource({ description: "https://www.curseforge.com/x" }), "");

console.log("开源判断测试全过 ✓");
