# railway-vless-node

VLESS over WebSocket 节点，部署在 Railway 免费试用上。

## 路由

| 路径 | 用途 |
| --- | --- |
| `GET /` | 健康检查，返回纯文本 `ok` |
| `GET /sub` | 返回 base64 编码的订阅（多行 `vless://` 链接，`\n` 连接后整体 base64） |
| `WS /ws` | VLESS over WebSocket，TCP 转发，UUID 校验通过后才建连 |

## 环境变量

| 变量 | 说明 |
| --- | --- |
| `PORT` | 监听端口，Railway 会注入，默认 `8080` |
| `BIND` | 监听地址，默认 `0.0.0.0`；本地测试用 `127.0.0.1` |
| `UUID` | VLESS 用户 UUID（必填，握手校验用；不要提交进仓库） |
| `DOMAIN_US` | 美国加利福尼亚（US West）部署的公开域名，用于生成订阅链接 |
| `DOMAIN_SG` | 新加坡（Southeast Asia）部署的公开域名，用于生成订阅链接 |

`DOMAIN_US` / `DOMAIN_SG` 都没设时，`/sub` 用请求 Host 生成一条本机节点的链接。

订阅链接格式：

```text
vless://<UUID>@<host>:443?encryption=none&security=tls&sni=<host>&type=ws&host=<host>&path=%2Fws#<中文备注>
```

美国节点备注 `美国-加利福尼亚`，新加坡节点备注 `新加坡`。

## 部署（Railway）

1. 在 Railway 用 GitHub 登录新建项目，从本仓库部署两个服务：
   - 服务 1：区域 US West（美国加利福尼亚），生成公开域名，目标端口 `8080`
   - 服务 2：区域 Southeast Asia（新加坡），生成公开域名，目标端口 `8080`
2. 两个服务都设置环境变量：`UUID`（同一个值）、各自的 `DOMAIN_US` / `DOMAIN_SG`（填自己的公开域名）。
3. 访问 `https://<域名>/` 应返回 `ok`；`https://<域名>/sub` 返回订阅。

## 本地运行

```bash
npm install
UUID=<你的 UUID> PORT=8080 node server.js
```
