# 部署

## Vercel：纯静态生产版

仓库根目录的 `vercel.json` 已配置 Framework 为 Other、输出目录为 `public`，部署时运行 `npm ci` 和 `npm test`，通过后仅发布静态文件，不运行 Node 服务。将仓库导入 Vercel 即可使用此配置；无需数据库、ADMIN_PASSWORD 或其他环境变量。不添加 API Functions 或指向本地服务的代理。

线上功能：中英文切换、七日菜单编辑、浏览器实时预览、打印 / 保存 PDF、JSON 下载备份和导入。菜单只存在当前页面内存中，不上传、不自动保存；刷新或关闭前请下载备份。语言偏好单独保存在浏览器 localStorage，不含菜单内容。

保存到本机、已保存菜单历史和 Word 导出只在 `npm start` 本地服务模式显示。线上不会探测或调用 `/api/*`，也不会连接访问者的 localhost。预览和导入验证在浏览器运行，共用本地服务的数据校验与排版代码。

生产静态文件 `public/js/runtime.js` 固定关闭本地功能；本地 Node 服务在同路径提供开启标记。此标记只决定 UI，线上没有后端可调用。不要把它手动改成 true。

只发布 `public/`，不发布仓库根目录。`.vercelignore` 另行排除个人菜单、备份和密钥。Vercel 配置包含防外站嵌入、禁止 MIME 嗅探和 Referrer 保护响应头。

参考：[Vercel 构建配置](https://vercel.com/docs/builds/configure-a-build)、[vercel.json 配置](https://vercel.com/docs/project-configuration/vercel-json)。

## Vercel 访问统计与性能

静态页面加载 Vercel Web Analytics 和 Speed Insights 脚本，无需安装 npm 包或增加构建步骤。先在 Vercel 对应项目的 Analytics 和 Speed Insights 页面启用免费层，然后重新部署。不要选择 Plus 或付费升级。

`public/js/telemetry.js` 仅在 HTTPS 静态站点启用；本地 Node 服务、localhost 和 loopback 预览不加载统计脚本。仅使用默认页面访问和性能指标，不发送菜单、菜名或自定义事件。菜单内容仍不上传，但线上访问和性能元数据会发送给 Vercel。

部署后检查 `/_vercel/insights/script.js` 和 `/_vercel/speed-insights/script.js` 返回成功，并访问网站后在仪表盘查看数据。广告拦截器可能阻止采集。

## 本地完整功能

```sh
npm ci
npm start
```

访问 http://127.0.0.1:3000。菜单和修订备份保存在忽略提交的 `data/` 中，可用 `DATA_DIR` 指定目录。文件存储仅支持单实例；不需要将本地数据迁移到生产环境。

默认只监听本机。本地 Node 服务仍保留密码保护：如明确通过非 loopback 地址运行，或设置 `NODE_ENV=production`，必须通过环境变量设置至少 20 字符的 `ADMIN_PASSWORD`。不要在公网暴露此本地服务；Vercel 只使用上述静态模式。`.env.example` 仅说明变量，应用不自动读取 `.env`。

## 验证

`npm test` 检查菜单校验、双语排版、转义和本地存储。静态模式下确认保存、历史和 Word 按钮隐藏，编辑和语言切换后预览可用，JSON 能往返导入，网络请求没有 `/api/*`。本地模式另查保存、重新加载和 Word 下载。

## GitHub Actions 与自动生产部署

`.github/workflows/ci.yml` 在每次 push、pull request 或手动触发时使用 Node 22 运行 `npm ci` 和 `npm test`。本地 commit 不触发，push 到 GitHub 才触发。

Vercel Git 集成负责部署，GitHub Actions 负责显示 CI 结果；无需在 GitHub 保存 Vercel token。两者独立启动，因此 Vercel 自身也运行 `npm test`，失败时不会发布该次部署。

首次在 Vercel 导入 `Zhenyuan-Li/shelly-kitchen-menu`，确认 Production Branch 为 `main`、Root Directory 为仓库根目录，并启用 Git 自动部署。随后每次 push 到 `main` 都会创建生产部署；其他分支产生预览。`vercel.json` 明确启用 Git 部署，但账号授权、项目关联和生产分支需要在 Vercel 仪表盘设置。

如果从未创建项目，必须先完成首次导入；仓库文件不能替代账号授权。发布前在项目 Analytics 和 Speed Insights 启用免费层。确认 GitHub 仓库 Settings → Actions 允许此工作流运行。
