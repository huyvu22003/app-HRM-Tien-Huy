"use client";

import { useMemo, type ReactNode } from "react";
import {
  AlertTriangle, CalendarClock, Cake, CheckCircle2, Clock3, FileWarning, Loader2, LogOut, RefreshCw, Users,
} from "lucide-react";
import { fetchDashboard, type ApiDashboard } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import { useQuery } from "@/lib/hooks";
import { LEAVE_TYPES } from "@/lib/data/config";
import { cn, formatDate } from "@/lib/utils";
import {
  ChartCard, ColumnChart, HBarList, InOutChart, LineChart, NotYet, SegmentedBar, StatTile, VIZ,
  fmtInt, fmtMoney, fmtNum, shortPeriod,
} from "@/components/dashboard/charts";

/**
 * Dashboard HR/BGĐ theo các chỉ số nhân sự chuẩn quốc tế (headcount, tuyển
 * mới, nghỉ việc & tỷ lệ nghỉ việc 12 tháng, cơ cấu, vắng mặt, quỹ lương, KPI).
 * Chỉ dùng số liệu THẬT; phân hệ nào chưa áp dụng thì hiện "chưa áp dụng" và
 * tự lên biểu đồ khi bắt đầu có dữ liệu.
 */

const LEAVE_LABEL: Record<string, string> = Object.fromEntries(LEAVE_TYPES.map((t) => [t.code, t.label]));
const pct = (n: number, d = 1) => `${fmtNum(n, d)}%`;

function signed(n: number, format: (v: number) => string = fmtInt): string {
  if (n === 0) return "±0";
  return `${n > 0 ? "+" : "−"}${format(Math.abs(n))}`;
}

export function DashboardScreen({ period }: { period: string }) {
  const { user } = useAuth();
  const role = user?.role ?? null;
  const canView = role === "super" || role === "hr" || role === "director" || role === "lead";
  const { data, isLoading, error, refetch } = useQuery(canView ? () => fetchDashboard(period) : null, [period, canView]);

  if (!canView) {
    return (
      <div className="rounded-[14px] border border-[var(--color-border)] bg-white p-8 text-center text-[13px] text-[var(--color-text-muted)]">
        Dashboard tổng hợp dành cho cấp quản lý. Bạn có thể xem chấm công, nghỉ phép và phiếu lương của mình ở menu bên trái.
      </div>
    );
  }
  if (isLoading && !data) {
    return (
      <div className="flex items-center justify-center py-20 text-[var(--color-text-muted)]">
        <Loader2 size={20} className="animate-spin" />
        <span className="ml-2 text-[13px]">Đang tổng hợp số liệu…</span>
      </div>
    );
  }
  if (error || !data) {
    return (
      <div className="rounded-[14px] border border-[var(--color-border)] bg-white p-8 text-center text-[13px] text-[var(--color-danger)]">
        {error ?? "Không tải được số liệu."}{" "}
        <button onClick={refetch} className="ml-2 font-medium text-[var(--color-accent)] underline">Thử lại</button>
      </div>
    );
  }
  return <Dashboard d={data} onRefresh={refetch} refreshing={isLoading} />;
}

function Dashboard({ d, onRefresh, refreshing }: { d: ApiDashboard; onRefresh: () => void; refreshing: boolean }) {
  const w = d.workforce;
  const isCurrent = d.period === d.today.slice(0, 7);
  const [py, pm] = [d.period.slice(0, 4), d.period.slice(5, 7)];

  const modules: Array<{ label: string; live: boolean; note?: string }> = [
    { label: "Hồ sơ nhân sự", live: true },
    { label: "Chấm công khuôn mặt", live: d.checkin.available, note: "thử nghiệm" },
    { label: "Bảng công", live: d.attendance.available },
    { label: "Nghỉ phép", live: d.leave.available },
    ...(d.payroll ? [{ label: "Lương", live: d.payroll.available }] : []),
    { label: "KPI", live: d.kpi.available },
  ];

  return (
    <div className="flex flex-col gap-5">
      {/* Đầu trang */}
      <div className="flex flex-col gap-3 rounded-[14px] border border-[var(--color-border)] bg-white p-[18px] md:flex-row md:items-center md:justify-between">
        <div className="flex items-center gap-3">
          <img src="/logo.png" alt="Tiến Huy" className="h-11 w-11 rounded-[12px] object-cover" />
          <div>
            <div className="text-[14px] font-semibold text-[var(--color-text-primary)]">CÔNG TY TNHH CƠ KHÍ KHUÔN MẪU TIẾN HUY</div>
            <div className="text-[12px] text-[var(--color-text-light)]">
              Kỳ dữ liệu tháng {Number(pm)}/{py} · {d.scope === "company" ? "Toàn công ty" : "Bộ phận của bạn"} · cập nhật {formatDate(d.today)}
            </div>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {modules.map((m) => (
            <span
              key={m.label}
              title={m.live ? "Đã có số liệu" : "Chưa áp dụng / chưa có số liệu"}
              className={cn(
                "flex items-center gap-1 rounded-[20px] border px-2 py-0.5 text-[11px] font-medium",
                m.live ? "border-[var(--color-success-bg)] bg-[var(--color-success-bg)] text-[var(--color-success)]" : "border-[var(--color-border)] text-[var(--color-text-light)]",
              )}
            >
              {m.live ? <CheckCircle2 size={11} /> : <Clock3 size={11} />}
              {m.label}{m.note && m.live ? ` (${m.note})` : ""}
            </span>
          ))}
          <button onClick={onRefresh} title="Tải lại" aria-label="Tải lại số liệu" className="ml-1 flex h-7 w-7 items-center justify-center rounded-[7px] border border-[var(--color-border)] text-[var(--color-text-light)] hover:bg-[var(--color-page-bg)]">
            <RefreshCw size={13} className={refreshing ? "animate-spin" : ""} />
          </button>
        </div>
      </div>

      {/* 1. Nhân sự */}
      <SectionTitle>Nhân sự & biến động</SectionTitle>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <StatTile
          label="Nhân sự đang làm"
          value={fmtInt(w.active)}
          delta={{ text: signed(w.headcount_change), good: null }}
          sub={`so với ${shortPeriod(w.trend[w.trend.length - 2]?.period ?? d.period)}`}
          spark={w.trend.map((t) => t.headcount)}
          icon={<Users size={14} className="text-[var(--color-accent)]" />}
        />
        <StatTile label="Tuyển mới trong tháng" value={fmtInt(w.hires_month)} unit="người" sub={`12 tháng: ${fmtInt(w.trend.reduce((s, t) => s + t.hires, 0))}`} />
        <StatTile label="Nghỉ việc trong tháng" value={fmtInt(w.exits_month)} unit="người" sub={`Tỷ lệ tháng ${pct(w.turnover_month)}`} />
        <StatTile label="Tỷ lệ nghỉ việc 12 tháng" value={pct(w.turnover_12m)} sub="nghỉ / nhân sự bình quân" />
        <StatTile label="Thâm niên bình quân" value={w.avg_tenure_years == null ? "—" : fmtNum(w.avg_tenure_years)} unit="năm" sub={w.tenure_unknown ? `${w.tenure_unknown} người thiếu ngày vào` : undefined} />
        <StatTile label="Tuổi bình quân" value={w.avg_age == null ? "—" : fmtNum(w.avg_age)} unit="tuổi" sub={w.age_unknown ? `${w.age_unknown} người thiếu ngày sinh` : undefined} />
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <ChartCard
          title="Số nhân sự cuối tháng"
          subtitle="12 tháng gần nhất, tính theo ngày vào / ngày nghỉ việc"
          table={{ columns: ["Kỳ", "Nhân sự", "Tuyển mới", "Nghỉ việc", "Tỷ lệ nghỉ"], rows: w.trend.map((t) => [shortPeriod(t.period), t.headcount, t.hires, t.exits, pct(t.turnover)]) }}
        >
          <LineChart
            ariaLabel="Số nhân sự cuối mỗi tháng trong 12 tháng"
            data={w.trend.map((t) => ({ label: shortPeriod(t.period), value: t.headcount }))}
            tip={(i) => <>Nhân sự: <b>{w.trend[i].headcount}</b> · vào {w.trend[i].hires} · ra {w.trend[i].exits}</>}
          />
        </ChartCard>
        <ChartCard
          title="Tuyển mới và nghỉ việc theo tháng"
          subtitle="Trên trục: vào làm · dưới trục: nghỉ việc"
          table={{ columns: ["Kỳ", "Tuyển mới", "Nghỉ việc", "Tỷ lệ nghỉ"], rows: w.trend.map((t) => [shortPeriod(t.period), t.hires, t.exits, pct(t.turnover)]) }}
        >
          <InOutChart
            ariaLabel="Số người vào làm và nghỉ việc mỗi tháng"
            inLabel="Tuyển mới"
            outLabel="Nghỉ việc"
            data={w.trend.map((t) => ({ label: shortPeriod(t.period), in: t.hires, out: t.exits }))}
          />
        </ChartCard>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <ChartCard
          title="Nhân sự theo bộ phận"
          subtitle={`${w.departments.length} bộ phận`}
          table={{ columns: ["Bộ phận", "Nhân sự"], rows: w.departments.map((x) => [x.label, x.count]) }}
        >
          <HBarList data={w.departments.map((x) => ({ label: x.label, value: x.count }))} limit={8} />
        </ChartCard>
        <ChartCard title="Cơ cấu nhân sự" subtitle="Giới tính và trạng thái làm việc">
          <div className="flex flex-col gap-5">
            <div>
              <div className="mb-1.5 text-[11.5px] font-medium text-[var(--color-text-muted)]">Giới tính</div>
              <SegmentedBar parts={[
                { label: "Nam", value: w.gender.male, color: VIZ.accent },
                { label: "Nữ", value: w.gender.female, color: VIZ.orange, dark: true },
                { label: "Chưa ghi", value: w.gender.unknown, color: VIZ.neutral, dark: true },
              ]} />
            </div>
            <div>
              <div className="mb-1.5 text-[11.5px] font-medium text-[var(--color-text-muted)]">Trạng thái</div>
              <HBarList data={w.by_status.map((x) => ({ label: x.label, value: x.count }))} />
            </div>
          </div>
        </ChartCard>
        <ChartCard
          title="Loại hợp đồng"
          subtitle="Nhân sự đang làm"
          table={{ columns: ["Loại hợp đồng", "Nhân sự"], rows: w.contract_types.map((x) => [x.label, x.count]) }}
        >
          <HBarList data={w.contract_types.map((x) => ({ label: x.label, value: x.count }))} />
        </ChartCard>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <ChartCard
          title="Độ tuổi"
          subtitle={w.avg_age == null ? "Chưa có ngày sinh" : `Bình quân ${fmtNum(w.avg_age)} tuổi`}
          table={{ columns: ["Nhóm tuổi", "Nhân sự"], rows: [...w.age_bands.map((x) => [x.label, x.count] as [string, number]), ["Chưa có ngày sinh", w.age_unknown]] }}
        >
          <ColumnChart ariaLabel="Số nhân sự theo nhóm tuổi" highlight="all" height={170} data={w.age_bands.map((x) => ({ label: x.label, value: x.count }))} />
        </ChartCard>
        <ChartCard
          title="Thâm niên"
          subtitle={w.avg_tenure_years == null ? "Chưa có ngày vào làm" : `Bình quân ${fmtNum(w.avg_tenure_years)} năm`}
          table={{ columns: ["Thâm niên", "Nhân sự"], rows: [...w.tenure_bands.map((x) => [x.label, x.count] as [string, number]), ["Chưa có ngày vào", w.tenure_unknown]] }}
        >
          <ColumnChart ariaLabel="Số nhân sự theo thâm niên" highlight="all" height={170} data={w.tenure_bands.map((x) => ({ label: x.label, value: x.count }))} />
        </ChartCard>
      </div>

      {/* 2. Chấm công & vắng mặt */}
      <SectionTitle>Chấm công & vắng mặt</SectionTitle>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <StatTile
          label={isCurrent ? "Đã chấm công hôm nay" : `Chấm công ngày ${formatDate(d.checkin.today.date)}`}
          value={d.checkin.available ? fmtInt(d.checkin.today.checked_in) : "—"}
          unit={d.checkin.available ? `/ ${fmtInt(d.checkin.active)}` : undefined}
          sub={d.checkin.available
            ? `${d.checkin.active ? pct((d.checkin.today.checked_in / d.checkin.active) * 100, 0) : "0%"} · ${d.checkin.today.checked_out} đã ra ca`
            : "Đang thử nghiệm"}
        />
        <StatTile
          label="Đi trễ hôm nay"
          value={d.checkin.available ? fmtInt(d.checkin.late_today.length) : "—"}
          unit={d.checkin.available ? "người" : undefined}
          sub={d.checkin.available
            ? (d.checkin.today.checked_in ? `${pct((d.checkin.late_today.length / d.checkin.today.checked_in) * 100, 0)} · sau ${d.checkin.work_start}` : `Vào ca ${d.checkin.work_start}`)
            : `Vào ca ${d.checkin.work_start}`}
        />
        <StatTile
          label={`Tỷ lệ đi trễ tháng ${Number(pm)}`}
          value={d.checkin.month.checkins ? pct(d.checkin.month.late_rate) : "—"}
          sub={d.checkin.month.checkins
            ? `${d.checkin.month.late} lượt · ${d.checkin.month.late_people} người`
            : "Chưa có lượt chấm công trong tháng"}
        />
        <StatTile label="Đang nghỉ phép hôm nay" value={d.leave.available ? fmtInt(d.leave.on_leave_today) : "—"} unit={d.leave.available ? "người" : undefined} sub="Đơn đã duyệt" />
        <StatTile
          label="Tỷ lệ vắng mặt trong kỳ"
          value={d.attendance.current.rows ? pct(d.attendance.current.absenteeism, 2) : "—"}
          sub={d.attendance.current.rows ? "(ốm + việc riêng + không phép) / công chuẩn" : "Kỳ chưa có bảng công"}
        />
        <StatTile
          label="Giờ tăng ca trong kỳ"
          value={d.attendance.current.rows ? fmtInt(d.attendance.current.ot_hours) : "—"}
          unit={d.attendance.current.rows ? "giờ" : undefined}
          sub={d.attendance.current.rows ? `${d.attendance.current.rows} người có bảng công` : "Kỳ chưa có bảng công"}
        />
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <ChartCard
          title="Lượt chấm công khuôn mặt 14 ngày"
          subtitle="Số người chấm vào ca mỗi ngày · đường đứt: nhân sự đang làm"
          table={d.checkin.available ? { columns: ["Ngày", "Chấm vào", "Đi trễ", "Ra ca"], rows: d.checkin.daily.map((x) => [formatDate(x.date), x.checked_in, x.late, x.checked_out]) } : undefined}
        >
          {d.checkin.available ? (
            <ColumnChart
              ariaLabel="Số người chấm công mỗi ngày trong 14 ngày"
              data={d.checkin.daily.map((x) => ({
                label: `${Number(x.date.slice(8))}/${Number(x.date.slice(5, 7))}`,
                value: x.checked_in,
                tip: <>Chấm vào <b>{x.checked_in}</b> · trễ <b>{x.late}</b> · ra ca <b>{x.checked_out}</b></>,
              }))}
              reference={{ value: d.checkin.active, label: "Đang làm" }}
            />
          ) : (
            <NotYet>Chấm công khuôn mặt đang thử nghiệm.<br />Biểu đồ tự hiện khi có lượt chấm công đầu tiên.</NotYet>
          )}
        </ChartCard>
        <ChartCard
          title="Tỷ lệ vắng mặt theo tháng"
          subtitle="Từ bảng công: (ốm + việc riêng + không phép) / công chuẩn"
          table={d.attendance.available ? {
            columns: ["Kỳ", "Vắng mặt", "Ốm", "Việc riêng", "Không phép", "Tăng ca (giờ)"],
            rows: d.attendance.trend.map((t) => [shortPeriod(t.period), t.rows ? pct(t.absenteeism, 2) : "—", t.pb, t.vr, t.kp, t.ot_hours]),
          } : undefined}
        >
          {d.attendance.available ? (
            <ColumnChart
              ariaLabel="Tỷ lệ vắng mặt 6 tháng"
              format={(n) => pct(n)}
              data={d.attendance.trend.map((t) => ({
                label: shortPeriod(t.period),
                value: t.rows ? t.absenteeism : null,
                tip: t.rows ? <>Vắng <b>{pct(t.absenteeism, 2)}</b> · ốm {fmtNum(t.pb)} · việc riêng {fmtNum(t.vr)} · không phép {fmtNum(t.kp)} ngày</> : undefined,
              }))}
            />
          ) : (
            <NotYet>Chưa có bảng công trong 6 tháng gần nhất.<br />Biểu đồ hiện khi HR nhập / chốt bảng công.</NotYet>
          )}
        </ChartCard>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <ChartCard
          title="Số người đi trễ 14 ngày"
          subtitle={`Chấm vào sau ${d.checkin.work_start} (vào trong phút ${d.checkin.work_start} vẫn tính đúng giờ)`}
          table={d.checkin.available ? {
            columns: ["Ngày", "Đi trễ", "Đã chấm vào", "Tỷ lệ"],
            rows: d.checkin.daily.map((x) => [formatDate(x.date), x.late, x.checked_in, x.checked_in ? pct((x.late / x.checked_in) * 100, 0) : "—"]),
          } : undefined}
        >
          {d.checkin.available ? (
            <ColumnChart
              ariaLabel="Số người đi trễ mỗi ngày trong 14 ngày"
              data={d.checkin.daily.map((x) => ({
                label: `${Number(x.date.slice(8))}/${Number(x.date.slice(5, 7))}`,
                value: x.late,
                tip: <>Đi trễ <b>{x.late}</b> / {x.checked_in} người đã chấm{x.checked_in ? ` (${pct((x.late / x.checked_in) * 100, 0)})` : ""}</>,
              }))}
            />
          ) : (
            <NotYet>Chỉ số đi trễ lấy từ giờ chấm công khuôn mặt.<br />Biểu đồ tự hiện khi có lượt chấm công.</NotYet>
          )}
        </ChartCard>
        <ChartCard
          title={`Đi trễ nhiều nhất tháng ${Number(pm)}/${py}`}
          subtitle={d.checkin.month.late ? `Số lần đi trễ · bình quân ${fmtNum(d.checkin.month.avg_minutes)} phút mỗi lần trễ` : "Số lần đi trễ trong tháng"}
          table={d.checkin.month.top.length ? {
            columns: ["Nhân viên", "Số lần", "Tổng phút", "TB phút/lần"],
            rows: d.checkin.month.top.map((x) => [`${x.name} (${x.code})`, x.count, x.minutes, fmtNum(x.minutes / x.count)]),
          } : undefined}
        >
          {d.checkin.available ? (
            <HBarList
              data={d.checkin.month.top.map((x) => ({ label: x.name, value: x.count, tip: `${x.name} (${x.code}): ${x.count} lần, tổng ${x.minutes} phút` }))}
              format={(n) => `${fmtInt(n)} lần`}
              limit={6}
              emptyText="Tháng này chưa có ai đi trễ."
            />
          ) : (
            <NotYet>Chưa có lượt chấm công khuôn mặt.</NotYet>
          )}
        </ChartCard>
      </div>

      {/* 3. Nghỉ phép */}
      <SectionTitle>Nghỉ phép</SectionTitle>
      {d.leave.available ? (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
          <ChartCard
            title="Ngày nghỉ đã duyệt theo loại"
            subtitle={`Tháng ${Number(pm)}/${py}`}
            table={{ columns: ["Loại nghỉ", "Ngày"], rows: d.leave.by_type.map((x) => [LEAVE_LABEL[x.code] ?? x.code, fmtNum(x.days)]) }}
          >
            <HBarList
              data={d.leave.by_type.filter((x) => x.days > 0).sort((a, b) => b.days - a.days).map((x) => ({ label: LEAVE_LABEL[x.code] ?? x.code, value: x.days }))}
              format={(n) => fmtNum(n)}
              emptyText="Chưa có ngày nghỉ đã duyệt trong tháng."
            />
          </ChartCard>
          <ChartCard
            title="Tổng ngày nghỉ đã duyệt"
            subtitle="6 tháng gần nhất"
            table={{ columns: ["Kỳ", "Ngày nghỉ"], rows: d.leave.trend.map((t) => [shortPeriod(t.period), fmtNum(t.approved_days)]) }}
          >
            <ColumnChart ariaLabel="Tổng ngày nghỉ đã duyệt mỗi tháng" format={(n) => fmtNum(n)} height={170} data={d.leave.trend.map((t) => ({ label: shortPeriod(t.period), value: t.approved_days }))} />
          </ChartCard>
          <ChartCard title="Đơn đang chờ duyệt" subtitle="Theo cấp duyệt">
            <div className="flex flex-col gap-2">
              {[
                ["Chờ Tổ trưởng / Trưởng phòng", d.leave.pending.step1],
                ["Chờ Nhân sự", d.leave.pending.step2],
                ["Chờ Ban Giám đốc", d.leave.pending.step3],
              ].map(([label, n]) => (
                <div key={label as string} className="flex items-center justify-between rounded-[10px] border border-[var(--color-border-light)] px-3 py-2.5">
                  <span className="text-[12px] text-[var(--color-text-muted)]">{label}</span>
                  <span className={cn("text-[18px] font-semibold", Number(n) > 0 ? "text-[var(--color-text-primary)]" : "text-[var(--color-text-lighter)]")}>{n}</span>
                </div>
              ))}
            </div>
          </ChartCard>
        </div>
      ) : (
        <NotYet>Chưa có đơn nghỉ phép nào. Biểu đồ nghỉ phép tự hiện khi nhân viên bắt đầu gửi đơn trên app.</NotYet>
      )}

      {/* 4. Lương */}
      {d.payroll && (
        <>
          <SectionTitle>Quỹ lương</SectionTitle>
          {d.payroll.available ? <Payroll p={d.payroll} period={d.period} /> : (
            <NotYet>Chưa có bảng công trong 6 tháng gần nhất nên chưa tính được quỹ lương.<br />Phần lương tự hiện khi có bảng công.</NotYet>
          )}
        </>
      )}

      {/* 5. KPI */}
      <SectionTitle>Hiệu suất (KPI)</SectionTitle>
      {d.kpi.available ? (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <ChartCard
            title="Phân bố xếp loại KPI"
            subtitle={d.kpi.count ? `Tháng ${Number(pm)}/${py} · ${d.kpi.count} người · bình quân ${fmtNum(d.kpi.avg ?? 0)} điểm` : `Tháng ${Number(pm)}/${py} chưa chấm KPI`}
            table={{ columns: ["Xếp loại", "Nhân sự"], rows: d.kpi.ranks.map((r) => [r.label, r.count]) }}
          >
            <HBarList data={d.kpi.ranks.map((r) => ({ label: r.label, value: r.count }))} emptyText="Tháng này chưa chấm KPI." />
          </ChartCard>
          <ChartCard
            title="Điểm KPI bình quân"
            subtitle="6 tháng gần nhất"
            table={{ columns: ["Kỳ", "Số người", "Bình quân"], rows: d.kpi.trend.map((t) => [shortPeriod(t.period), t.count, t.avg == null ? "—" : fmtNum(t.avg)]) }}
          >
            <ColumnChart ariaLabel="Điểm KPI bình quân mỗi tháng" format={(n) => fmtNum(n)} height={170} data={d.kpi.trend.map((t) => ({ label: shortPeriod(t.period), value: t.avg }))} />
          </ChartCard>
        </div>
      ) : (
        <NotYet>Phân hệ KPI chưa áp dụng. Biểu đồ tự hiện khi bắt đầu chấm KPI.</NotYet>
      )}

      {/* 6. Cần xử lý */}
      <SectionTitle>Cần xử lý</SectionTitle>
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
        <AlertList
          icon={<Clock3 size={15} className="text-[var(--color-warning)]" />}
          title={`Đi trễ hôm nay (vào ca ${d.checkin.work_start})`}
          items={d.checkin.late_today.map((x) => ({ key: x.id, name: x.name, code: x.code, meta: `${x.time_in} · trễ ${x.minutes} phút` }))}
          empty={d.checkin.available ? "Hôm nay chưa có ai đi trễ." : "Chưa áp dụng chấm công khuôn mặt."}
        />
        <AlertList
          icon={<FileWarning size={15} className="text-[var(--color-warning)]" />}
          title="Hợp đồng hết hạn trong 30 ngày"
          items={w.alerts.contracts_expiring.map((x) => ({ key: x.id, name: x.name, code: x.code, meta: formatDate(x.date) }))}
          footer={w.alerts.contracts_expired ? `${w.alerts.contracts_expired} hợp đồng đã quá hạn, chưa cập nhật` : undefined}
          empty="Không có hợp đồng sắp hết hạn."
        />
        <AlertList
          icon={<LogOut size={15} className="text-[var(--color-danger)]" />}
          title="Đã nộp đơn xin nghỉ việc"
          items={w.alerts.resign_pending.map((x) => ({ key: x.id, name: x.name, code: x.code, meta: `nộp ${formatDate(x.date)}` }))}
          empty="Không có đơn xin nghỉ việc."
        />
        <AlertList
          icon={<CalendarClock size={15} className="text-[var(--color-accent)]" />}
          title="Đơn nghỉ phép chờ duyệt"
          items={[]}
          summary={d.leave.pending.step1 + d.leave.pending.step2 + d.leave.pending.step3}
          empty="Không có đơn chờ duyệt."
        />
        <AlertList
          icon={<Cake size={15} className="text-[var(--color-maternity)]" />}
          title={`Sinh nhật tháng ${Number(d.today.slice(5, 7))}`}
          items={w.alerts.birthdays.map((x) => ({ key: x.id, name: x.name, code: x.code, meta: `${x.date.slice(8)}/${x.date.slice(5, 7)}` }))}
          empty="Không có sinh nhật trong tháng."
        />
      </div>
    </div>
  );
}

function Payroll({ p, period }: { p: NonNullable<ApiDashboard["payroll"]>; period: string }) {
  // Kỳ đang xem có thể chưa có bảng công → lấy kỳ gần nhất đã có.
  const curIdx = p.trend.reduce((acc, t, i) => (t.people > 0 ? i : acc), p.trend.length - 1);
  const cur = p.trend[curIdx];
  const prevWith = [...p.trend.slice(0, curIdx)].reverse().find((t) => t.people > 0);
  const curLabel = cur.period === period ? "trong kỳ" : `tháng ${Number(cur.period.slice(5, 7))}/${cur.period.slice(0, 4)}`;
  const change = prevWith && prevWith.gross ? ((cur.gross - prevWith.gross) / prevWith.gross) * 100 : null;
  const deptTotal = useMemo(() => p.by_department.reduce((s, x) => s + x.gross, 0), [p.by_department]);
  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <StatTile
          label={`Tổng thu nhập (gross) ${curLabel}`}
          value={cur.people ? fmtMoney(cur.gross) : "—"}
          delta={change == null || !cur.people ? undefined : { text: `${change > 0 ? "+" : change < 0 ? "−" : "±"}${fmtNum(Math.abs(change))}%`, good: null }}
          sub={change == null || !cur.people ? (cur.people ? "" : "Kỳ chưa có bảng công") : `so với ${shortPeriod(prevWith!.period)}`}
          spark={p.trend.filter((t) => t.people > 0).map((t) => t.gross)}
        />
        <StatTile label="Thu nhập bình quân / người" value={cur.people ? fmtMoney(cur.avg_gross) : "—"} sub={cur.people ? `${cur.people} người có bảng công` : undefined} />
        <StatTile label={`Tiền tăng ca ${curLabel}`} value={cur.people ? fmtMoney(cur.overtime) : "—"} sub={cur.people && cur.gross ? `${pct((cur.overtime / cur.gross) * 100)} tổng thu nhập` : undefined} />
        <StatTile label={`Thực lĩnh (net) ${curLabel}`} value={cur.people ? fmtMoney(cur.net) : "—"} sub={cur.people ? `BH người LĐ đóng ${fmtMoney(cur.insurance)}` : undefined} />
      </div>
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <ChartCard
          title="Tổng thu nhập theo tháng"
          subtitle="6 tháng gần nhất"
          table={{ columns: ["Kỳ", "Số người", "Gross", "Tăng ca", "Net"], rows: p.trend.map((t) => [shortPeriod(t.period), t.people, t.people ? fmtMoney(t.gross) : "—", t.people ? fmtMoney(t.overtime) : "—", t.people ? fmtMoney(t.net) : "—"]) }}
          note="Ước tính bằng đúng công thức bảng lương: mức lương hiện hành × bảng công của từng kỳ. Chưa phải số đã chốt chi trả."
        >
          <ColumnChart
            ariaLabel="Tổng thu nhập mỗi tháng"
            format={fmtMoney}
            data={p.trend.map((t) => ({
              label: shortPeriod(t.period),
              value: t.people ? t.gross : null,
              tip: t.people ? <>Gross <b>{fmtMoney(t.gross)}</b> · {t.people} người · tăng ca {fmtMoney(t.overtime)}</> : undefined,
            }))}
          />
        </ChartCard>
        <ChartCard
          title="Tổng thu nhập theo bộ phận"
          subtitle={`Tháng ${Number(p.by_department_period.slice(5, 7))}/${p.by_department_period.slice(0, 4)}`}
          table={{ columns: ["Bộ phận", "Số người", "Gross", "Tỷ trọng"], rows: p.by_department.map((x) => [x.label, x.people, fmtMoney(x.gross), deptTotal ? pct((x.gross / deptTotal) * 100) : "—"]) }}
        >
          <HBarList
            data={p.by_department.map((x) => ({ label: x.label, value: x.gross, tip: `${x.label}: ${fmtMoney(x.gross)} · ${x.people} người` }))}
            format={fmtMoney}
            limit={8}
            emptyText="Kỳ này chưa có bảng công."
          />
        </ChartCard>
      </div>
    </div>
  );
}

function SectionTitle({ children }: { children: ReactNode }) {
  return <h2 className="-mb-2 mt-1 text-[12px] font-semibold uppercase tracking-wide text-[var(--color-text-light)]">{children}</h2>;
}

function AlertList({
  icon,
  title,
  items,
  empty,
  footer,
  summary,
}: {
  icon: ReactNode;
  title: string;
  items: Array<{ key: number; name: string; code: string; meta: string }>;
  empty: string;
  footer?: string;
  summary?: number;
}) {
  const count = summary ?? items.length;
  return (
    <section className="flex flex-col rounded-[14px] border border-[var(--color-border)] bg-white p-[16px]">
      <div className="mb-2 flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2 text-[12.5px] font-semibold text-[var(--color-text-primary)]">
          {icon}
          <span className="truncate">{title}</span>
        </div>
        <span className="text-[18px] font-semibold text-[var(--color-text-primary)]">{count}</span>
      </div>
      {items.length > 0 ? (
        <ul className="max-h-[150px] overflow-auto">
          {items.map((x) => (
            <li key={x.key} className="flex items-center justify-between gap-2 border-t border-[var(--color-border-light)] py-1.5 text-[12px]">
              <span className="min-w-0 truncate text-[var(--color-text-secondary)]">{x.name} <span className="text-[var(--color-text-lighter)]">{x.code}</span></span>
              <span className="flex-shrink-0 text-[11.5px] text-[var(--color-text-muted)]">{x.meta}</span>
            </li>
          ))}
        </ul>
      ) : count === 0 ? (
        <div className="text-[12px] text-[var(--color-text-light)]">{empty}</div>
      ) : null}
      {footer && (
        <div className="mt-2 flex items-center gap-1 text-[11.5px] text-[var(--color-warning)]">
          <AlertTriangle size={12} /> {footer}
        </div>
      )}
    </section>
  );
}
