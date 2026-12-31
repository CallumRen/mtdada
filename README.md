# 马蹄哒哒（mtdada）

`v1.9.2-lite.3` · 公司内部创作版，适用于全新部署。一个 Go 服务提供网页和 API，内置任务执行器。默认使用 SQLite，首次启动会创建 `mtdada.db`。模型服务与阿里云 OSS 都可在管理后台配置。

源码包括 `backend/`、`web/` 和 `plugin-packages/`。从源码部署时，请先按下方说明构建，或使用 Docker Compose。

## 1. 选择一种启动方式

在项目根目录执行下列命令。首次部署使用空数据目录。已有实例请先备份数据库、配置密钥和素材，在副本上验证后再升级。

### 直接运行预编译程序

适用于 Linux x86_64。准备系统根证书，视频转码、抽帧和预览还需要 `ffmpeg` 和 `ffprobe`。Debian 或 Ubuntu 可执行 `sudo apt-get update && sudo apt-get install -y ca-certificates ffmpeg`。

```sh
chmod +x mtdada start.sh build.sh
./start.sh
```

程序在前台运行。浏览器打开 [注册页](http://127.0.0.1:3000/register)，用 Ctrl+C 停止程序。远程服务器可先在个人电脑使用 `ssh -L 3000:127.0.0.1:3000 user@server` 建立隧道，再访问同一地址。将 user 和 server 替换为实际账号及主机。上述命令不会启动第二份数据库服务。

### 用 Docker Compose 部署

安装 Docker 与 Compose v2。镜像构建需要访问基础镜像及相应软件包源。

- 快速部署预编译产物，仅限 Linux amd64。

```sh
MTDADA_DOCKERFILE=Dockerfile.runtime docker compose up -d --build
```

- 从源码构建镜像，适合修改过代码后发布。

```sh
docker compose up -d --build
```

两种方式共用镜像标签 `mtdada:1.9.2-lite.3` 和命名卷 `mtdada_workspace`。如果长期使用预编译方式，可在 `.env` 设置 `MTDADA_DOCKERFILE=Dockerfile.runtime`。二开后请去掉该设置再从源码构建。直接运行的 `data/` 和 Compose 的命名卷各自独立，请在初始化前确定一种方式。

### 本地重新编译

在 Linux 上准备 Go 1.25.x、C 编译器、可静态链接的系统开发库、Bun 1.3.13、Node.js 22 或 24 和 FFmpeg。在项目根目录执行下列命令。

```sh
sh build.sh
sh start.sh
```

开发模式和关键代码入口见 [DEVELOPMENT.md](DEVELOPMENT.md)。

## 2. 创建管理员并配置阿里云 OSS

首次启动仅向本机开放。先在 [注册页](http://127.0.0.1:3000/register) 建立第一个账号，该账号自动成为管理员。默认关闭后续公开注册。**建议在上传第一份素材或执行第一次生成之前完成存储配置。**

### 后台配置

1. 准备一个阿里云 OSS 私有 Bucket。为服务使用专用 RAM 凭据，权限限制在该 Bucket 的业务前缀。连接测试会创建、读取并删除一个临时对象，需要 `oss:PutObject`、`oss:GetObject` 和 `oss:DeleteObject`。可参考[按目录授权](https://help.aliyun.com/zh/oss/user-guide/access-control-base-on-ram-policy)。
2. 管理员打开 [系统设置 → 存储服务](http://127.0.0.1:3000/admin/settings/storage)，选择 **阿里云 OSS**，填写下表。该操作无需改代码或重新构建。
3. 点击 **测试连接**。测试通过后，再点击 **保存修改**。单独测试不会保存配置。回到该页面确认当前存储为阿里云 OSS。
4. 上传一张非敏感图片，再通过已配置的渠道生成一张图片。确认 OSS 中存在两个对象，刷新页面后预览、下载。在公司网络之外调用外部模型时，还应验证模型能否读取参考素材。

| 配置项 | 填写方式 |
| --- | --- |
| Bucket | 现有存储空间名称，不写协议、目录或域名 |
| 路径前缀 | 建议 `mtdada`。典型对象键为 `mtdada/users/<用户ID>/<类型>/年/月/日/<文件名>` |
| Endpoint | 对应 Bucket 地域的完整地址。杭州公网示例为 `https://oss-cn-hangzhou.aliyuncs.com`。请按[地域和访问域名](https://help.aliyun.com/zh/oss/user-guide/regions-and-endpoints)替换 |
| AccessKey ID / AccessKey Secret | 填写专用 RAM 用户凭据。不要将密钥写入代码、Dockerfile、前端或 Git |
| CDN 域名 | 没有配置 CDN 时留空，保持私有访问。不要为了预览把 Bucket 改成公共读 |
| 允许个人对象存储 | 统一用公司 Bucket 时关闭，防止个人配置覆盖平台默认设置 |

测试对象位于 `mtdada/.mtdada-tests/platform/`。如报权限错误，检查凭据和授权前缀是否覆盖该路径。如服务端可写入但浏览器打不开文件，检查访问域名、网络可达性和签名链接。仅使用内网地址时，浏览器或模型服务也须能访问相应地址。

如需核对 SQLite 中的落盘位置，可在持有数据库的机器上用只读 SQL 查看最近十条资源。普通 OSS 资源的 `provider` 为 `aliyun`，`object_key` 是 Bucket 内的对象键。

```sql
SELECT id, kind, provider, bucket, object_key, size, created_at
FROM resources
ORDER BY created_at DESC
LIMIT 10;
```

**存储边界**　切换只影响后续新增的普通资源。旧本地文件不会自动搬迁。OSS 写入失败时，部分生成文件可能会临时保存在本地并进入补传队列。站点标识、临时文件和密钥仍可能使用本地卷。SQLite、OSS 中的对象和设置密钥都应纳入备份。

## 3. 接入模型与创建员工账号

1. 进入 [渠道与模型](http://127.0.0.1:3000/admin/channels)，新建系统渠道，填写公司批准的上游地址和 API Key。添加模型，按供应商实际接口选择文本、图片或视频能力、请求协议和能力参数，保存并启用。协议按上游接口填写，模型标识必须来自上游。可先接一款图片模型，做一次低成本测试。用普通员工账号复测可见范围。若使用前台模型目录，先在 `/admin/models` 配置好路由再切换模型来源。
2. 打开 [功能开放](http://127.0.0.1:3000/admin/settings/features) 核实图片、视频、创作历史。该页开关控制工作台入口，不能代替服务端渠道授权、并发限制或供应商额度。
3. 在 [用户管理](http://127.0.0.1:3000/admin/users) 新建员工账号，在 `/admin/user-groups` 管理分组。每人使用个人空间。在 `/admin/settings/runtime-policy` 调整任务并发、容量和频控。已关闭积分运营，上游仍可能产生实际费用，建议在模型网关或供应商端设置限额。
4. 首页发送文本，图片页测试文生图，再试图生视频。检查 `/tasks` 的任务结果、`/assets` 的素材和 `/mtdada` 的节点能否在刷新后读取。故障先看 `/admin/logs` 和服务日志。渠道密钥只在后台填写。

## 4. 内网访问

默认监听 127.0.0.1 的 3000 端口。推荐在同机反向代理配置公司内部 HTTPS 域名，保留后端本机监听。代理传递 Host、X-Forwarded-Proto，启用 WebSocket 升级、较长的读取超时和适当的上传限制，流式响应关闭代理缓存。仅有内网地址时，也可将 MTDADA_BIND_IP 改为服务器的内网 IP，并限制防火墙访问范围。

Compose 会自动加载根目录的 `.env`。先复制 `.env.example`，再按实际环境修改。下面是示例域名，不能直接用于线上。

```dotenv
MTDADA_BIND_IP=127.0.0.1
MTDADA_HTTP_PORT=3000
MTDADA_PUBLIC_BASE_URL=https://mtdada.example.com
MTDADA_CORS_ORIGINS=https://mtdada.example.com
MTDADA_ALLOWED_PRIVATE_UPSTREAM_HOSTS=ai-gateway.example.com
MTDADA_REGISTRATION_ENABLED=false
```

- 修改后执行 `docker compose up -d`。直接用 `start.sh` 时，通过系统环境变量配置，脚本不读取 .env 文件。只在已自行核对文件内容时使用 `set -a && . ./.env && set +a` 导入。
- 服务端向私网模型网关发请求时，仅在白名单中填获准访问的主机名或 IP，多个地址用英文逗号分隔。不要填协议、端口或路径。内网网关需要能从容器内解析并访问。容器的 127.0.0.1 仅指向容器自身。
- 若模型必须通过 URL 拉取参考图，上游需能访问该媒体地址。仅限内网的地址通常无法被外部供应商访问。可优先使用支持文件上传的协议，或配置受控的对象存储与临时授权链接。先用非敏感素材测试。
- SQLite 模式只部署一个实例。要扩容，先单独验证 PostgreSQL、Redis、共享存储和数据迁移。切换数据库连接不会自动复制旧数据。

## 5. 运维与数据

```sh
curl -fsS http://127.0.0.1:3000/api/health/ready
docker compose logs --tail=100 mtdada
docker compose stop
docker compose start
```

| 内容 | 直接运行 | Docker Compose |
| --- | --- | --- |
| 账号、渠道、任务和画布 | data/mtdada.db | mtdada_workspace 卷内的 /data/mtdada.db |
| 设置密钥、插件、临时文件 | 保留完整 data/ 目录，含 .settings-key 等隐藏文件 | 同一命名卷 /data |
| 新增普通媒体 | 启用 OSS 后存入指定 Bucket。默认本地目录为 data/resources/ | 启用 OSS 后存入指定 Bucket。默认本地目录为 /data/resources/ |
| 更改数据位置 | 启动前设置 MTDADA_BACKEND_DATA_DIR 为绝对路径 | 调整卷挂载前先备份并迁移 |

升级前停服并备份完整数据目录或命名卷，包括可能存在的 `.settings-key`、SQLite 的 WAL 文件和素材。保留原程序及对应备份，便于回退。不要运行 `docker compose down -v`，它会删除命名卷。直接运行与 Docker 使用各自的存储，切换方式时需自行迁移。

## 6. 精简范围

| 范围 | 内部版处理 |
| --- | --- |
| 首页与工作台 | 首页保留文本、图片、视频和最近画布。保留图片和视频工具、参考素材、任务历史 |
| 自由画布与素材 | 保留节点编辑、连接、导入导出、同步、素材上传与下载。精简添加节点菜单和项目关联操作 |
| 管理后台 | 保留用户与分组、渠道、协议、模型、工具模板、统计、日志、并发、存储与备份 |
| 插件 | 仅加载随项目提供的 OpenAI、百炼、火山方舟、即梦、MiniMax 和可灵官方协议包。协议启停由管理员统一管理 |
| 账号验证 | 进入后台短信设置管理短信服务商、渠道和模板 |
| 数据 | 新库按个人创作功能建表。升级时保留已有数据，不自动清除旧表或用户文件 |

## 7. 百炼 Vidu 图片与可灵视频

在百炼华北 2（北京）工作空间开通目标模型。在后台创建百炼系统渠道，填写 `https://{WorkspaceId}.cn-beijing.maas.aliyuncs.com`，将占位符替换为工作空间 ID，使用同地域的 API Key。参考素材需要能通过公网 URL 读取。

| 功能 | 请求协议 | 接入说明 |
| --- | --- | --- |
| Vidu 图片生成、参考生图和编辑 | `dashscope-vidu-image` | [支持的型号、尺寸和参考图数量](plugin-packages/dashscope-vidu-image/README.md) |
| 可灵视频生成 | `dashscope-kling-video` | [首尾帧、参考素材和时长限制](plugin-packages/dashscope-kling-video/README.md) |

开发说明见 [DEVELOPMENT.md](DEVELOPMENT.md)。遵守上游 LICENSE、NOTICE 及第三方组件各自的许可说明。
