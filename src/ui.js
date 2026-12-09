/* 搜索列表的小零件（用原生 DOM，方便脱离 Obsidian 单测） */

function thumbInitial(title) {
  const s = String(title || "").trim();
  if (!s) return "?";
  // 去掉开头的 [IC2] 这类缩写，取第一个正文字符
  const cleaned = s.replace(/^\[[^\]]{1,12}\]\s*/, "");
  return (cleaned[0] || s[0]).toUpperCase();
}

/**
 * 往 container 里塞缩略图。
 * 先让 webview 直接加载（有浏览器缓存）；失败时用 load(url) 兜底。
 * webview 和 requestUrl 走的是两条网络通道，代理/防火墙经常只放行其中一条，
 * 所以失败后不能直接放弃，要再试一次原生请求。
 */
function renderThumb(container, item, load) {
  container.textContent = "";
  const fallback = () => {
    container.textContent = "";
    const span = document.createElement("span");
    span.className = "mcmod-thumb-fallback";
    span.textContent = thumbInitial(item && item.title);
    container.appendChild(span);
  };

  const src = item && item.cover;
  if (!src) {
    fallback();
    return;
  }

  const img = document.createElement("img");
  img.setAttribute("decoding", "async");
  img.alt = "";
  let retried = false;
  img.addEventListener("error", async () => {
    if (!retried && typeof load === "function") {
      retried = true;
      try {
        const dataUrl = await load(src);
        if (dataUrl) {
          img.src = dataUrl;
          return;
        }
      } catch (e) {
        /* 兜底也失败就显示占位 */
      }
    }
    fallback();
  });
  img.src = src;
  container.appendChild(img);
}

module.exports = { renderThumb, thumbInitial };
