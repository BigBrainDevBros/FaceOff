# 对枪 FaceOff Next

[English](readme.md)

一款在浏览器里运行的 1v1 回合制战术射击游戏，从零重写，源码可读。

**声明：模仿 CS2，但未逆向任何内容。** 本项目与 Valve 没有任何关联，也未获其认可；不使用 Valve 的任何素材或代码，
数值来自公开资料。模型、声音、图标、地图和文字均为本项目制作或采用 CC0 授权（见 `credits.md`）。

## 运行

```sh
npm ci
npm run build          # 在本目录生成 index.html 和 app.js
python3 -m http.server # 或任意静态服务器，然后打开 http://localhost:8000/
```

游戏需要 WebGL2。地址后加 `?auto=1` 直接开一局人机（数字越大机器人越强）。

## 构建、测试、发布

| 命令 | 作用 |
|---|---|
| `npm run build` | 生成压缩且可复现的 `app.js` 和 `index.html`；超过 6 MB 失败，超过 4 MB 警告 |
| `node tools/build.mjs --report` | 同上，并列出各模块体积 |
| `node tools/build.mjs --check` | 不写文件；已提交的产物与重新构建的结果不一致时失败 |
| `node tools/build.mjs --dev --out 目录` | 在别处生成未压缩版本 |
| `npm test` | Node 测试，含下述约定的契约测试 |
| `node tools/soak.mjs --seconds 30` | 不开浏览器让机器人对打：检查异常、NaN、卡住、回合时长、每帧耗时 |
| `node tools/smoke.mjs` | 真实浏览器冒烟：试玩，检查页面报错、绘制调用、三角形数和内存泄漏 |
| `node tools/shot.mjs --name x --q auto=1` | 截图到 `shots/`，同一时间只开一个浏览器 |
| `node tools/zip.mjs --out file.zip` | 打包上传到 Bilibili Toy 等静态托管：只有 `index.html` 和 `app.js`，相对路径 |
| `node tools/trial.mjs` | 生成 `dist/trial/`：单个 HTML 文件的试玩版，没有账号，不碰线上存档，上线前试玩用 |

浏览器工具会自动寻找 Playwright 和 Chrome，可用环境变量 `PLAYWRIGHT`、`CHROME` 指定；没有浏览器时打印 `SKIP`
并正常退出。CI 任务是 `.github/workflows/ci.yml` 里的 `next`。

## 结构与分工

接口约定（单位、指令、事件、地图格式、模块导出）见 `architecture.md`。

| 路径 | 内容 | 负责方 |
|---|---|---|
| `src/app.js`、`src/i18n.js`、`src/shared.js`、`architecture.md` | 装配与公共约定 | 主控 |
| `src/sim`（武器、战斗、命中框、投掷物）、`src/fx`、`src/view` | 枪法手感、特效、镜头 | 枪法 |
| `src/sim`（世界、移动、模拟、随机数）、`src/net`、`src/client` | 物理、联机、预测、输入 | 移动与网络 |
| `src/sim/rules.js`、`src/sim/economy.js`、`src/menu`、`src/settings.js` | 回合、经济、菜单、设置 | 菜单与规则 |
| `src/viewmodel` | 第一人称武器、角色、模型 | 模型 |
| `src/maps`、`src/render` | 地图与渲染 | 地图 |
| `src/hud`、`src/audio`、`src/ui` | 界面、合成音效、主题和图标 | 界面与音频 |
| `src/account`、`src/bot` | 账号、进度、机器人 | 账号与机器人 |
| `test`、`tools` | 测试、构建、打包 | 测试 |

`src/sim`、`src/maps`、`src/bot` 要能在 Node 里运行：不用 DOM、three、`Math.random`、`Date.now`、`performance`。
玩家能看到的文字写成 `t(中文, 英文)` 或 `{ zh, en }`。文件名一律小写。

## 添加武器

1. `src/sim/weapons.js`：画一条后坐力轨迹，在 `WEAPONS` 里加一项（照抄同类武器），中英文名都要填。
2. `src/viewmodel/weapons.js`：在 `BUILD` 里用同一个 id 写模型；图标由模型自动渲染。
3. `src/viewmodel/grips.js` 和 `clips.js`：持握位置、摆放、后坐动画。
4. `src/audio/synth.js`：在 `GUNS` 里定义枪声（不写则用同类默认音）。
5. `src/menu/catalog.js`：购买分类；要让机器人购买就改 `src/bot/buy.js`。
6. `src/net/codec.js`：把 id 加进词表。
7. 运行 `npm test`，再用 `tools/shot.mjs` 看效果。

## 添加地图

1. `src/maps/<id>.js`：默认导出一个 `MapDef`，用 `kit.js` 的 `createKit()` 搭建（参考 `yard.js`）。只做原创布局。
2. 导航：在 `<id>.nav.js` 里写好 `NAV_SEEDS`，运行 `node src/maps/navgen.js <id>`。
3. 在 `src/maps/index.js` 注册。
4. 运行 `npm test` 和 `node tools/soak.mjs --map <id>`。

本仓库代码采用 MIT 许可（`../license`）；打包产物保留了第三方库的许可声明。
