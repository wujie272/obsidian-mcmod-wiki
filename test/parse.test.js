const fs = require("fs");
const { JSDOM } = require("jsdom");
const dom = new JSDOM("");
global.DOMParser = dom.window.DOMParser;
const m = require("../src/mcmod.js");
const home = __dirname + "/fixtures";

function show(name, obj) {
  console.log("\n===== " + name + " =====");
  console.log(JSON.stringify(obj, null, 1));
}

const s1 = m.parseSearch(fs.readFileSync(home + "/mcsearch.html", "utf8"));
console.log("search 模组 filter=1 → total", s1.total, "items", s1.items.length);
s1.items.slice(0, 2).forEach((i) => console.log(JSON.stringify(i)));

const s2 = m.parseSearch(fs.readFileSync(home + "/mcsearchall.html", "utf8"));
console.log("\nsearch 全部 filter=0 → total", s2.total, "items", s2.items.length);
s2.items.slice(0, 3).forEach((i) => console.log(JSON.stringify(i)));

show("class 1595", m.parseDetail(fs.readFileSync(home + "/mcclass.html", "utf8"), "https://www.mcmod.cn/class/1595.html"));
const big = m.parseDetail(fs.readFileSync(home + "/mcclass-create.html", "utf8"), "https://www.mcmod.cn/class/2021.html");
show("class 2021 (Create)", { ...big, description: big.description.slice(0, 40) });
show("item 31375", m.parseDetail(fs.readFileSync(home + "/mcitem.html", "utf8"), "https://www.mcmod.cn/item/31375.html"));
