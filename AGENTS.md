# AGENTS.md · KwinkLibrary 项目开发规则

> 上级 [`../AGENTS.md`](../AGENTS.md) 是项目群统一规则，**全部适用，本文不重复抄写**。
> 本文只写三件事：① 本项目的事实（镜像名、目录落点、入口）；② 上级规则在本项目的落地差异；
> ③ 本项目当前的未定项。
> 冲突时以**上级第 0 条元铁律**为准。

---

## 0. 铁律 0 在本项目的具体含义

「不许猜」在这里不是口号，而是三个具体禁止：

1. **不许凭记忆描述 CWA / calibre-web 的代码。** 说某个函数在哪、做什么，必须先 `git checkout <CWA_REF>`
   再 `Read` 真实文件，并给出文件路径；给不出就是猜，撤回重查。
2. **不许把「镜像能起、页面能开」当成「功能可用」。** 本项目最容易假通过的是「自动入库」：
   容器 healthy、接口全 200、日志无错，但用户丢进去的书根本没进库（`inotify` 没触发 / 挂在空目录上）。
   判定功能可用必须看到「书出现在书库里」这一条实证。
3. **不许凭印象写路径与端口。** `TRIM_*` 变量、data-share 真实宿主路径、容器内路径与监听端口，
   一律以真机/实测输出为准，并写进代码注释（「规范写的 vs 实测的」都要留）。

---

## 1. 本项目事实

| 项 | 值 |
|---|---|
| 应用包名 | `kwinklibrary`（`fpk/manifest` 的 `appname`） |
| 镜像 | **`kwink/kwinklibrary`**（Docker Hub） |
| 镜像架构 | **`linux/amd64` + `linux/arm64`，必须双架构**，缺一个视为未发布 |
| 镜像 tag | 与应用版本强绑定（`<版本>` 与 `latest` 同一 index digest） |
| 基线 | Calibre-Web-Automated，**锁定具体 tag**（`CWA_REF`），不用分支、不用 `latest` |
| fpk 产物 | `releases/<app>_<version>_<platform>_<YYYYMMDD>[_n].fpk` |
| 源码许可 | 整体 GPL-3.0-or-later（见 [`docs/合规与许可.md`](docs/合规与许可.md)） |

目录落点（**已决策，不得随手改**，理由见 [`docs/开发文档.md`](docs/开发文档.md) §2）：

| 目录 | 落点 |
|---|---|
| 书库、自动入库 | data-share 共享目录（`TRIM_DATA_SHARE_PATHS` 第一项解析真实路径） |
| 配置与运行数据 | `${TRIM_PKGVAR}` |
| **绝不用** `${TRIM_APPDEST}/share` 当 data-share 挂载源 | 那是安装目录里的空壳（真机实测过，挂错会「healthy 但什么都扫不到」） |

---

## 2. 镜像规则（上级铁律 0-K 落地）

- **构建与推送分离**：分架构 `buildx build --load` → 本机 `docker push :<版本>-<arch>` →
  `buildx imagetools create` 合成 `<版本>` 与 `latest`。**不让 buildkit 直接 `--push`**
  （项目群实测：本机会挂在最后一步，DNS/IPv6 与鉴权层都可能失败）。
- **推完必须回读**：`docker buildx imagetools inspect` 或 `docker manifest inspect` 断言两个架构都在，
  且 `<版本>` 与 `latest` 的 index digest 一致；必要时 `docker pull` 比对 RepoDigest。
- **任一架构失败即整次失败**：如实报告「哪个架构成了、哪个没成、原始错误、退出码」，
  **禁止**因为 amd64 成功就说镜像已发布；**禁止**只推单架构却按双架构对外声明。
- **禁止覆盖已发布 tag**（需覆盖必须显式开关），**禁止 `latest` 指向残缺镜像**。
- **令牌**只从环境变量 / 用户级令牌文件 / 本机 `docker login` 凭据读，绝不进仓库、文档、提交记录、日志。
- **builder 固定 `fn-push`（2026-12-21 定稿）**：本机只此一个 docker-container builder，同时构建
  `linux/amd64` + `linux/arm64`；本项目手工流程也一律写 `--builder fn-push`。
  **不要再按项目或架构新建 builder**。它的 `buildkitd.toml` 含 `[dns] nameservers`
  （223.5.5.5 / 119.29.29.29 / 180.76.76.76）与 docker.io mirrors（docker.fnnas.com / docker.1ms.run），
  **创建时固化 —— 改配置只能 `docker buildx rm fn-push` 后按新配置重建**。
- **构建必须 `--network host`**：本项目构建期要 `apt-get install patch`，不加会因 buildkit 容器网络差失败（实测踩过）。
- **合成 index + 回读验证通过后删本地中间镜像** `:<版本>-amd64` / `:<版本>-arm64`
  （曾把 Docker 数据盘顶到 89.83GB，清理后降到 17.30GB）；**只删本机，远端分架构 tag 保留**；
  删前先判断镜像存在，不得因不存在而报错退出。手工流程见 `image/README.md` 第 ⑤ 步。
- 构建脚本未落地前（当前状态），手工执行上述流程，并在交付说明里如实写明每一步的实际输出结论。

---

## 3. 产物落点（上级铁律 0-E 落地）

- **唯一落点 = `releases/`**：`.fpk`、`docker save` 的 `.tar`/`.oci.tar`、源码包 `*_src.tar.gz`。
- `image/` 与 `fpk/` 里**只放构建输入**（Dockerfile、补丁、manifest、脚本），不出现最终包。
- **移动而非复制**；命名带版本 + 日期，同日同版本追加 `_n`，绝不覆盖。
- 每次构建向 `releases/build-log.json` 追加记录；`releases/` 只留最新版本（旧包清理，元数据不删）。
- `.gitignore` 必须放行 `releases/` 下的成品包 —— 盘上有、git 里没有 = 等于没留档。

---

## 4. 发布链路（上级 0-F / 0-G / 0-H / 0-K 落地）

一次发版必须齐四样，缺一不可：

```
镜像双架构推到 Docker Hub  →  fpk 构建并归档 releases/
  →  commit + 注解 tag v<版本>  →  推 tag 到所有远端
  →  三平台发行版上传附件（.fpk + 源码包）
```

- 发布前必须 `--dry-run` 预演；发布后必须**匿名**读回元数据 + **匿名**下载附件比对 sha256 + 重跑验证幂等。
- 某平台缺令牌 → 明确报告「哪几个发了、哪几个没发」，**不得**说成「三平台已发布」。
- 一键发布脚本（`scripts/release.mjs`）本项目**尚未创建**；在就绪前按上表手工执行，
  脚本落地时按项目群统一入口补齐，不另造一套。

---

## 5. 文档同步（上级 0-D 落地）

- `README.md` 的「更新说明」是独立章节、靠前，每条写「改了什么 + 为什么」，未发版标「未发布」。
- `manifest.changelog` 与该节必须一致：manifest 写用户视角一句话，README 写完整要点。
- **用户侧内容只在 `README.md` 维护**（安装、首次配置、共享目录、放书入库、备份、排障、报问题），
  `docs/` 下不再单独出用户文档；`docs/开发文档.md` 只放开发/构建/发版内容。
- **`CWA_REF` 变更、容器内路径/端口、环境变量名**这类对外契约，除更新说明外必须同步
  `docs/开发文档.md` 与 `README.md` 的对应章节。
- 文档里凡未实测的内容一律标 `TODO` + 待定原因，**不许用「通常如此」代填**。

---

## 6. 已定项与待验证项

### 6.1 已定项（2026-12-20 定稿，不得随手改）

| # | 项 | 结论 |
|---|---|---|
| 1 | 入口形态 | 先用 `service_port` 直连，**暂不做统一网关反代**；待实测确认 calibre-web 支持子路径后再切网关形态 |
| 2 | data-share 共享名 | **定死**：`kwinklibrary/books` 放书库，`kwinklibrary/ingest` 放自动入库目录，不预留改名 |
| 3 | 入库后源文件 | **入库确认后删除源文件，且不留备份**（`auto_backup_imports` 默认 0）。实现约束：必须先确认书已写进 Calibre 数据库（`calibredb add` 成功返回）再删；未确认成功时源文件保留在 ingest 里。2026-12-20 用户拍板覆盖了此前「保留源文件」的写法 |
| 4 | 分发范围 | 只发发行版，**暂不上架飞牛应用中心**；待真机跑顺、图标与截图定稿后再议 |
| 5 | `CWA_REF` | **锁定 `v4.0.8`**（双架构，index digest `sha256:5e00373854247750cc3e4479b492ae09293ff5e06ed10177f226634d97888679`）；不用分支、不用 `latest` |

### 6.2 待验证项（实测确认后才能写成结论）

| # | 待验证 | 怎么算确认 |
|---|---|---|
| 1 | ~~基线 CWA 的自动入库对待入库文件是搬走（move）还是复制（copy）~~ **已确认** | 对着 `v4.0.8` 读真实代码：`scripts/ingest_processor.py` 的 `add_book_to_library()` 先用 `shutil.copy2` 复制到 staging 入库，`finally` 里由 `delete_current_file()` 用 `os.remove` **删除 ingest 里的原文件**（不是搬走也不是保留）。容器实测一致：投书后 ingest 目录清空、书出现在书库。**本项目据此改为「确认入库后删除、不留备份」** |


其余技术细节（补丁怎么拆、路由叫什么、日志打在哪、变量命名）属实现细节，直接做。

---

## 6. 飞牛 docker 项目机制（2026-12-22 真机实测，后续开发必须遵守）

这九条全部来自 192.168.31.204 的实测，不是推断。凡涉及挂载/端口/入口的改动，先对照这里。

1. **容器只在安装那一刻创建**：`appcenter-cli start` 执行的是 `docker compose start <service>`，
   没有容器时报 `service "calibre-web" has no container to start`（错误码 12005），**永不重建**。
   实测：容器 `Created=15:31:19`，`install_callback` 15:31:32 才写文件 —— 差 13 秒，写文件必输。
2. **平台不读 compose 同目录的 `.env`**：0.1.4 已把 `.env` 写对位置，平台那次 up 仍渲染成默认值。
3. **平台不继承生命周期脚本的 `export`**：脚本里 `export KWINK_*_HOST_DIR` 对平台那次 compose 无效。
4. **`install_init` 是最早的钩子，能拿到向导值，但那时包文件还没落地**（实测 `未找到 compose 目录`）；
   派生「后台看守」轮询等文件出现再改写同样输（实测仍晚 10 秒）。不要在这条路上再试。
5. **正解是 `config/privilege` 的 `join-groups: ["docker"]`**（本机 kwinkguide/kwinklineup 同款）：
   包用户拿到 docker 权限后，回调里 `docker compose -p kwinklibrary up -d --force-recreate` 一次即可生效。
   `config/privilege` **没有 per-script run-as**，只有整包级，所以最小权限就是 join-groups，不要上 root。
   `docker.sock` 是 `root:docker 660`；用户不在组内时报 `permission denied`。
6. **回调里必须先 `cd /tmp`**：脚本默认 cwd 不可读时 compose 会报
   `error in parsing "compose-spec.json": stat .: permission denied`。
7. **包里的 `app/` 会被平铺到安装目录根**：`app/docker` → `<APPDEST>/docker`、`app/ui` → `<APPDEST>/ui`；
   而 `cmd/` 实际跑在 `/var/apps/<app>/cmd`，其 `../docker` **不存在** —— 定位 compose 只能用 `${TRIM_APPDEST}/docker`。
8. **应用详情「存储位置」是只读的**，不能靠用户改那三行来换挂载。
9. **入口不能用 `iframe`**：calibre-web 返回 `X-Frame-Options: SAMEORIGIN` + CSP `default-src 'self'`，
   飞牛桌面 iframe 打开必然白屏。用 `app/ui/config` 的 `"type": "url"`（浏览器新标签页），
   并在向导里写清地址必须带 `:39233`（实测 80 端口无监听 → 浏览器报「拒绝连接」）。

## 7. 关于与仓库地址

| 项目 | 用途 | 地址 |
|---|---|---|
| 官网 | 项目对外主页 | <https://blog.kwink.cn> |
| Gitee 仓库 | 主远端 | `git@gitee.com:cool_fashion_palace_2514978304/kwinklibrary.git`（已公开；v0.1.2 发行版两个附件匿名 sha256 比对通过） |
| GitCode 仓库 | 镜像远端 | `git@gitcode.com:qq_38832318/kwinklibrary.git`（公开；发行版已建，平台无附件上传 API，fpk 需网页端补传） |
| GitHub 仓库 | 镜像远端 | `git@github.com:sprout-cooler/kwinklibrary.git`（公开；默认分支 master；v0.1.2 发行版两个附件匿名 sha256 比对通过） |

> 以 `git remote -v` 为唯一事实来源；remote URL 绝不含明文 token（一律 SSH）。

---

*规则来源：上级 `E:\Project\FN\AGENTS.md` + `fnos-app-sync-expert` 专家包。三者不得漂移。*
