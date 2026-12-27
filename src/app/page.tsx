"use client";

import { useState, useEffect } from "react";
import { useAuth } from "@/lib/auth-context";
import { AppShell } from "@/components/app-shell";
import { CyberLoader } from "@/components/ui/cyber-loader";
import { LoginScreen } from "@/components/screens/login-screen";
import { MobileApp } from "@/components/mobile/mobile-app";
import { MobileLogin } from "@/components/mobile/login";
import { useIsMobile } from "@/lib/use-is-mobile";
import { FrameworkScreen } from "@/components/screens/framework-screen";
import { DashboardScreen } from "@/components/screens/dashboard-screen";
import { EmployeesScreen } from "@/components/screens/employees-screen";
import { EmployeeDetailScreen } from "@/components/screens/employee-detail-screen";
import { OrgScreen } from "@/components/screens/org-screen";
import { AttendanceScreen } from "@/components/screens/attendance-screen";
import { MyAttendanceScreen } from "@/components/screens/my-attendance-screen";
import { CheckinLogScreen } from "@/components/screens/checkin-log-screen";
import { ShiftRosterScreen } from "@/components/screens/shift-roster-screen";
import { LeaveScreen } from "@/components/screens/leave-screen";
import { SalaryScreen } from "@/components/screens/salary-screen";
import { MobilePayslip } from "@/components/mobile/more";
import { ReportScreen } from "@/components/screens/report-screen";
import { KpiScreen } from "@/components/screens/kpi-screen";
import { RecognitionScreen } from "@/components/screens/recognition-screen";
import { PayrollScreen } from "@/components/screens/payroll-screen";
import { TrainingScreen } from "@/components/screens/training-screen";
import { PermissionsScreen } from "@/components/screens/permissions-screen";
import { ConfigScreen } from "@/components/screens/config-screen";
import { FormulaScreen } from "@/components/screens/formula-screen";
import { AuditScreen } from "@/components/screens/audit-screen";
import { AccountAdminPanel, AccountScreen } from "@/components/screens/account-screen";
import { ChangePasswordScreen } from "@/components/screens/change-password-screen";
import { useAppHistory } from "@/lib/use-app-history";

type DesktopRoute = { screen: string; employeeId?: string };

export default function Home() {
  const { user, isAuthenticated, isLoading } = useAuth();
  const isMobile = useIsMobile();

  // Giữ splash cyberpunk tối thiểu ~1.4s mỗi lần tải/reload trang để thấy rõ hiệu ứng.
  const [minBoot, setMinBoot] = useState(true);
  useEffect(() => {
    const t = setTimeout(() => setMinBoot(false), 1400);
    return () => clearTimeout(t);
  }, []);

  if (isLoading || minBoot) {
    return <CyberLoader />;
  }

  if (!isAuthenticated) {
    return isMobile ? <MobileLogin /> : <LoginScreen />;
  }

  if (user?.mustChangePassword) {
    return <ChangePasswordScreen />;
  }

  // Trên điện thoại: ứng dụng di động 5 tab (chấm công selfie, nghỉ phép, lương…).
  if (isMobile) {
    return <MobileApp />;
  }

  return <DesktopApp />;
}

function DesktopApp() {
  const { user } = useAuth();
  const { value: route, navigate: navigateRoute, back: backRoute } = useAppHistory<DesktopRoute>(
    "desktop",
    { screen: "framework" },
  );
  const screen = route.screen;
  const [period, setPeriod] = useState(() => new Date().toISOString().slice(0, 7));

  function navigate(next: string, id?: string) {
    navigateRoute({ screen: next, employeeId: next === "employee-detail" ? id : undefined });
  }

  function renderScreen() {
    switch (screen) {
      case "framework":
        return <FrameworkScreen onNavigate={navigate} />;
      case "dashboard":
        return <DashboardScreen period={period} />;
      case "employees":
        return <EmployeesScreen onNavigate={navigate} />;
      case "employee-detail":
        return <EmployeeDetailScreen employeeId={route.employeeId} onNavigate={navigate} onBack={() => backRoute({ screen: "employees" })} />;
      case "org":
        return <OrgScreen onNavigate={navigate} />;
      case "attendance":
        return user?.role === "staff" ? <MyAttendanceScreen /> : <AttendanceScreen />;
      case "checkin-log":
        return <CheckinLogScreen />;
      case "shifts":
        return <ShiftRosterScreen />;
      case "leave":
        return <LeaveScreen period={period} />;
      case "salary":
        return user?.role === "staff" ? <MobilePayslip /> : <SalaryScreen />;
      case "report":
        return <ReportScreen />;
      case "kpi":
        return <KpiScreen />;
      case "recognition":
        return <RecognitionScreen />;
      case "payroll":
        return <PayrollScreen />;
      case "training":
        return <TrainingScreen />;
      case "permissions":
        return <PermissionsScreen />;
      case "config":
        return <ConfigScreen />;
      case "formula":
        return <FormulaScreen onNavigate={navigate} />;
      case "audit":
        return <AuditScreen />;
      case "account-management":
        return <AccountAdminPanel />;
      case "account":
        return <AccountScreen />;
      default:
        return <FrameworkScreen onNavigate={navigate} />;
    }
  }

  return (
    <AppShell currentScreen={screen} onNavigate={navigate} period={period} onPeriodChange={setPeriod}>
      {renderScreen()}
    </AppShell>
  );
}
