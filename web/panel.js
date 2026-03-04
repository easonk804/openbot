const els = {
  healthStats: document.getElementById("health-stats"),
  healthError: document.getElementById("health-error"),
  healthScore: document.getElementById("health-score"),
  healthTier: document.getElementById("health-tier"),
  healthFindings: document.getElementById("health-findings"),
  missionProgressBar: document.getElementById("mission-progress-bar"),
  missionProgressText: document.getElementById("mission-progress-text"),
  configOutput: document.getElementById("config-output"),
  doctorOutput: document.getElementById("doctor-output"),
  eventsLog: document.getElementById("events-log"),
  missionsList: document.getElementById("missions-list"),
  badgesList: document.getElementById("badges-list"),
  sessionList: document.getElementById("session-list"),
  messagesLog: document.getElementById("messages-log"),
  selectedSession: document.getElementById("selected-session"),
  sendMessage: document.getElementById("send-message"),
  sendResult: document.getElementById("send-result"),
  sessionCount: document.getElementById("session-count"),
  panelToken: document.getElementById("panel-token"),
  sessionsLimit: document.getElementById("sessions-limit"),
  sessionsQuery: document.getElementById("sessions-query"),
  eventsLimit: document.getElementById("events-limit"),
  doctorCheckModel: document.getElementById("doctor-check-model"),
  autoRefresh: document.getElementById("auto-refresh"),
  refreshOverview: document.getElementById("refresh-overview"),
  refreshDoctor: document.getElementById("refresh-doctor"),
  refreshConfig: document.getElementById("refresh-config"),
  refreshEvents: document.getElementById("refresh-events"),
  refreshSessions: document.getElementById("refresh-sessions"),
  refreshMessages: document.getElementById("refresh-messages"),
  sendMessageBtn: document.getElementById("send-message-btn"),
  deleteSessionBtn: document.getElementById("delete-session"),
  employeesCount: document.getElementById("employees-count"),
  employeeActionResult: document.getElementById("employee-action-result"),
  hireName: document.getElementById("hire-name"),
  hireRole: document.getElementById("hire-role"),
  hireTask: document.getElementById("hire-task"),
  hireEmployeeBtn: document.getElementById("hire-employee-btn"),
  employeeFilter: document.getElementById("employee-filter"),
  refreshEmployees: document.getElementById("refresh-employees"),
  employeeList: document.getElementById("employee-list"),
  activeEmployee: document.getElementById("active-employee"),
  employeeStatus: document.getElementById("employee-status"),
  workflowSteps: document.getElementById("workflow-steps"),
  employeeTaskInput: document.getElementById("employee-task-input"),
  saveEmployeeTaskBtn: document.getElementById("save-employee-task-btn"),
  runEmployeeBtn: document.getElementById("run-employee-btn"),
  pauseEmployeeBtn: document.getElementById("pause-employee-btn"),
  resumeEmployeeBtn: document.getElementById("resume-employee-btn"),
  employeeLastOutput: document.getElementById("employee-last-output"),
  refreshEmployeeLogs: document.getElementById("refresh-employee-logs"),
  employeeLogs: document.getElementById("employee-logs"),
};

const MISSIONS = [
  { id: "healthChecked", title: "看看团队状态", desc: "至少刷新一次总览" },
  { id: "configViewed", title: "查看系统设置", desc: "看一次已脱敏配置" },
  { id: "doctorRun", title: "做一次体检", desc: "跑一次体检报告" },
  { id: "sessionMessageSent", title: "发一条消息", desc: "向聊天记录发送一条消息" },
  { id: "sessionCleaned", title: "清理记录", desc: "清理一次聊天记录" },
];

const PROGRESS_KEY = "openbot.panel.progress.v1";
const state = {
  sessionsCache: [],
  activeSession: "",
  overviewMissions: {},
  localMissions: loadLocalMissions(),
  autoRefreshTimer: null,
  employeesCache: [],
  activeEmployeeId: "",
  workflowTemplate: null,
};

function escapeHtml(text) {
  return String(text ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function loadLocalMissions() {
  try {
    const raw = localStorage.getItem(PROGRESS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

function saveLocalMissions() {
  try {
    localStorage.setItem(PROGRESS_KEY, JSON.stringify(state.localMissions));
  } catch {
    // ignore storage failures
  }
}

function markMission(id) {
  if (!id) return;
  state.localMissions[id] = true;
  saveLocalMissions();
  renderMissionsAndBadges();
}

function isMissionDone(id) {
  return Boolean(state.localMissions[id] || state.overviewMissions[id]);
}

function apiHeaders() {
  const token = els.panelToken?.value?.trim();
  if (!token) return {};
  return { "x-openbot-token": token };
}

async function apiRequest(path, options = {}) {
  const res = await fetch(path, {
    ...options,
    headers: {
      ...(options.headers || {}),
      ...apiHeaders(),
    },
  });
  const payload = await res.json().catch(() => ({}));
  if (!res.ok || payload.ok === false) {
    throw new Error(payload.error || `HTTP ${res.status}`);
  }
  return payload;
}

function computeBadgeSet(score) {
  const badges = [];
  const done = MISSIONS.filter((m) => isMissionDone(m.id)).length;
  if (done >= 3) badges.push("Mission Rookie");
  if (done === MISSIONS.length) badges.push("Ops Master");
  if (score >= 90) badges.push("Security Ready");
  if (score >= 75) badges.push("Stable Engine");
  if (isMissionDone("sessionCleaned")) badges.push("Session Ranger");
  return Array.from(new Set(badges));
}

function renderMissionsAndBadges(score = 0) {
  if (els.missionsList) {
    els.missionsList.innerHTML = MISSIONS.map((mission) => {
      const done = isMissionDone(mission.id);
      return `<div class="mission-item ${done ? "done" : ""}"><div><strong>${done ? "✓" : "○"} ${escapeHtml(mission.title)}</strong></div><div class="muted">${escapeHtml(mission.desc)}</div></div>`;
    }).join("");
  }

  const doneCount = MISSIONS.filter((m) => isMissionDone(m.id)).length;
  const progress = Math.round((doneCount / MISSIONS.length) * 100);
  if (els.missionProgressBar) {
    els.missionProgressBar.style.width = `${progress}%`;
  }
  if (els.missionProgressText) {
    els.missionProgressText.textContent = `任务完成度：${doneCount}/${MISSIONS.length} (${progress}%)`;
  }

  const badges = computeBadgeSet(score);
  if (els.badgesList) {
    els.badgesList.innerHTML = badges.length
      ? badges.map((badge) => `<span class="badge">🏅 ${escapeHtml(badge)}</span>`).join("")
      : '<span class="muted">暂无徽章，先完成几个任务吧。</span>';
  }
}

function renderOverview(healthPayload, overviewPayload) {
  const stats = [
    ["Gateway", healthPayload?.ok ? "Running" : "Unknown"],
    ["Bind", healthPayload?.gateway?.bindHost || "-"],
    ["Port", String(healthPayload?.gateway?.port ?? "-")],
    ["Uptime", `${overviewPayload?.overview?.metrics?.uptimeSec ?? healthPayload?.uptimeSec ?? 0}s`],
    ["Model", healthPayload?.model?.configured ? "Configured" : "Missing API Key"],
    ["Employees", String(overviewPayload?.overview?.metrics?.employeesTotal ?? "-")],
    ["Panel Auth", healthPayload?.security?.remotePanelAuth ? "Required (remote)" : "Local relaxed"],
    ["Sessions", String(overviewPayload?.overview?.metrics?.sessionsTotal ?? "-")],
    ["Recent Failures", String(overviewPayload?.overview?.metrics?.recentFailures ?? "-")],
  ];

  if (els.healthStats) {
    els.healthStats.innerHTML = stats
      .map(
        ([label, value]) =>
          `<div class="stat"><div class="label">${escapeHtml(label)}</div><div class="value">${escapeHtml(value)}</div></div>`,
      )
      .join("");
  }

  const score = Number(overviewPayload?.overview?.score ?? 0);
  const tier = String(overviewPayload?.overview?.tier ?? "-");
  if (els.healthScore) {
    els.healthScore.textContent = `Health ${score}`;
    els.healthScore.classList.remove("good", "warn", "risk");
    if (score >= 90) els.healthScore.classList.add("good");
    else if (score < 60) els.healthScore.classList.add("risk");
    else els.healthScore.classList.add("warn");
  }
  if (els.healthTier) {
    els.healthTier.textContent = `Tier: ${tier}`;
  }
  if (els.healthFindings) {
    const findings = overviewPayload?.overview?.findings ?? [];
    els.healthFindings.innerHTML = findings.length
      ? findings.map((x) => `<div>• ${escapeHtml(x)}</div>`).join("")
      : '<div>• 未发现明显风险项，继续保持。</div>';
  }

  state.overviewMissions = overviewPayload?.overview?.missions ?? {};
  renderMissionsAndBadges(score);
}

async function loadOverview() {
  if (els.healthError) els.healthError.textContent = "";
  try {
    const [healthPayload, overviewPayload] = await Promise.all([
      apiRequest("/api/panel/health"),
      apiRequest("/api/panel/overview"),
    ]);
    markMission("healthChecked");
    renderOverview(healthPayload, overviewPayload);
  } catch (err) {
    if (els.healthError) {
      els.healthError.textContent = `总览拉取失败：${String(err.message || err)}`;
    }
  }
}

async function loadDoctor() {
  if (!els.doctorOutput) return;
  els.doctorOutput.textContent = "诊断中...";
  try {
    const checkModel = Boolean(els.doctorCheckModel?.checked);
    const payload = await apiRequest(`/api/panel/doctor?checkModel=${checkModel ? "1" : "0"}`);
    markMission("doctorRun");
    els.doctorOutput.textContent = JSON.stringify(payload, null, 2);
  } catch (err) {
    els.doctorOutput.textContent = `诊断失败: ${String(err.message || err)}`;
  }
}

async function loadConfig() {
  if (!els.configOutput) return;
  els.configOutput.textContent = "Loading...";
  try {
    const payload = await apiRequest("/api/panel/config");
    markMission("configViewed");
    els.configOutput.textContent = JSON.stringify(payload.config ?? {}, null, 2);
  } catch (err) {
    els.configOutput.textContent = `读取失败: ${String(err.message || err)}`;
  }
}

async function loadEvents() {
  if (!els.eventsLog) return;
  els.eventsLog.textContent = "Loading...";
  try {
    const limit = Math.max(1, Math.min(200, Number(els.eventsLimit?.value || 30)));
    const payload = await apiRequest(`/api/panel/events?limit=${limit}`);
    const rows = (payload.events ?? []).map((event) => {
      const when = new Date(Number(event.timestamp)).toLocaleTimeString();
      const icon = event.ok ? "✅" : "❌";
      return `<div class="event-item"><div><strong>${icon} ${escapeHtml(event.method)}</strong> ${escapeHtml(event.path)} <span class="muted">${when}</span></div><div class="muted">status=${escapeHtml(event.status)} duration=${escapeHtml(event.durationMs)}ms ${event.error ? `error=${escapeHtml(event.error)}` : ""}</div></div>`;
    });
    els.eventsLog.innerHTML = rows.join("") || '<div class="muted">暂无事件</div>';
  } catch (err) {
    els.eventsLog.innerHTML = `<div class="error">事件读取失败：${escapeHtml(err.message || String(err))}</div>`;
  }
}

function employeeStatusMeta(status) {
  if (status === "running") return { label: "干活中", cls: "status-running" };
  if (status === "paused") return { label: "暂停中", cls: "status-paused" };
  if (status === "error") return { label: "异常", cls: "status-error" };
  return { label: "空闲", cls: "status-idle" };
}

function setEmployeeActionResult(text, isError = false) {
  if (!els.employeeActionResult) return;
  els.employeeActionResult.textContent = text || "";
  els.employeeActionResult.classList.toggle("error", Boolean(isError));
}

function findActiveEmployee() {
  return state.employeesCache.find((row) => row.id === state.activeEmployeeId) || null;
}

function renderWorkflowSteps() {
  if (!els.workflowSteps) return;
  const steps = state.workflowTemplate?.steps || [];
  if (!steps.length) {
    els.workflowSteps.innerHTML = '<div class="muted">暂无流程</div>';
    return;
  }
  els.workflowSteps.innerHTML = steps
    .map((step, index) => `<div class="workflow-step"><span class="step-index">${index + 1}</span><span>${escapeHtml(step)}</span></div>`)
    .join("");
}

function renderEmployeeDetail() {
  const employee = findActiveEmployee();
  renderWorkflowSteps();
  if (!employee) {
    if (els.activeEmployee) els.activeEmployee.textContent = "请选择员工";
    if (els.employeeStatus) {
      els.employeeStatus.textContent = "-";
      els.employeeStatus.className = "status-dot status-idle";
    }
    if (els.employeeTaskInput) els.employeeTaskInput.value = "";
    if (els.employeeLastOutput) els.employeeLastOutput.textContent = "";
    if (els.employeeLogs) els.employeeLogs.innerHTML = '<div class="muted">暂无动态</div>';
    return;
  }

  if (els.activeEmployee) {
    els.activeEmployee.textContent = `${employee.name} · ${employee.role}`;
  }

  const meta = employeeStatusMeta(employee.status);
  if (els.employeeStatus) {
    els.employeeStatus.textContent = meta.label;
    els.employeeStatus.className = `status-dot ${meta.cls}`;
  }

  if (els.employeeTaskInput) {
    els.employeeTaskInput.value = employee.taskBrief || "";
  }

  if (els.employeeLastOutput) {
    const output = employee.lastOutputPreview ? `最近产出：${employee.lastOutputPreview}` : "最近产出：暂无";
    els.employeeLastOutput.textContent = output;
  }
}

function setActiveEmployee(employeeId) {
  state.activeEmployeeId = String(employeeId || "");
  renderEmployeeList();
  renderEmployeeDetail();
  void loadEmployeeLogs();
}

function renderEmployeeList() {
  if (!els.employeeList) return;
  const statusFilter = String(els.employeeFilter?.value || "all").trim().toLowerCase();
  const rows = state.employeesCache.filter((employee) => {
    if (!statusFilter || statusFilter === "all") return true;
    return employee.status === statusFilter;
  });

  if (rows.length === 0) {
    els.employeeList.innerHTML = '<div class="muted" style="padding:10px;">还没有员工，先雇一个吧</div>';
    return;
  }

  els.employeeList.innerHTML = rows
    .map((employee) => {
      const meta = employeeStatusMeta(employee.status);
      const active = employee.id === state.activeEmployeeId ? "active" : "";
      return `<button class="employee-item ${active}" data-id="${escapeHtml(employee.id)}"><div class="employee-item-title"><strong>${escapeHtml(employee.name)}</strong><span class="status-mini ${meta.cls}">${meta.label}</span></div><div class="muted">${escapeHtml(employee.role)} · ${escapeHtml(employee.taskBrief || "暂无任务")}</div></button>`;
    })
    .join("");

  for (const btn of els.employeeList.querySelectorAll(".employee-item")) {
    btn.addEventListener("click", () => {
      const id = btn.getAttribute("data-id") || "";
      setActiveEmployee(id);
    });
  }
}

async function loadEmployeeLogs() {
  if (!els.employeeLogs) return;
  const employeeId = state.activeEmployeeId;
  if (!employeeId) {
    els.employeeLogs.innerHTML = '<div class="muted">请选择员工</div>';
    return;
  }

  try {
    const payload = await apiRequest(
      `/api/panel/employees/${encodeURIComponent(employeeId)}/logs?limit=60`,
    );
    const logs = Array.isArray(payload.logs) ? payload.logs : [];
    els.employeeLogs.innerHTML = logs.length
      ? logs
          .map((row) => {
            const when = new Date(Number(row.timestamp)).toLocaleTimeString();
            const icon = row.level === "error" ? "❌" : row.level === "success" ? "✅" : "📝";
            return `<div class="event-item"><div><strong>${icon} ${escapeHtml(row.message)}</strong></div><div class="muted">${escapeHtml(when)}</div></div>`;
          })
          .join("")
      : '<div class="muted">暂无动态</div>';
  } catch (err) {
    els.employeeLogs.innerHTML = `<div class="error">动态拉取失败：${escapeHtml(err.message || String(err))}</div>`;
  }
}

async function loadEmployees() {
  try {
    const statusFilter = String(els.employeeFilter?.value || "all").trim().toLowerCase();
    const query = statusFilter && statusFilter !== "all" ? `?status=${encodeURIComponent(statusFilter)}` : "";
    const payload = await apiRequest(`/api/panel/employees${query}`);
    state.workflowTemplate = payload.workflowTemplate || state.workflowTemplate;
    state.employeesCache = Array.isArray(payload.employees) ? payload.employees : [];

    if (!state.activeEmployeeId || !state.employeesCache.some((row) => row.id === state.activeEmployeeId)) {
      state.activeEmployeeId = state.employeesCache[0]?.id || "";
    }

    if (els.employeesCount) {
      els.employeesCount.textContent = `当前员工：${payload.total ?? state.employeesCache.length}`;
    }

    renderEmployeeList();
    renderEmployeeDetail();
    await loadEmployeeLogs();
  } catch (err) {
    state.employeesCache = [];
    if (els.employeesCount) {
      els.employeesCount.textContent = `员工读取失败：${String(err.message || err)}`;
    }
    renderEmployeeList();
    renderEmployeeDetail();
  }
}

async function hireEmployee() {
  const name = String(els.hireName?.value || "").trim();
  const role = String(els.hireRole?.value || "").trim();
  const taskBrief = String(els.hireTask?.value || "").trim();
  if (!name) {
    setEmployeeActionResult("请先填一个员工昵称", true);
    return;
  }

  setEmployeeActionResult("正在办理入职...");
  try {
    const payload = await apiRequest("/api/panel/employees", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, role, taskBrief }),
    });
    state.activeEmployeeId = payload.employee?.id || state.activeEmployeeId;
    if (els.hireName) els.hireName.value = "";
    if (els.hireRole) els.hireRole.value = "";
    if (els.hireTask) els.hireTask.value = "";
    setEmployeeActionResult(`${payload.employee?.name || "新员工"} 入职成功 ✅`);
    await Promise.all([loadEmployees(), loadOverview(), loadEvents()]);
  } catch (err) {
    setEmployeeActionResult(`入职失败：${String(err.message || err)}`, true);
  }
}

async function saveEmployeeTask() {
  const employeeId = state.activeEmployeeId;
  if (!employeeId) {
    setEmployeeActionResult("请先选择员工", true);
    return;
  }
  const taskBrief = String(els.employeeTaskInput?.value || "").trim();
  if (!taskBrief) {
    setEmployeeActionResult("任务内容不能为空", true);
    return;
  }

  setEmployeeActionResult("正在保存任务...");
  try {
    await apiRequest(`/api/panel/employees/${encodeURIComponent(employeeId)}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ taskBrief }),
    });
    setEmployeeActionResult("任务已保存");
    await loadEmployees();
  } catch (err) {
    setEmployeeActionResult(`保存失败：${String(err.message || err)}`, true);
  }
}

async function runEmployee() {
  const employeeId = state.activeEmployeeId;
  if (!employeeId) {
    setEmployeeActionResult("请先选择员工", true);
    return;
  }
  const message = String(els.employeeTaskInput?.value || "").trim();
  setEmployeeActionResult("员工正在干活...");
  try {
    const payload = await apiRequest(`/api/panel/employees/${encodeURIComponent(employeeId)}/run`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message }),
    });
    setEmployeeActionResult(`完成啦：${payload.text || "(empty)"}`);
    await Promise.all([loadEmployees(), loadEmployeeLogs(), loadOverview(), loadEvents()]);
  } catch (err) {
    setEmployeeActionResult(`执行失败：${String(err.message || err)}`, true);
    await Promise.all([loadEmployees(), loadEmployeeLogs(), loadEvents()]);
  }
}

async function pauseEmployee() {
  const employeeId = state.activeEmployeeId;
  if (!employeeId) {
    setEmployeeActionResult("请先选择员工", true);
    return;
  }
  try {
    await apiRequest(`/api/panel/employees/${encodeURIComponent(employeeId)}/pause`, {
      method: "POST",
    });
    setEmployeeActionResult("已暂停这位员工");
    await Promise.all([loadEmployees(), loadEmployeeLogs(), loadEvents()]);
  } catch (err) {
    setEmployeeActionResult(`暂停失败：${String(err.message || err)}`, true);
  }
}

async function resumeEmployee() {
  const employeeId = state.activeEmployeeId;
  if (!employeeId) {
    setEmployeeActionResult("请先选择员工", true);
    return;
  }
  try {
    await apiRequest(`/api/panel/employees/${encodeURIComponent(employeeId)}/resume`, {
      method: "POST",
    });
    setEmployeeActionResult("已让员工继续干活");
    await Promise.all([loadEmployees(), loadEmployeeLogs(), loadEvents()]);
  } catch (err) {
    setEmployeeActionResult(`恢复失败：${String(err.message || err)}`, true);
  }
}

function setActiveSession(sessionKey) {
  state.activeSession = sessionKey;
  if (els.selectedSession) els.selectedSession.value = sessionKey;
  renderSessionList();
}

function renderSessionList() {
  if (!els.sessionList) return;
  if (state.sessionsCache.length === 0) {
    els.sessionList.innerHTML = '<div class="muted" style="padding: 10px;">暂无会话</div>';
    return;
  }

  els.sessionList.innerHTML = state.sessionsCache
    .map((sessionKey) => {
      const active = sessionKey === state.activeSession ? "active" : "";
      return `<button class="session-item ${active}" data-key="${escapeHtml(sessionKey)}">${escapeHtml(sessionKey)}</button>`;
    })
    .join("");

  for (const btn of els.sessionList.querySelectorAll(".session-item")) {
    btn.addEventListener("click", () => {
      const key = btn.getAttribute("data-key") || "";
      setActiveSession(key);
      void loadMessages();
    });
  }
}

async function loadSessions() {
  const limit = Math.max(1, Math.min(500, Number(els.sessionsLimit?.value || 100)));
  const query = String(els.sessionsQuery?.value || "").trim();
  try {
    const payload = await apiRequest(
      `/api/panel/sessions?limit=${limit}&q=${encodeURIComponent(query)}`,
    );
    state.sessionsCache = Array.isArray(payload.sessions) ? payload.sessions : [];
    if (els.sessionCount) {
      els.sessionCount.textContent = `共 ${payload.total ?? state.sessionsCache.length} 个会话`;
    }
    if (!state.activeSession && state.sessionsCache[0]) {
      setActiveSession(state.sessionsCache[0]);
    }
    renderSessionList();
  } catch (err) {
    state.sessionsCache = [];
    renderSessionList();
    if (els.sessionCount) {
      els.sessionCount.textContent = `会话拉取失败：${String(err.message || err)}`;
    }
  }
}

function normalizeSessionKey() {
  const key = els.selectedSession?.value?.trim() || "";
  if (key) state.activeSession = key;
  return state.activeSession;
}

async function loadMessages() {
  const sessionKey = normalizeSessionKey();
  if (!els.messagesLog) return;
  if (!sessionKey) {
    els.messagesLog.innerHTML = '<div class="muted">请先选择会话</div>';
    return;
  }

  els.messagesLog.textContent = "Loading...";
  try {
    const payload = await apiRequest(
      `/api/panel/sessions/${encodeURIComponent(sessionKey)}/messages?limit=100`,
    );
    const rows = (payload.messages || []).map((m) => {
      const ts = m.timestamp ? new Date(Number(m.timestamp)).toLocaleString() : "-";
      return `<div><strong>[${escapeHtml(m.role)}]</strong> <span class="muted">${escapeHtml(ts)}</span><br/>${escapeHtml(m.content)}</div>`;
    });
    els.messagesLog.innerHTML =
      rows.join("<hr style='border:0;border-top:1px solid #dbe3f0' />") ||
      '<div class="muted">该会话暂无消息</div>';
  } catch (err) {
    els.messagesLog.innerHTML = `<div class="error">消息拉取失败：${escapeHtml(err.message || String(err))}</div>`;
  }
}

async function sendMessage() {
  const sessionKey = normalizeSessionKey();
  const message = els.sendMessage?.value?.trim() || "";
  if (!sessionKey || !message) {
    if (els.sendResult) els.sendResult.textContent = "请填写会话和消息";
    return;
  }

  if (els.sendResult) els.sendResult.textContent = "发送中...";
  try {
    const payload = await apiRequest(`/api/panel/sessions/${encodeURIComponent(sessionKey)}/send`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message }),
    });
    markMission("sessionMessageSent");
    if (els.sendMessage) els.sendMessage.value = "";
    if (els.sendResult) els.sendResult.textContent = `发送成功，返回：${payload.text || "(empty)"}`;
    await Promise.all([loadMessages(), loadSessions(), loadEvents(), loadOverview()]);
  } catch (err) {
    if (els.sendResult) {
      els.sendResult.textContent = `发送失败：${String(err.message || err)}`;
    }
  }
}

async function clearSessionAction() {
  const sessionKey = normalizeSessionKey();
  if (!sessionKey) {
    if (els.sendResult) els.sendResult.textContent = "请先选择 session";
    return;
  }
  const ok = window.confirm(`确认清空会话 ${sessionKey} 吗？此操作不可撤销。`);
  if (!ok) return;

  if (els.sendResult) els.sendResult.textContent = "清理中...";
  try {
    await apiRequest(`/api/panel/sessions/${encodeURIComponent(sessionKey)}`, {
      method: "DELETE",
    });
    markMission("sessionCleaned");
    if (els.sendResult) els.sendResult.textContent = `已清空 ${sessionKey}`;
    await Promise.all([loadSessions(), loadMessages(), loadEvents(), loadOverview()]);
  } catch (err) {
    if (els.sendResult) els.sendResult.textContent = `清理失败：${String(err.message || err)}`;
  }
}

function setAutoRefresh(enabled) {
  if (state.autoRefreshTimer) {
    clearInterval(state.autoRefreshTimer);
    state.autoRefreshTimer = null;
  }
  if (!enabled) return;
  state.autoRefreshTimer = setInterval(() => {
    void Promise.all([loadOverview(), loadEvents(), loadSessions(), loadEmployees()]);
  }, 15000);
}

els.refreshOverview?.addEventListener("click", () => void loadOverview());
els.refreshDoctor?.addEventListener("click", () => void loadDoctor());
els.refreshConfig?.addEventListener("click", () => void loadConfig());
els.refreshEvents?.addEventListener("click", () => void loadEvents());
els.refreshEmployees?.addEventListener("click", () => void loadEmployees());
els.hireEmployeeBtn?.addEventListener("click", () => void hireEmployee());
els.saveEmployeeTaskBtn?.addEventListener("click", () => void saveEmployeeTask());
els.runEmployeeBtn?.addEventListener("click", () => void runEmployee());
els.pauseEmployeeBtn?.addEventListener("click", () => void pauseEmployee());
els.resumeEmployeeBtn?.addEventListener("click", () => void resumeEmployee());
els.refreshEmployeeLogs?.addEventListener("click", () => void loadEmployeeLogs());
els.employeeFilter?.addEventListener("change", () => void loadEmployees());
els.refreshSessions?.addEventListener("click", () => void loadSessions());
els.refreshMessages?.addEventListener("click", () => void loadMessages());
els.sendMessageBtn?.addEventListener("click", () => void sendMessage());
els.deleteSessionBtn?.addEventListener("click", () => void clearSessionAction());
els.selectedSession?.addEventListener("change", () => {
  setActiveSession(els.selectedSession.value.trim());
});
els.sessionsQuery?.addEventListener("keydown", (event) => {
  if (event.key === "Enter") void loadSessions();
});
els.autoRefresh?.addEventListener("change", () => {
  setAutoRefresh(Boolean(els.autoRefresh.checked));
});

renderMissionsAndBadges(0);
void Promise.all([
  loadOverview(),
  loadDoctor(),
  loadConfig(),
  loadEvents(),
  loadEmployees(),
  loadSessions(),
]);
