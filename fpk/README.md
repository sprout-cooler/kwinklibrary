# fpk/ —— 飞牛应用包（= fnpack 的包目录）

本目录整体就是 fnpack 的构建输入，产物由 `scripts/build-fpk.js` 归档到仓库根 `releases/`。

| 路径 | 作用 |
|---|---|
| `manifest` | 应用元信息；`service_port=39233`（独立端口直连）、`platform=all`、`ctl_stop=true` |
| `config/privilege` | `run-as=package`，用户名/组名 `kwinklibrary` |
| `config/resource` | `docker-project`（`app/docker`）+ `data-share`（`kwinklibrary/books`、`kwinklibrary/ingest`） |
| `cmd/main` | 生命周期主脚本：解析 data-share 真实路径、`compose up/down`、`status` 返回 0/3 |
| `cmd/install_*` `cmd/upgrade_*` `cmd/uninstall_*` `cmd/config_*` | 平台钩子，全部幂等 |
| `app/docker/docker-compose.yaml` | 编排；镜像 tag 由构建脚本按 `manifest.version` 回填 |
| `app/ui/config` | 桌面入口（`iframe` + `port: 39233`） |
| `wizard/.gitkeep` | 平台校验要求存在 `wizard/` 目录；本应用无向导，故只放假占位 |
| `ICON.PNG` / `ICON_256.PNG` | 自制图标（自有图形，未使用 calibre 官方素材） |

## 三条硬约束（都有真机/实测依据）

1. **不要把数据目录挂成 `${TRIM_APPDEST}/share`** —— 那是安装目录里的空壳，
   挂错的表现是「容器 healthy、页面能开、接口全 200，但投书毫无反应」。
   真实路径是 `/vol<N>/@appshare/kwinklibrary/<books|ingest>`，由 `cmd/main` 的
   `resolve_data_share_dir()` 按**目录名**解析（不按声明顺序，避免多一个共享就整体错位）。
2. **不要在生命周期脚本里 `mkdir` 平台托管的共享目录** —— 会造空壳遮住真目录。
   `scripts/build-fpk.js` 会静态拦截这类写法。
3. **compose 里不许出现 bash 专属插值**（`${VAR%%:*}` / `${VAR#*}`）——
   fnOS 会报 `invalid interpolation format`，且 fnpack 的结构校验查不出来。构建脚本会拦。

## 打包

```bash
node scripts/build-fpk.js --bump patch        # 自动递增版本 → 打包 → 归档 releases/ → 写 build-log
node scripts/build-fpk.js --unpack <x.fpk>    # 解包核对目录树
```

打包期会跑 `tools/check_fpk_package.py` 同源的门禁项（包结构、版本一致、compose 插值、数据目录挂载）。
