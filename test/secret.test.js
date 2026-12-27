// 钥匙串（SecretStorage）接入：取值优先级 / 旧明文迁移 / 无钥匙串回退
const Plugin = require("../dist/main.js");
const assert = require("assert");

function fakeStore(init) {
  const map = Object.assign({}, init || {});
  return {
    map,
    getSecret: (id) => (id in map ? map[id] : null),
    setSecret: (id, v) => {
      if (!/^[a-z0-9-]+$/.test(id)) throw new Error("invalid secret id: " + id);
      map[id] = v;
    },
    listSecrets: () => Object.keys(map),
  };
}

(async () => {
  // 1. 钥匙串里有值 → 优先用它
  const a = new Plugin();
  a.settings = { curseforgeSecretName: "cf-key", curseforgeKey: "PLAIN" };
  a.app = { secretStorage: fakeStore({ "cf-key": "CHAIN" }) };
  assert.strictEqual(a.getCurseforgeKey(), "CHAIN", "钥匙串应优先于明文");

  // 2. 别的设备没有这条密钥 → 回退明文，不能直接把 null 丢出去
  const b = new Plugin();
  b.settings = { curseforgeSecretName: "cf-key", curseforgeKey: "PLAIN" };
  b.app = { secretStorage: fakeStore({}) };
  assert.strictEqual(b.getCurseforgeKey(), "PLAIN", "getSecret 返回 null 时应回退明文");

  // 3. 老版 Obsidian 没有 secretStorage → 不报错，走明文
  const c = new Plugin();
  c.settings = { curseforgeSecretName: "cf-key", curseforgeKey: "PLAIN" };
  c.app = {};
  assert.strictEqual(c.hasSecretStorage(), false);
  assert.strictEqual(c.getCurseforgeKey(), "PLAIN");

  // 4. 都没配置 → 空串（hasKey() 为 false，搜索会被跳过）
  const d = new Plugin();
  d.settings = { curseforgeSecretName: "", curseforgeKey: "" };
  d.app = { secretStorage: fakeStore({}) };
  assert.strictEqual(d.getCurseforgeKey(), "");

  // 5. 旧版明文自动迁移：写进钥匙串、清掉 data.json 里的明文、只留下名字
  const e = new Plugin();
  e.app = { secretStorage: fakeStore({}) };
  let saved = null;
  e.loadData = async () => ({ curseforgeKey: "PLAIN-KEY" });
  e.saveData = async (data) => { saved = JSON.parse(JSON.stringify(data)); };
  await e.loadSettings();
  assert.ok(saved, "迁移后应该落盘");
  assert.strictEqual(saved.curseforgeKey, "", "明文应从 data.json 清除");
  assert.strictEqual(saved.curseforgeSecretName, "mcmod-wiki-curseforge-key");
  assert.strictEqual(e.app.secretStorage.getSecret("mcmod-wiki-curseforge-key"), "PLAIN-KEY");
  assert.strictEqual(e.getCurseforgeKey(), "PLAIN-KEY");

  // 6. 钥匙串写不进去（比如平台不支持 setSecret）→ 保留明文，别把用户的 key 弄丢
  const f = new Plugin();
  let stored = null;
  f.app = {
    secretStorage: {
      getSecret: () => null,
      setSecret: () => { throw new Error("boom"); },
    },
  };
  f.loadData = async () => ({ curseforgeKey: "PLAIN-KEY" });
  f.saveData = async (data) => { stored = JSON.parse(JSON.stringify(data)); };
  await f.loadSettings();
  assert.strictEqual(f.settings.curseforgeKey, "PLAIN-KEY", "迁移失败必须保留明文");
  assert.strictEqual(f.settings.curseforgeSecretName, "", "迁移失败不能记名字");
  assert.strictEqual(stored, null, "迁移失败不该覆盖 data.json");
  assert.strictEqual(f.getCurseforgeKey(), "PLAIN-KEY");

  // 7. 已经选了钥匙串密钥的，不会被再次迁移覆盖
  const g = new Plugin();
  g.app = { secretStorage: fakeStore({ "my-own-key": "CHAIN-2" }) };
  g.loadData = async () => ({ curseforgeSecretName: "my-own-key", curseforgeKey: "OLD" });
  g.saveData = async () => {};
  await g.loadSettings();
  assert.strictEqual(g.settings.curseforgeSecretName, "my-own-key");
  assert.strictEqual(g.app.secretStorage.getSecret("my-own-key"), "CHAIN-2", "不能拿旧明文盖掉用户另选的密钥");


  // 8. 区分「没配」和「选了名字但钥匙串里没有」（换设备最常见）
  const h = new Plugin();
  h.settings = { curseforgeSecretName: "cf-key", curseforgeKey: "" };
  h.app = { secretStorage: fakeStore({}) };
  const hs = h.curseforgeKeyState();
  assert.strictEqual(hs.ok, false);
  assert.strictEqual(hs.secretMissing, true, "名字在但值缺 → secretMissing");
  assert.ok(h.curseforgeKeyHint().includes("cf-key"), "提示里要带上缺的那个密钥名");

  const i = new Plugin();
  i.settings = { curseforgeSecretName: "", curseforgeKey: "" };
  i.app = { secretStorage: fakeStore({}) };
  assert.strictEqual(i.curseforgeKeyState().secretMissing, false, "压根没选名字不算缺失");
  assert.ok(i.curseforgeKeyHint().includes("钥匙串里选一个"));

  const i2 = new Plugin();
  i2.settings = { curseforgeSecretName: "cf-key", curseforgeKey: "PLAIN" };
  i2.app = { secretStorage: fakeStore({}) };
  assert.strictEqual(i2.curseforgeKeyState().fromPlain, true, "钥匙串缺值但有明文 → 仍算已配置");
  assert.strictEqual(i2.curseforgeKeyState().ok, true);

  // 9. 测试连接：200 有效 / 403 无效 / 没 key 根本不发请求
  const j = new Plugin();
  j.settings = { curseforgeSecretName: "cf-key", curseforgeKey: "" };
  j.app = { secretStorage: fakeStore({ "cf-key": "GOOD" }) };
  const seen = [];
  j.http = async (url, opts) => {
    seen.push({ url, key: opts.headers["x-api-key"] });
    return { status: 200, text: "{}" };
  };
  let r = await j.validateCurseforgeKey();
  assert.strictEqual(r.ok, true);
  assert.strictEqual(seen[0].key, "GOOD", "要拿当前生效的 key 去验");
  assert.ok(seen[0].url.includes("api.curseforge.com"), "验的是官方 API");

  j.http = async () => ({ status: 403, text: "" });
  r = await j.validateCurseforgeKey();
  assert.strictEqual(r.ok, false);
  assert.ok(r.message.includes("403"));

  j.http = async () => { throw new Error("network down"); };
  r = await j.validateCurseforgeKey();
  assert.strictEqual(r.ok, false);
  assert.ok(r.message.includes("连不上"), "网络错误不该把异常抛出去");

  const k = new Plugin();
  k.settings = { curseforgeSecretName: "", curseforgeKey: "" };
  k.app = {};
  let hits = 0;
  k.http = async () => { hits++; return { status: 200, text: "{}" }; };
  r = await k.validateCurseforgeKey();
  assert.strictEqual(r.ok, false);
  assert.strictEqual(hits, 0, "没 key 就别发请求");

  console.log("钥匙串接入测试全过 ✓");
})().catch((e) => {
  console.error("FAIL", e.message);
  process.exit(1);
});
