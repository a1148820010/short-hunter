# 超短猎手 Android

面向沪深 A 股的手机研究工具。支持候选扫描、尾盘条件检查、手工自选、波段研究、历史回测、持仓和成交流水。行情仅取东方财富与腾讯公开免费接口。记录成交和回测只会更新本机账本或模拟结果。

## 安装

1. 打开 [GitHub Actions](https://github.com/a1148820010/short-hunter/actions/workflows/build-apk.yml)，选择 `feature/ai-swing-research` 的成功运行。
2. 下载 `ShortHunter-Android` 并解压。安装 `ShortHunter.apk`。同包中的 `SHA256SUMS` 可用于校验文件。
3. APK 支持 Android 7.0（API 24）及以上。普通推送构建使用 CI 测试证书。若既有安装使用不同证书，先导出账本并确认备份可用，再移除旧版并安装新包。

## 行情与研究

- 东方财富提供主报价、证券搜索、市场初筛、估值字段、资金流向日K、财报和公告索引。腾讯提供独立报价校验，东方财富日K不可用时可尝试腾讯日K。
- 主报价取东方财富 `f86` 时间戳。盘中超过 120 秒的报价不产生规则信号。只比较同一北京时间日期的双源报价，盘中腾讯报价也需在时效窗口内。单源与异常状态在页面提示。
- 持仓盈亏刷新独立读取报价。单只日K失败时仍可查看该持仓的有效报价。
- 研究工具中可复制行情快照生成的提示词。独立的 AI 服务接口需手动输入 HTTPS 地址和密钥，可能产生模型调用费用。密钥只留在页面内存，模型调用不为行情数据源。

## 回测

使用前复权收盘价判断 MA5、MA10、MA20、MA60 趋势，使用未复权日K和可用前收估算成交。按次日开盘、T+1、止损跳空、停牌条和涨跌停约束模拟，计入股数申报限制、最低佣金、过户费、历史印花税和滑点。持仓期末按收盘估值并估算退出费用。

免费历史接口可能限量，实际起止日及数据源随结果显示。历史 ST 状态、IPO 与重新上市期间规则、权益变动、缺失交易日和排队成交无法从这些日K完全重建。日K涨跌停拦截为保守近似。公司行动没有补记现金分红或实际股份变化。不同股票分别使用独立本金。

规则参考：[证监会上海监管局 2026 年交易规则](https://www.csrc.gov.cn/shanghai/c105566/c7643909/content.shtml)、[财政部证券交易印花税公告](https://www.mof.gov.cn/jrttts/202308/t20230828_3904235.htm)。

## 持仓、流水与提醒

- “持仓流水”默认把当日已成交记录同步计入持仓。买入含费用更新移动加权成本，卖出扣减股数。可取消同步。补录历史只记流水。
- “生成 JSON 备份”显示当前持仓和流水的完整备份文本，剪贴板可用时同时复制。将文本另存。恢复接受旧版 V1 和 V2，验证后一次性覆盖账本。清除应用数据或卸载前请备份。
- “风险提醒”可启用前台每 120 秒扫描，按代码和规则进行 30 分钟去重。Android 13 及以上的系统通知需明确授权。
- “后台持仓检查”需手动启用。Android JobScheduler 在网络可用时择机执行，最低间隔约 15 分钟，实际可被省电策略推迟。任务只检查沪深持仓成本下跌阈值，并跳过非北京时间常规交易时段及已过时报价。强行停止应用后需重新打开并确认排程。

## 开发、构建和发布

依赖 Node.js 22、JDK 17、Gradle 8.9 和 Android SDK 35（build-tools 35.0.0）。

```sh
node --test tests/*.test.cjs
node scripts/verify-market.cjs
gradle :app:assembleRelease :app:assembleReleaseAndroidTest
```

分支推送触发 JS 回归测试、APK 签名与元数据校验，并用 Android 35 模拟器安装实际构建的 APK，执行 WebView、账本和 Android 通知冒烟测试。Actions 保存 APK、签名、校验和及安装日志。

如需生成可长期升级的正式签名包，在 GitHub Secrets 配置 `SHORTHUNTER_KEYSTORE_BASE64`、`SHORTHUNTER_STORE_PASSWORD`、`SHORTHUNTER_KEY_ALIAS` 和 `SHORTHUNTER_KEY_PASSWORD` 并保管原始密钥。手动运行 APK 工作流并选择 `feature/ai-swing-research`。选择 `draft_release` 时，流程仅在签名和安装验收通过后创建 GitHub 预发布草稿，可由维护者检查后发布。
