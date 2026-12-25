"use client";

import { useEffect, useState } from "react";
import { BellRing, BellOff, Loader2, Share, SquarePlus, Send } from "lucide-react";
import { disablePush, enablePush, getPushState, type PushState } from "@/lib/push";
import { sendTestPush } from "@/lib/api";
import { MCard, MButton } from "./primitives";

const STATE_TEXT: Record<PushState, string> = {
  on: "Đang bật trên điện thoại này.",
  off: "Đang tắt. Bật để được nhắc khi đến giờ mà bạn chưa chấm công.",
  denied: "Bạn đã chặn thông báo của app. Vào Cài đặt trình duyệt → Thông báo → cho phép trang này, rồi mở lại app.",
  "server-off": "Máy chủ chưa sẵn sàng gửi thông báo. Vui lòng thử lại sau hoặc báo Nhân sự.",
  unsupported: "Trình duyệt này không nhận được thông báo. Hãy mở app bằng Chrome (Android) — không mở từ Zalo/Facebook.",
  "ios-install": "Trên iPhone, cần thêm app vào Màn hình chính rồi mở từ biểu tượng đó mới bật được nhắc.",
};

/** Thẻ bật/tắt nhắc chấm công (thông báo đẩy) cho máy đang dùng. */
export function PushReminderCard() {
  const [state, setState] = useState<PushState | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    let alive = true;
    getPushState().then((s) => { if (alive) setState(s); }, () => { if (alive) setState("unsupported"); });
    return () => { alive = false; };
  }, []);

  async function run(action: () => Promise<PushState>, okText: string) {
    setBusy(true); setMessage(null);
    try {
      const next = await action();
      setState(next);
      if (next === "on" || next === "off") setMessage({ ok: true, text: okText });
    } catch (e) {
      setMessage({ ok: false, text: e instanceof Error ? e.message : "Không bật được nhắc. Thử lại sau." });
    } finally { setBusy(false); }
  }

  async function test() {
    setBusy(true); setMessage(null);
    try { await sendTestPush(); setMessage({ ok: true, text: "Đã gửi thông báo thử — kiểm tra thanh thông báo." }); }
    catch (e) { setMessage({ ok: false, text: e instanceof Error ? e.message : "Không gửi được thông báo thử." }); }
    finally { setBusy(false); }
  }

  return (
    <MCard className="p-4">
      <div className="flex items-center gap-2 text-[14px] font-bold">
        {state === "on" ? <BellRing size={18} className="text-[var(--color-success)]" /> : <BellOff size={18} className="text-[var(--color-text-lighter)]" />}
        Nhắc chấm công
      </div>
      <p className="mt-1 text-[12.5px] leading-relaxed text-[var(--color-text-secondary)]">
        Nhắc lúc 7:10–7:30 nếu chưa chấm vào, sau 7:45 nếu vẫn chưa chấm, và sau 16:45 nếu chưa chấm ra. Không nhắc Chủ nhật và ngày nghỉ phép đã duyệt.
      </p>
      <p className="mt-2 text-[12.5px] font-medium text-[var(--color-text-secondary)]" data-testid="push-state">
        {state ? STATE_TEXT[state] : "Đang kiểm tra…"}
      </p>

      {state === "ios-install" && (
        <ol className="mt-2 list-decimal space-y-1 pl-5 text-[12.5px] text-[var(--color-text-secondary)]">
          <li>Mở trang này bằng <b>Safari</b>, bấm nút Chia sẻ <Share size={13} className="inline" />.</li>
          <li>Chọn <b>Thêm vào MH chính</b> <SquarePlus size={13} className="inline" />, rồi mở app từ biểu tượng mới.</li>
          <li>Vào Cá nhân → Nhắc chấm công → Bật. Lần chấm công đầu từ biểu tượng mới, nếu báo &quot;điện thoại khác&quot; thì nhờ Nhân sự gỡ gắn máy.</li>
        </ol>
      )}

      {(state === "off" || state === "on") && (
        <div className="mt-3 flex gap-2">
          {state === "off" ? (
            <MButton className="flex-1" disabled={busy} onClick={() => run(enablePush, "Đã bật nhắc chấm công.")}>
              {busy ? <Loader2 size={16} className="animate-spin" /> : <BellRing size={16} />} Bật nhắc
            </MButton>
          ) : (
            <>
              <MButton tone="ghost" className="flex-1" disabled={busy} onClick={test}><Send size={16} /> Gửi thử</MButton>
              <MButton tone="ghost" className="flex-1" disabled={busy} onClick={() => run(disablePush, "Đã tắt nhắc trên máy này.")}><BellOff size={16} /> Tắt</MButton>
            </>
          )}
        </div>
      )}
      {message && <p className={`mt-2 text-[12px] ${message.ok ? "text-[var(--color-success)]" : "text-[var(--color-danger)]"}`}>{message.text}</p>}
    </MCard>
  );
}
