const {
  Plugin,
  PluginSettingTab,
  Setting,
  Modal,
  Notice,
  MarkdownView,
  requestUrl,
  normalizePath,
  SecretComponent,
  FuzzySuggestModal,
} = require("obsidian");

const { McmodClient, FILTERS, isMcmodUrl } = require("./mcmod.js");
const { ModrinthClient, isModrinthUrl } = require("./modrinth.js");
const { CurseforgeClient, isCurseforgeUrl } = require("./curseforge.js");
const { mergeNote } = require("./merge.js");
const { renderThumb, filterGroups, sortItems } = require("./ui.js");
const {
  DEFAULT_TEMPLATE,
  upgradeTemplate,
  renderTemplate,
  fileNameFor,
  templateFileLabel,
} = require("./template.js");

/** 钥匙串里这条 key 的默认名字（只存名字，值在 Obsidian 的 SecretStorage 里） */
const CF_SECRET_ID = "mcmod-wiki-curseforge-key";

const DEFAULT_SETTINGS = {
  noteFolder: "Minecraft/模组",
  filenamePattern: "{{title}} ({{titleEn}})",
  searchFilter: "1",
  openAfterCreate: true,
  bodyLimit: 12000,
  srcMcmod: true,
  srcModrinth: true,
  srcCurseforge: true,
  curseforgeSecretName: "", // 钥匙串里的密钥名；值本身不进 data.json
  curseforgeKey: "", // 旧版明文，钥匙串不可用时才用
  updateExisting: true,
  template: DEFAULT_TEMPLATE, // 旧版自带的内置模板文本（选了模板文件就忽略）
  templateFile: "", // 库里某个 .md 的路径；改了那个文件就等于改模板
};

function sourceBadge(source) {
  if (source === "modrinth") return "MR";
  if (source === "curseforge") return "CF";
  return "MC";
}

/** 分段控件：来源过滤选项（只列出已启用的源） */
const SOURCE_TABS = [
  { source: "mcmod", label: "MC百科" },
  { source: "modrinth", label: "Modrinth" },
  { source: "curseforge", label: "CurseForge" },
];

/* ------------------------------------------------------------------ */
/* 模板选择器（参考 Templater 的 FuzzySuggester）                          */
/* ------------------------------------------------------------------ */

class TemplateFileSuggestModal extends FuzzySuggestModal {
  /** @param {import("obsidian").App} app @param {(file: import("obsidian").TFile) => void} onChoose */
  constructor(app, onChoose) {
    super(app);
    this.onChoose = onChoose;
    this.setPlaceholder("输入模板名…（模糊匹配）");
    this.emptyStateText = "库里没有 .md 文件";
  }

  getItems() {
    const files = this.app.vault.getMarkdownFiles ? this.app.vault.getMarkdownFiles() : [];
    return files.filter((f) => !/^\./.test(f.path)).sort((a, b) => a.path.localeCompare(b.path));
  }

  /** 列表里只显名字，不显 .md */
  getItemText(file) {
    return templateFileLabel(file.path);
  }

  onChooseItem(file) {
    this.onChoose(file);
  }
}

/* ------------------------------------------------------------------ */
/* 搜索 / 输入 弹窗                                                     */
/* ------------------------------------------------------------------ */

class McmodModal extends Modal {
  /**
   * @param {import("obsidian").App} app
   * @param {MainPlugin} plugin
   * @param {{mode:"insert"|"note", initial?:string, title?:string}} opts
   */
  constructor(app, plugin, opts) {
    super(app);
    this.plugin = plugin;
    this.opts = opts || {};
    this.items = [];
    this.groups = [];
    this.selected = -1;
    this.searching = false;
    this.activeSource = "all";
    this.sortMode = "relevance";
    this.tabEls = [];
  }

  onOpen() {
    const { contentEl, titleEl } = this;
    this.modalEl.addClass("mcmod-modal");
    titleEl.setText(
      this.opts.title ||
        (this.opts.mode === "note"
          ? "生成条目笔记"
          : "搜索条目")
    );
    contentEl.addClass("mcmod-body");

    const bar = contentEl.createDiv({ cls: "mcmod-bar" });
    this.inputEl = bar.createEl("input", { cls: "mcmod-input" });
    this.inputEl.type = "text";
    this.inputEl.placeholder = "关键词，或粘贴 mcmod.cn / modrinth.com / curseforge.com 链接";
    this.inputEl.value = this.opts.initial || "";
    this.searchBtn = bar.createEl("button", { cls: "mcmod-btn", text: "搜索" });

    // 分段控件：全部 / MC百科 / Modrinth / CurseForge + 右侧排序切换
    this.tabsEl = contentEl.createDiv({ cls: "mcmod-tabs" });
    this.buildTabs();

    this.hintEl = contentEl.createDiv({ cls: "mcmod-hint" });
    this.listEl = contentEl.createDiv({ cls: "mcmod-list" });

    const foot = contentEl.createDiv({ cls: "mcmod-foot" });
    this.footLink = foot.createEl("a", { text: "在浏览器中打开 MC百科搜索", href: "#" });
    this.footLink.addEventListener("click", (e) => {
      e.preventDefault();
      const q = this.inputEl.value.trim();
      window.open("https://search.mcmod.cn/s?key=" + encodeURIComponent(q), "_blank");
    });

    this.inputEl.addEventListener("keydown", (e) => this.onKey(e));
    this.searchBtn.addEventListener("click", () => this.run());

    window.setTimeout(() => this.inputEl.focus(), 50);
    if (this.opts.initial) this.run();
  }

  onClose() {
    this.contentEl.empty();
  }

  onKey(e) {
    if (e.key === "Enter") {
      e.preventDefault();
      if (this.selected >= 0 && this.items[this.selected]) this.pick(this.items[this.selected]);
      else this.run();
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      this.move(1);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      this.move(-1);
    }
  }

  move(delta) {
    if (!this.items.length) return;
    this.selected = (this.selected + delta + this.items.length) % this.items.length;
    this.paintSelection();
  }

  paintSelection() {
    const rows = this.listEl.querySelectorAll(".mcmod-item");
    rows.forEach((r, i) => r.toggleClass("is-selected", i === this.selected));
    const cur = rows[this.selected];
    if (cur && cur.scrollIntoView) cur.scrollIntoView({ block: "nearest" });
  }

  setHint(text, isError) {
    this.hintEl.setText(text);
    this.hintEl.toggleClass("is-error", !!isError);
  }

  async run() {
    const raw = this.inputEl.value.trim();
    if (!raw || this.searching) return;

    if (isMcmodUrl(raw) || isModrinthUrl(raw)) {
      this.setHint("正在抓取条目…");
      try {
        const detail = await this.plugin.getDetail(raw);
        this.close();
        await this.plugin.handleDetail(detail, this.opts.mode);
      } catch (err) {
        this.setHint("抓取失败：" + err.message, true);
      }
      return;
    }

    this.searching = true;
    this.setHint("搜索中…");
    this.listEl.empty();
    this.items = [];
    this.groups = [];
    this.selected = -1;
    try {
      const groups = await this.plugin.searchAll(raw);
      this.groups = groups;
      const total = groups.reduce((n, g) => n + (g.items ? g.items.length : 0), 0);
      const summary = groups
        .map((g) => (g.error ? g.label + " 失败" : g.label + " " + g.total))
        .join(" · ");
      this.setHint(summary + (total ? "" : "，没有可用的结果"));
      this.applyFilter();
    } catch (err) {
      this.setHint("搜索失败：" + err.message, true);
    } finally {
      this.searching = false;
    }
  }

  /** 分段控件：只列已启用的来源；只开了一个源时整个控件不显 */
  buildTabs() {
    this.tabsEl.empty();
    this.tabEls = [];
    this.sortBtn = null;
    const st = this.plugin.settings || {};
    const on = {
      mcmod: st.srcMcmod !== false,
      modrinth: st.srcModrinth !== false,
      curseforge: st.srcCurseforge !== false,
    };
    const tabs = [{ source: "all", label: "全部" }].concat(SOURCE_TABS.filter((t) => on[t.source]));
    if (tabs.length < 3) {
      this.tabsEl.addClass("is-hidden");
      return;
    }
    for (const t of tabs) {
      const b = this.tabsEl.createEl("button", { cls: "mcmod-tab", text: t.label });
      b.dataset.source = t.source;
      b.addEventListener("click", () => this.setSource(t.source));
      this.tabEls.push(b);
    }
    this.sortBtn = this.tabsEl.createEl("button", { cls: "mcmod-sort", text: "按相关度" });
    this.sortBtn.addEventListener("click", () => this.toggleSort());
    this.paintTabs();
  }

  paintTabs() {
    for (const b of this.tabEls) b.toggleClass("is-active", b.dataset.source === this.activeSource);
  }

  setSource(source) {
    if (this.activeSource === source) return;
    this.activeSource = source;
    this.paintTabs();
    this.applyFilter();
  }

  toggleSort() {
    this.sortMode = this.sortMode === "downloads" ? "relevance" : "downloads";
    if (this.sortBtn) this.sortBtn.setText(this.sortMode === "downloads" ? "按下载量 ↓" : "按相关度");
    this.applyFilter();
  }

  /** 按当前 tab + 排序重算扁列表，键盘上下键走的是它 */
  applyFilter() {
    const flat = [];
    for (const g of filterGroups(this.groups, this.activeSource)) {
      for (const item of sortItems(g.items || [], this.sortMode)) flat.push(item);
    }
    this.items = flat;
    this.selected = flat.length ? 0 : -1;
    this.renderItems();
  }

  renderItems() {
    this.listEl.empty();
    const groups = filterGroups(this.groups, this.activeSource);
    const withItems = groups.filter((g) => (g.items || []).length);
    // 单源 tab 里组头是废话；「全部」且多源都有结果时才用它分隔
    const showHeads = this.activeSource === "all" && withItems.length > 1;

    if (!withItems.length) {
      const errs = groups.filter((g) => g.error).map((g) => g.label + "：" + g.error);
      this.listEl.createDiv({
        cls: "mcmod-empty",
        text: errs.length
          ? "没有可用的结果。" + errs.join("；")
          : this.activeSource === "all"
            ? "没有结果。MC百科的简单搜索只匹配标题/注册名/标签；Modrinth 以英文名为主。"
            : "这个来源没有结果，换个关键词，或切回「全部」看看。",
      });
      return;
    }

    let idx = 0;
    for (const g of groups) {
      const items = sortItems(g.items || [], this.sortMode);
      if (!items.length) continue;
      if (showHeads) {
        const head = this.listEl.createDiv({ cls: "mcmod-group" });
        head.createSpan({ cls: "mcmod-group-name", text: g.label });
        head.createSpan({ cls: "mcmod-group-count", text: "约 " + g.total + " 条" });
      }

      for (const item of items) {
        const i = idx++;
        const row = this.listEl.createDiv({ cls: "mcmod-item" });
        if (i === this.selected) row.addClass("is-selected");

        renderThumb(row.createDiv({ cls: "mcmod-thumb" }), item, (u) => this.plugin.loadImageAsDataUrl(u));

        const main = row.createDiv({ cls: "mcmod-item-main" });
        const top = main.createDiv({ cls: "mcmod-item-top" });
        top.createSpan({ cls: "mcmod-item-src", text: sourceBadge(g.source) });
        top.createSpan({ cls: "mcmod-item-title", text: item.title });
        top.createSpan({ cls: "mcmod-item-type", text: item.type || "条目" });
        if (item.snippet) main.createDiv({ cls: "mcmod-item-desc", text: item.snippet.slice(0, 110) });
        main.createDiv({ cls: "mcmod-item-url", text: item.url.replace(/^https?:\/\//, "") });

        row.addEventListener("click", () => this.pick(item));
        row.addEventListener("mouseenter", () => {
          this.selected = i;
          this.paintSelection();
        });
      }
    }
  }

  async pick(item) {
    if (this.opts.mode === "insert") {
      this.close();
      this.plugin.insertLink(item);
      return;
    }
    this.close();
    await this.plugin.createNoteFromItem(item);
  }
}

/* ------------------------------------------------------------------ */
/* 设置面板                                                            */
/* ------------------------------------------------------------------ */

class McmodSettingTab extends PluginSettingTab {
  constructor(app, plugin) {
    super(app, plugin);
    this.plugin = plugin;
  }

  display() {
    const { containerEl } = this;
    containerEl.empty();
    containerEl.createEl("h2", { text: "MC百科助手" });
    containerEl.createEl("p", {
      cls: "setting-item-description",
      text: "v" + this.plugin.manifest.version + " · 搜索结果缩略图 / 三源搜索 / 更新已有笔记",
    });

    new Setting(containerEl)
      .setName("笔记文件夹")
      .setDesc("生成的条目笔记放在这里，不存在会自动创建。")
      .addText((t) =>
        t.setPlaceholder("Minecraft/模组").setValue(this.plugin.settings.noteFolder).onChange(async (v) => {
          this.plugin.settings.noteFolder = v.trim();
          await this.plugin.saveSettings();
        })
      );

    new Setting(containerEl)
      .setName("文件名模板")
      .setDesc("可用占位符：{{title}} {{titleEn}} {{id}}。英文名留空时括号会自动去掉。")
      .addText((t) =>
        t.setValue(this.plugin.settings.filenamePattern).onChange(async (v) => {
          this.plugin.settings.filenamePattern = v;
          await this.plugin.saveSettings();
        })
      );

    new Setting(containerEl)
      .setName("默认搜索范围")
      .setDesc("「全部」会连物品、教程一起搜，结果更杂但更全。对 Modrinth 来说：模组 → mod，整合包 → modpack，其他选项按不限类型处理。")
      .addDropdown((dd) => {
        for (const f of FILTERS) dd.addOption(f.value, f.label);
        dd.setValue(this.plugin.settings.searchFilter).onChange(async (v) => {
          this.plugin.settings.searchFilter = v;
          await this.plugin.saveSettings();
        });
      });

    containerEl.createEl("h3", { text: "搜索来源" });
    containerEl.createEl("p", {
      cls: "setting-item-description",
      text: "勾选哪几个站参与搜索。粘贴链接生成笔记不受影响：三个站的链接都认。",
    });

    new Setting(containerEl)
      .setName("MC百科")
      .addToggle((t) =>
        t.setValue(this.plugin.settings.srcMcmod).onChange(async (v) => {
          this.plugin.settings.srcMcmod = v;
          await this.plugin.saveSettings();
        })
      );

    new Setting(containerEl)
      .setName("Modrinth")
      .setDesc("官方 API，无需任何配置。")
      .addToggle((t) =>
        t.setValue(this.plugin.settings.srcModrinth).onChange(async (v) => {
          this.plugin.settings.srcModrinth = v;
          await this.plugin.saveSettings();
        })
      );

    new Setting(containerEl)
      .setName("CurseForge")
      .setDesc("主站被 Cloudflare 挡、官方 API 需要 key。没填 key 时只能粘贴链接生成笔记，不能搜索。")
      .addToggle((t) =>
        t.setValue(this.plugin.settings.srcCurseforge).onChange(async (v) => {
          this.plugin.settings.srcCurseforge = v;
          await this.plugin.saveSettings();
        })
      );

    /* CurseForge key：优先走钥匙串（Obsidian ≥ 1.11.4 的 SecretStorage），老版本退回明文输入 */
    const keyState = this.plugin.curseforgeKeyState();
    let keyStateText;
    if (keyState.fromChain) keyStateText = " 当前：已配置 ✓（来自钥匙串）";
    else if (keyState.fromPlain) keyStateText = " 当前：已配置（明文写在 data.json，建议搬进钥匙串）";
    else if (keyState.secretMissing) keyStateText = ` 当前：钥匙串里找不到「${keyState.name}」——换一条或去钥匙串补上`;
    else keyStateText = " 当前：未配置";

    const keySetting = new Setting(containerEl).setName("CurseForge API Key");
    if (this.plugin.hasSecretStorage() && typeof SecretComponent === "function") {
      keySetting.setDesc(
        "在 console.curseforge.com 免费申请。先在「设置 → 钥匙串」里添加一个密钥，再回来从这里选它；" +
          "插件只记住密钥名字，值留在系统钥匙串里，不写进 data.json。" +
          keyStateText
      );
      keySetting.addComponent((el) =>
        new SecretComponent(this.app, el)
          .setValue(this.plugin.settings.curseforgeSecretName || "")
          .onChange(async (name) => {
            this.plugin.settings.curseforgeSecretName = String(name || "").trim();
            await this.plugin.saveSettings();
            this.display();
            void this.testCurseforgeKey(); // 选完立刻验，别等搜的时候才发现是错的
          })
      );
    } else {
      keySetting.setDesc(
        "在 console.curseforge.com 免费申请。填了才能搜索 CurseForge；只粘链接的话不用填。" +
          "（钥匙串需要 Obsidian 1.11.4 及以上，当前版本只能明文存在 data.json）" +
          keyStateText
      );
      keySetting.addText((t) => {
        t.inputEl.type = "password";
        t.setPlaceholder("$2a$10$...").setValue(this.plugin.settings.curseforgeKey).onChange(async (v) => {
          this.plugin.settings.curseforgeKey = v.trim();
          await this.plugin.saveSettings();
          this.queueKeyTest(); // 防抖：不然每敲一个字就打一次 API
        });
      });
    }
    keySetting.addButton((b) =>
      b
        .setButtonText("测试连接")
        .setTooltip("拿当前生效的 key 打一次官方 API")
        .onClick(() => void this.testCurseforgeKey())
    );

    new Setting(containerEl)
      .setName("正文长度上限")
      .setDesc("抓到的正文最多写入多少字，0 表示不限制。超长模组正文动辄上万字，会顶掉笔记的其他内容。")
      .addText((t) => {
        t.inputEl.type = "number";
        t.inputEl.min = "0";
        t.setValue(String(this.plugin.settings.bodyLimit)).onChange(async (v) => {
          const n = Number(v);
          this.plugin.settings.bodyLimit = Number.isFinite(n) && n >= 0 ? Math.floor(n) : 12000;
          await this.plugin.saveSettings();
        });
      });

    new Setting(containerEl)
      .setName("条目已存在时更新")
      .setDesc("生成笔记时如果库里已有同一条目（frontmatter 的 mcmod / modrinth 匹配），只刷新站点数据，正文和你的笔记保留。关掉的话会新建一份副本。")
      .addToggle((t) =>
        t.setValue(this.plugin.settings.updateExisting).onChange(async (v) => {
          this.plugin.settings.updateExisting = v;
          await this.plugin.saveSettings();
        })
      );

    new Setting(containerEl)
      .setName("生成后打开笔记")
      .addToggle((t) =>
        t.setValue(this.plugin.settings.openAfterCreate).onChange(async (v) => {
          this.plugin.settings.openAfterCreate = v;
          await this.plugin.saveSettings();
        })
      );

    containerEl.createEl("h3", { text: "笔记模板" });
    containerEl.createEl("p", {
      cls: "setting-item-description",
      text:
        "点「选择模板」在弹窗里模糊搜一个 .md（参考 Templater 的选择器），以后改那个文件就等于改模板；不选就用内置默认模板。" +
        "占位符：{{title}} {{titleEn}} {{titleEnSuffix}} {{url}} {{id}} {{type}} {{status}} {{openSource}} " +
        "{{platform}} {{loader}} {{env}} {{categories}} {{category}} {{tags}} {{tagsYaml}} {{aliases}} " +
        "{{versions}} {{authors}} {{description}} {{cover}} {{infoTable}} {{versionTable}} {{versionSection}} {{lead}} {{body}} {{bodySection}} {{bodyLength}} " +
        "{{sourceLabel}} {{sourceKey}} {{links}} {{downloads}} {{license}} {{repo}} {{mcmodUrl}} {{modrinthUrl}} {{date}} {{time}}",
    });

    const tplSetting = new Setting(containerEl).setName("模板文件");
    this.setTemplateDesc(tplSetting);
    tplSetting
      .addButton((b) =>
        b.setButtonText("选择模板").onClick(() => {
          new TemplateFileSuggestModal(this.app, async (file) => {
            this.plugin.settings.templateFile = file.path;
            await this.plugin.saveSettings();
            this.display();
          }).open();
        })
      )
      .addExtraButton((b) =>
        b
          .setIcon("x")
          .setTooltip("清空，改用内置默认模板")
          .onClick(async () => {
            this.plugin.settings.templateFile = "";
            await this.plugin.saveSettings();
            this.display();
          })
      );
  }

  /** 模板那一行的说明：当前选的啥 / 选了个库里没有的 */
  setTemplateDesc(setting) {
    const path = String(this.plugin.settings.templateFile || "").trim();
    if (!path) {
      setting.setDesc("当前：内置默认模板");
      return;
    }
    const file = this.app.vault.getAbstractFileByPath(normalizePath(path));
    setting.setDesc(file && file.extension === "md" ? "当前：" + path : `当前：「${path}」在库里找不到`);
  }

  /** 验证 key：结果丢到 Notice 里，不扰乱设置页 */
  async testCurseforgeKey() {
    if (!this.plugin.curseforgeKeyState().ok) {
      new Notice(this.plugin.curseforgeKeyHint(), 5000);
      return { ok: false, message: "no key" };
    }
    const waiting = new Notice("正在验证 CurseForge API Key…", 0);
    const res = await this.plugin.validateCurseforgeKey();
    waiting.hide();
    new Notice((res.ok ? "✓ " : "✗ ") + res.message, 5000);
    return res;
  }

  /** 明文输入框的防抖：停手 900ms 才去验 */
  queueKeyTest() {
    if (this._keyTestTimer) window.clearTimeout(this._keyTestTimer);
    this._keyTestTimer = window.setTimeout(() => {
      this._keyTestTimer = null;
      void this.testCurseforgeKey();
    }, 900);
  }
}

/* ------------------------------------------------------------------ */
/* 插件主体                                                            */
/* ------------------------------------------------------------------ */

class MainPlugin extends Plugin {
  async onload() {
    await this.loadSettings();
    this.http = async (url, opts) => {
      const headers = Object.assign({ Accept: "*/*" }, (opts && opts.headers) || {});
      const res = await requestUrl({ url, method: "GET", headers, throw: false });
      return { status: res.status, text: res.text };
    };
    this.client = new McmodClient(this.http);
    this.mr = new ModrinthClient(this.http);
    this.cf = new CurseforgeClient(this.http, () => this.getCurseforgeKey());
    this.thumbCache = new Map();

    this.addRibbonIcon("book-open", "MC百科：搜索", () => this.openSearch("insert"));

    this.addCommand({
      id: "search-insert",
      name: "搜索并插入链接",
      editorCallback: (editor) => this.openSearch("insert", editor.getSelection().trim()),
      callback: () => this.openSearch("insert"),
    });

    this.addCommand({
      id: "create-note",
      name: "生成条目笔记",
      callback: () => this.openSearch("note", this.getSelection()),
    });

    this.addCommand({
      id: "refresh-note",
      name: "刷新当前笔记的站点信息（正文保留）",
      callback: () => this.refreshActiveNote(),
    });

    this.addCommand({
      id: "create-note-from-clipboard",
      name: "从剪贴板链接生成笔记",
      callback: async () => {
        let text = "";
        try {
          text = await navigator.clipboard.readText();
        } catch (e) {
          new Notice("读不到剪贴板，自己粘一次吧");
          return;
        }
        if (!isMcmodUrl(text) && !isModrinthUrl(text) && !isCurseforgeUrl(text)) {
          new Notice("剪贴板里不是 mcmod.cn / modrinth.com / curseforge.com 链接");
          return;
        }
        try {
          const detail = await this.getDetail(text.trim());
          await this.handleDetail(detail, "note");
        } catch (err) {
          new Notice("抓取失败：" + err.message);
        }
      },
    });

    this.registerEvent(
      this.app.workspace.on("editor-menu", (menu, editor) => {
        const sel = editor.getSelection().trim();
        menu.addItem((item) =>
          item
            .setTitle(sel ? `MC百科：搜索「${sel.slice(0, 12)}」` : "MC百科：搜索")
            .setIcon("search")
            .onClick(() => this.openSearch("insert", sel))
        );
      })
    );

    this.addSettingTab(new McmodSettingTab(this.app, this));
  }

  onunload() {}

  getSelection() {
    const view = this.app.workspace.getActiveViewOfType(MarkdownView);
    return view && view.editor ? view.editor.getSelection().trim() : "";
  }

  openSearch(mode, initial) {
    new McmodModal(this.app, this, { mode, initial: initial || "" }).open();
  }

  insertLink(item) {
    const md = `[${item.title}](${item.url})`;
    const view = this.app.workspace.getActiveViewOfType(MarkdownView);
    if (view && view.editor) {
      view.editor.replaceSelection(md);
      new Notice("已插入：" + item.title);
      return;
    }
    try {
      navigator.clipboard.writeText(md);
      new Notice("没有打开的笔记，链接已复制到剪贴板");
    } catch (e) {
      new Notice("没有打开的笔记，复制也失败了");
    }
  }

  async handleDetail(detail, mode) {
    if (mode === "insert") {
      this.insertLink({ title: detail.title, url: detail.url });
    } else {
      await this.createNoteFromDetail(detail);
    }
  }

  async createNoteFromItem(item) {
    const notice = new Notice("正在抓取「" + item.title + "」…", 0);
    try {
      const detail = await this.getDetail(item.url);
      if (!detail.description && item.snippet) detail.description = item.snippet;
      notice.hide();
      await this.createNoteFromDetail(detail);
    } catch (err) {
      notice.hide();
      new Notice("抓取失败：" + err.message);
    }
  }

  /** 缩略图兜底：webview 直接加载失败时，用 requestUrl 取字节转 data URL
   *  （Obsidian 的 requestUrl 和 webview 网络栈不是同一条路） */
  async loadImageAsDataUrl(url) {
    if (!url) return null;
    if (this.thumbCache.has(url)) return this.thumbCache.get(url);
    const res = await requestUrl({ url, method: "GET", throw: false });
    if (!res || res.status !== 200 || !res.arrayBuffer) return null;
    const bytes = new Uint8Array(res.arrayBuffer);
    if (!bytes.length || bytes.length > 512 * 1024) return null;
    let binary = "";
    const CHUNK = 0x8000;
    for (let i = 0; i < bytes.length; i += CHUNK) {
      binary += String.fromCharCode.apply(null, bytes.subarray(i, i + CHUNK));
    }
    let mime = "image/png";
    const h = res.headers || {};
    for (const k of Object.keys(h)) {
      if (k.toLowerCase() === "content-type") mime = String(h[k]).split(";")[0];
    }
    const dataUrl = "data:" + mime + ";base64," + btoa(binary);
    this.thumbCache.set(url, dataUrl);
    return dataUrl;
  }

  /** 并行查两个站，各自返回一组结果；某个站挂了不影响另一个 */
  async searchAll(keyword) {
    const st = this.settings;
    const jobs = [];

    if (st.srcMcmod !== false && this.client) {
      jobs.push(
        this.client
          .search(keyword, { filter: this.settings.searchFilter })
          .then((r) => ({ label: "MC百科", source: "mcmod", items: r.items, total: r.total }))
          .catch((e) => ({ label: "MC百科", source: "mcmod", items: [], total: 0, error: e.message }))
      );
    }

    if (st.srcModrinth !== false && this.mr) {
      const typeMap = { 1: "mod", 2: "modpack" };
      const projectType = typeMap[String(st.searchFilter)];
      jobs.push(
        this.mr
          .search(keyword, projectType ? { projectType } : {})
          .then((r) => ({ label: "Modrinth", source: "modrinth", items: r.items, total: r.total }))
          .catch((e) => ({ label: "Modrinth", source: "modrinth", items: [], total: 0, error: e.message }))
      );
    }

    if (st.srcCurseforge !== false && this.cf) {
      const kindMap = { 1: "mc-mods", 2: "modpacks" };
      const kind = kindMap[String(st.searchFilter)] || "mc-mods";
      jobs.push(
        this.cf
          .search(keyword, { kind })
          .then((r) => ({ label: "CurseForge", source: "curseforge", items: r.items, total: r.total }))
          .catch((e) => ({
            label: "CurseForge",
            source: "curseforge",
            items: [],
            total: 0,
            error: e.needKey ? this.curseforgeKeyHint() : e.message,
          }))
      );
    }
    return Promise.all(jobs);
  }

  /** 按 URL 分发到对应数据源 */
  async getDetail(url) {
    if (isCurseforgeUrl(url)) return this.cf.detail(url);
    if (isModrinthUrl(url)) return this.mr.detail(url);
    return this.client.detail(url);
  }

  /** 把 meta 里的废话简介换成真简介：正文里就有，不用再发一次搜索 */
  async fixDescription(detail) {
    if (detail.description && !/介绍页/.test(detail.description) && detail.description.length > 20) return;

    const fromBody = this.firstParagraph(detail);
    if (fromBody) {
      detail.description = fromBody;
      return;
    }

    try {
      const q = detail.titleEn || detail.title;
      if (!q) return;
      const res = await this.client.search(q, { filter: "0" });
      const hit = res.items.find((i) => i.url === detail.url || i.id === detail.id);
      if (hit && hit.snippet) {
        const snip = hit.snippet.replace(/(\.\.\.|…)\s*$/, "").trim();
        detail.description = /[。！？.!?:：]$/.test(snip) ? snip : snip + "…";
      }
      else {
        detail.description = "";
      }
    } catch (e) {
      /* 抓不到就算了，别挡着建笔记 */
    }
  }

  /** 从正文里挑一句当简介：优先提到模组名的那段，同分取更长的（新闻短句会被挤掉） */
  firstParagraph(detail) {
    const text = String((detail && detail.body) || "");
    if (text.length < 80) return "";
    const names = [detail.title, detail.titleEn].filter(Boolean).map((x) => x.toLowerCase());
    const cands = [];
    for (const raw of text.split(/\n{2,}/)) {
      const p = raw.trim();
      if (!p || p.length < 30) continue;
      if (/^[!#>|-]|^!\[/.test(p)) continue;
      const plain = p.replace(/\*\*/g, "").replace(/\*/g, "");
      const hit = names.some((n) => n && plain.toLowerCase().includes(n));
      cands.push({ plain, score: hit ? 1 : 0, len: plain.length });
    }
    if (!cands.length) return "";
    cands.sort((a, b) => b.score - a.score || b.len - a.len);
    const best = cands[0].plain;
    return best.length > 160 ? best.slice(0, 160).trimEnd() + "…" : best;
  }

  /** 按 frontmatter 里的 mcmod / modrinth 找库里已有的同一条目 */
  findNoteByUrl(url) {
    if (!url) return null;
    const files = this.app.vault.getMarkdownFiles ? this.app.vault.getMarkdownFiles() : [];
    for (const f of files) {
      const cache = this.app.metadataCache.getFileCache ? this.app.metadataCache.getFileCache(f) : null;
      const fm = cache && cache.frontmatter;
      if (!fm) continue;
      if (fm.mcmod === url || fm.modrinth === url) return f;
    }
    return null;
  }

  /** 只刷新站点数据，正文与用户内容保持原样 */
  async updateNoteFile(file, detail) {
    const raw = await this.app.vault.read(file);
    const res = mergeNote(raw, detail);
    if (res.reason) throw new Error(res.reason);
    if (res.content === raw) {
      new Notice("「" + file.basename + "」已经是最新");
      return false;
    }
    await this.app.vault.modify(file, res.content);
    new Notice("已更新「" + file.basename + "」：" + res.changed.join("、"));
    return true;
  }

  async refreshActiveNote() {
    const file = this.app.workspace.getActiveFile ? this.app.workspace.getActiveFile() : null;
    if (!file) {
      new Notice("先打开一篇条目笔记");
      return;
    }
    const cache = this.app.metadataCache.getFileCache ? this.app.metadataCache.getFileCache(file) : null;
    const fm = (cache && cache.frontmatter) || {};
    const url = fm.mcmod || fm.modrinth;
    if (!url) {
      new Notice("这篇笔记的 frontmatter 里没有 mcmod / modrinth 字段");
      return;
    }
    const notice = new Notice("正在抓取最新信息…", 0);
    try {
      const detail = await this.getDetail(url);
      notice.hide();
      const ok = await this.updateNoteFile(file, detail);
      if (ok && this.settings.openAfterCreate) {
        /* 文件已打开，不用再操作 */
      }
    } catch (err) {
      notice.hide();
      new Notice("更新失败：" + err.message);
    }
  }

  /** 同一份内容两个站都有时互相挂个链接，省得自己在两边翻 */
  async crossLink(detail) {
    const norm = (s) => String(s || "").toLowerCase().replace(/[^0-9a-z\u4e00-\u9fa5]/g, "");
    try {
      if (detail.source === "mcmod" && detail.titleEn && this.settings.srcModrinth !== false) {
        const r = await this.mr.search(detail.titleEn, { projectType: "mod" });
        const hit = r.items.find((i) => norm(i.title) === norm(detail.titleEn));
        if (hit) {
          detail.modrinthUrl = hit.url;
          if (!detail.links.some((l) => l.url === hit.url)) detail.links.push({ label: "Modrinth", url: hit.url });
        }
      } else if (detail.source === "modrinth") {
        const r = await this.client.search(detail.title, { filter: "1" });
        const hit = r.items.find(
          (i) => norm(i.title) === norm(detail.title) || norm(i.titleEn) === norm(detail.title)
        );
        if (hit) {
          detail.mcmodUrl = hit.url;
          if (!detail.links.some((l) => l.url === hit.url)) detail.links.push({ label: "MC百科", url: hit.url });
        }
      }
    } catch (e) {
      /* 跨站匹配失败无所谓，别挡着建笔记 */
    }
  }

  /** 模板文本：选了模板文件就读那个 .md，否则用内置/旧的 template 文本 */
  async resolveTemplateText() {
    const path = String(this.settings.templateFile || "").trim();
    if (!path) return this.settings.template || DEFAULT_TEMPLATE;
    const file = this.app.vault.getAbstractFileByPath(normalizePath(path));
    if (!file || file.extension !== "md") throw new Error("模板文件不存在：" + path);
    return await this.app.vault.read(file);
  }

  /**
   * 模板里写了 <% ... %> 时，把它们交给 Templater 自己跑（没装 / 没有解析接口就跳过）。
   * 我们自己只会换 {{...}}，<% %> 走 vault.create 是不会被触发的。
   */
  async applyTemplater(file, content) {
    if (!/<%[\s\S]*?%>/.test(content || "")) return;
    const tpPlugin = this.app && this.app.plugins && this.app.plugins.plugins
      ? this.app.plugins.plugins["templater-obsidian"]
      : null;
    const templater = tpPlugin && tpPlugin.templater;
    if (!templater) return;
    if (typeof templater.parse_template !== "function" || typeof templater.create_running_config !== "function") {
      new Notice("Templater 版本对不上，跳过 <% %> 处理", 5000);
      return;
    }
    try {
      // RunMode.CreateNewFromTemplate === 0；target_file 就是刚建好的那篇，tp.file.path() 靠它
      const config = templater.create_running_config(undefined, file, 0);
      const out = await templater.parse_template(config, content);
      if (typeof out === "string" && out !== content) await this.app.vault.modify(file, out);
    } catch (err) {
      new Notice("Templater 处理模板语法失败：" + err.message, 5000);
    }
  }

  async createNoteFromDetail(detail) {
    const notice = new Notice("正在整理条目信息…", 0);
    try {
      await this.crossLink(detail);
      await this.fixDescription(detail);
      const s = this.settings;
      const templateText = await this.resolveTemplateText();
      const folder = normalizePath(s.noteFolder || ".");
      if (!this.app.vault.getAbstractFileByPath(folder)) {
        try {
          await this.app.vault.createFolder(folder);
        } catch (e) {
          /* 可能已存在 */
        }
      }
      if (s.updateExisting) {
        const existing = this.findNoteByUrl(detail.url);
        if (existing) {
          notice.hide();
          await this.updateNoteFile(existing, detail);
          if (s.openAfterCreate) {
            const leaf = this.app.workspace.getLeaf(false);
            await leaf.openFile(existing);
          }
          return;
        }
      }

      const name = fileNameFor(detail, s.filenamePattern);
      let path = normalizePath(folder + "/" + name + ".md");
      let i = 2;
      while (this.app.vault.getAbstractFileByPath(path)) {
        path = normalizePath(folder + "/" + name + " " + i + ".md");
        i += 1;
      }
      const content = renderTemplate(templateText, detail, s);
      const file = await this.app.vault.create(path, content);
      await this.applyTemplater(file, content);
      notice.hide();
      new Notice("已生成笔记：" + path);
      if (s.openAfterCreate) {
        const leaf = this.app.workspace.getLeaf(false);
        await leaf.openFile(file);
      }
    } catch (err) {
      notice.hide();
      new Notice("生成笔记失败：" + err.message);
    }
  }

  /** 钥匙串（SecretStorage）可用吗？Obsidian ≥ 1.11.4，移动端同版本起也有 */
  hasSecretStorage() {
    const store = this.app && this.app.secretStorage;
    return !!(store && typeof store.getSecret === "function" && typeof store.setSecret === "function");
  }

  /** key 到底处于什么状态：钥匙串有 / 只剩明文 / 选了名字但钥匙串里读不到 / 完全没配 */
  curseforgeKeyState() {
    const name = String(this.settings.curseforgeSecretName || "").trim();
    const plain = String(this.settings.curseforgeKey || "").trim();
    const hasStore = this.hasSecretStorage();
    const chain = hasStore && name ? this.app.secretStorage.getSecret(name) : null;
    const fromChain = !!chain && !!String(chain).trim();
    return {
      name,
      fromChain,
      fromPlain: !fromChain && !!plain,
      secretMissing: !!name && hasStore && !fromChain,
      ok: fromChain || !!plain,
    };
  }

  /** 没配 key 时给用户看的原因：没配 vs 配了名字但钥匙串里没有（换设备最常见） */
  curseforgeKeyHint() {
    const st = this.curseforgeKeyState();
    if (st.secretMissing) {
      return `钥匙串里找不到「${st.name}」，去 设置 → 钥匙串 补一条，或换一个密钥`;
    }
    return "需要 API Key（设置 → 钥匙串里选一个）";
  }

  /** 当前生效的 CurseForge key：钥匙串优先，旧版明文兜底 */
  getCurseforgeKey() {
    const st = this.curseforgeKeyState();
    if (st.fromChain) return String(this.app.secretStorage.getSecret(st.name)).trim();
    return String(this.settings.curseforgeKey || "").trim();
  }

  /** 拿 key 打一次官方 API，确认它真的能用；不传 key 就用当前生效的那个 */
  async validateCurseforgeKey(key) {
    const value = String(key === undefined ? this.getCurseforgeKey() : key || "").trim();
    if (!value) return { ok: false, message: "没配 key，没什么可验的" };
    try {
      const res = await this.http("https://api.curseforge.com/v1/games?index=0&pageSize=1", {
        headers: { "x-api-key": value, Accept: "application/json" },
      });
      if (res.status === 200) return { ok: true, message: "key 有效 ✓" };
      if (res.status === 401 || res.status === 403) {
        return { ok: false, message: `CurseForge 拒了这把 key（HTTP ${res.status}）` };
      }
      return { ok: false, message: "CurseForge 返回 HTTP " + res.status };
    } catch (e) {
      return { ok: false, message: "连不上 CurseForge：" + ((e && e.message) || e) };
    }
  }

  /** 旧版 data.json 里的明文 key → 钥匙串；写进去并回读校验成功才删明文 */
  async migrateCurseforgeKey() {
    const plain = String(this.settings.curseforgeKey || "").trim();
    if (!plain || this.settings.curseforgeSecretName || !this.hasSecretStorage()) return;
    try {
      this.app.secretStorage.setSecret(CF_SECRET_ID, plain);
      if (this.app.secretStorage.getSecret(CF_SECRET_ID) !== plain) throw new Error("回读校验不一致");
      this.settings.curseforgeSecretName = CF_SECRET_ID;
      this.settings.curseforgeKey = "";
      await this.saveSettings();
      new Notice("CurseForge API Key 已移入钥匙串，data.json 里的明文已清除。其他设备需在钥匙串里重新填一次。");
    } catch (e) {
      new Notice("CurseForge API Key 移入钥匙串失败，继续用 data.json 明文：" + e.message);
    }
  }

  async loadSettings() {
    const data = (await this.loadData()) || {};
    this.settings = Object.assign({}, DEFAULT_SETTINGS, data);

    // 老版本的单值开关 → 三个独立来源开关
    let legacyMode = data.sourceMode;
    if (!legacyMode && typeof data.enableModrinth === "boolean") {
      legacyMode = data.enableModrinth ? "both" : "mcmod";
    }
    if (legacyMode && data.srcMcmod === undefined) {
      this.settings.srcMcmod = legacyMode !== "modrinth";
      this.settings.srcModrinth = legacyMode !== "mcmod";
      this.settings.srcCurseforge = legacyMode !== "mcmod" && legacyMode !== "modrinth";
    }
    delete this.settings.enableModrinth;
    delete this.settings.sourceMode;
    // 老版本保存过的「原样默认模板」升级到带正文的新模板；用户自己改过的模板不动
    // 选了模板文件的，内置 template 已经不用了，不弹这个提示
    const upgraded = this.settings.templateFile ? null : upgradeTemplate(this.settings.template);
    if (upgraded) {
      this.settings.template = upgraded;
      await this.saveSettings();
      new Notice("MC百科助手：模板已升级（新增正文 / 相关链接 / 来源），你的自定义排版保留");
    }
    await this.migrateCurseforgeKey();
  }

  async saveSettings() {
    await this.saveData(this.settings);
  }
}

MainPlugin.TemplateFileSuggestModal = TemplateFileSuggestModal;

module.exports = MainPlugin;
