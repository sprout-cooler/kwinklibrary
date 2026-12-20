#!/usr/bin/env node
/**
 * build-fpk.js —— 用项目内便携 fnpack 打包 kwinklibrary 的 .fpk
 *
 * 包目录 = 仓库下的 `fpk/`（manifest / config / cmd / app 同级）；产物归档到仓库根 `releases/`。
 *
 * 用法：
 *   node scripts/build-fpk.js                    # 自动递增 patch 版本
 *   node scripts/build-fpk.js --set-version 0.1.0
 *   node scripts/build-fpk.js --bump minor
 *   node scripts/build-fpk.js --message "修复入库"  # 写进构建记录
 *   node scripts/build-fpk.js --tag              # 构建成功后打注解 tag v<版本>
 *   node scripts/build-fpk.js --unpack <x.fpk>   # 只解包检查
 *
 * 强制约定（沿用项目群统一规则）：
 *   1. 每次打包自动递增 manifest.version，禁止覆盖已有版本的 fpk；
 *   2. 产物命名为 <appname>_<version>_<platform>_<YYYYMMDD>[_n].fpk，只新增不覆盖；
 *   3. 每次构建追加 releases/build-log.json；
 *   4. 版本号与 Git tag v<版本> 强绑定，tag 已存在则报错退出且不消耗版本号。
 */

const fs = require("fs");
const path = require("path");
const { execFileSync, spawnSync } = require("child_process");

const ROOT = path.join(__dirname, "..");
const PACK_DIR = "fpk";
const IS_WIN = process.platform === "win32";
const FNPACK = path.join(ROOT, ".tools", IS_WIN ? "fnpack.exe" : "fnpack");

function fail(msg) {
  console.error(`❌ ${msg}`);
  process.exit(1);
}

function requireFnpack() {
  if (!fs.existsSync(FNPACK)) {
    fail(`找不到便携 fnpack：${FNPACK}\n   把对应平台的 fnpack 可执行文件放到 .tools/ 目录`);
  }
  if (!IS_WIN) {
    try { fs.chmodSync(FNPACK, 0o755); } catch { /* 只读挂载忽略 */ }
  }
  return path.resolve(FNPACK);
}

function readManifestField(dir, field) {
  const mf = path.join(dir, "manifest");
  if (!fs.existsSync(mf)) return null;
  for (const line of fs.readFileSync(mf, "utf8").split(/\r?\n/)) {
    const m = line.match(new RegExp(`^\\s*${field}\\s*=\\s*(.+?)\\s*$`, "i"));
    if (m) return m[1];
  }
  return null;
}

function parseVersion(v) {
  const m = String(v || "").match(/^v?(\d+)\.(\d+)\.(\d+)/);
  return m ? { major: +m[1], minor: +m[2], patch: +m[3] } : null;
}

function formatVersion({ major, minor, patch }) {
  return `${major}.${minor}.${patch}`;
}

function planBump(manifestPath, level) {
  const oldV = readManifestField(path.dirname(manifestPath), "version");
  const cur = parseVersion(oldV);
  if (!cur) fail(`无法解析 manifest.version: ${oldV}（应为 x.y.z）`);
  let next;
  if (level === "major") next = { major: cur.major + 1, minor: 0, patch: 0 };
  else if (level === "minor") next = { major: cur.major, minor: cur.minor + 1, patch: 0 };
  else next = { major: cur.major, minor: cur.minor, patch: cur.patch + 1 };
  return { oldV, newV: formatVersion(next) };
}

function planSetVersion(manifestPath, target) {
  const t = parseVersion(target);
  if (!t) fail(`--set-version 非法：${target}（应为 x.y.z）`);
  const oldV = readManifestField(path.dirname(manifestPath), "version");
  const cur = parseVersion(oldV);
  if (cur) {
    const cmp = t.major !== cur.major ? t.major - cur.major
      : t.minor !== cur.minor ? t.minor - cur.minor
      : t.patch - cur.patch;
    if (cmp < 0) fail(`--set-version ${target} 低于当前版本 ${oldV}，禁止回退（会复用旧版本号）`);
  }
  return { oldV, newV: formatVersion(t) };
}

function writeManifestVersion(manifestPath, newV) {
  const lines = fs.readFileSync(manifestPath, "utf8").split(/\r?\n/);
  const idx = lines.findIndex((l) => /^\s*version\s*=/i.test(l));
  if (idx === -1) fail("manifest 缺少 version 字段，无法写回版本号");
  lines[idx] = lines[idx].replace(/^(\s*version\s*=\s*)(.+?)(\s*)$/i, (_m, p1, _p2, p3) => p1 + newV + p3);
  fs.writeFileSync(manifestPath, lines.join("\n"));
}

/**
 * 版本号同步进 compose 的 image 标签。
 *
 * ⚠️ 必须有版本化标签：fnOS 升级时若本地已存在同名镜像，Docker 会直接复用旧镜像，
 *    表现为「装了新版但还是旧行为」。标签带版本后每版都是新标签，天然避开旧缓存。
 */
function syncComposeImageTag(packDir, version) {
  const composePath = path.join(packDir, "app/docker/docker-compose.yaml");
  if (!fs.existsSync(composePath)) return;
  const original = fs.readFileSync(composePath, "utf8");
  const updated = original
    .replace(/(\n\s*image:\s*kwink\/kwinklibrary:)\$\{IMAGE_TAG:-[^}]+\}/, `$1${version}`)
    .replace(/(\n\s*image:\s*kwink\/kwinklibrary:)\S+/, `$1${version}`);
  if (updated === original) {
    const m = /\n\s*image:\s*kwink\/kwinklibrary:(\S+)/.exec(original);
    if (m && m[1] !== version) {
      fail(`compose image 标签为 ${m[1]}，与 manifest ${version} 不同且无法自动同步`);
    }
    return;
  }
  fs.writeFileSync(composePath, updated, "utf8");
  console.log(`🏷️  compose image 标签已同步为: kwink/kwinklibrary:${version}`);
}

/** 编码清洗：fnOS 跑在 Linux，交给它的文本必须是 UTF-8 无 BOM + LF。 */
const TEXT_EXT = new Set(["", ".sh", ".yaml", ".yml", ".json", ".md", ".txt", ".ini", ".js"]);
function normalizeTextFiles(dir) {
  let fixed = 0;
  const walk = (d) => {
    for (const entry of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, entry.name);
      if (entry.isDirectory()) { walk(p); continue; }
      if (!TEXT_EXT.has(path.extname(entry.name).toLowerCase())) continue;
      const buf = fs.readFileSync(p);
      let text = buf.toString("utf8");
      const before = text;
      if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
      text = text.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
      if (text === before) continue;
      fs.writeFileSync(p, text, "utf8");
      const check = fs.readFileSync(p);
      if (check.includes(0x0d)) fail(`回读校验失败（仍有 CR）: ${path.relative(ROOT, p)}`);
      fixed++;
    }
  };
  walk(dir);
  if (fixed) console.log(`🧽 编码清洗: 修正 ${fixed} 个文件的 BOM/CRLF → 无 BOM + LF`);
}

/**
 * compose 变量插值门禁。
 * compose 只支持 ${VAR} 与 ${VAR:-default}；bash 的 ${VAR%%:*} / ${VAR#*} 会让
 * fnOS 安装时报 invalid interpolation format —— 这类错误 fnpack 的结构校验查不出来，
 * 只能等用户点安装才炸，所以打包期静态拦。
 */
function checkComposeInterpolation(dir) {
  const rel = "app/docker/docker-compose.yaml";
  const p = path.join(dir, rel);
  if (!fs.existsSync(p)) return;
  const problems = [];
  fs.readFileSync(p, "utf8").split(/\r?\n/).forEach((line, i) => {
    if (/^\s*#/.test(line)) return;
    const m = /\$\{[A-Za-z_][A-Za-z0-9_]*[%#][^}]*\}/.exec(line);
    if (m) problems.push(`${rel}:${i + 1}  ${m[0]}  →  ${line.trim()}`);
  });
  if (problems.length) {
    console.error("❌ compose 里存在 bash 专属参数展开，fnOS 安装会报 invalid interpolation format：");
    problems.forEach((x) => console.error(`   ${x}`));
    fail("请改用 ${VAR:-默认值} 形式");
  }
  console.log("🔍 compose 插值检查通过（无 bash 专属语法）");
}

/**
 * 数据目录挂载门禁（项目群真机踩过的坑）。
 *   ⚠️ 挂 ${TRIM_APPDEST}/share 会挂到安装目录里的空壳上：
 *      容器 healthy、页面能开、接口全 200，但往 ingest 投书毫无反应。
 *   同时禁止在生命周期脚本里 mkdir 平台托管的共享目录（会造空壳遮住真目录）。
 */
function checkDataDirs(dir) {
  const problems = [];
  const composePath = path.join(dir, "app/docker/docker-compose.yaml");
  if (fs.existsSync(composePath)) {
    for (const line of fs.readFileSync(composePath, "utf8").split(/\r?\n/)) {
      if (!line.trim().startsWith("-") || !line.includes(":/")) continue;
      if (/\$\{TRIM_APPDEST\}\/share/.test(line)) {
        problems.push(`compose 把 \${TRIM_APPDEST}/share 当数据挂载源（空壳）：${line.trim()}`);
      }
    }
    const text = fs.readFileSync(composePath, "utf8");
    for (const must of ["/calibre-library", "/cwa-book-ingest", "/config"]) {
      if (!text.includes(must)) problems.push(`compose 未挂载 ${must}（基线镜像的固定容器内路径）`);
    }
  }
  for (const script of ["cmd/install_callback", "cmd/upgrade_callback", "cmd/config_callback", "cmd/main"]) {
    const p = path.join(dir, script);
    if (!fs.existsSync(p)) continue;
    fs.readFileSync(p, "utf8").split(/\r?\n/).forEach((line, i) => {
      const t = line.trim();
      if (t.startsWith("#") || !/\bmkdir\b/.test(t)) return;
      // 只禁止在【平台托管位置】造目录（空壳会遮住真实共享目录）；
      // 在 ${TRIM_PKGVAR} 下自建是允许的 —— 那是应用私有目录，也是「什么都不填也能用」的兜底。
      if (t.includes("@appshare") || t.includes("TRIM_APPDEST}/share") || /\/vol\d/.test(t)) {
        problems.push(`${script}:${i + 1} 在平台托管位置 mkdir（会造空壳遮住真实共享目录）：${t}`);
      }
    });
  }
  if (problems.length) {
    console.error("❌ 数据目录配置有问题：");
    problems.forEach((x) => console.error(`   - ${x}`));
    fail("挂错时表现为「投书没反应」而容器一切正常，必须在打包前拦下");
  }
  console.log("🔍 数据目录挂载检查通过（未挂 APPDEST/share，三个容器内路径齐备）");
}

/**
 * 向导表单门禁。
 *   平台把向导字段变成【不带 TRIM_ 前缀】的环境变量（开发者文档「向导变量」），
 *   所以字段名就是对外契约：cmd 脚本里用到的 kwink_* 变量必须在这里有对应字段，
 *   否则「用户填了但不生效」这种错 fnpack 的结构校验查不出来，只能装机后才发现。
 *   wizard/ 目录本身必须存在（fnpack 校验），且不能是空目录（空目录过不了 git/fnpack）。
 */
function checkWizard(dir) {
  const wdir = path.join(dir, "wizard");
  if (!fs.existsSync(wdir)) fail("缺少 wizard/ 目录（fnpack 结构校验要求）");
  const files = fs.readdirSync(wdir).filter((f) => fs.statSync(path.join(wdir, f)).isFile());
  if (!files.length) fail("wizard/ 是空目录：平台要求该目录存在，空目录会被 git/fnpack 丢掉");

  const fields = new Set();
  for (const name of files) {
    let data;
    try {
      data = JSON.parse(fs.readFileSync(path.join(wdir, name), "utf8"));
    } catch (e) {
      fail(`wizard/${name} 不是合法 JSON（安装时表单会直接报错）：${e.message}`);
    }
    if (!Array.isArray(data) || !data.length) {
      fail(`wizard/${name} 必须是非空 JSON 数组，元素形如 {stepTitle, items[]}`);
    }
    data.forEach((step, si) => {
      if (!step || typeof step.stepTitle !== "string" || !Array.isArray(step.items)) {
        fail(`wizard/${name} 第 ${si + 1} 步缺 stepTitle 或 items`);
      }
      step.items.forEach((it, ii) => {
        const where = `wizard/${name} 第 ${si + 1} 步第 ${ii + 1} 项`;
        if (!it || typeof it.type !== "string") fail(`${where} 缺 type`);
        if (it.type === "tips") {
          if (!it.helpText) fail(`${where} type=tips 必须用 helpText（实测字段名）`);
          return;
        }
        if (!it.field) fail(`${where} 缺 field（字段名会变成环境变量名）`);
        fields.add(it.field);
      });
    });
  }

  const referenced = new Set();
  for (const script of ["cmd/main", "cmd/install_callback", "cmd/config_callback"]) {
    const p = path.join(dir, script);
    if (!fs.existsSync(p)) continue;
    for (const m of fs.readFileSync(p, "utf8").matchAll(/kwink_[a-z0-9_]+/g)) referenced.add(m[0]);
  }
  const missing = [...referenced].filter((v) => !fields.has(v));
  if (missing.length) {
    fail(`cmd 脚本引用了向导里没有的变量：${missing.join(", ")}（向导字段名 = 环境变量名，填了才会生效）`);
  }
  console.log(`🔍 向导表单检查通过（${files.join(", ")}；字段: ${[...fields].sort().join(", ") || "无"}）`);
}

/** 包目录里只允许出现构建输入；残留的 .fpk / .tgz 会让「哪份才是最新」变成双真相源。 */
function checkPackDirClean(dir) {
  const leftover = fs.readdirSync(dir).filter((f) => f.endsWith(".fpk") || f.endsWith(".tgz"));
  if (leftover.length) fail(`包目录里残留打包产物，请先清理：${leftover.join(", ")}`);
}

function releasesDir() {
  return path.join(ROOT, "releases");
}

function archiveToReleases(packDir, fpkPath) {
  const releases = releasesDir();
  fs.mkdirSync(releases, { recursive: true });
  const appname = readManifestField(packDir, "appname") || "app";
  const version = readManifestField(packDir, "version") || "0.0.0";
  const m = path.basename(fpkPath).match(/_(x86|arm|all)(?:_|\.)/i);
  const platform = m ? m[1].toLowerCase() : "all";
  const date = new Date().toISOString().slice(0, 10).replace(/-/g, "");

  let dst = path.join(releases, `${appname}_${version}_${platform}_${date}.fpk`);
  let n = 1;
  while (fs.existsSync(dst)) {
    dst = path.join(releases, `${appname}_${version}_${platform}_${date}_${n++}.fpk`);
  }
  // 移动优先（同卷零拷贝）；跨设备退回复制后删源 —— 原处绝不留残骸
  try {
    fs.renameSync(fpkPath, dst);
  } catch {
    fs.copyFileSync(fpkPath, dst);
    fs.rmSync(fpkPath, { force: true });
  }
  console.log(`📦 已归档到 releases/（移动，不留残骸）: ${path.basename(dst)}`);
  return dst;
}

function appendBuildLog(packDir, { fpkFile, note }) {
  const releases = releasesDir();
  const logPath = path.join(releases, "build-log.json");
  let log = [];
  if (fs.existsSync(logPath)) {
    try { log = JSON.parse(fs.readFileSync(logPath, "utf8")); } catch { log = []; }
  }
  let commit = null;
  try {
    commit = execFileSync("git", ["rev-parse", "--short", "HEAD"], {
      cwd: ROOT, stdio: ["ignore", "pipe", "ignore"],
    }).toString().trim();
  } catch { /* 非 git 仓库忽略 */ }

  log.push({
    ts: new Date().toISOString(),
    appname: readManifestField(packDir, "appname"),
    version: readManifestField(packDir, "version"),
    platform: "all",
    fpk: path.basename(fpkFile),
    cwa_ref: "v4.0.8",
    commit,
    note: note || "",
  });
  fs.writeFileSync(logPath, JSON.stringify(log, null, 2) + "\n");
  console.log(`📝 已写入构建记录: releases/build-log.json`);
}

function gitTagExists(tag) {
  try {
    return execFileSync("git", ["tag", "--list", tag], {
      cwd: ROOT, stdio: ["ignore", "pipe", "ignore"],
    }).toString().trim().length > 0;
  } catch {
    return false;
  }
}

function unpack(fpkPath) {
  const fpk = path.resolve(ROOT, fpkPath);
  if (!fs.existsSync(fpk)) fail(`找不到 fpk：${fpk}`);
  const outDir = path.join(path.dirname(fpk), `${path.basename(fpk)}.unpacked`);
  fs.rmSync(outDir, { recursive: true, force: true });
  fs.mkdirSync(outDir, { recursive: true });
  execFileSync("tar", ["-xzf", fpk, "-C", outDir], { stdio: "inherit" });
  const inner = fs.readdirSync(outDir).filter((f) => f.endsWith(".tgz"));
  if (!inner.length) console.warn("⚠️  外层未发现 .tgz（可能不是标准 fpk）");
  for (const name of inner) {
    const innerDir = path.join(outDir, name.replace(/\.tgz$/, ""));
    fs.mkdirSync(innerDir, { recursive: true });
    execFileSync("tar", ["-xzf", path.join(outDir, name), "-C", innerDir], { stdio: "inherit" });
  }
  console.log(`✅ 解包完成: ${outDir}`);
}

function parseArgs(argv) {
  const opts = { bump: "patch", setVersion: null, note: "", unpack: null, tag: false };
  const consumed = new Set();
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--unpack") { opts.unpack = argv[i + 1]; consumed.add(i); consumed.add(i + 1); }
    else if (a === "--bump") { opts.bump = (argv[i + 1] || "patch").toLowerCase(); consumed.add(i); consumed.add(i + 1); }
    else if (a === "--set-version") { opts.setVersion = argv[i + 1]; consumed.add(i); consumed.add(i + 1); }
    else if (a === "--message") { opts.note = argv[i + 1] || ""; consumed.add(i); consumed.add(i + 1); }
    else if (a === "--tag") { opts.tag = true; }
  }
  if (!["major", "minor", "patch"].includes(opts.bump)) fail(`--bump 取值非法：${opts.bump}`);
  return opts;
}

function build(opts) {
  const dir = path.resolve(ROOT, PACK_DIR);
  if (!fs.existsSync(dir)) fail(`包目录不存在：${dir}`);
  const manifestPath = path.join(dir, "manifest");
  if (!fs.existsSync(manifestPath)) fail("找不到 manifest，无法递增版本号");

  // 1) 先算并校验新版本（不写盘），版本号与 tag 强绑定
  const plan = opts.setVersion ? planSetVersion(manifestPath, opts.setVersion) : planBump(manifestPath, opts.bump);
  const tag = `v${plan.newV}`;
  if (gitTagExists(tag)) {
    fail(`Git 已存在 tag ${tag} —— 该版本发过，版本号禁止复用。请换更高版本。`);
  }

  // 2) 校验通过才写回，失败构建不消耗版本号
  writeManifestVersion(manifestPath, plan.newV);
  console.log(`🔖 版本号 ${plan.oldV} → ${plan.newV}（已写回 manifest）`);
  syncComposeImageTag(dir, plan.newV);

  // 3) 打包期门禁
  requireFnpack();
  checkPackDirClean(dir);
  checkComposeInterpolation(dir);
  checkDataDirs(dir);
  checkWizard(dir);
  normalizeTextFiles(dir);

  console.log(`🔨 fnpack 打包: ${dir}`);
  try {
    const out = execFileSync(FNPACK, ["build", "--directory", dir], { encoding: "utf8" });
    process.stdout.write(out);
  } catch (e) {
    const detail = [e.stdout, e.stderr].filter(Boolean).join("\n").trim();
    console.error(detail || String(e.message).split("\n")[0]);
    fail("fnpack build 失败");
  }

  // 4) 找产物（fnpack 可能落在包目录或其上级）
  const pick = (d) => (fs.existsSync(d) ? fs.readdirSync(d).filter((f) => f.endsWith(".fpk")) : []);
  let candidates = pick(dir).map((f) => path.join(dir, f));
  if (!candidates.length) candidates = pick(ROOT).map((f) => path.join(ROOT, f));
  if (!candidates.length) fail("没找到构建产物 .fpk");
  candidates.sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs);
  const produced = candidates[0];
  console.log(`\n✅ 产物: ${produced} (${(fs.statSync(produced).size / 1024).toFixed(1)} KB)`);

  // 5) 归档 + 构建记录
  const dst = archiveToReleases(dir, produced);
  appendBuildLog(dir, { fpkFile: dst, note: opts.note });

  // 6) 包目录里若还有残留（另一份 .fpk），清掉避免双真相源
  for (const f of pick(dir)) fs.rmSync(path.join(dir, f), { force: true });
  for (const f of pick(ROOT)) fs.rmSync(path.join(ROOT, f), { force: true });

  const version = readManifestField(dir, "version");
  console.log(`\n🗄️  留档与发版（产物已在 releases/，勿再复制）:`);
  console.log(`   git add releases/ && git commit -m "v${version}: <本次改动>"`);
  console.log(`   git tag -a v${version} -m "release v${version}"`);
  console.log(`   node scripts/build-fpk.js --unpack releases/${path.basename(dst)}   # 解包核对目录树`);

  if (opts.tag) {
    try {
      execFileSync("git", ["tag", "-a", tag, "-m", `release ${tag} (fpk: ${path.basename(dst)})`], {
        cwd: ROOT, stdio: "ignore",
      });
      console.log(`🏷️  已打 tag: ${tag}`);
    } catch (e) {
      console.error(`⚠️  打 tag 失败（不影响已产出的 fpk）: ${String(e.message).split("\n")[0]}`);
    }
  }
}

const opts = parseArgs(process.argv.slice(2));
if (opts.unpack) unpack(opts.unpack);
else build(opts);
