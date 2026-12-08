# 国内加速接入清单（备案通过后照此执行）

> 现状：站点已同步到 COS 桶 `raysun-site-1339311273`（北京），共 93 个对象。
> 但 **COS 默认域名对 HTML 强制下载**，必须绑定**已备案的自定义域名 + CDN** 才能正常当网页用。

---

## 前置条件

- [ ] `raysun.asia` 已完成 ICP 备案（个人或企业主体都可以；个人只要身份证）
- [ ] 备案主体与腾讯云账号一致
- [ ] 备案通过后 24 小时内生效（管局同步有延迟）

---

## 第一步：COS 绑定自定义 CDN 域名（你操作，约 10 分钟）

1. 打开 [COS 控制台](https://console.cloud.tencent.com/cos5) → 存储桶 `raysun-site-1339311273`
2. 左侧 **域名与传输管理 → 自定义 CDN 加速域名 → 添加域名**
3. 填写：
   - **域名**：`raysun.asia`
   - **加速地域**：中国境内
   - **源站类型**：**静态网站源站**（重要：这样 `/login` 这类无扩展名也能命中）
   - **回源鉴权**：不需要（桶是公有读）
4. 创建后，列表会给出一个 **CNAME 值**，记下来

> 若提示"域名未备案" → 说明备案还没同步，等 24 小时再试

---

## 第二步：配置 HTTPS（你操作，约 10 分钟 + 30 分钟生效）

1. 在 CDN 控制台找到刚加的域名 → **HTTPS 配置**
2. 申请**免费 DV 证书**（腾讯云免费，自动续期）
3. 开启 **强制 HTTPS 跳转**

---

## 第三步：开启压缩与缓存（你操作，5 分钟）

1. **智能压缩**：默认已对 `.html/.js/.css/.json` 开启 Gzip —— 确认是"已开启"
   （注意：我们的文件已是预压缩 gzip 上传，若发现双重压缩，把智能压缩关掉，二选一）
2. **缓存配置**：
   - `.html` 与无扩展名路径 → `no-cache`（我们在对象上已设好，通常无需再配）
   - 其余静态资源 → 7 天

---

## 第四步：DNS 切换（你操作，5 分钟）

在 DNSPod（或域名 DNS 服务商）添加：

| 记录类型 | 主机记录 | 线路 | 记录值 |
|---|---|---|---|
| CNAME | `@` | **中国境内** | 第一步拿到的 CNAME 值 |
| CNAME | `@` | 默认（海外） | 保持现有 Cloudflare 记录 |

> 这样国内走腾讯云、海外走 Cloudflare，互不影响。
> **建议先只切一条线路观察 1 天**，确认无问题再切全部。

---

## 第五步：验证（我做）

切换后我会逐项核对：

- [ ] 8 个页面 HTTP 200、`Content-Type: text/html`、`Content-Disposition` 不是 attachment
- [ ] TTFB 进入 0.1 秒量级
- [ ] 登录、AI 提问、向量检索、头像上传全部正常
- [ ] Service Worker 在新域名下正常注册与缓存
- [ ] 回滚预案：删掉 DNSPod 的国内线路记录即可退回 Cloudflare

---

## 日常发布

```powershell
# 只发 Cloudflare（现状）
C:\dev\raysun\tools\deploy.ps1

# 同时更新 CF + COS 镜像
C:\dev\raysun\tools\deploy.ps1
node C:\dev\raysun\tools\mirror-cos.cjs
```

> `mirror-cos.cjs` 会自动：gzip 压缩文本、设置 `Content-Disposition: inline`、
> 为 7 个页面补无扩展名副本、跳过 `_headers`。

---

## 如果备案办不下来

- 保持 Cloudflare 不变
- 首次打开受跨境线路影响（实测丢包 66%、RTT 417ms）
- **复访 3–30 毫秒**（Service Worker 缓存），体验差异主要在首次
