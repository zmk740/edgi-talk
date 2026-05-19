const state = {
  history: [],
  events: [],
  config: null,
  status: { connected: false, subscribed: false, error: null }
};

const els = {
  localTab: document.getElementById("localTab"),
  serverTab: document.getElementById("serverTab"),
  localView: document.getElementById("localView"),
  serverView: document.getElementById("serverView"),
  grafanaFrame: document.getElementById("grafanaFrame"),
  openGrafana: document.getElementById("openGrafana"),
  mqttStateText: document.getElementById("mqttStateText"),
  mqttStatus: document.getElementById("mqttStatus"),
  lastSeen: document.getElementById("lastSeen"),
  serverInfo: document.getElementById("serverInfo"),
  topic: document.getElementById("topic"),
  pointCount: document.getElementById("pointCount"),
  healthTitle: document.getElementById("healthTitle"),
  healthReason: document.getElementById("healthReason"),
  healthScore: document.getElementById("healthScore"),
  healthLevelText: document.getElementById("healthLevelText"),
  healthGauge: document.getElementById("healthGauge"),
  temperature: document.getElementById("temperature"),
  humidity: document.getElementById("humidity"),
  cough: document.getElementById("cough"),
  noise: document.getElementById("noise"),
  temperatureHint: document.getElementById("temperatureHint"),
  humidityHint: document.getElementById("humidityHint"),
  noiseHint: document.getElementById("noiseHint"),
  temperatureBar: document.getElementById("temperatureBar"),
  humidityBar: document.getElementById("humidityBar"),
  noiseBar: document.getElementById("noiseBar"),
  cough1m: document.getElementById("cough1m"),
  cough5m: document.getElementById("cough5m"),
  aiSubtitle: document.getElementById("aiSubtitle"),
  analysisWindow: document.getElementById("analysisWindow"),
  runAnalysis: document.getElementById("runAnalysis"),
  aiResult: document.getElementById("aiResult"),
  payload: document.getElementById("payload"),
  eventList: document.getElementById("eventList"),
  trend: document.getElementById("trend"),
  coughTrend: document.getElementById("coughTrend")
};

function setView(view) {
  const server = view === "server";
  els.localView.classList.toggle("hidden", server);
  els.serverView.classList.toggle("hidden", !server);
  els.localTab.classList.toggle("active", !server);
  els.serverTab.classList.toggle("active", server);
}

function numberValue(value) {
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function formatNumber(value, digits = 1) {
  const n = numberValue(value);
  return n === null ? "--" : n.toFixed(digits);
}

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function percent(value, min, max) {
  const n = numberValue(value);
  if (n === null) return 0;
  return clamp(((n - min) / (max - min)) * 100, 0, 100);
}

function classifyTemperature(value) {
  const n = numberValue(value);
  if (n === null) return "暂无";
  if (n < 18) return "偏低";
  if (n > 30) return "偏高";
  return "舒适";
}

function classifyHumidity(value) {
  const n = numberValue(value);
  if (n === null) return "暂无";
  if (n < 35) return "偏干";
  if (n > 70) return "偏湿";
  return "舒适";
}

function calculateHealth(data) {
  const temperature = numberValue(data.temperature);
  const humidity = numberValue(data.humidity);
  const cough = numberValue(data.cough_count_10s) || 0;

  let score = 100;
  const reasons = [];

  if (temperature !== null) {
    if (temperature < 18) {
      score -= 16;
      reasons.push("温度偏低");
    } else if (temperature > 30) {
      score -= 18;
      reasons.push("温度偏高");
    }
  }

  if (humidity !== null) {
    if (humidity < 35) {
      score -= 14;
      reasons.push("湿度偏低");
    } else if (humidity > 70) {
      score -= 14;
      reasons.push("湿度偏高");
    }
  }

  if (cough >= 3) {
    score -= 34;
    reasons.push("咳嗽频率较高");
  } else if (cough >= 1) {
    score -= 15;
    reasons.push("检测到咳嗽事件");
  }

  const reported = numberValue(data.health_level);
  if (reported === 2) {
    score = Math.min(score, 58);
  } else if (reported === 1) {
    score = Math.min(score, 76);
  }

  score = Math.round(clamp(score, 0, 100));
  let level = "normal";
  let label = "正常";
  if (score < 60 || reported === 2) {
    level = "abnormal";
    label = "异常";
  } else if (score < 80 || reported === 1 || cough > 0) {
    level = "warning";
    label = "注意";
  }

  if (!reasons.length) reasons.push("温湿度与咳嗽频率处于正常范围");
  return { score, level, label, reason: reasons.join("，") };
}

function setHealthTheme(level) {
  document.body.classList.remove("health-normal", "health-warning", "health-abnormal");
  document.body.classList.add(`health-${level}`);
}

function updateStatus(status) {
  state.status = status;
  const dot = els.mqttStatus.querySelector(".dot");
  const text = els.mqttStatus.querySelector("span:last-child");
  const ok = Boolean(status.connected && status.subscribed);

  dot.classList.toggle("ok", ok);
  dot.classList.toggle("bad", Boolean(status.error));

  if (ok) {
    els.mqttStateText.textContent = "已连接";
    text.textContent = "已连接并订阅";
  } else if (status.error) {
    els.mqttStateText.textContent = "异常";
    text.textContent = `连接异常：${status.error}`;
  } else {
    els.mqttStateText.textContent = "连接中";
    text.textContent = "正在连接服务器";
  }
}

function normalizeTelemetry(data) {
  return {
    ...data,
    temperature: numberValue(data.temperature),
    humidity: numberValue(data.humidity),
    noise_level: numberValue(data.noise_level),
    cough_count_10s: numberValue(data.cough_count_10s) || 0,
    health_level: numberValue(data.health_level),
    received_at: data.received_at || new Date().toISOString()
  };
}

function updateTelemetry(rawData) {
  const data = normalizeTelemetry(rawData);
  state.history.push(data);
  while (state.history.length > 180) state.history.shift();

  if (data.cough_count_10s > 0) {
    state.events.unshift({
      time: data.received_at,
      count: data.cough_count_10s,
      temperature: data.temperature,
      humidity: data.humidity
    });
    while (state.events.length > 20) state.events.pop();
  }

  const health = calculateHealth(data);
  setHealthTheme(health.level);

  els.healthTitle.textContent = `当前状态：${health.label}`;
  els.healthReason.textContent = `判断依据：${health.reason}`;
  els.healthScore.textContent = String(health.score);
  els.healthLevelText.textContent = health.level === "normal" ? "环境正常" : health.level === "warning" ? "需要关注" : "建议处理";
  els.healthGauge.style.setProperty("--score-angle", `${health.score * 3.6}deg`);

  els.temperature.textContent = formatNumber(data.temperature);
  els.humidity.textContent = formatNumber(data.humidity);
  els.cough.textContent = String(data.cough_count_10s);
  els.noise.textContent = data.noise_level === null ? "--" : formatNumber(data.noise_level, 0);

  els.temperatureHint.textContent = classifyTemperature(data.temperature);
  els.humidityHint.textContent = classifyHumidity(data.humidity);
  els.noiseHint.textContent = data.noise_level === null ? "暂无数据" : data.noise_level > 70 ? "偏吵" : "正常";
  els.temperatureBar.style.width = `${percent(data.temperature, 0, 45)}%`;
  els.humidityBar.style.width = `${percent(data.humidity, 0, 100)}%`;
  els.noiseBar.style.width = `${percent(data.noise_level, 0, 100)}%`;

  els.cough1m.textContent = String(sumCough(60));
  els.cough5m.textContent = String(sumCough(300));
  els.lastSeen.textContent = `最近数据：${new Date(data.received_at).toLocaleString()}`;
  els.pointCount.textContent = `${state.history.length} 条`;
  els.payload.textContent = JSON.stringify(data, null, 2);

  renderEvents();
  drawTrend();
  drawCoughTrend();
}

function sumCough(seconds) {
  const now = Date.now();
  return state.history.reduce((sum, item) => {
    const t = Date.parse(item.received_at);
    if (!Number.isFinite(t) || now - t > seconds * 1000) return sum;
    return sum + (numberValue(item.cough_count_10s) || 0);
  }, 0);
}

function renderEvents() {
  if (!state.events.length) {
    els.eventList.innerHTML = '<div class="empty">暂无咳嗽事件</div>';
    return;
  }

  els.eventList.innerHTML = state.events.map((event) => {
    const time = new Date(event.time).toLocaleTimeString();
    const temp = event.temperature === null ? "--" : `${event.temperature.toFixed(1)}℃`;
    const hum = event.humidity === null ? "--" : `${event.humidity.toFixed(1)}%`;
    return `
      <div class="event-item">
        <time>${time}</time>
        <strong>检测到 ${event.count} 次咳嗽</strong>
        <span>${temp} · ${hum}</span>
      </div>
    `;
  }).join("");
}

async function runAiAnalysis() {
  const seconds = Number(els.analysisWindow.value || 300);
  els.runAnalysis.disabled = true;
  els.runAnalysis.textContent = "分析中";
  els.aiResult.textContent = "正在整理最近数据并生成健康分析...";

  try {
    const result = await fetch(`/api/ai-analysis?window=${seconds}`).then((r) => r.json());
    const modeText = result.mode === "ai"
      ? "AI 分析已生成"
      : result.mode === "fallback"
        ? `AI 分析暂不可用，已切换本地规则分析：${result.error || "未知错误"}`
        : "当前为本地规则分析";

    els.aiResult.textContent = `${modeText}\n\n${result.analysis}`;
  } catch (err) {
    els.aiResult.textContent = `AI 分析请求失败：${err.message}`;
  } finally {
    els.runAnalysis.disabled = false;
    els.runAnalysis.textContent = "生成分析";
  }
}

function setupCanvas(canvas) {
  const dpr = window.devicePixelRatio || 1;
  const rect = canvas.getBoundingClientRect();
  canvas.width = Math.max(1, Math.floor(rect.width * dpr));
  canvas.height = Math.max(1, Math.floor(rect.height * dpr));
  const ctx = canvas.getContext("2d");
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return { ctx, w: rect.width, h: rect.height };
}

function drawEmpty(ctx, text, x, y) {
  ctx.fillStyle = "#98a7b7";
  ctx.font = "14px Segoe UI, Microsoft YaHei, Arial";
  ctx.fillText(text, x, y);
}

function drawTrend() {
  const { ctx, w, h } = setupCanvas(els.trend);
  const points = state.history.slice(-80);
  const pad = { left: 44, right: 18, top: 18, bottom: 32 };
  const plotW = w - pad.left - pad.right;
  const plotH = h - pad.top - pad.bottom;

  ctx.clearRect(0, 0, w, h);
  ctx.fillStyle = "#0f151c";
  ctx.fillRect(0, 0, w, h);

  ctx.strokeStyle = "rgba(255,255,255,0.08)";
  ctx.lineWidth = 1;
  ctx.font = "12px Segoe UI, Microsoft YaHei, Arial";
  ctx.fillStyle = "#98a7b7";

  for (let i = 0; i <= 4; i++) {
    const y = pad.top + (plotH * i) / 4;
    ctx.beginPath();
    ctx.moveTo(pad.left, y);
    ctx.lineTo(w - pad.right, y);
    ctx.stroke();
    ctx.fillText(String(80 - i * 20), 12, y + 4);
  }

  if (points.length < 2) {
    drawEmpty(ctx, "等待至少两条数据", pad.left + 10, pad.top + 30);
    return;
  }

  function xy(index, value) {
    const x = pad.left + (plotW * index) / (points.length - 1);
    const n = numberValue(value) ?? 0;
    const y = pad.top + plotH - clamp(n / 80, 0, 1) * plotH;
    return [x, y];
  }

  function line(field, color) {
    ctx.strokeStyle = color;
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    points.forEach((p, i) => {
      const [x, y] = xy(i, p[field]);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.stroke();

    const last = points[points.length - 1];
    const [lx, ly] = xy(points.length - 1, last[field]);
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(lx, ly, 4, 0, Math.PI * 2);
    ctx.fill();
  }

  line("temperature", "#f5c84b");
  line("humidity", "#63d471");
}

function drawCoughTrend() {
  const { ctx, w, h } = setupCanvas(els.coughTrend);
  const points = state.history.slice(-80);
  const pad = { left: 30, right: 12, top: 16, bottom: 26 };
  const plotW = w - pad.left - pad.right;
  const plotH = h - pad.top - pad.bottom;
  const max = Math.max(4, ...points.map((p) => numberValue(p.cough_count_10s) || 0));

  ctx.clearRect(0, 0, w, h);
  ctx.fillStyle = "#0f151c";
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = "rgba(255,255,255,0.08)";
  ctx.lineWidth = 1;

  for (let i = 0; i <= 4; i++) {
    const y = pad.top + (plotH * i) / 4;
    ctx.beginPath();
    ctx.moveTo(pad.left, y);
    ctx.lineTo(w - pad.right, y);
    ctx.stroke();
  }

  if (!points.length) {
    drawEmpty(ctx, "等待咳嗽统计数据", pad.left + 10, pad.top + 30);
    return;
  }

  const barW = Math.max(3, plotW / points.length - 3);
  points.forEach((p, i) => {
    const value = numberValue(p.cough_count_10s) || 0;
    const x = pad.left + (plotW * i) / points.length;
    const barH = (value / max) * plotH;
    const y = pad.top + plotH - barH;
    ctx.fillStyle = value > 0 ? "#ff5c72" : "rgba(255,255,255,0.12)";
    ctx.fillRect(x, y, barW, Math.max(2, barH));
  });
}

async function init() {
  const config = await fetch("/api/config").then((r) => r.json());
  state.config = config;
  els.topic.textContent = config.mqttTopic;
  els.serverInfo.textContent = `${config.mqttHost}:${config.mqttPort}`;
  els.aiSubtitle.textContent = config.aiEnabled
    ? "分析咳嗽事件与温湿度变化之间的关系"
    : "当前未启用云端 AI，使用本地规则分析";
  els.grafanaFrame.src = config.grafanaUrl;
  els.openGrafana.href = config.grafanaUrl;

  const history = await fetch("/api/history").then((r) => r.json());
  state.history = (history.history || []).map(normalizeTelemetry);
  state.events = state.history
    .filter((item) => (numberValue(item.cough_count_10s) || 0) > 0)
    .slice(-20)
    .reverse()
    .map((item) => ({
      time: item.received_at,
      count: item.cough_count_10s,
      temperature: item.temperature,
      humidity: item.humidity
    }));

  if (state.history.length) {
    const latest = state.history[state.history.length - 1];
    state.history.pop();
    updateTelemetry(latest);
  } else {
    drawTrend();
    drawCoughTrend();
  }

  const events = new EventSource("/events");
  events.addEventListener("status", (event) => updateStatus(JSON.parse(event.data)));
  events.addEventListener("telemetry", (event) => updateTelemetry(JSON.parse(event.data)));
  events.onerror = () => {
    updateStatus({ connected: false, subscribed: false, error: "本地网页与服务端连接中断" });
  };

  els.localTab.addEventListener("click", () => setView("local"));
  els.serverTab.addEventListener("click", () => setView("server"));
  els.runAnalysis.addEventListener("click", runAiAnalysis);
  window.addEventListener("resize", () => {
    drawTrend();
    drawCoughTrend();
  });
}

init().catch((err) => {
  updateStatus({ connected: false, subscribed: false, error: err.message });
});
