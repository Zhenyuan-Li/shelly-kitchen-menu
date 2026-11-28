# 部署

这是一个 Node.js 单实例应用，无构建步骤。运行时只依赖 `docx`，用于导出 Word。前端无需框架或打包器。

## Node.js 主机

```sh
npm ci --omit=dev
HOST=0.0.0.0 PORT=3000 DATA_DIR=/var/lib/menu ADMIN_PASSWORD='your-password' npm start
```

通过 HTTPS 反向代理访问；密码通过平台环境变量或 secret 设置。HTTP Basic 登录由浏览器提供，用户名可填 `admin`。默认本机访问不要求密码。`.env.example` 仅说明变量，应用不会自动读取 `.env`。

必须给 `DATA_DIR` 配置持久磁盘，并确保运行用户可读写。复制当前 `data/menus/` 到该目录的 `menus/` 中即可迁移现有菜单。不要同时启动多个服务实例写同一数据目录。

## Docker

```sh
docker build -t weekly-menu .
docker run --rm -p 3000:3000 -e ADMIN_PASSWORD -v menu-data:/app/data weekly-menu
```

先在 shell 中设置 `ADMIN_PASSWORD`。镜像不包含个人菜单，首次运行会创建空数据目录；使用管理界面导入 JSON 备份，或将菜单文件放入持久卷。

## 验证

受密码保护的部署可使用 `/api/health` 做健康检查。发布前检查保存后重启是否保留数据，以及浏览器预览的中文字体。Word 文件使用 Arial Unicode MS 字体声明；没有该字体的电脑会使用 Word 的字体替代。
