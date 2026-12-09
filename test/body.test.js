const fs = require("fs");
const { JSDOM } = require("jsdom");
const { extractBody } = require("../src/body.js");
const home = __dirname + "/fixtures";

function check(name, file, type) {
  const doc = new JSDOM(fs.readFileSync(file, "utf8")).window.document;
  const md = extractBody(doc, type);
  console.log("\n===== " + name + " =====  " + md.length + " 字符");
  const bad = ["<script", "<p", "data-src", "loading-colourful", "[h1=", "&nbsp;", "uknowtoomuch"]
    .filter((k) => md.includes(k));
  console.log("残留脏东西:", bad.length ? bad.join(", ") : "无");
  console.log("标题数:", (md.match(/^#{2,6} /gm) || []).length, "| 图片:", (md.match(/!\[\]\(/g) || []).length, "| 表格行:", (md.match(/^\|/gm) || []).length);
  console.log("---- 片段 ----");
  console.log(md.slice(0, 500));
}

check("机械动力 (Create)", home + "/mcclass-create.html", "模组");
check("工业复兴", home + "/mcclass.html", "模组");
check("晶体传送门 (资料)", home + "/mcitem.html", "资料");
