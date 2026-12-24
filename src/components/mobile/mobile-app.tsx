"use client";

import { House, Fingerprint, CalendarDays, Wallet, User as UserIcon, Target, Check, Bell } from "lucide-react";
import { cn } from "@/lib/utils";
import { type Go, type MobileScreen } from "./nav";
import { MobileHome } from "./home";
import { MobileCheckIn } from "./attendance";
import { MobileLeave, MobileCreateLeave } from "./leave";
import { MobilePayslip, MobileApprovals, MobileReport, MobileKpi, MobileNotifications, MobileProfile } from "./more";
import { useAuth } from "@/lib/auth-context";
import { fetchNotifications } from "@/lib/api";
import { useQuery } from "@/lib/hooks";
import { HrMobileApp } from "./hr-mobile-app";
import { useAppHistory } from "@/lib/use-app-history";
import { useEffect } from "react";
import { refreshPushSubscription } from "@/lib/push";

const TABS: { key: MobileScreen; label: string; icon: typeof House }[] = [
  { key: "home", label: "Trang chủ", icon: House },
  { key: "checkin", label: "Chấm công", icon: Fingerprint },
  { key: "leave", label: "Nghỉ phép", icon: CalendarDays },
  { key: "salary", label: "Lương", icon: Wallet },
  { key: "profile", label: "Cá nhân", icon: UserIcon },
];

// Màn hình có thanh tab dưới (màn gốc). Các màn phụ hiển thị toàn trang với nút quay lại.
const TAB_SCREENS: MobileScreen[] = ["home", "checkin", "leave", "salary", "profile"];

// Màn phụ thuộc nhóm tab nào (để tô sáng tab tương ứng nếu cần).
const TAB_OF: Record<MobileScreen, MobileScreen> = {
  home: "home", checkin: "checkin", leave: "leave", salary: "salary", profile: "profile",
  createLeave: "leave", approvals: "home", report: "home", kpi: "profile", notifications: "home",
};

export function MobileApp() {
  const { user } = useAuth();
  // Máy đã bật nhắc: gắn lại đăng ký cho đúng tài khoản đang đăng nhập.
  useEffect(() => { if (user?.id) refreshPushSubscription().catch(() => undefined); }, [user?.id]);
  if (user?.role === "hr") return <HrMobileApp />;
  if (user?.role === "director") return <HrMobileApp mode="director" />;
  return <StaffMobileApp />;
}

function StaffMobileApp() {
  const { user } = useAuth();
  const { value: screen, navigate, back } = useAppHistory<MobileScreen>("staff-mobile", "home");
  const { data: notificationData } = useQuery(() => fetchNotifications(), [user?.role]);
  const pendingLeaveCount = notificationData?.pendingLeaveCount ?? 0;
  const unread = notificationData?.unread ?? 0;
  const isManager = user?.role === "super" || user?.role === "lead";
  const go: Go = (s, options) => options?.back ? back(s) : navigate(s, { replace: options?.replace });
  // Bấm vào thông báo nhắc chấm công (/?open=checkin) → mở thẳng màn chấm công.
  useEffect(() => {
    const url = new URL(window.location.href);
    if (url.searchParams.get("open") !== "checkin") return;
    url.searchParams.delete("open");
    window.history.replaceState(window.history.state, "", url.pathname + url.search + url.hash);
    navigate("checkin");
  }, [navigate]);
  const showTabs = TAB_SCREENS.includes(screen);
  const activeTab = TAB_OF[screen];

  function render() {
    switch (screen) {
      case "home": return <MobileHome go={go} />;
      case "checkin": return <MobileCheckIn go={go} />;
      case "leave": return <MobileLeave go={go} />;
      case "createLeave": return <MobileCreateLeave go={go} />;
      case "salary": return <MobilePayslip />;
      case "approvals": return <MobileApprovals go={go} />;
      case "report": return <MobileReport go={go} />;
      case "kpi": return <MobileKpi />;
      case "notifications": return <MobileNotifications onBack={() => go("home", { back: true })} actions={{ leave_pending: () => go("approvals") }} />;
      case "profile": return (
        <MobileProfile menu={[
          { icon: Target, label: "KPI cá nhân", onClick: () => go("kpi") },
          ...(isManager ? [{ icon: Check, label: "Duyệt đơn", onClick: () => go("approvals"), badge: pendingLeaveCount }] : []),
          { icon: Bell, label: "Thông báo", onClick: () => go("notifications"), badge: unread },
        ]} />
      );
      default: return <MobileHome go={go} />;
    }
  }

  return (
    <div className="flex h-[100dvh] flex-col overflow-hidden bg-[var(--color-page-bg)]">
      <div key={screen} className="flex min-h-0 flex-1 flex-col">{render()}</div>

      {showTabs && (
        <nav
          className="flex flex-none border-t border-[var(--color-border)] bg-white/95 px-1.5 pt-2 backdrop-blur"
          style={{ paddingBottom: "calc(env(safe-area-inset-bottom, 0px) + 8px)" }}
        >
          {TABS.map((t) => {
            const active = activeTab === t.key;
            return (
              <button key={t.key} onClick={() => go(t.key)} className="relative flex flex-1 flex-col items-center gap-1 py-1">
                <t.icon size={22} className={cn(active ? "text-[var(--color-accent)]" : "text-[var(--color-text-lighter)]")} />
                {t.key === "leave" && pendingLeaveCount > 0 && <span className="absolute left-1/2 top-0 ml-2 flex min-w-4 items-center justify-center rounded-full bg-[var(--color-danger)] px-1 text-[9px] font-bold text-white">{pendingLeaveCount > 99 ? "99+" : pendingLeaveCount}</span>}
                <span className={cn("text-[10px] font-semibold", active ? "text-[var(--color-accent)]" : "text-[var(--color-text-lighter)]")}>{t.label}</span>
              </button>
            );
          })}
        </nav>
      )}
    </div>
  );
}
