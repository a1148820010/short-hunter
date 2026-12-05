# 超短猎手 Android

手机端A股研究工作台，GitHub Actions 自动生成 Android APK。

## 现有功能
- 原有超短线候选扫描、尾盘确认、风险过滤、自选股。
- 东方财富行情与历史K线，腾讯报价交叉校验（可用时）。
- 透明的基础技术信号计算。

## 5.0 AI波段研究中心
- 面向1–3个月A股波段研究，支持用户输入最多30只候选股。
- 行情/技术与资金评分最高60分；行业、基本面和估值在取得可靠证据前不计分。
- 手动协作：生成可复制到ChatGPT、Claude等AI的结构化研究提示词。
- API自动分析：支持OpenAI、DeepSeek、Anthropic Claude及OpenAI兼容接口。
- API Key仅在当前页面内存中使用，不写入本地存储或研究提示词；仅允许HTTPS。
- 本机保存研究任务摘要，不保存API密钥。

## 当前版本边界
- 5.0首版是候选池扫描，不是全A股全市场自动扫描。
- API模式本身不提供联网搜索；公告、财报、估值和引用必须独立核验。
- 当前研究记录仅记录任务摘要，尚不是完整的实盘交易绩效/回测系统。
- 行情接口可能延迟或缺失，数据异常时应停止据此交易。

## 构建
GitHub Actions 在 main 推送、针对 main 的 Pull Request 和手动触发时构建APK。

CI now installs explicit Android 35 SDK packages instead of the removed legacy `tools` package.
