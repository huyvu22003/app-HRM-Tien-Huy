import type { Env } from "../middleware/auth";

export interface ActorEmployeeScope {
  employeeId: number | null;
  departmentId: number | null;
}

export async function getActorEmployeeScope(env: Env, userId: number): Promise<ActorEmployeeScope> {
  const row = await env.DB.prepare(
    `SELECT u.employee_id, e.department_id
     FROM users u
     LEFT JOIN employees e ON e.id = u.employee_id
     WHERE u.id = ?`,
  ).bind(userId).first<{ employee_id: number | null; department_id: number | null }>();
  return {
    employeeId: row?.employee_id ?? null,
    departmentId: row?.department_id ?? null,
  };
}

export async function canAccessEmployee(
  env: Env,
  userId: number,
  role: string,
  employeeId: number,
): Promise<boolean> {
  if (role === "super" || role === "hr" || role === "director") return true;
  const actor = await getActorEmployeeScope(env, userId);
  if (!actor.employeeId) return false;
  if (role === "staff") return actor.employeeId === employeeId;
  if (role !== "lead" || actor.departmentId == null) return false;
  const target = await env.DB.prepare("SELECT department_id FROM employees WHERE id = ?")
    .bind(employeeId)
    .first<{ department_id: number | null }>();
  return target?.department_id === actor.departmentId;
}
