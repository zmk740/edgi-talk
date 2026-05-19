# Edgi-Talk 咳嗽与环境健康监测项目阶段总结

更新时间：2026-05-19

## 1. 项目定位

本项目基于 PSoC Edge E84 Edgi-Talk 开发板和 RT-Thread Studio，面向课程项目实现一个“端侧咳嗽检测 + 环境健康监测 + 云端/本地可视化”的完整物联网系统。

当前系统目标是：

- 使用开发板采集声音数据。
- 在开发板端运行官方 DEEPCRAFT 咳嗽检测模型。
- 将咳嗽事件、温度、湿度、噪声等数据通过 MQTT 上传。
- 在云端 Grafana 和本地网页中展示数据。
- 在本地网页中加入 AI 健康分析，用于分析咳嗽与温湿度之间的关系。

系统整体链路：

```text
PSoC Edge E84 Edgi-Talk
  -> RT-Thread
  -> DEEPCRAFT 咳嗽模型
  -> MQTT
  -> 阿里云服务器 Mosquitto
  -> Telegraf
  -> InfluxDB
  -> Grafana 云端看板
  -> 本地网页看板
  -> AI 健康分析
```

## 2. 当前硬件与开发环境

硬件：

- 开发板：PSoC Edge E84 Edgi-Talk。
- 开发板具备 Wi-Fi 能力。
- 已验证开发板所在 Wi-Fi 能访问服务器公网 IP。
- 已使用板载或外接环境传感器读取温湿度数据。
- 当前正在推进板载麦克风 PDM 音频采集接入。

开发环境：

- IDE：RT-Thread Studio。
- RT-Thread 版本：5.0.2。
- 本地项目目录：
  - `E:\RT-ThreadStudio\workspace\Edgi_Talk_M55_WIFI`
  - `E:\RT-ThreadStudio\workspace\Edgi_Talk_M33_Blink_LED`
- 本地网页看板目录：
  - `E:\桌面\嵌入式开发\edgitalk-local-dashboard`

## 3. 开发板端已完成内容

### 3.1 M33 启动 CM55

已完成 M33 工程配置，使 CM55 能够启动并运行 M55 工程。

涉及配置：

- `CONFIG_SOC_Enable_CM55=y`
- `CONFIG_SOC_Enable_CM33_DeepSleep=y`
- `SOC_Enable_CM55`
- `SOC_Enable_CM33_DeepSleep`

当前状态：

- M33 工程已烧录。
- CM55 工程可以正常启动。
- 串口可以看到 RT-Thread 启动日志。

### 3.2 M55 Wi-Fi 与 MQTT 上报

M55 工程已实现以下功能：

- RT-Thread 启动。
- Wi-Fi 扫描、连接。
- 获取 DHCP IP。
- 可 ping 通阿里云服务器公网 IP。
- 通过原生 TCP Socket 实现 MQTT 3.1.1 QoS0 发布。
- 每 10 秒上传一条遥测数据。

MQTT 主题：

```text
edgitalk/001/telemetry
```

当前 MQTT 数据字段包括：

```json
{
  "device_id": "edgitalk-001",
  "temperature": 31.5,
  "humidity": 42.1,
  "noise_level": 0,
  "cough_count_10s": 0,
  "health_level": 2
}
```

### 3.3 温湿度采集

已完成温湿度数据接入和上传。

当前效果：

- 本地网页和 Grafana 均能显示温度。
- 本地网页和 Grafana 均能显示湿度。
- 温湿度趋势图可以随 MQTT 数据刷新。

### 3.4 官方 DEEPCRAFT 咳嗽模型接入

当前项目文件夹中已确认官方模型目录：

```text
deepcraft_readymodel_cough_v1_0_1_eval
```

模型信息：

- 官方 DEEPCRAFT 咳嗽检测模型。
- 输入：16 kHz、单声道、16-bit 音频。
- 输出类别：
  - `unlabelled`
  - `cough`
- 输出周期约 172 ms。
- 建议咳嗽置信度阈值约 80%。

已完成：

- 将官方模型头文件接入 M55 工程。
- 将官方 CM55 静态库接入 M55 工程。
- 接入 Infineon ML Middleware。
- 接入 TFLite Micro 相关库。
- 接入 Ethos-U Core Driver。
- 解决 `mtb_ml_model_run`、`mtb_ml_model_init` 等链接问题。
- 解决 `tflite::AllOpsResolver` 静态构造导致的硬 Fault 问题。
- 模型初始化成功。

串口已出现：

```text
cough: DEEPCRAFT model initialized
```

### 3.5 咳嗽模型测试命令

已实现咳嗽模型测试命令，用于手动喂入测试值并验证模型调用链路。

当前状态：

- 手动测试命令已成功运行。
- 模型初始化和基础调用链路已验证。
- 下一步需要将真实麦克风采样数据送入模型。

## 4. 阿里云服务器端已完成内容

服务器：

```text
101.133.139.63
```

系统：

```text
Ubuntu 24.04
```

### 4.1 MQTT Broker

已部署 Mosquitto MQTT Broker。

端口：

```text
1883/tcp
```

认证方式：

- MQTT 第一版使用 1883 明文端口。
- 使用用户名和密码认证。

当前状态：

- 电脑端已通过网络连通性测试。
- 开发板已能访问公网 MQTT 服务器。
- 本地网页后端可订阅公网 MQTT 主题。

### 4.2 InfluxDB

已完成 InfluxDB 初始化。

用途：

- 存储开发板上传的时序数据。
- 作为 Grafana 数据源。

### 4.3 Telegraf

已配置 Telegraf 订阅 MQTT 数据并写入 InfluxDB。

已验证：

- `mqtt_consumer` 可以连接本机 MQTT。
- 测试数据可以进入 InfluxDB。
- Grafana 可以查询到对应数据。

### 4.4 Grafana 云端看板

已搭建 Grafana 看板。

看板地址：

```text
http://101.133.139.63:3000/d/edgitalk-health/edgi-talk-cough-and-environment-health
```

已完成面板：

- Temperature
- Humidity
- Cough Count / 10s
- Health Level
- Temperature and Humidity Trend

当前状态：

- 可以显示 MQTT 测试数据。
- 可以显示开发板上传数据。
- 已验证 Grafana 刷新后能看到温湿度和咳嗽统计字段。

## 5. 本地网页看板已完成内容

本地网页目录：

```text
E:\桌面\嵌入式开发\edgitalk-local-dashboard
```

运行地址：

```text
http://localhost:8088
```

后端：

- 使用 Node.js。
- 不依赖第三方 npm 包。
- 直接使用 TCP Socket 实现 MQTT 订阅。
- 使用 Server-Sent Events 将实时数据推送到网页。

后端接口：

```text
GET /api/config
GET /api/latest
GET /api/history
GET /api/ai-analysis?window=300
GET /events
GET /grafana
```

### 5.1 本地实时看板

本地网页已实现高级中文可视化界面。

当前包含：

- 本地看板 / 云端 Grafana 切换。
- MQTT 链路状态。
- 订阅主题显示。
- 数据缓存状态。
- 当前数据来源说明。
- 健康评分仪表盘。
- 健康状态结论。
- 异常原因说明。
- 温度指标卡。
- 湿度指标卡。
- 咳嗽次数指标卡。
- 噪声水平指标卡。
- 最近 1 分钟咳嗽统计。
- 最近 5 分钟咳嗽统计。
- 温湿度趋势图。
- 咳嗽趋势柱状图。
- 咳嗽事件列表。
- 最新 MQTT 原始 JSON 报文展示。

### 5.2 云端 Grafana 切换

本地网页支持切换到云端 Grafana。

包括：

- 页面内嵌 Grafana iframe。
- 新窗口打开 Grafana。

### 5.3 不暴露模型信息

根据后续要求，网页中已隐藏 AI 模型信息。

当前不会显示：

- 使用的模型名称。
- API 模型配置。
- AI 分析结果中的模型名称。

后端 `/api/config` 也不再返回模型名称，只返回是否启用 AI：

```json
{
  "aiEnabled": false
}
```

## 6. AI 健康分析功能

已完成 AI 分析功能框架。

### 6.1 分析内容

AI 分析面板用于分析：

- 咳嗽事件与温度之间的关系。
- 咳嗽事件与湿度之间的关系。
- 当前环境是否可能引发不适。
- 当前健康风险等级。
- 建议措施。
- 分析局限性说明。

分析时间窗口支持：

- 最近 1 分钟。
- 最近 5 分钟。
- 最近 10 分钟。

### 6.2 DeepSeek API 接入方式

已按 DeepSeek 官方文档接入 OpenAI 兼容接口。

官方文档：

```text
https://api-docs.deepseek.com/zh-cn/
```

API 地址：

```text
https://api.deepseek.com/chat/completions
```

模型配置：

- 内部默认使用官方模型名。
- 代码兼容用户输入的旧别名。
- 页面不会显示模型名。

### 6.3 API Key 安全

API Key 不写入代码。

需要通过环境变量启动：

```powershell
$env:DEEPSEEK_API_KEY="你的 API Key"
node server.js
```

如果没有配置 API Key：

- 页面自动使用本地规则分析。
- 不影响演示。
- 不会出现空白页面。

如果 API 调用失败：

- 页面显示 AI 暂不可用。
- 自动切换到本地规则分析。

## 7. 当前验证状态

已验证成功的部分：

- 阿里云服务器公网 IP 可访问。
- MQTT 1883 端口可访问。
- Mosquitto 可用。
- InfluxDB 初始化完成。
- Telegraf 可订阅 MQTT。
- Grafana 可显示数据。
- 开发板 Wi-Fi 可连接。
- 开发板可 ping 通服务器。
- 开发板 MQTT 测试数据可进入本地网页和 Grafana。
- M33 可启动 CM55。
- M55 工程可编译、烧录、运行。
- 官方 DEEPCRAFT 咳嗽模型初始化成功。
- 本地网页 `8088` 端口运行正常。
- 本地网页可接收 MQTT 实时数据。
- 本地网页已支持 AI 健康分析面板。

当前本地服务端口：

```text
http://localhost:8088
```

## 8. 当前仍需完成的关键工作

### 8.1 板载麦克风真实采样

当前官方咳嗽模型已经初始化成功，但真实麦克风采样链路还需要继续完成。

下一步目标：

- 打开 RT-Thread Audio Device。
- 打开 Audio Record。
- 确认 `mic0` 设备注册成功。
- 读取 PDM 麦克风数据。
- 验证拍手、说话、咳嗽时音频峰值变化。
- 将 `int16_t` 音频采样转换为 `float`。
- 按 16 kHz 单声道逐点送入 DEEPCRAFT 模型。
- 将模型输出的咳嗽事件计入 `cough_count_10s`。

### 8.2 真实咳嗽检测验证

完成麦克风采样后，需要验证：

- 安静环境下误检率。
- 拍手、说话对模型的影响。
- 真实咳嗽能否触发 `cough`。
- 10 秒统计周期是否准确。
- MQTT 上传字段是否实时变化。
- Grafana 和本地网页是否同步变化。

### 8.3 展示材料整理

建议后续整理：

- 系统架构图。
- 端侧模型流程图。
- MQTT 数据流图。
- Grafana 截图。
- 本地网页截图。
- AI 分析截图。
- 关键代码说明。
- 实验结果表格。

## 9. 项目亮点

当前项目已经具备以下亮点：

- 使用真实嵌入式开发板，而不是纯软件模拟。
- 使用 RT-Thread Studio 完成端侧开发。
- 接入官方 DEEPCRAFT 咳嗽模型。
- 使用 CM55 和 Ethos-U 相关 ML 运行环境。
- 使用 MQTT 完成物联网数据上报。
- 使用阿里云服务器搭建完整数据链路。
- 使用 InfluxDB + Grafana 完成云端时序可视化。
- 使用本地网页完成实时可视化。
- 支持本地看板和云端看板切换。
- 支持 AI 健康分析。
- API Key 不写入代码，具备基本安全意识。
- 即使 AI API 不可用，也有本地规则分析兜底，演示稳定性较高。

## 10. 当前运行命令参考

启动本地网页：

```powershell
cd E:\桌面\嵌入式开发\edgitalk-local-dashboard
$env:PORT="8088"
node server.js
```

带 AI API Key 启动：

```powershell
cd E:\桌面\嵌入式开发\edgitalk-local-dashboard
$env:PORT="8088"
$env:DEEPSEEK_API_KEY="你的 API Key"
node server.js
```

如果端口被占用，先关闭旧进程：

```powershell
$p = Get-NetTCPConnection -LocalPort 8088 -ErrorAction SilentlyContinue |
  Where-Object { $_.State -eq "Listen" } |
  Select-Object -First 1 -ExpandProperty OwningProcess

if ($p) { Stop-Process -Id $p -Force }
```

## 11. 结论

截至目前，本项目已经完成了从开发板到云端再到本地网页的主体数据链路，官方 DEEPCRAFT 咳嗽模型也已成功接入并初始化。当前系统已经可以展示温湿度、咳嗽统计、健康等级、趋势图、事件列表和 AI 健康分析。

后续最关键的工作是完成板载麦克风 PDM 音频采样，并将真实音频流接入 DEEPCRAFT 模型，实现真正的实时咳嗽检测闭环。
