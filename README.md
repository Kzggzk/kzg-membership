# KZG 会员站 v1（纯静态多页面版）

面向宏观、行业与全球市场学习框架的纯静态多页面会员站，零构建依赖，支持开箱即用的「降级模式」与一键接入 Supabase Auth / Postgres（含 RLS 行级权限隔离）。

---

## 1. 目录结构

| 文件 | 用途 |
|---|---|
| `index.html` | 落地页：首屏主旨、适合人群、内容方向、三层权益预览、合规边界与 FAQ |
| `auth.html` | 注册 / 登录 / 忘记密码 / 密码重置回跳（基于 Supabase Auth 邮箱认证） |
| `benefits.html` | 会员权益页：免费注册会员 / 半年卡（意向登记）/ 年卡（意向登记），价格位统一「即将开放」 |
| `join.html` | 开通意向登记页：收集姓名、联系邮箱、微信号、意向卡种、关注方向与问题；不收款 |
| `member.html` | 会员专享区：核验登录 session（未登录跳 `auth.html`）、区分「已注册未登记」与「已登记」视图 |
| `privacy.html` | 隐私说明与完整免责声明（`#disclaimer`） |
| `config.js` | 全站配置（`SUPABASE_URL`、`SUPABASE_ANON_KEY`、`CONTACT_EMAIL`） |
| `app.js` | 全站共用逻辑：Supabase 初始化、导航登录态切换、专享区拦截、登记提交与降级兜底 |
| `style.css` | 白底黑字简洁视觉，移动端优先（375px 基准，正文 ≥16px，按钮高 ≥48px） |
| `supabase-schema.sql` | 建表与 RLS 策略 SQL（`profiles`、`leads`、`posts`） |
| `SELF-CHECK.md` | 自动化合规与结构自检报告 |

---

## 2. 降级模式（零后端即可上线）

当 `config.js` 中 `SUPABASE_URL` 或 `SUPABASE_ANON_KEY` 任一为空字符串 `""` 时，站点自动进入**降级模式**，不会抛出任何脚本错误：

- **`auth.html`**：显示「注册功能即将开放」提示与「先登记意向」按钮，并自动禁用登录/注册/重置表单。
- **`join.html`**：顶部明示不收款、仅作意向登记；提交表单后自动组装 `mailto:` 链接（收件人取 `CONTACT_EMAIL`），同时展示登记正文、收件邮箱及「复制登记内容」按钮，兼容内置浏览器无法唤起邮件客户端的场景，并提示「请在邮件中点击发送后才算完成」。
- **`member.html`**：显示「专享区即将开放」提示并引导前往 `join.html`。

---

## 3. Supabase 接入步骤

1. 在 [Supabase](https://supabase.com/) 创建新项目。
2. 打开 **SQL Editor**，将 `supabase-schema.sql` 全文粘贴并执行，创建 `profiles`、`leads`、`posts` 三张表、注册触发器及严格 RLS 策略（匿名用户零权限，登录用户仅可读写自己的 `profiles` / `leads`，并按登记状态读取已发布的 `posts`）。
3. 打开 **Authentication → URL Configuration**：
   - 将 **Site URL** 设为正式部署域名（例如 `https://your-domain.com`）。
   - 在 **Redirect URLs** 添加 `https://your-domain.com/auth.html`（用于邮箱验证与重置密码回跳）。
4. 打开 **Project Settings → API**，复制 **Project URL** 与 **anon public key**，填入 `config.js`：
   ```js
   window.KZG_CONFIG = {
     SUPABASE_URL: "https://your-project-ref.supabase.co",
     SUPABASE_ANON_KEY: "your-anon-public-key",
     CONTACT_EMAIL: "kzg6886@muse.ai"
   };
   ```
   > **安全提示**：严禁将 `service_role` key 填入 `config.js` 或任何前端文件。
5. （可选）在 Supabase **Table Editor → posts** 中录入至少 1 篇 `access_level = 'registered'` 导读与 3 篇 `access_level = 'lead'` 专享内容，并将 `is_published` 设为 `true`、`published_at` 设为当前时间。

---

## 4. 部署方式

本项目为纯静态 HTML/CSS/JS，无需打包编译：

- **本地预览**：在目录内执行 `python3 -m http.server 8080`，浏览器访问 `http://localhost:8080/index.html`。
- **Netlify / Cloudflare Pages / Vercel / GitHub Pages**：直接将该目录作为发布根目录（Publish directory: `.`，Build command 留空）上传或关联仓库即可部署。
- **任意静态 Web 服务器（Nginx / Caddy）**：将目录内文件拷贝至站点根路径，确保支持 HTTPS（Supabase Auth 邮件回跳与剪贴板 API 均依赖 HTTPS）。

---

## 5. 合规与上线前提醒

- 全站不含收款入口与价格数字，所有页面页脚均保留免责声明。
- 正式对外公开收集用户信息前，请结合业务主体完成隐私说明中运营主体信息的确认与公示，并验证目标访问地区的网络连通性。
