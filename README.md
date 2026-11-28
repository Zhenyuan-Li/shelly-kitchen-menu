# 一周好好吃饭 · 菜单工作室

本地优先的中文周菜单管理工具。填写每天午饭和晚饭，实时预览卡通菜单，打印单页 A4 或下载可编辑的 Word 文件。没有带饭相关标签；空白餐次保留手写空间。

## 启动

需要 Node.js 22 或更新版本。

```sh
npm install
npm start
```

打开 http://127.0.0.1:3000 。开发时使用 `npm run dev`，服务端文件变化会重启服务。前端修改后刷新浏览器。

## 使用

1. 选择开始日期，或使用“上一周 / 下一周”。日期代表这份七日菜单的第一天，不强制周一。
2. 每行填写一道菜；不确定的餐次保持空白。
3. 可勾选“午晚饭合并”。已有晚饭菜品会在确认后移到午晚饭。
4. 点击“保存菜单”，或按 Cmd/Ctrl + S。输入不会自动写入磁盘，离开未保存页面会提示。
5. 点击“打印 / 存为 PDF”：A4、纵向、100%，开启背景图形并关闭浏览器页眉页脚。
6. 点击“下载 Word”可继续编辑文字。Word 与浏览器使用同一份数据，排版分别适配，Word 不保留网页的圆角。当前示例已验证为一页；超长内容可能增加 Word 页数。打印预览会自动缩放并提示过密内容。

每顿最多 8 道菜，每道菜最多 80 个字；标题最多 30 个字。日期只允许 2000—2100 年。可使用“备份菜单 / 导入备份”迁移数据。

## 目录

```text
public/                 管理界面、样式、插画素材
  js/app.js             表单、预览与保存交互
  css/admin.css         管理界面样式
  css/menu.css          A4 菜单打印样式
src/
  domain/menu.js        日期、菜单模型和输入校验
  server/index.js       HTTP 路由与启动入口
  server/store.js       按周持久化、原子写入与冲突检测
  server/render.js      浏览器菜单渲染
  server/export-docx.js 可编辑 Word 导出
 data/menus/            保存的菜单 JSON
 data/backups/          修改前的自动备份，Git 忽略
 tests/                 数据校验与存储测试
 docs/                  部署和素材说明
 archive/prototype/     原始 demo、Python 脚本和历史 PDF
```

菜单文件保留在本地 Git 项目；运行中的保存操作不会自动 commit。原始演示被完整归档，不再参与服务运行。代码注释使用英文。

## 数据与可靠性

每周使用一个 `YYYY-MM-DD.json` 文件。更新通过同目录临时文件加原子重命名完成，上一版存入 `data/backups/`。版本号防止多个浏览器标签页覆盖彼此的修改。此存储方式用于单个 Node.js 实例；多实例部署前应改用数据库或共享事务存储。

```sh
npm test
```

日期跨月/跨年、输入限制、原子保存、并发冲突和 HTML 转义均有测试。详见 `docs/verification.md`。

## 部署

支持普通 Node.js 主机或 Docker。可配置 `HOST`、`PORT`、`DATA_DIR`、`ADMIN_PASSWORD`。默认仅监听本机；绑定外网地址时必须配置管理密码。访问时用户名可填 `admin`，密码使用 `ADMIN_PASSWORD`。

参见 `docs/deployment.md`。本项目不配置 Git remote，也不自动发布。
