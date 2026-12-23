// 图片 URL 归一化：MC百科 CDN 的 @宽x高.格式 缩放后缀必须去掉
const fs = require("fs");
const assert = require("assert");
const { JSDOM } = require("jsdom");
const home = __dirname + "/fixtures";
const { stripThumb, extractBody } = require("../src/body.js");
const m = require("../src/mcmod.js");

global.DOMParser = new JSDOM("").window.DOMParser;

// 1) stripThumb 自身
assert.strictEqual(
  stripThumb("https://i.mcmod.cn/class/cover/20220421/1650524696_2_nPGt.jpg@480x300.jpg"),
  "https://i.mcmod.cn/class/cover/20220421/1650524696_2_nPGt.jpg"
);
assert.strictEqual(
  stripThumb("//i.mcmod.cn/user/avatar/23/231973/231973_1766892352_zVdE.png@32x32.jpg"),
  "//i.mcmod.cn/user/avatar/23/231973/231973_1766892352_zVdE.png"
);
assert.strictEqual(stripThumb("https://i.mcmod.cn/a/b.webp"), "https://i.mcmod.cn/a/b.webp");
assert.strictEqual(stripThumb(""), "");
assert.strictEqual(stripThumb(null), "");
// 只有结尾的缩放后缀会被去掉，中间带 @ 的路径不动
assert.strictEqual(stripThumb("https://i.mcmod.cn/a@2x/b.png"), "https://i.mcmod.cn/a@2x/b.png");

// 2) 模组详情：封面是原图
const detail = m.parseDetail(fs.readFileSync(home + "/mcclass-create.html", "utf8"), "https://www.mcmod.cn/class/2021.html");
assert(/^https:\/\/i\.mcmod\.cn\/class\/cover\/.*\.jpg$/.test(detail.cover), "cover 不该带 @480x300.jpg: " + detail.cover);

// 3) 正文图片同样归一化
const doc = new JSDOM(fs.readFileSync(home + "/mcclass-create.html", "utf8")).window.document;
const md = extractBody(doc, "模组");
assert(!/@\d+x\d+\.(jpe?g|png|webp|gif)/i.test(md), "正文里还有缩放后缀");

console.log("imgurl.test.js 全部通过 →", detail.cover);
