import type { Env } from "./middleware/auth";
import { authMiddleware } from "./middleware/auth";
import { corsHeaders, handlePreflight } from "./middleware/cors";
import { error, parseIdFromPath } from "./utils";
import { ensureSchema } from "./migrate";

import { login, logout, me, changePassword } from "./handlers/auth";
import { listAccounts, createAccount, createSpecialAccount, updateAccount, resetAccountPassword, syncEmployeeAccounts, unbindAccountDevice } from "./handlers/accounts";
import { listEmployees, getEmployee, createEmployee, updateEmployee, deleteEmployee, importEmployees } from "./handlers/employees";
import {
  listDepartments,
  createDepartment,
  updateDepartment,
  deleteDepartment,
} from "./handlers/departments";
import { listAttendance, updateAttendance, importAttendance, listAttendancePeriods, listLeaveSuggestions, applyLeaveToAttendance, listCheckupSuggestions, applyCheckupToAttendance } from "./handlers/attendance";
import { getTodayCheckin, saveCheckin, serveCheckinPhoto, listCheckins, reviewCheckin } from "./handlers/checkin";
import { uploadItTestReference, listItSelfieTests, deleteItSelfieTests } from './handlers/it-selfie-test';
import { getNotifications } from "./handlers/notifications";
import { getPushPublicKey, subscribePush, unsubscribePush, testPush } from "./handlers/push";
import { listShifts, createShift, updateShift, getRoster, saveRoster, setDefaultShift, getMyShifts } from "./handlers/shifts";
import { runCheckinReminders } from "./handlers/checkin-reminders";
import { getDashboard } from "./handlers/dashboard";
import { listReports, createReport, verifyReport } from "./handlers/reports";
import { listOvertimeDaily, saveOvertimeDaily } from "./handlers/overtime";
import { listMaternity, createMaternity, updateMaternity, saveCheckups } from "./handlers/maternity";
import {
  listLeaveRequests,
  createLeaveRequest,
  updateLeaveRequest,
  getLeaveBalance,
} from "./handlers/leave";
import { getSalary, getMySalary, updateSalaryCell } from "./handlers/salary";
import { getKpi, createKpi, updateKpi, signKpi } from "./handlers/kpi";
import {
  listRewards,
  createReward,
  updateReward,
  listImprovementPlans,
  createImprovementPlan,
} from "./handlers/recognition";
import { getConfig, updateConfig } from "./handlers/config";
import { getPermissions, updatePermissions } from "./handlers/permissions";
import { uploadFile, downloadFile, uploadAvatar, serveAvatar, uploadCheckupDoc, serveCheckupDoc } from "./handlers/files";
import { updateHierarchy } from "./handlers/org";
import {
  listCustomFields,
  createCustomField,
  deleteCustomField,
  listCustomValues,
  saveCustomValues,
} from "./handlers/custom-fields";

export type { Env };

const PUBLIC_ROUTES: Array<{ method: string; pathname: string }> = [
  { method: "POST", pathname: "/api/auth/login" },
];

function isPublicRoute(method: string, pathname: string): boolean {
  // Ảnh avatar phục vụ công khai để thẻ <img> tải được (không gửi được token).
  if (method === "GET" && pathname.startsWith("/api/avatars/")) return true;
  return PUBLIC_ROUTES.some((r) => r.method === method && r.pathname === pathname);
}

// --- Phân quyền theo vai trò (chặn ở API, không chỉ ẩn ở giao diện) ---
const R_SUPER = ["super"] as const;
const R_HR = ["super", "hr"] as const;
const R_MANAGER = ["super", "director", "hr", "lead"] as const;
const R_ALL = ["super", "director", "hr", "lead", "staff"] as const;

// Quy tắc cho các thao tác THAY ĐỔI dữ liệu. Không khớp quy tắc nào → mặc định
// chỉ super/hr (an toàn mặc định cho mọi route ghi mới thêm sau này).
const AUTHZ: { m: string; re: RegExp; roles: readonly string[] }[] = [
  { m: "POST", re: /^\/api\/auth\/logout$/, roles: R_ALL },
  { m: "POST", re: /^\/api\/auth\/change-password$/, roles: R_ALL },
  { m: "POST", re: /^\/api\/leave\/requests$/, roles: R_ALL }, // nộp đơn nghỉ: tự phục vụ
  { m: "POST", re: /^\/api\/attendance\/checkin$/, roles: R_ALL }, // chấm công selfie: tự phục vụ
  { m: 'POST', re: /^\/api\/attendance\/checkin\/test-reference$/, roles: R_SUPER },
  { m: 'DELETE', re: /^\/api\/attendance\/checkin\/tests$/, roles: R_SUPER },
  { m: "POST", re: /^\/api\/reports$/, roles: R_ALL }, // nộp báo cáo ngày: tự phục vụ
  { m: "PUT", re: /^\/api\/reports\/\d+$/, roles: R_MANAGER }, // xác nhận báo cáo
  { m: "PUT", re: /^\/api\/leave\/requests\/\d+$/, roles: R_ALL }, // handler kiểm tra quyền từng đơn, gồm Trưởng phòng tự duyệt nấc 1
  { m: "POST", re: /^\/api\/kpi\/\d+\/sign$/, roles: R_MANAGER },
  { m: "POST", re: /^\/api\/kpi$/, roles: R_MANAGER },
  { m: "PUT", re: /^\/api\/kpi\/\d+$/, roles: R_MANAGER },
  { m: "POST", re: /^\/api\/rewards$/, roles: R_MANAGER },
  { m: "PUT", re: /^\/api\/rewards\/\d+$/, roles: R_MANAGER },
  { m: "POST", re: /^\/api\/improvement-plans$/, roles: R_MANAGER },
  { m: "PUT", re: /^\/api\/config$/, roles: R_SUPER },
  { m: "PUT", re: /^\/api\/permissions$/, roles: R_SUPER },
  { m: "POST", re: /^\/api\/accounts\/sync$/, roles: R_SUPER },
  { m: "POST", re: /^\/api\/accounts\/special$/, roles: R_SUPER },
  { m: "POST", re: /^\/api\/accounts\/\d+\/unbind-device$/, roles: R_HR }, // gỡ điện thoại chấm công
  { m: "PUT", re: /^\/api\/checkins\/\d+\/review$/, roles: R_HR }, // HR đối chiếu ảnh chấm công
  { m: "POST", re: /^\/api\/push\/(subscribe|unsubscribe|test)$/, roles: R_ALL }, // bật/tắt nhắc chấm công trên máy mình
  { m: "PUT", re: /^\/api\/shift-roster$/, roles: ["super", "hr", "lead"] }, // xếp ca (lead: bộ phận mình — kiểm trong handler)
  { m: "PUT", re: /^\/api\/shift-roster\/default$/, roles: R_HR }, // ca mặc định của nhân viên
  { m: "POST", re: /^\/api\/shifts$/, roles: R_HR }, // danh mục ca
  { m: "PUT", re: /^\/api\/shifts\/\d+$/, roles: R_HR },
];

// Gác ĐỌC dữ liệu nhạy cảm ở backend (không chỉ ẩn trên giao diện). Route không
// khớp → cho đọc bình thường (nhiều màn hình staff/lead cần). Riêng dữ liệu
// lương và thông tin thai sản/BHXH thì chỉ super/hr được xem toàn bộ.
const READ_AUTHZ: { re: RegExp; roles: readonly string[] }[] = [
  { re: /^\/api\/accounts(\/.*)?$/, roles: R_HR },
  { re: /^\/api\/salary$/, roles: R_HR }, // bảng lương toàn công ty
  { re: /^\/api\/maternity(\/.*)?$/, roles: R_HR }, // theo dõi thai sản + giấy BHXH
  { re: /^\/api\/attendance\/leave-suggestions$/, roles: R_HR }, // dữ liệu nghỉ toàn công ty để HR đồng bộ
  { re: /^\/api\/attendance\/checkup-suggestions$/, roles: R_HR }, // gợi ý khám thai (thông tin thai sản)
  { re: /^\/api\/dashboard$/, roles: R_MANAGER }, // số liệu tổng hợp (lead: bộ phận mình, không có lương)
  { re: /^\/api\/checkins$/, roles: R_MANAGER }, // nhật ký chấm công selfie (vị trí + ảnh)
  { re: /^\/api\/checkin-photos\//, roles: R_MANAGER }, // ảnh chấm công selfie
  { re: /^\/api\/shift-roster$/, roles: R_MANAGER }, // lịch ca (lead: bộ phận mình)
];

/** 403 nếu vai trò không đủ; null nếu được phép. Gác cả đọc nhạy cảm lẫn ghi. */
function authorize(method: string, pathname: string, role: string): Response | null {
  if (!pathname.startsWith("/api/")) return null;
  if (method === "GET") {
    const rr = READ_AUTHZ.find((r) => r.re.test(pathname));
    if (rr && !rr.roles.includes(role)) return error("Bạn không có quyền xem dữ liệu này.", 403);
    return null;
  }
  const rule = AUTHZ.find((r) => r.m === method && r.re.test(pathname));
  const allowed = rule ? rule.roles : R_HR;
  if (allowed.includes(role)) return null;
  return error("Bạn không có quyền thực hiện thao tác này.", 403);
}

const worker = {
  async fetch(request: Request, env: Env): Promise<Response> {
    const origin = env.CORS_ORIGIN || "*";
    const preflight = handlePreflight(request, origin);
    if (preflight) return preflight;

    const url = new URL(request.url);
    const { pathname } = url;
    const method = request.method;
    const headers = corsHeaders(origin);

    const withCors = (response: Response): Response => {
      const merged = new Headers(response.headers);
      for (const [key, value] of Object.entries(headers)) merged.set(key, value);
      return new Response(response.body, { status: response.status, headers: merged });
    };

    try {
      // Tự động áp migration còn thiếu (một lần cho mỗi isolate, sau mỗi deploy).
      if (pathname.startsWith("/api/")) await ensureSchema(env);

      let userId = 0;
      let userRole = "";
      if (!isPublicRoute(method, pathname)) {
        if (pathname.startsWith("/api/")) {
          const auth = await authMiddleware(request, env);
          if (!auth) return withCors(error("Unauthorized", 401));
          userId = auth.userId;
          userRole = auth.role;
          if (auth.mustChangePassword && !["/api/auth/me", "/api/auth/logout", "/api/auth/change-password"].includes(pathname)) {
            return withCors(error("Bạn phải đổi mật khẩu trước khi tiếp tục.", 428));
          }
          const denied = authorize(method, pathname, userRole);
          if (denied) return withCors(denied);
        }
      }

      // --- Auth routes ---
      if (method === "POST" && pathname === "/api/auth/login") return withCors(await login(request, env));
      if (method === "POST" && pathname === "/api/auth/logout") return withCors(await logout(request, env));
      if (method === "GET" && pathname === "/api/auth/me") return withCors(await me(request, env));
      if (method === "POST" && pathname === "/api/auth/change-password") return withCors(await changePassword(request, env));

      // --- Account provisioning and employee linkage ---
      if (method === "GET" && pathname === "/api/accounts") return withCors(await listAccounts(request, env));
      if (method === "POST" && pathname === "/api/accounts/sync") return withCors(await syncEmployeeAccounts(env, userId));
      if (method === "POST" && pathname === "/api/accounts/special") return withCors(await createSpecialAccount(request, env, userId));
      if (method === "POST" && pathname === "/api/accounts") return withCors(await createAccount(request, env, userRole));
      if (method === "POST" && /^\/api\/accounts\/\d+\/reset-password$/.test(pathname)) {
        const id = parseIdFromPath(pathname, "/api/accounts/");
        if (!id) return withCors(error("Thiếu id tài khoản", 400));
        return withCors(await resetAccountPassword(request, env, id, userId));
      }
      if (method === "POST" && /^\/api\/accounts\/\d+\/unbind-device$/.test(pathname)) {
        const id = parseIdFromPath(pathname, "/api/accounts/");
        if (!id) return withCors(error("Thiếu id tài khoản", 400));
        return withCors(await unbindAccountDevice(request, env, id, userId));
      }
      if (method === "PUT" && pathname.startsWith("/api/accounts/")) {
        const id = parseIdFromPath(pathname, "/api/accounts/");
        if (!id) return withCors(error("Thiếu id tài khoản", 400));
        return withCors(await updateAccount(request, env, id, userRole));
      }

      // --- Employees ---
      if (method === "POST" && pathname === "/api/org/hierarchy") return withCors(await updateHierarchy(request, env, userId, userRole));
      if (method === "GET" && pathname === "/api/employees") return withCors(await listEmployees(request, env, userRole, userId));
      if (method === "POST" && pathname === "/api/employees/import") return withCors(await importEmployees(request, env));
      if (method === "POST" && pathname === "/api/employees") return withCors(await createEmployee(request, env));

      // --- Custom fields (cột tùy chỉnh) — phải đứng trước route employees/:id ---
      if (method === "GET" && pathname === "/api/custom-fields") return withCors(await listCustomFields(request, env));
      if (method === "POST" && pathname === "/api/custom-fields") return withCors(await createCustomField(request, env));
      if (method === "GET" && pathname === "/api/custom-fields/values") return withCors(await listCustomValues(request, env));
      if (method === "DELETE" && pathname.startsWith("/api/custom-fields/")) {
        const id = parseIdFromPath(pathname, "/api/custom-fields/");
        if (!id) return withCors(error("Thiếu id cột", 400));
        return withCors(await deleteCustomField(request, env, id));
      }
      if (method === "PUT" && /^\/api\/employees\/\d+\/custom-values$/.test(pathname)) {
        const id = parseIdFromPath(pathname, "/api/employees/");
        if (!id) return withCors(error("Thiếu id nhân viên", 400));
        return withCors(await saveCustomValues(request, env, id));
      }

      // Avatar: upload ảnh lên R2 (đặt trước route PUT employees/:id).
      if (method === "POST" && /^\/api\/employees\/\d+\/avatar$/.test(pathname)) {
        const id = parseIdFromPath(pathname, "/api/employees/");
        if (!id) return withCors(error("Thiếu id nhân viên", 400));
        return withCors(await uploadAvatar(request, env, id));
      }
      // Phục vụ ảnh avatar công khai từ R2.
      if (method === "GET" && pathname.startsWith("/api/avatars/")) {
        const key = pathname.slice("/api/avatars/".length);
        if (!key) return withCors(error("Thiếu key ảnh", 400));
        return withCors(await serveAvatar(request, env, key));
      }

      if (method === "GET" && pathname.startsWith("/api/employees/")) {
        const id = parseIdFromPath(pathname, "/api/employees/");
        if (!id) return withCors(error("Thiếu id nhân viên", 400));
        return withCors(await getEmployee(request, env, id, userRole, userId));
      }
      if (method === "PUT" && pathname.startsWith("/api/employees/")) {
        const id = parseIdFromPath(pathname, "/api/employees/");
        if (!id) return withCors(error("Thiếu id nhân viên", 400));
        return withCors(await updateEmployee(request, env, id));
      }
      if (method === "DELETE" && pathname.startsWith("/api/employees/")) {
        const id = parseIdFromPath(pathname, "/api/employees/");
        if (!id) return withCors(error("Thiếu id nhân viên", 400));
        return withCors(await deleteEmployee(request, env, id));
      }

      // --- Departments ---
      if (method === "GET" && pathname === "/api/departments") return withCors(await listDepartments(request, env));
      if (method === "POST" && pathname === "/api/departments") return withCors(await createDepartment(request, env));
      if (method === "PUT" && pathname.startsWith("/api/departments/")) {
        const id = parseIdFromPath(pathname, "/api/departments/");
        if (!id) return withCors(error("Thiếu id phòng ban", 400));
        return withCors(await updateDepartment(request, env, id));
      }
      if (method === "DELETE" && pathname.startsWith("/api/departments/")) {
        const id = parseIdFromPath(pathname, "/api/departments/");
        if (!id) return withCors(error("Thiếu id phòng ban", 400));
        return withCors(await deleteDepartment(request, env, id));
      }

      // --- Attendance ---
      if (method === "GET" && pathname === "/api/attendance/periods") return withCors(await listAttendancePeriods(request, env));
      if (method === "GET" && pathname === "/api/attendance/leave-suggestions") return withCors(await listLeaveSuggestions(request, env));
      if (method === "POST" && pathname === "/api/attendance/apply-leave") return withCors(await applyLeaveToAttendance(request, env));
      if (method === "GET" && pathname === "/api/attendance/checkup-suggestions") return withCors(await listCheckupSuggestions(request, env));
      if (method === "POST" && pathname === "/api/attendance/apply-checkup") return withCors(await applyCheckupToAttendance(request, env));
      if (method === "GET" && pathname === "/api/checkins") return withCors(await listCheckins(request, env, userId, userRole));
      if (method === "PUT" && /^\/api\/checkins\/\d+\/review$/.test(pathname)) {
        const id = Number(pathname.split("/")[3]);
        return withCors(await reviewCheckin(request, env, id, userId));
      }
      if (method === 'POST' && pathname === '/api/attendance/checkin/test-reference') return withCors(await uploadItTestReference(request, env, userId));
      if (method === 'GET' && pathname === '/api/attendance/checkin/tests') return withCors(await listItSelfieTests(request, env, userId));
      if (method === 'DELETE' && pathname === '/api/attendance/checkin/tests') return withCors(await deleteItSelfieTests(request, env, userId));
      if (method === "GET" && pathname === "/api/attendance/checkin/today") return withCors(await getTodayCheckin(request, env, userId));
      if (method === "POST" && pathname === "/api/attendance/checkin") return withCors(await saveCheckin(request, env, userId));
      if (method === "GET" && pathname.startsWith("/api/checkin-photos/")) {
        const key = decodeURIComponent(pathname.slice("/api/checkin-photos/".length));
        if (!key) return withCors(error("Thiếu key ảnh", 400));
        return withCors(await serveCheckinPhoto(request, env, key, userId, userRole));
      }
      if (method === "POST" && pathname === "/api/attendance/import") return withCors(await importAttendance(request, env));
      if (method === "GET" && pathname === "/api/attendance") return withCors(await listAttendance(request, env, userId, userRole));
      if (method === "PUT" && pathname.startsWith("/api/attendance/")) {
        const id = parseIdFromPath(pathname, "/api/attendance/");
        if (!id) return withCors(error("Thiếu id chấm công", 400));
        return withCors(await updateAttendance(request, env, id));
      }

      // --- Overtime (chi tiết tăng ca theo ngày) ---
      if (method === "GET" && pathname === "/api/overtime") return withCors(await listOvertimeDaily(request, env, userId, userRole));
      if (method === "PUT" && pathname === "/api/overtime") return withCors(await saveOvertimeDaily(request, env));

      // --- Maternity (theo dõi thai kỳ + khám thai) ---
      // Giấy BHXH khám thai: upload/tải (đặt trước các route /api/maternity/:id).
      if (method === "POST" && pathname === "/api/maternity/checkup-doc") return withCors(await uploadCheckupDoc(request, env));
      if (method === "GET" && pathname.startsWith("/api/maternity/checkup-doc/")) {
        const key = parseIdFromPath(pathname, "/api/maternity/checkup-doc/");
        if (!key) return withCors(error("Thiếu key tệp", 400));
        return withCors(await serveCheckupDoc(request, env, key));
      }
      if (method === "GET" && pathname === "/api/maternity") return withCors(await listMaternity(request, env));
      if (method === "POST" && pathname === "/api/maternity") return withCors(await createMaternity(request, env));
      if (method === "PUT" && /^\/api\/maternity\/\d+\/checkups$/.test(pathname)) {
        const id = parseIdFromPath(pathname, "/api/maternity/");
        if (!id) return withCors(error("Thiếu id hồ sơ thai kỳ", 400));
        return withCors(await saveCheckups(request, env, id));
      }
      if (method === "PUT" && pathname.startsWith("/api/maternity/")) {
        const id = parseIdFromPath(pathname, "/api/maternity/");
        if (!id) return withCors(error("Thiếu id hồ sơ thai kỳ", 400));
        return withCors(await updateMaternity(request, env, id));
      }

      // --- Leave ---
      if (method === "GET" && pathname === "/api/leave/requests") return withCors(await listLeaveRequests(request, env, userId, userRole));
      if (method === "POST" && pathname === "/api/leave/requests") return withCors(await createLeaveRequest(request, env, userId, userRole));
      if (method === "PUT" && pathname.startsWith("/api/leave/requests/")) {
        const id = parseIdFromPath(pathname, "/api/leave/requests/");
        if (!id) return withCors(error("Thiếu id đơn nghỉ phép", 400));
        return withCors(await updateLeaveRequest(request, env, id, userId, userRole));
      }
      if (method === "GET" && pathname.startsWith("/api/leave/balance/")) {
        const employeeId = parseIdFromPath(pathname, "/api/leave/balance/");
        if (!employeeId) return withCors(error("Thiếu id nhân viên", 400));
        return withCors(await getLeaveBalance(request, env, employeeId, userId, userRole));
      }

      // --- Salary ---
      if (method === "GET" && pathname === "/api/salary/me") return withCors(await getMySalary(request, env, userId));
      if (method === "GET" && pathname === "/api/salary") return withCors(await getSalary(request, env));
      if (method === "PUT" && pathname.startsWith("/api/salary/")) {
        const id = parseIdFromPath(pathname, "/api/salary/");
        if (!id) return withCors(error("Thiếu id nhân viên", 400));
        return withCors(await updateSalaryCell(request, env, id));
      }

      // --- KPI ---
      if (method === "GET" && pathname === "/api/kpi") return withCors(await getKpi(request, env, userId, userRole));
      if (method === "POST" && pathname === "/api/kpi") return withCors(await createKpi(request, env, userId, userRole));
      if (method === "PUT" && pathname.startsWith("/api/kpi/")) {
        const id = parseIdFromPath(pathname, "/api/kpi/");
        if (!id) return withCors(error("Thiếu id KPI", 400));
        return withCors(await updateKpi(request, env, id, userId, userRole));
      }
      if (method === "POST" && pathname.startsWith("/api/kpi/") && pathname.endsWith("/sign")) {
        const rest = pathname.slice("/api/kpi/".length);
        const id = rest.split("/")[0];
        if (!id) return withCors(error("Thiếu id KPI", 400));
        return withCors(await signKpi(request, env, id, userId, userRole));
      }

      // --- Recognition / Rewards ---
      if (method === "GET" && pathname === "/api/rewards") return withCors(await listRewards(request, env, userId, userRole));
      if (method === "POST" && pathname === "/api/rewards") return withCors(await createReward(request, env, userId, userRole));
      if (method === "PUT" && pathname.startsWith("/api/rewards/")) {
        const id = parseIdFromPath(pathname, "/api/rewards/");
        if (!id) return withCors(error("Thiếu id khen thưởng", 400));
        return withCors(await updateReward(request, env, id, userId, userRole));
      }

      // --- Improvement Plans ---
      if (method === "GET" && pathname === "/api/improvement-plans") return withCors(await listImprovementPlans(request, env, userId, userRole));
      if (method === "POST" && pathname === "/api/improvement-plans") return withCors(await createImprovementPlan(request, env, userId, userRole));

      // --- Config ---
      if (method === "GET" && pathname === "/api/config") return withCors(await getConfig(request, env));
      if (method === "PUT" && pathname === "/api/config") return withCors(await updateConfig(request, env));

      // --- Permissions ---
      if (method === "GET" && pathname === "/api/permissions") return withCors(await getPermissions(request, env));
      if (method === "PUT" && pathname === "/api/permissions") return withCors(await updatePermissions(request, env));

      // --- Daily reports ---
      if (method === "GET" && pathname === "/api/reports") return withCors(await listReports(request, env, userId, userRole));
      if (method === "POST" && pathname === "/api/reports") return withCors(await createReport(request, env, userId));
      if (method === "PUT" && pathname.startsWith("/api/reports/")) {
        const id = parseIdFromPath(pathname, "/api/reports/");
        if (!id) return withCors(error("Thiếu id báo cáo", 400));
        return withCors(await verifyReport(request, env, id, userId, userRole));
      }

      // --- Notifications ---
      if (method === "GET" && pathname === "/api/dashboard") return withCors(await getDashboard(request, env, userId, userRole));
      if (method === "GET" && pathname === "/api/notifications") return withCors(await getNotifications(request, env, userId, userRole));
      if (method === "GET" && pathname === "/api/push/public-key") return withCors(await getPushPublicKey(env));
      if (method === "POST" && pathname === "/api/push/subscribe") return withCors(await subscribePush(request, env, userId));
      if (method === "POST" && pathname === "/api/push/unsubscribe") return withCors(await unsubscribePush(request, env, userId));
      if (method === "POST" && pathname === "/api/push/test") return withCors(await testPush(env, userId));
      if (method === "GET" && pathname === "/api/shifts") return withCors(await listShifts(env));
      if (method === "POST" && pathname === "/api/shifts") return withCors(await createShift(request, env, userId));
      const shiftMatch = pathname.match(/^\/api\/shifts\/(\d+)$/);
      if (method === "PUT" && shiftMatch) return withCors(await updateShift(request, env, Number(shiftMatch[1]), userId));
      if (method === "GET" && pathname === "/api/shift-roster") return withCors(await getRoster(request, env, userId, userRole));
      if (method === "PUT" && pathname === "/api/shift-roster") return withCors(await saveRoster(request, env, userId, userRole));
      if (method === "PUT" && pathname === "/api/shift-roster/default") return withCors(await setDefaultShift(request, env, userId));
      if (method === "GET" && pathname === "/api/my-shifts") return withCors(await getMyShifts(request, env, userId));

      // --- Files ---
      if (method === "POST" && pathname === "/api/files/upload") return withCors(await uploadFile(request, env));
      if (method === "GET" && pathname.startsWith("/api/files/")) {
        const key = parseIdFromPath(pathname, "/api/files/");
        if (!key) return withCors(error("Thiếu key tệp tin", 400));
        return withCors(await downloadFile(request, env, key));
      }

      return withCors(error("Không tìm thấy route", 404));
    } catch (err) {
      const message = err instanceof Error ? err.message : "Internal Server Error";
      return withCors(error(message, 500));
    }
  },

  /** Cron (api/wrangler.toml [triggers]): nhắc chấm công mỗi 5 phút. */
  async scheduled(_event: ScheduledController, env: Env, ctx: ExecutionContext): Promise<void> {
    ctx.waitUntil((async () => {
      try {
        await ensureSchema(env);
        await runCheckinReminders(env);
      } catch (err) {
        console.error("checkin reminders failed", err);
      }
    })());
  },
};

export default worker;
