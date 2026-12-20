# image/ —— 自建镜像构建输入

只放**构建输入**，`releases/` 才是最终产物落点。

| 文件 | 作用 |
|---|---|
| `Dockerfile` | 基线 `crocodilestick/calibre-web-automated:v4.0.8` → 打补丁 → 换品牌串 → 注入版本 |
| `branding` | 覆盖 `/etc/s6-overlay/s6-rc.d/init-adduser/branding`，去掉 LinuxServer.io 品牌（合规要求） |
| `patch/douban-v4.0.8.patch` | 豆瓣主题补丁（5 个文件，见 `docs/豆瓣补丁设计.md`） |
| `patch/ingest-no-backup-v4.0.8.patch` | 入库策略补丁（`auto_backup_imports` 默认 0；确认入库后才删源文件） |

## 构建（构建与推送分离，buildkit 不直接 `--push`）

**builder 纪律（2026-12-21 定稿，项目群统一，见上级 `AGENTS.md` 铁律 0-K）**

- 本机只保留**一个** docker-container builder：`fn-push`（current），同时支持 `linux/amd64` + `linux/arm64`（QEMU）。
  **不要再按项目或架构新建 builder**；本项目也没有自己的镜像脚本，按本文手工执行，builder 一律写 `fn-push`。
- `fn-push` 的 `buildkitd.toml` 内含 `[dns] nameservers = ['223.5.5.5','119.29.29.29','180.76.76.76']`
  与 `[registry.'docker.io'] mirrors = ['docker.fnnas.com','docker.1ms.run']`；
  该配置在 `buildx create` 时**固化** —— 要改配置只能 `docker buildx rm fn-push` 后按新配置重建。
- 构建**必须加 `--network host`**（构建期要 `apt-get install patch`，默认 buildkit 网络的 DNS 在部分环境会失败，
  实测踩过）。

```bash
# ① amd64：buildx + buildkit（--load 进本地，不推送）
docker buildx build --builder fn-push --network host \
  --platform linux/amd64 --provenance=false --sbom=false \
  --build-arg APP_VERSION=<版本> --build-arg CWA_REF=v4.0.8 \
  -f image/Dockerfile -t kwink/kwinklibrary:<版本>-amd64 --load image

# ② arm64：若 fn-push 下 arm64 仍报取 token 失败（历史实测形态），回退 docker 驱动：
#    先把 arm64 基线镜像 pull 到本地，FROM 走本地镜像就不再取 token
docker pull --platform linux/arm64 crocodilestick/calibre-web-automated:v4.0.8
docker build --platform linux/arm64 --provenance=false \
  --build-arg APP_VERSION=<版本> --build-arg CWA_REF=v4.0.8 \
  -f image/Dockerfile -t kwink/kwinklibrary:<版本>-arm64 --load image

# ③ 本机 CLI 逐个推送（走 daemon 自己的代理，与 buildkit 无关）
docker push kwink/kwinklibrary:<版本>-amd64
docker push kwink/kwinklibrary:<版本>-arm64

# ④ 用【manifest digest】合成 index：两个 tag 指向同一个 index digest
#    ⚠️ CLI 侧要设 HTTP(S)_PROXY 指向本机代理，否则 registry-1.docker.io 被 DNS 污染到
#       无效 IPv6（实测 dial 2a03:2880:…:face:b00c 死等），imagetools create 必然失败。
docker buildx imagetools create \
  -t kwink/kwinklibrary:<版本> -t kwink/kwinklibrary:latest \
  kwink/kwinklibrary@sha256:<amd64 manifest digest> \
  kwink/kwinklibrary@sha256:<arm64 manifest digest>

# ⑤ 回读验证通过后，删掉本机两个中间镜像（远端分架构 tag 一律保留）
#    判据：④ 的 imagetools inspect 里 <版本> 与 latest 都列 amd64 + arm64、digest 一致，
#          且无 unknown/unknown。
docker buildx imagetools inspect kwink/kwinklibrary:<版本>   # 先验证
docker rmi kwink/kwinklibrary:<版本>-amd64 kwink/kwinklibrary:<版本>-arm64   # 再清理
```

**中间镜像必须清（磁盘纪律）**：`:<版本>-amd64` / `:<版本>-arm64` 是**本机中间产物**，不是交付物 ——
它们曾让 Docker 数据盘涨到 89.83GB，压缩后降到 17.30GB。删除时机是「合成 index + 回读验证通过之后」，
只删本机镜像，**不删远端分架构 tag**（远端保留作为来源凭证）。要留存本机副本时跳过 ⑤ 即可。

**arm64 为什么要换驱动**（历史实测，保留备查）：`--builder desktop-linux` 构建 arm64 时，buildkit 去
`auth.docker.io` 取 token 被解析到污染后的 IPv6 段（`dial tcp [2a03:…]:443` 超时），构建直接失败；
改用 docker 驱动 + 先把 arm64 基线镜像 `docker pull` 到本地（daemon 有可用代理），`FROM` 走本地镜像就不再需要取 token。
现在 builder 统一为 `fn-push`（自带 `[dns]` 与 mirrors），**是否仍需要这条回退未实测**；若 arm64 能过就用 ① 的形态。


**为什么合成时用 manifest digest 而不是分架构 tag**：`--load` 出来的镜像在本机 store 里带 attestation，
`docker push` 推出去的分架构 tag 是「image + unknown/unknown」的 index；用它合成会把
`unknown/unknown` 一起带进最终 index（0.1.2 第一次推送实测如此）。用 manifest digest 合成得到干净的
两平台 index。

## 构建期门禁（失败即中止，不允许静默跳过）

- 每个补丁先 `patch -p1 --dry-run` 再真打；
- 打完 `python3 -m py_compile` 校验 `helper.py` / `douban.py` / `search_metadata.py` / `ingest_processor.py`；
- `grep` 断言补丁标记存在、`auto_backup_imports SMALLINT DEFAULT 0` 已生效；
- 断言启动脚本与横幅里不再出现 `www.linuxserver.io` / 上游品牌句。

## 双架构状态（2026-12-21 已发布到 Docker Hub）

声明双架构就必须 amd64 + arm64 都推全，任一架构失败整次失败。

| 项 | 值 |
|---|---|
| `kwink/kwinklibrary:0.1.2` index digest | `sha256:a32df90e51fbe874e6a55b26bf626feee95b2af2f88e26203b08a517df812eb6` |
| `kwink/kwinklibrary:latest` index digest | 同上（**两个 tag 指向同一个 index**，已回读断言） |
| `linux/amd64` manifest | `sha256:1486b41114b3a918cf87d42689b12e59d9980b9743d303fb9083c19f0ce20129` |
| `linux/arm64` manifest | `sha256:e338974c0dec950d0660070e43ac254b42d30346492f49e9b494f61b453c474d` |

回读验证（`imagetools inspect`）：两个 tag 下只列 `linux/amd64` + `linux/arm64`，无 `unknown/unknown`；
`docker pull` 后 `RepoDigests` = 上面的 index digest；`docker run` 两个架构都输出
`KWINKLIBRARY_VERSION=0.1.2`、`KWINKLIBRARY_CWA_REF=v4.0.8`。

未做：干净环境（无本地缓存）的 arm64 二次拉取验证 —— 本机已有同 tag，`docker pull` 显示
`Image is up to date`，不能作为拉取证据；arm64 侧的实际证据是推送时逐层 `Pushed` + index 内含其 manifest。
