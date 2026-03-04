export type EmployeeStatus = "idle" | "running" | "paused" | "error";
export type EmployeeLogLevel = "info" | "success" | "error";

export type Employee = {
  id: string;
  name: string;
  role: string;
  taskBrief: string;
  workflowTemplateId: string;
  sessionKey: string;
  enabled: boolean;
  status: EmployeeStatus;
  createdAt: number;
  updatedAt: number;
  lastRunAt?: number;
  lastOutputPreview?: string;
  lastError?: string;
};

export type EmployeeLog = {
  id: number;
  timestamp: number;
  level: EmployeeLogLevel;
  message: string;
};

export type WorkflowTemplate = {
  id: string;
  title: string;
  steps: string[];
};

const MAX_LOGS_PER_EMPLOYEE = 200;
const DEFAULT_WORKFLOW_TEMPLATE: WorkflowTemplate = {
  id: "standard-workflow-v1",
  title: "标准工作流程",
  steps: ["接收任务", "搜集信息", "整理重点", "输出结果"],
};

const employees = new Map<string, Employee>();
const employeeLogs = new Map<string, EmployeeLog[]>();
let employeeSeq = 0;
let employeeLogSeq = 0;

function str(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function nextEmployeeId(): string {
  employeeSeq += 1;
  return `emp_${Date.now().toString(36)}_${employeeSeq.toString(36)}`;
}

function ensureEmployeeLogs(employeeId: string): EmployeeLog[] {
  const existing = employeeLogs.get(employeeId);
  if (existing) return existing;
  const created: EmployeeLog[] = [];
  employeeLogs.set(employeeId, created);
  return created;
}

function previewText(text: string): string {
  const normalized = str(text);
  if (!normalized) return "";
  return normalized.length > 160 ? `${normalized.slice(0, 160)}...` : normalized;
}

export function getWorkflowTemplate(): WorkflowTemplate {
  return DEFAULT_WORKFLOW_TEMPLATE;
}

export function listEmployees(): Employee[] {
  return Array.from(employees.values())
    .sort((a, b) => b.createdAt - a.createdAt)
    .map((employee) => ({ ...employee }));
}

export function getEmployee(employeeId: string): Employee | null {
  const found = employees.get(str(employeeId));
  return found ? { ...found } : null;
}

export function createEmployee(input: {
  name?: string;
  role?: string;
  taskBrief?: string;
}): Employee {
  const now = Date.now();
  const id = nextEmployeeId();
  const record: Employee = {
    id,
    name: str(input.name) || `新员工-${employeeSeq}`,
    role: str(input.role) || "通用助理",
    taskBrief: str(input.taskBrief) || "请先整理今天的工作重点。",
    workflowTemplateId: DEFAULT_WORKFLOW_TEMPLATE.id,
    sessionKey: `employee:${id}`,
    enabled: true,
    status: "idle",
    createdAt: now,
    updatedAt: now,
  };
  employees.set(id, record);
  appendEmployeeLog(id, "success", `欢迎 ${record.name} 入职`);
  return { ...record };
}

export function updateEmployee(
  employeeId: string,
  patch: {
    name?: string;
    role?: string;
    taskBrief?: string;
    enabled?: boolean;
  },
): Employee | null {
  const id = str(employeeId);
  const existing = employees.get(id);
  if (!existing) return null;

  const next: Employee = {
    ...existing,
    updatedAt: Date.now(),
  };

  const name = str(patch.name);
  if (name) next.name = name;

  const role = str(patch.role);
  if (role) next.role = role;

  const taskBrief = str(patch.taskBrief);
  if (taskBrief) next.taskBrief = taskBrief;

  if (typeof patch.enabled === "boolean") {
    next.enabled = patch.enabled;
    if (!patch.enabled && next.status === "running") {
      next.status = "paused";
    }
  }

  employees.set(id, next);
  appendEmployeeLog(id, "info", "员工资料已更新");
  return { ...next };
}

export function setEmployeeStatus(
  employeeId: string,
  status: EmployeeStatus,
  message?: string,
): Employee | null {
  const id = str(employeeId);
  const existing = employees.get(id);
  if (!existing) return null;

  const next: Employee = {
    ...existing,
    status,
    updatedAt: Date.now(),
  };

  if (status === "error") {
    next.lastError = str(message) || "执行失败";
  } else {
    next.lastError = undefined;
  }

  employees.set(id, next);
  return { ...next };
}

export function completeEmployeeRun(employeeId: string, output: string): Employee | null {
  const id = str(employeeId);
  const existing = employees.get(id);
  if (!existing) return null;

  const now = Date.now();
  const next: Employee = {
    ...existing,
    status: "idle",
    updatedAt: now,
    lastRunAt: now,
    lastError: undefined,
    lastOutputPreview: previewText(output),
  };
  employees.set(id, next);
  return { ...next };
}

export function appendEmployeeLog(employeeId: string, level: EmployeeLogLevel, message: string): EmployeeLog {
  const id = str(employeeId);
  const row: EmployeeLog = {
    id: ++employeeLogSeq,
    timestamp: Date.now(),
    level,
    message: str(message) || "(empty)",
  };

  const logs = ensureEmployeeLogs(id);
  logs.push(row);
  if (logs.length > MAX_LOGS_PER_EMPLOYEE) {
    logs.splice(0, logs.length - MAX_LOGS_PER_EMPLOYEE);
  }
  return { ...row };
}

export function listEmployeeLogs(employeeId: string, limit = 50): EmployeeLog[] {
  const id = str(employeeId);
  const logs = employeeLogs.get(id) ?? [];
  const safeLimit = Math.max(1, Math.min(200, Number(limit) || 50));
  return logs.slice(-safeLimit).reverse().map((item) => ({ ...item }));
}
