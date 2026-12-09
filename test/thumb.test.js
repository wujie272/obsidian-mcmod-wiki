const assert = require("assert");
const { JSDOM } = require("jsdom");
const dom = new JSDOM("<div id='a'></div>");
global.document = dom.window.document;
const { renderThumb, thumbInitial } = require("../src/ui.js");
const tick = () => new Promise((r) => setTimeout(r, 0));

(async () => {
  // 首字：跳过 [IC2] 这种缩写
  assert.strictEqual(thumbInitial("[IC2] 工业时代2"), "工");
  assert.strictEqual(thumbInitial("create"), "C");
  assert.strictEqual(thumbInitial(""), "?");
  console.log("首字 ✓");

  // 没图 → 直接占位
  const a = document.getElementById("a");
  renderThumb(a, { title: "机械动力" });
  assert.strictEqual(a.querySelector(".mcmod-thumb-fallback").textContent, "机");
  assert.strictEqual(a.querySelector("img"), null);
  console.log("无图占位 ✓");

  // 有图 → 直接加载
  const b = document.createElement("div");
  renderThumb(b, { title: "Create", cover: "https://i.mcmod.cn/a.png" });
  const img = b.querySelector("img");
  assert(img, "应该插入 img");
  assert.strictEqual(img.getAttribute("loading"), null);
  assert(img.src.includes("i.mcmod.cn/a.png"));
  console.log("有图 ✓");

  // 直连失败 → 用 loader 兜底成 data URL
  const c = document.createElement("div");
  renderThumb(c, { title: "Create", cover: "https://i.mcmod.cn/b.png" }, async () => "data:image/png;base64,AAAA");
  const img2 = c.querySelector("img");
  img2.dispatchEvent(new dom.window.Event("error"));
  await tick();
  assert(img2.src.startsWith("data:image/png;base64"), "应换成 data URL");
  console.log("失败回退 requestUrl ✓", img2.src.slice(0, 32));

  // 兜底也失败 → 首字占位
  const d = document.createElement("div");
  renderThumb(d, { title: "Zeta", cover: "https://i.mcmod.cn/c.png" }, async () => {
    throw new Error("network");
  });
  d.querySelector("img").dispatchEvent(new dom.window.Event("error"));
  await tick();
  assert.strictEqual(d.querySelector("img"), null);
  assert.strictEqual(d.querySelector(".mcmod-thumb-fallback").textContent, "Z");
  console.log("兜底失败 → 首字 ✓");

  console.log("\n✅ 全部通过");
})().catch((e) => { console.error("FAIL", e); process.exit(1); });
