# Playwright 网页动作流程图

本文件由 `scripts/generate-playwright-workflow.mjs` 生成。动作编号是稳定索引；源码行号仅用于当前版本导航。

```mermaid
flowchart LR
  PW_01["PW-01 识别当前页面类型<br/>classifyPlatformUrl<br/>src/browser/qianchuan-driver.ts:19"]
  PW_02["PW-02 恢复持久化登录会话<br/>ensureCookieSession<br/>src/browser/qianchuan-driver.ts:84"]
  PW_03["PW-03 新建目标账户标签页<br/>openTargetAccountTab<br/>src/browser/qianchuan-driver.ts:31"]
  PW_04["PW-04 导航并校验素材分析页<br/>navigateToMaterialAnalysis<br/>src/browser/qianchuan-driver.ts:99"]
  PW_05["PW-05 设置统计日期<br/>setDateRange<br/>src/browser/qianchuan-driver.ts:169"]
  PW_06["PW-06 选择推商品或推直播<br/>selectFilter<br/>src/browser/qianchuan-driver.ts:235"]
  PW_07["PW-07 等待筛选结果稳定<br/>waitForFilterData<br/>src/browser/qianchuan-driver.ts:283"]
  PW_08["PW-08 导出原始素材表<br/>exportMaterials<br/>src/browser/qianchuan-driver.ts:311"]
  PW_09["PW-09 搜索素材 ID<br/>collectScripts<br/>src/browser/collector.ts:165"]
  PW_10["PW-10 打开素材内容详情<br/>readScript<br/>src/browser/qianchuan-driver.ts:372"]
  PW_11["PW-11 读取脚本 DOM 并在平台无脚本时留存视频首帧<br/>readScript<br/>src/browser/qianchuan-driver.ts:377"]
  PW_12["PW-12 关闭内容详情弹窗<br/>closeContentDialog<br/>src/browser/qianchuan-driver.ts:320"]
  PW_01 --> PW_02
  PW_02 --> PW_03
  PW_03 --> PW_04
  PW_04 --> PW_05
  PW_05 --> PW_06
  PW_06 --> PW_07
  PW_07 --> PW_08
  PW_07 --> PW_09
  PW_09 --> PW_10
  PW_10 --> PW_11
  PW_11 --> PW_12
```

## 动作—代码映射

| 编号 | 网页动作 | Playwright 入口 | 源码 | 目标/定位意图 |
|---|---|---|---|---|
| PW-01 | 识别当前页面类型 | `classifyPlatformUrl()` | [src/browser/qianchuan-driver.ts:19](../src/browser/qianchuan-driver.ts#L19) | URL hostname/path |
| PW-02 | 恢复持久化登录会话 | `ensureCookieSession()` | [src/browser/qianchuan-driver.ts:84](../src/browser/qianchuan-driver.ts#L84) | Cookie 自动恢复或目标 URL |
| PW-03 | 新建目标账户标签页 | `openTargetAccountTab()` | [src/browser/qianchuan-driver.ts:31](../src/browser/qianchuan-driver.ts#L31) | context.newPage() + 目标账户直达 URL |
| PW-04 | 导航并校验素材分析页 | `navigateToMaterialAnalysis()` | [src/browser/qianchuan-driver.ts:99](../src/browser/qianchuan-driver.ts#L99) | 素材分析、视频素材、筛选和搜索框 |
| PW-05 | 设置统计日期 | `setDateRange()` | [src/browser/qianchuan-driver.ts:169](../src/browser/qianchuan-driver.ts#L169) | 开始日期、结束日期和真实日历单元格 |
| PW-06 | 选择推商品或推直播 | `selectFilter()` | [src/browser/qianchuan-driver.ts:235](../src/browser/qianchuan-driver.ts#L235) | 可见筛选文本或 DOM 回退节点 |
| PW-07 | 等待筛选结果稳定 | `waitForFilterData()` | [src/browser/qianchuan-driver.ts:283](../src/browser/qianchuan-driver.ts#L283) | 3 秒稳定窗口及“加载中”消失 |
| PW-08 | 导出原始素材表 | `exportMaterials()` | [src/browser/qianchuan-driver.ts:311](../src/browser/qianchuan-driver.ts#L311) | 唯一下载按钮 |
| PW-09 | 搜索素材 ID | `collectScripts()` | [src/browser/collector.ts:165](../src/browser/collector.ts#L165) | 素材名称或 ID 搜索框、搜索提交控件 |
| PW-10 | 打开素材内容详情 | `readScript()` | [src/browser/qianchuan-driver.ts:372](../src/browser/qianchuan-driver.ts#L372) | 列表行内“内容”入口 |
| PW-11 | 读取脚本 DOM 并在平台无脚本时留存视频首帧 | `readScript()` | [src/browser/qianchuan-driver.ts:377](../src/browser/qianchuan-driver.ts#L377) | “内容分析”标签、脚本/公式 DOM、详情内可播放视频 |
| PW-12 | 关闭内容详情弹窗 | `closeContentDialog()` | [src/browser/qianchuan-driver.ts:320](../src/browser/qianchuan-driver.ts#L320) | 左上角关闭控件、几何回退或 Escape |

## 阅读边界

- PW 编号只覆盖网页动作；账户遍历、Excel 合并、文案分析和汇总属于业务编排。
- selector 和等待实现仍以源码为唯一事实来源；本表不复制 selector。
- 修改动作标记、函数符号或动作顺序后必须重新运行生成脚本和契约测试。
