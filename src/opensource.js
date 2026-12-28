/* 「开源 / 闭源」：MC百科有现成字段，Modrinth / CurseForge 只能按源码链接和许可证猜 */

// 常见开源许可证（id 或名字里出现就算）
const OSS_RE = new RegExp(
  "\\b(mit|apache|gpl|lgpl|agpl|bsd|mpl|mozilla|isc|unlicense|cc0|zlib|artistic|epl)\\b" +
    "|general public license|mozilla public license|apache license|bsd license",
  "i"
);
const ARR_RE = /all rights reserved/i;
// 正文里贴了代码托管地址
const REPO_RE = /https?:\/\/(?:www\.)?(?:github|gitlab|gitee|codeberg)\./i;

/**
 * @param {{sourceUrl?:string, description?:string, licenseId?:string, licenseName?:string}} opts
 * @returns {"开源"|"闭源"|""} 拿不准就给空串，别瞎标
 */
function guessOpenSource(opts) {
  const o = opts || {};
  if (o.sourceUrl) return "开源";
  if (REPO_RE.test(String(o.description || ""))) return "开源";
  const id = String(o.licenseId || "");
  const name = String(o.licenseName || "");
  if (id === "arr" || ARR_RE.test(name)) return "闭源";
  if (OSS_RE.test(id) || OSS_RE.test(name)) return "开源";
  return "";
}

module.exports = { guessOpenSource };
