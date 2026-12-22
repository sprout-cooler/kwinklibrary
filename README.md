<div align="center">

# KwinkLibrary

**扔进去就入库，入库就转格式 —— 飞牛 fnOS 上的自建电子书库**

`应用 0.1.4` · `镜像 kwink/kwinklibrary:0.1.4` · `基线 Calibre-Web-Automated v4.0.8`

</div>

> ### 非官方声明（请先读）
>
> KwinkLibrary 是**第三方二创打包**，与 **calibre-web**、**Calibre-Web-Automated（CWA）**、
> **LinuxServer.io**、**calibre** 的官方团队**均无隶属、合作或背书关系**，也未获得任何一方的官方认证。
>
> - 本项目不是上述任何项目的官方发行版，名称与图标为自有，**未使用 calibre 官方素材**；
> - 文中出现的上游项目名仅用于**说明来源与许可**（描述性使用），不构成商标授权；
> - 上游项目的缺陷与上游团队无关，本项目对补丁引入的任何问题自行负责；
> - 许可与义务见 [`docs/合规与许可.md`](docs/合规与许可.md)。

---

## 更新说明

本节记录**产品版本**的变更要点；与 `manifest` 的 `changelog` 字段、`releases/build-log.json` 保持一致。
未发版的改动标「未发布」，不凭空编版本号。

| 版本 | 日期 | 变更要点 |
|---|---|---|
| 0.1.5 | 2026-12-22 | **修「安装时填的目录不生效」，机制已用真机时序查实**：平台**先建容器、再跑安装回调**（实测容器 15:31:19 创建，回调 15:31:32 才写文件），所以此前的 `.env` / export 方案永远慢一步；`appcenter-cli start` 也只做 `docker compose start`，从不重建容器。改法：`config/privilege` 加 `join-groups:["docker"]`（最小权限，不用 root），安装/配置/升级回调把向导路径写成 compose 字面量后主动 `docker compose up -d --force-recreate` 重建容器。真机端到端已验证：向导填 `/vol3/1000/books/verify-e` → `docker inspect` 的 Mounts 就是该目录 → 投书 60 秒内入库（`metadata.db` books=1，ingest 清空）。**老机器**若包用户还没拿到 docker 组，日志会明确写「无 docker 权限（用户未在 docker 组）」而非静默失败，重装或重启应用一次即可。 |
| 0.1.4 | 2026-12-21 | **修 0.1.3 仍未生效的两件事，根因都在真机取证里查实**：① 向导目录不生效 —— 飞牛安装时把包里的 `app/` 内容**平铺**到安装目录根（compose 实际在 `<安装目录>/docker`），而 0.1.3 把 `.env` 写进了平台不读的 `<安装目录>/app/docker/`，于是挂载退回兜底默认值。现在 `cmd/main` **自动探测真的 compose 目录**，安装/升级/改配置后还会 `compose up -d --force-recreate` 主动收敛容器，不再依赖平台那次 `up` 的时序；② 向导目录不存在时**不再静默回退**：能建就建并记日志，建不出来就明确报 `ERROR` 并继续用你填的路径（失败可见，不会悄悄把书存到别处）。③ **应用入口改为浏览器新标签页打开**（`type: url`）：calibre-web 响应头带 `X-Frame-Options: SAMEORIGIN`，飞牛桌面用 iframe 打开必然白屏，这是应用自身的安全策略、不是安装问题。 |
| 0.1.3 | 2026-12-21 | **修 0.1.2 真机暴露的目录错位（会丢库的那种）**：真机取证发现飞牛自己执行 `docker compose`，`cmd/main start` 根本没被调用，脚本里 export 的目录变量传不进 compose，于是三个挂载落到相对默认值 —— 实际挂到了安装目录 `/vol2/@appcenter/kwinklibrary/docker/{config,books,ingest}`（升级换安装目录即丢库），**向导里填的目录也完全不生效**。修法：`cmd/main` 新增 `envsync`，把解析结果写进 compose 同目录的 `.env`（compose 的项目级变量来源，与调用方环境无关），安装/升级/改配置三个回调都会触发；compose 兜底默认值改为 `${KWINK_X:-${TRIM_PKGVAR}/...}`。同时把 0.1.2 误落在安装目录的数据在目标为空时**自动搬一次**（不覆盖已有数据）。另修入口说明：地址必须带 `:39233`，不带端口浏览器连 80 会显示「拒绝连接」（真机实测 80 无监听、39233 返回 302）。 |
| 0.1.2 | 2026-12-21 | **补上安装向导，并把「目录可选」做成不留坑的形式**：① 安装第一步就讲清书库 `kwinklibrary/books` 与投书口 `kwinklibrary/ingest` 的位置、投书姿势，以及「入库确认后删源文件、失败保留」，不再让用户装完自己猜目录在哪；② 第二步给两个**可留空**的输入框，想把书库/入库目录放到别的存储上时填宿主绝对路径；③ **向导不强制**：两项都留空就是默认值 —— 用共享目录；万一平台没把共享目录建出来，自动在应用私有数据目录下建 `books` / `ingest` 顶上，**装完即能投书**；④ 填了但目录不存在时只记 `WARN` 并**自动回退**，不因填错装坏；⑤ 「应用设置」里改目录后 `config_callback` 自动重建容器让新挂载生效（以前改配置不会生效）；⑥ compose 挂载默认值改为相对路径 `./config`、`./books`、`./ingest`，手工 `docker compose up` 时目录由 Docker 自动创建，不必先手工建目录；⑦ **镜像已发布到 Docker Hub**：`kwink/kwinklibrary:0.1.2` 与 `latest` 指向同一个 index digest（`sha256:a32df90e…`），`linux/amd64` + `linux/arm64` 双架构都在，安装时由平台自行拉取，不再需要先手工导镜像。 |
| 0.1.1 | 2026-12-20 | **首个对外版本，跑通「投书即入库」全链路**：① 基线锁定 **Calibre-Web-Automated `v4.0.8`**（双架构，amd64/arm64 都在），确认其 `FROM ghcr.io/linuxserver/baseimage-ubuntu:noble`，据此按合规要求换掉启动横幅与捐赠链接里的 LinuxServer.io 品牌串；② 书库与入库目录按已定共享名挂到 `kwinklibrary/books` / `kwinklibrary/ingest`，实测投书后书出现在书库；③ **入库后源文件删除且不留备份**（`auto_backup_imports` 默认改为 0），并加约束「必须确认书已写进 Calibre 数据库后才删，未确认成功则保留在 ingest 里」——这条覆盖了立项时「保留源文件」的旧写法，理由见下；④ 豆瓣修复落地：封面服务端补 `Referer`（实测同一张图不带 Referer 418、带则 200）、检索改 `subject_suggest`、纯 ISBN 走 `/isbn/` 直查、失败按「网络错误/上游非 2xx/解析失败/无结果」分类记日志。 |
| 0.1.0（未发布） | 2026-12-20 | 内部构建，未对外：包体缺 `wizard/` 目录，被打包门禁拦下，版本号作废。正式对外从 0.1.1 起。 |
| 立项 | 2026-12-20 | **项目立项，只落文档与目录骨架**：① 路线定为「自建镜像 + amd64/arm64 双架构推送 + 源码公开」，基线选 CWA 而非原版 calibre-web；② 定下三个数据目录的落点（书库与自动入库目录走 data-share 共享，配置与运行数据走 `TRIM_PKGVAR`），理由见开发文档；③ 豆瓣 provider 补丁方案与逐文件改动清单定稿；④ 合规义务落点写清。 |

> **关于「入库后源文件怎么办」（0.1.1 定，覆盖立项时的写法）**
>
> 立项时定的是「保留源文件、默认不删除」。对着 `v4.0.8` 读真实代码 + 容器实测后，基线的实际行为是：
> `scripts/ingest_processor.py` 先把文件 `shutil.copy2` 到 staging 再 `calibredb add` 入库，
> 最后在 `finally` 里由 `delete_current_file()` **把 ingest 里的原文件删掉**（既不是搬走，也不是保留），
> 且默认还会把副本存进 `/config/processed_books/imported/`。
>
> 本项目因此改为：**入库确认成功后删除源文件，不留备份**（`cwa_schema.sql` 里 `auto_backup_imports` 默认改为 `0`）。
> 同时加了一条基线没有的硬约束：**只有确认书已写进 Calibre 数据库才允许删**（代码里以 `calibredb add` 成功返回后的
> `import_confirmed` 为唯一前提）；入库失败或未确认时源文件**留在 ingest 目录**，不会被吞掉。
> 实测：正常 epub 入库后 ingest 清空、`processed_books/imported` 为空；0 字节坏文件入库失败后**原样留在 ingest**。

---

## 这是什么

一个「装完就能用」的电子书库：Web 界面看书写笔记、把书丢进共享目录自动入库、入库后按设定格式自动转换、
元数据可以从豆瓣抓（含封面）。留给自己的只有三件事 —— 找书、放书、看书。

**为什么不直接用现成方案**（结论均已核实，出处见下表）：

| 方案 | 自动转换 | 自动入库 | 结论 |
|---|---|---|---|
| calibre-web 原版（`janeczku/calibre-web`，0.6.28，2026-12-13 仍活跃，GPL-3.0） | ✗ 本身不含转换器 | ✗ | 缺两项核心能力 |
| LinuxServer.io 镜像（基于**原版源码**） | △ 靠 `DOCKER_MODS=universal-calibre`，**只支持 x86-64** | ✗ | ARM 机型「能看不能转」 |
| Calibre-Web-Automated（`crocodilestick/Calibre-Web-Automated`，GPL-3.0-or-later） | ✓ 内置 calibre 二进制，amd64 / arm64 都有 | ✓ s6 + `inotifywait` 监听 `/cwa-book-ingest` | **选它当基线** |
| **KwinkLibrary（本项目）** | 继承 CWA | 继承 CWA | 在 CWA 之上修豆瓣，并做成 fnOS 应用 |

上游 CWA 镜像实测体积：amd64 594.9 MB / arm64 584.1 MB（双架构均存在）。

**本项目在 CWA 之上动的东西，只有豆瓣这一块**（其余保持上游原样，便于跟随上游升级）：

1. 豆瓣封面不再 418 —— 服务端带 `Referer: https://book.douban.com/` 拉图 + 提供封面代理路由；
2. 检索改走 `https://book.douban.com/j/subject_suggest?q=`（不再解析 HTML 搜索页）；
3. 纯 ISBN 输入直接走 `https://book.douban.com/isbn/<isbn>/` 直查；
4. 抓不到时给出**明确原因**，不再把异常吞成「空结果」。

为什么上游需要修、以及为什么必须在服务端修（浏览器无法为 `<img>` 自带 Referer）：
见 [`docs/豆瓣补丁设计.md`](docs/豆瓣补丁设计.md)。

---

## 安装

### 方式一：`.fpk` 手动安装（当前唯一方式）

**本应用暂不上架飞牛应用中心**（已定，2026-12-20；待真机跑顺、图标与截图定稿后再议）。
安装包 `kwinklibrary_<版本>_<平台>_<日期>.fpk` 只在下面两个发行版页面提供（两个内容一致，附件 sha256 可直接对照
`releases/CHECKSUMS.txt`）：

| 平台 | 发行版页面 | 有什么 |
|---|---|---|
| Gitee（主远端） | <https://gitee.com/cool_fashion_palace_2514978304/kwinklibrary/releases> | `.fpk` + 源码包 |
| GitHub（镜像） | <https://github.com/sprout-cooler/kwinklibrary/releases> | `.fpk` + 源码包 |
| GitCode（镜像） | <https://gitcode.com/qq_38832318/kwinklibrary/releases> | **只有平台自动生成的 tag 源码归档**（`v0.1.2.tar.gz` 等）；它没有附件上传接口，**`.fpk` 请到 Gitee 或 GitHub 下载** |

在「应用中心 → 手动安装」里选择下载好的 `.fpk`。**只从上面的发行版页面获取安装包，不要用来源不明的 fpk。**

**首次启动会慢一些**：容器首次创建、初始化书库需要时间。判断标准是「应用页面能打开并出现登录页」，
而不是「安装进度条走完」。

#### 安装向导：两个目录，可填可不填

安装时会走三步（第 1、3 步是说明页，第 2 步是两个**可留空**的输入框）。**向导不强制**，
两项都留空直接下一步即可，装完就是可用状态。

| 你的选择 | 实际行为 |
|---|---|
| **两项都留空（默认，推荐）** | 用共享目录 `kwinklibrary/books` / `kwinklibrary/ingest`。万一平台没把共享目录建出来，自动在应用私有数据目录下建 `books` / `ingest` 顶上 —— **装完即能投书**，不需要你先建任何目录 |
| 填了宿主绝对路径（如 `/vol1/1000/我的电子书`） | 用它挂给容器。要求**目录已经存在**（应用只往里读写，不替你新建路径）；此后共享目录不再挂进容器，**投书要投你填的目录** |
| 填了但目录不存在 | 只记一条 `WARN` 日志并**自动回退**到默认行为，不会因此装坏 |

装完也能改：应用详情页 →「应用设置」→ 同一组选项 → 保存，容器会自动重建（几十秒）让新挂载生效。

### 方式二：Docker 独立部署

不装飞牛、只用 Docker 也能跑（镜像与 fpk 用同一份，双架构）。
容器内路径与端口均为 `v4.0.8` 实测值（`dirs.json` + `docker inspect` 确认）：

```bash
docker run -d --name kwinklibrary \
  -p 39233:8083 \
  -e PUID=1000 -e PGID=1000 \
  -v <配置目录>:/config \
  -v <书库目录>:/calibre-library \
  -v <自动入库目录>:/cwa-book-ingest \
  kwink/kwinklibrary:<版本>
```

> 容器内固定路径：配置 `/config`、书库 **`/calibre-library`**（不是 `/books`）、自动入库 `/cwa-book-ingest`；
> Web 端口 `8083`。`PUID`/`PGID` 决定容器内 `abc` 用户的 uid/gid，须与三个目录的属主一致。

### 方式三：离线导入镜像（NAS 拉不到 Docker Hub 时）

`.fpk` 只装外壳，**镜像要另外存在**。NAS 上若还没有 `kwink/kwinklibrary:<本包版本>`，
安装会在「初始化 docker-project」这一步失败 —— 平台自己 `docker compose up` 时拉不到镜像。

镜像**已发布到 Docker Hub**（`0.1.2` 与 `latest` 同一 index digest，amd64 + arm64 双架构），
能上网时安装会自动拉取，**不需要**本节步骤。只有在 NAS 拉不动 Docker Hub（DNS 污染、内网无出口）时：

1. 把 `releases/kwinklibrary_0.1.2_amd64_image.tar`（595 MB，**只含 amd64**）拷到 NAS；
2. 在 NAS 上执行 `docker load -i kwinklibrary_0.1.2_amd64_image.tar`，
   看到 `Loaded image: kwink/kwinklibrary:0.1.2` 才算导入成功；
3. `docker images kwink/kwinklibrary` 确认 `0.1.2` 这个 tag 在本地；
4. 再按「方式一」安装 `.fpk`。

> 校验：`sha256sum kwinklibrary_0.1.2_amd64_image.tar` 应为
> `81be0bfa6dab97ca418d17e42472401f89c8d6563d3faf58c1c2f34f5a96201a`（见 `releases/CHECKSUMS.txt`）。
> **arm64 机型不能用这个 tar**；arm64 请直接从 Docker Hub 拉（`docker pull kwink/kwinklibrary:0.1.2`）。

---

## 首次配置

### 初始账号密码

上游 Calibre-Web / CWA 的**默认初始账号是 `admin` / `admin123`**
（实测：`v4.0.8` 容器内走完 CSRF 登录，`admin`/`admin123` 返回 302 跳首页、首页 200 且出现登出入口）。

**第一件事就是改密码**：登录后到用户设置里改掉 `admin` 的密码。这个默认值是公开的，不改进来等于门户大开。

### 建议的最初五分钟

| 顺序 | 做什么 | 为什么 |
|---|---|---|
| 1 | 改 `admin` 密码 | 默认密码公开 |
| 2 | 在设置里确认**书库目录**指向你打算长期存放书的位置 | 后面再改要搬数据 |
| 3 | 设定**自动转换的目标格式**（见下节） | 决定新书入库后变成什么格式 |
| 4 | 丢一本测试书进自动入库目录，看是否入库并转换成功 | 一次性验证「监听 + 转换」链路通不通 |

---

## 放书与自动入库

### 把书扔进哪个目录

安装后会生成两个共享目录，共享名**已定稿、不随版本改名**：

| 共享目录 | 用途 | 要不要往里丢书 |
|---|---|---|
| **`kwinklibrary/ingest`**（自动入库目录） | 容器内固定挂为 `/cwa-book-ingest`，由 CWA 监听，文件落进去即触发入库 + 转换 | **要**：新书丢这里 |
| **`kwinklibrary/books`**（书库目录） | 最终书库（含 calibre 的 `metadata.db`），CWA 管理它 | **不要**手动往里塞文件，除非你清楚后果 |

投书姿势：用 fnOS「文件」App 上传，或用 SMB 共享把书复制进**自动入库目录**。

> 如果你在安装/设置向导里填过「自动入库目录」，就投到**你填的那个路径** ——
> 此时共享目录 `kwinklibrary/ingest` 不再挂进容器，往那里丢书不会有任何反应（不是坏了）。
> 两个目录的实际落点随时可查：`${TRIM_PKGVAR}/app.log` 里有 `书库目录:` / `自动入库目录:` 两行。

### 入库后源文件会怎样（重要）

- **入库确认成功后，源文件会被删除，且不留备份**（`auto_backup_imports` 默认关闭）。
  实测依据：`v4.0.8` 的 `scripts/ingest_processor.py` 先把文件复制到暂存区再 `calibredb add` 入库，
  最后在 `finally` 里删掉 ingest 目录里的原文件。**要留底的话，投书前自己另存一份。**
- 我们加了一条基线没有的保护：**只有确认书已写进 Calibre 数据库才删**。
  入库失败（文件损坏、格式不支持、0 字节等）时源文件**原样留在自动入库目录**里，不会被吞掉，
  可以直接取回或替换后重投。
- 日志前缀固定：自动入库是 `[ingest-processor]`，豆瓣检索与封面是 `[douban]`。
  想确认「为什么没入库」，按这两个前缀抓日志最快。
- 一次丢一批没问题，但**别在转换还没结束时反复改名/移动同一个文件**。

### 设置自动转换的目标格式

在 CWA 的管理界面里设置「入库后转换成的格式」（设置项具体位置 `TODO`：未在 `v4.0.8` 界面上逐项实测，不以「通常如此」代填）。

- 常见选择是统一转成 **EPUB**（通用性最好）或 **AZW3**（Kindle 侧更顺）；
- 转换格式会**影响阅读器兼容性**，建议先拿一两本试，再批量丢；
- 转换依赖镜像内自带的 calibre 二进制 —— 本项目镜像 **amd64 / arm64 都带**，
  不会有「ARM 机型只能看不能转」的问题（这正是本项目不用 LinuxServer.io 镜像的原因）。
  实测：镜像内 calibre `9.1.0`，`ebook-convert` epub → mobi 成功。

### 入库没反应的排查顺序

1. 确认文件**真的在**自动入库目录里（不是丢进了书库目录，也不是丢进别的共享）；
2. 看容器日志（应用详情页日志，或 SSH 里 `docker logs kwinklibrary`）有没有 `[ingest-processor]` 相关记录；
3. 确认格式受支持、文件不是 0 字节或加密包；
4. 如果是通过 **SMB / 网络挂载**投的书，先排除「文件系统事件没传到监听进程」这一可能
   （`inotifywait` 在网络文件系统上的通知可靠性 `TODO`：未实测，确认后会给出结论与替代做法，
   例如改用轮询模式的 `CWA_WATCH_MODE=poll`）。

---

## 元数据与豆瓣封面

用法：书库里打开一本书 → 编辑元数据 → 点「获取元数据」→ 数据源选**豆瓣** → 输入书名、作者或 ISBN → 选中结果应用。

| 你的输入 | 本项目的行为 |
|---|---|
| 纯 ISBN（10 位 / 13 位） | 先按 ISBN 直查豆瓣书目页（`/isbn/<isbn>/`） |
| 书名 / 作者 | 走豆瓣 `subject_suggest` 建议接口，不再解析搜索页 HTML |
| 封面 | 由**服务端代理**拉取（带上 `Referer`），浏览器不直连豆瓣 CDN |

说明与限制：

- 只显示文字没封面、或提示抓取失败时，日志里会有**明确原因**（本项目不再把异常吞成「没找到」）；
- 豆瓣接口**不是公开 API**，上游随时可能改结构或加限制。本项目不承诺长期可用，
  失效时退回「手动填元数据 + 手动传封面」；
- 豆瓣数据仅供个人整理书库参考，**不要批量抓取**，也不要再分发抓到的封面图。
- 实现细节与逐文件改动见 [`docs/豆瓣补丁设计.md`](docs/豆瓣补丁设计.md)。

---

## 常见问题

### 安装时提示「无法安装，安装时初始化 docker-project 失败」，向导也没出现

- **原因**：飞牛在安装阶段就自己去 `docker compose up` 初始化 Docker 项目，而 compose 里的
  `image: kwink/kwinklibrary:<版本>` 在 NAS 本地不存在、也拉不到（NAS 出不去 Docker Hub，或拉取被 DNS 污染打歪）。
  安装流程在这一步就中断，所以**向导都还没弹出来** —— 不是向导写坏了。
- **处置**：镜像已发布到 Docker Hub（`0.1.2` / `latest`，双架构）。若 NAS 拉不动，按「方式三：离线导入镜像」
  `docker load` —— 注意离线 tar 只有 amd64，arm64 机型必须走网络拉取。
- **重装仍报同样错**：先 `docker rm -f kwinklibrary` 清掉上次残留容器 —— 容器名是固定的，
  残留会让 compose 报名字冲突，症状与拉不到镜像很像。
- 装成功但页面打不开，属于另一类问题，按下面「打不开页面 / 端口冲突」排查。

### 点应用图标没界面 / 白屏

0.1.4 起入口改为**浏览器新标签页打开**。原因：calibre-web 的响应头带
`X-Frame-Options: SAMEORIGIN`（真机实测），飞牛桌面用 iframe 嵌入必然被浏览器拦掉、显示空白；
这与是否装好无关，直接访问 `http://<NAS地址>:39233` 一直是正常的。

若升级后图标仍无反应：在「应用中心」对该应用点一次「停止 → 启动」，让平台重读入口配置。

### 浏览器提示「拒绝连接」（装完打不开）

- **先看地址有没有带端口**：必须 `http://<NAS地址>:39233`，纯 HTTP（不是 https）。
  真机实测：`http://192.168.31.204`（80 端口）直接拒绝连接，而 `http://192.168.31.204:39233` 返回 302 跳登录页 ——
  同一个容器、同一时刻，差别只在端口。
- 带端口仍打不开时，在 NAS 终端按顺序看三行（能一眼分出是映射、应用还是防火墙问题）：
  ```bash
  docker ps --filter name=kwinklibrary            # 有没有 Up (healthy)
  docker port kwinklibrary                        # 应为 8083/tcp -> 0.0.0.0:39233
  curl -s -o /dev/null -w '%{http_code}\n' http://127.0.0.1:39233/   # 应为 302
  ```
  前两条之一不对 → 端口映射/容器问题；三条都正常但浏览器仍拒绝 → 是 NAS 防火墙或路由器拦了 39233。

### 权限：入库失败 / 写入被拒

- 容器以非 root 身份运行（上游用 `PUID` / `PGID` 指定，实测 `PUID=1000` → 容器内 `id abc` 为 `uid=1000`）；
- 共享目录属主与该 uid/gid 不一致时，表现为「能放进去但读不了 / 转换报权限错误」；
- 处置：在应用里调整运行用户，或把目录属主改成一致；**不要手工 `chown` 平台托管的目录**，
  更不要在生命周期脚本里 `mkdir` 平台目录（会造空壳遮住真目录）。

### 打不开页面 / 端口冲突

- 先看应用是否 **running**（应用中心的状态，不是「安装完成」）；
- 本项目**用独立端口直连（`service_port`），不走 fnOS 统一网关**：入口是应用中心里的应用图标，
  不需要你记端口（实际端口 **`39233`**，见 `fpk/manifest` 的 `service_port`）；端口被占用会导致启动失败；
- 浏览器侧问题优先排除缓存：`Ctrl + Shift + Delete` 清「缓存的图片和文件」→ `Ctrl + F5` 刷新。

### 封面 418

- **现象**：封面位置空白 / 图片加载失败，日志或网络面板里豆瓣 CDN 返回 `418`；
- **原因**：豆瓣图片 CDN 有防盗链，请求不带 `Referer: https://book.douban.com/` 会被拒
  （实测同一张图：不带该头 `418`、带上 `200`）。浏览器渲染 `<img>` 时**无法为这个请求设置自定义头**，
  所以只能由服务端代拉；
- **本项目已改**：封面走服务端代理路由，并只放行豆瓣图片域、限制体积与类型
  （非图片响应会被拒绝而不是当图显示）。若仍失败，请提供：① 该书的豆瓣链接或 ISBN；
  ② 应用日志里该次抓取的错误行；③ 浏览器 Network 面板里失败请求的完整 URL。

### 入库不触发

见「入库没反应的排查顺序」。请按顺序排查后再报问题，并附容器日志片段（含时间戳）。

### 升级后看不到新功能

先清浏览器缓存（`Ctrl + Shift + Delete` → 清「缓存的图片和文件」→ `Ctrl + F5`），再判断是不是版本没生效。
项目群已有多次「包内已是新版、界面没变」的案例，根因都是浏览器缓存。

---

## 数据备份与迁移

### 要备份的两块

| 内容 | 位置 | 说明 |
|---|---|---|
| **书库数据** | 书库共享目录（含 calibre 的 `metadata.db`） | 书 + 元数据 + 封面，丢了这个等于全部重来 |
| **应用配置与运行数据** | 应用私有数据目录（`TRIM_PKGVAR`，升级保留） | 用户、设置、日志等 |

入库成功的书，源文件会从自动入库目录删除；失败的会**留在原地**等你处理。
所以自动入库目录**不是**长期书库，别把它当放书的地方 —— 书都在书库目录里。

> 书库实际落在哪，取决于安装/设置向导里怎么填：**留空**=共享目录 `kwinklibrary/books`
> （平台没建出来时退到应用私有数据目录下的 `books`）；**填了**=你填的路径。
> 不确定就先看 `${TRIM_PKGVAR}/app.log` 里的 `书库目录:` 行，别猜。

### 正确姿势

1. **先停止应用**（应用中心 → 停止）。运行中直接复制 `metadata.db`，可能复制到写一半的状态；
2. 复制上面两块到备份位置（整目录复制，别只挑 `metadata.db`）；
3. 启动应用，确认能正常打开、书籍数量正确。

### 迁移到另一台 NAS

1. 新机器安装同版本或更高版本；
2. 停应用 → 把备份的两块内容按**同名同结构**放回对应目录 → 启动；
3. 若用户名/uid 变了，先按「权限」一节处理，再打开页面；
4. 迁移后**不要**同时保留旧机器运行同一份书库目录（两个进程写同一个 `metadata.db` 会损坏数据）。

---

## 报问题要带什么

| 现象 | 请提供 |
|---|---|
| 打不开 / 报错页 | 截图 + 浏览器 Console 报错原文 + 应用日志 |
| 入库或转换失败 | 容器日志片段（含时间戳）+ 书名与文件格式 |
| 豆瓣抓不到 / 封面空 | ISBN 或豆瓣链接 + 日志里该次抓取的行 + Network 面板失败 URL |
| 权限问题 | 目录 `ls -ln` 结果（含 uid/gid）+ 运行用户配置 |

一句话：**给证据，不要只说「不行」** —— 没有日志与具体操作步骤的问题，定位成本会翻几倍。

---

## 目录说明

| 路径 | 作用 | 状态 |
|---|---|---|
| 本文档（`README.md`） | 用户侧全部内容：安装、首次配置、共享目录、放书入库、豆瓣、备份、排障、报问题 | 已定稿 |
| [`docs/开发文档.md`](docs/开发文档.md) | 架构、目录落点决策、构建与发版、验证清单 | 已定稿 |
| [`docs/合规与许可.md`](docs/合规与许可.md) | GPL 义务落点、LSIO 品牌要求、商标约束、补丁退役 | 已定稿 |
| [`docs/豆瓣补丁设计.md`](docs/豆瓣补丁设计.md) | 逐文件改动清单、降级顺序、补丁维护 | 已按实测修正 |
| `image/` | 自建镜像：`Dockerfile` + `branding` + `patch/` | 已落地，本地构建通过 |
| `fpk/` | 飞牛应用包：`manifest`、`cmd/`、`config/`、`app/docker/`、`app/ui/` | 已落地，打包通过 |
| `scripts/build-fpk.js` | 打包脚本（递增版本、门禁、归档、构建记录） | 已落地 |
| `tools/check_fpk_package.py` | 打包门禁（包结构/版本一致/依赖闭包） | 已落地 |
| `releases/` | **最终产物唯一落点**：`.fpk` / 镜像归档 / 源码包 + `build-log.json` | 0.1.2 的 `.fpk` + amd64 离线镜像 tar（595 MB，校验值见 `CHECKSUMS.txt`） |
| `AGENTS.md` | 本项目开发规则（引用上级 `../AGENTS.md`） | 已定稿 |

受版本控制的中间产物（前端 `dist/`、容器内构建层等）留在原处并按忽略规则处理；
**能直接发给用户的包一律进 `releases/`**。

---

## 关于与仓库地址

| 项目 | 用途 | 地址 |
|---|---|---|
| 官网 | 项目对外主页 | <https://blog.kwink.cn> |
| Gitee 仓库 | 主远端（公开） | <https://gitee.com/cool_fashion_palace_2514978304/kwinklibrary> |
| GitHub 仓库 | 镜像（公开） | <https://github.com/sprout-cooler/kwinklibrary> |
| GitCode 仓库 | 镜像（公开，仅源码归档，无附件） | <https://gitcode.com/qq_38832318/kwinklibrary> |

> 仓库地址以 `git remote -v` 为唯一事实来源。
> `manifest` 的 `maintainer_url` / `distributor_url` 统一填官网，仓库地址只放文档，避免两处漂移。

---

## 第三方许可清单

| 组件 | 许可 | 在本项目中的角色 |
|---|---|---|
| [Calibre-Web-Automated](https://github.com/crocodilestick/Calibre-Web-Automated) | GPL-3.0-or-later | **镜像基线**（自动入库 + 内置 calibre 转换） |
| [calibre-web](https://github.com/janeczku/calibre-web) | GPL-3.0 | CWA 的上游，本项目补丁即打在它的代码路径上 |
| [calibre](https://github.com/kovidgoyal/calibre) | GPL-3.0 | 由 CWA 内置，提供电子书转换与元数据能力 |
| LinuxServer.io 基础镜像（**是否在依赖链中待核对**） | GPL-3.0 | 若 CWA 基线基于它，则须遵守其品牌要求 |
| 本仓库新增的脚本 / 文档 / 补丁 | GPL-3.0-or-later（整体继续 GPL） | 本项目自有部分 |

**本项目整体以 GPL-3.0-or-later 分发**，源码公开，详见 [`docs/合规与许可.md`](docs/合规与许可.md)。
