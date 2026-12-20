# image/Dockerfile —— KwinkLibrary 镜像定义
#
# 基线：Calibre-Web-Automated，**锁定具体 tag**（CWA_REF=v4.0.8），不用分支、不用 latest。
#   实测依据（2026-12-20，docker buildx imagetools inspect）：
#     crocodilestick/calibre-web-automated:v4.0.8
#     index digest = sha256:5e00373854247750cc3e4479b492ae09293ff5e06ed10177f226634d97888679
#     linux/amd64 = sha256:1297be52…、linux/arm64 = sha256:034dfd0a…
#
# 上游 v4.0.8 的事实（读 tag 内文件 + 容器实测，非推断）：
#   FROM          ghcr.io/linuxserver/baseimage-ubuntu:noble   ← 含 LinuxServer.io 基础层
#   EXPOSE        8083（可用 CWA_PORT_OVERRIDE 覆盖）
#   VOLUME        /config、/calibre-library、/cwa-book-ingest
#   dirs.json     ingest_folder=/cwa-book-ingest、calibre_library_dir=/calibre-library
#   运行身份      LinuxServer 的 abc 用户，由 PUID/PGID 决定（实测 PUID=1000 → uid=1000(abc)）
#
# 本镜像只做三件事，其余保持上游原样（便于跟随上游升级）：
#   1. 打豆瓣补丁（patch/douban-<CWA_REF>.patch，先 --dry-run 校验，失败即中止）
#   2. 换掉 LinuxServer.io 启动品牌串（合规要求，见 docs/合规与许可.md §4）
#   3. 注入应用版本（环境变量 + OCI 标签），用于「装了新版还是旧行为」时快速判定

FROM crocodilestick/calibre-web-automated:v4.0.8

ARG APP_VERSION=0.0.0-dev
ARG CWA_REF=v4.0.8

LABEL org.opencontainers.image.title="KwinkLibrary"
LABEL org.opencontainers.image.description="飞牛 fnOS 上的自建电子书库（第三方二创，非官方发行版）"
LABEL org.opencontainers.image.version="${APP_VERSION}"
LABEL org.opencontainers.image.licenses="GPL-3.0-or-later"
LABEL org.opencontainers.image.source="https://blog.kwink.cn"
LABEL org.opencontainers.image.base.name="crocodilestick/calibre-web-automated:${CWA_REF}"

# 版本注入：容器内 `env | grep KWINK` 或 `docker inspect` 即可判定跑的是哪一版
ENV KWINKLIBRARY_VERSION="${APP_VERSION}"
ENV KWINKLIBRARY_CWA_REF="${CWA_REF}"
# 合规：声明本镜像不是 LinuxServer.io 第一方镜像（见 docs/合规与许可.md §4）
ENV LSIO_FIRST_PARTY=false

# ── 1) 二创补丁 ────────────────────────────────────────────────────────────────
# 一补丁一主题（见 docs/豆瓣补丁设计.md §5）：
#   douban-<CWA_REF>.patch            豆瓣检索与封面（封面 Referer + 代理路由 + subject_suggest + ISBN 直查）
#   ingest-no-backup-<CWA_REF>.patch  入库策略（auto_backup_imports 默认 0；确认入库后才删源文件）
# 硬性要求：先 --dry-run 再真打，**绝不允许 || true**。
# 静默跳过会产出「看着能用、补丁其实没打」的镜像，这类问题在页面上只表现成
# 「豆瓣还是 418」「源文件先被删了」，排查成本极高。
# 这里额外做 py_compile，语法错误在构建期就炸，而不是等用户点「获取元数据」。
COPY patch/douban-${CWA_REF}.patch /tmp/kwink/douban.patch
COPY patch/ingest-no-backup-${CWA_REF}.patch /tmp/kwink/ingest.patch

RUN set -eux; \
    apt-get update; \
    apt-get install -y --no-install-recommends patch; \
    cd /app/calibre-web-automated; \
    for p in /tmp/kwink/douban.patch /tmp/kwink/ingest.patch; do \
        echo "== applying $p =="; \
        patch -p1 --dry-run < "$p"; \
        patch -p1 < "$p"; \
    done; \
    python3 -m py_compile \
        cps/helper.py \
        cps/metadata_provider/douban.py \
        cps/search_metadata.py \
        scripts/ingest_processor.py; \
    grep -q 'Modified by KwinkLibrary' cps/metadata_provider/douban.py; \
    grep -q 'Modified by KwinkLibrary' scripts/ingest_processor.py; \
    grep -q 'auto_backup_imports SMALLINT DEFAULT 0' scripts/cwa_schema.sql; \
    rm -rf /tmp/kwink; \
    apt-get purge -y --auto-remove patch; \
    rm -rf /var/lib/apt/lists/*

# ── 2) 换掉 LinuxServer.io 启动品牌串 ─────────────────────────────────────────
# 合规依据：docs/合规与许可.md §4 —— 基线含 LSIO 层时，启动横幅不得出现其品牌标识，
# 且必须让用户清楚「问题找 KwinkLibrary，不要找 LSIO 或 CWA 上游」。
#
# 品牌串落点（实测）：/etc/s6-overlay/s6-rc.d/init-adduser/branding 由
# init-adduser/run 打印；同一脚本里还有一行 LSIO 捐赠链接。两处都换掉。
# 这里保留「基于 Calibre-Web Automated」的署名（GPL 义务与事实陈述），只去掉 LSIO 品牌。
COPY branding /etc/s6-overlay/s6-rc.d/init-adduser/branding

RUN set -eux; \
    f=/etc/s6-overlay/s6-rc.d/init-adduser/run; \
    sed -i 's#To support LSIO projects visit:#项目主页 / 问题反馈（本项目问题自行负责）:#g' "$f"; \
    sed -i 's#https://www.linuxserver.io/donate/#https://blog.kwink.cn#g' "$f"; \
    grep -q 'blog.kwink.cn' "$f"; \
    if grep -q 'www.linuxserver.io' "$f"; then \
        echo "ERROR: 启动脚本里仍有 LinuxServer.io 捐赠链接"; \
        exit 1; \
    fi; \
    if grep -q 'Based on docker-calibre-web from linuxserver.io' /etc/s6-overlay/s6-rc.d/init-adduser/branding; then \
        echo "ERROR: 启动横幅仍是上游 LSIO 品牌串"; \
        exit 1; \
    fi

# 端口/卷沿用基线（8083 / /config / /calibre-library / /cwa-book-ingest），无需重复声明。
# 健康检查沿用基线自带的 HEALTHCHECK（curl 打 8083，跟随 302 到 /login）。
