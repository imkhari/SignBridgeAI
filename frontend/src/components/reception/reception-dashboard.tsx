import * as React from "react"
import { ClinicalDetailPanel } from "@/components/reception/clinical-detail-panel"
import { QueuePanel } from "@/components/reception/queue-panel"
import { StatCard } from "@/components/ui/stat-card"
import { useToast } from "@/components/ui/toast"
import {
  useCallPatient,
  useDoctorReply,
  useQueue,
  useServeTicket,
  useSetQrPassVisible,
} from "@/hooks/use-signbridge"

interface ReceptionDashboardProps {
  onSwitchToKiosk: () => void
}

export function ReceptionDashboard({ onSwitchToKiosk }: ReceptionDashboardProps) {
  const { pushToast } = useToast()
  const queueQuery = useQueue()
  const replyMutation = useDoctorReply()
  const qrPassMutation = useSetQrPassVisible()
  const callMutation = useCallPatient()
  const serveMutation = useServeTicket()

  const cases = queueQuery.data?.cases ?? []
  const servedCount = queueQuery.data?.served_count ?? 0

  const listRef = React.useRef<HTMLDivElement>(null)
  const detailRef = React.useRef<HTMLDivElement>(null)
  const [selectedTicket, setSelectedTicket] = React.useState<string | null>(null)

  React.useEffect(() => {
    if (cases.length === 0) {
      setSelectedTicket(null)
      return
    }
    if (!selectedTicket || !cases.some((c) => c.ticket_number === selectedTicket)) {
      setSelectedTicket(cases[0].ticket_number)
    }
  }, [cases, selectedTicket])

  const selectedCase =
    cases.find((c) => c.ticket_number === selectedTicket) ?? cases[0] ?? null

  const emergencyCount = cases.filter(
    (c) => c.semantic_frame.intent === "emergency",
  ).length
  const repliedCount = cases.filter((c) => Boolean(c.doctor_reply)).length

  const handleSendReply = (
    ticketNumber: string,
    message: string,
    options?: { overrideGlosses?: string[]; sendVsl?: boolean },
  ) => {
    replyMutation.mutate(
      {
        ticketNumber,
        message,
        overrideGlosses: options?.overrideGlosses,
        sendVsl: options?.sendVsl,
      },
      {
        onSuccess: () => {
          pushToast({
            title: `Đã gửi hướng dẫn tới phiếu ${ticketNumber}`,
            description: `Nội dung: "${message}"`,
            tone: "success",
          })
        },
      },
    )
  }

  const handleToggleQrPass = (ticketNumber: string, enabled: boolean) => {
    qrPassMutation.mutate(
      { ticketNumber, enabled },
      {
        onSuccess: () => {
          pushToast({
            title: enabled
              ? `Đã hiện mã QR Thẻ Chờ cho phiếu ${ticketNumber}`
              : `Đã ẩn mã QR Thẻ Chờ của phiếu ${ticketNumber}`,
            description: enabled
              ? "Người bệnh có thể quét mã QR trên màn hình Kiosk ngay bây giờ."
              : "Màn hình Kiosk đã ẩn mã QR theo yêu cầu của nhân viên.",
            tone: enabled ? "success" : "default",
          })
        },
      },
    )
  }

  const handleCallPatient = (
    ticketNumber: string,
    roomName: string,
    mode: "pre_alert" | "calling" = "calling",
  ) => {
    callMutation.mutate(
      { ticketNumber, roomName, mode },
      {
        onSuccess: () => {
          pushToast({
            title:
              mode === "pre_alert"
                ? `Đã báo chuẩn bị tới phiếu ${ticketNumber}`
                : `Đang rung & nháy gọi phiếu ${ticketNumber}`,
            description: `Điểm đến: ${roomName}`,
            tone: mode === "pre_alert" ? "default" : "success",
          })
        },
      },
    )
  }

  const handleServeCase = (ticketNumber: string) => {
    serveMutation.mutate(ticketNumber, {
      onSuccess: () => {
        pushToast({
          title: `Đã hoàn thành tiếp nhận phiếu ${ticketNumber}`,
          description: "Ca khám đã được chuyển đến phòng chuyên khoa.",
          tone: "success",
        })
      },
    })
  }

  return (
    <div className="flex min-w-0 flex-col gap-5">
      {queueQuery.isError && <div role="alert" className="rounded-xl border border-warning bg-warning/10 p-4">
        <p className="font-semibold">Mất kết nối với bàn tiếp nhận</p><p className="text-sm">Chưa thể cập nhật hàng đợi. Thông tin đã tải có thể chưa mới nhất.</p>
      </div>}
      <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard>
          <StatCard.Label>Đang Chờ Tiếp Nhận</StatCard.Label>
          <StatCard.Value>{queueQuery.isError ? "—" : cases.length}</StatCard.Value>
        </StatCard>

        <StatCard>
          <StatCard.Label>Ca Đã Tiếp Nhận Xong</StatCard.Label>
          <StatCard.Value>{queueQuery.isError ? "—" : servedCount}</StatCard.Value>
        </StatCard>

        <StatCard>
          <StatCard.Label>Đã Gửi Hướng Dẫn</StatCard.Label>
          <StatCard.Value>{queueQuery.isError ? "—" : repliedCount}</StatCard.Value>
        </StatCard>

        <StatCard>
          <StatCard.Label>Báo Động Cấp Cứu (SOS)</StatCard.Label>
          <StatCard.Value className={emergencyCount > 0 ? "text-destructive" : ""}>
            {queueQuery.isError ? "—" : emergencyCount}
          </StatCard.Value>
        </StatCard>
      </div>

      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
        <div ref={listRef} tabIndex={-1} aria-label="Danh sách phiếu tiếp nhận" className="min-w-0 scroll-mt-24 lg:col-span-5">
          <QueuePanel
            cases={cases}
            isLoading={queueQuery.isLoading}
            error={queueQuery.error}
            selectedTicket={selectedCase?.ticket_number ?? null}
            onSelectTicket={(ticket) => {
              setSelectedTicket(ticket)
              if (window.matchMedia("(max-width: 1023px)").matches) {
                requestAnimationFrame(() => { detailRef.current?.scrollIntoView({ block: "start" }); detailRef.current?.focus({ preventScroll: true }) })
              }
            }}
            onRefresh={() => void queueQuery.refetch()}
            onSwitchToKiosk={onSwitchToKiosk}
          />
        </div>

        <div ref={detailRef} tabIndex={-1} aria-label="Chi tiết phiếu tiếp nhận" className="min-w-0 scroll-mt-24 space-y-3 lg:col-span-7">
          {selectedCase && <button type="button" className="rounded-lg border px-4 py-3 text-sm lg:hidden" onClick={() => { listRef.current?.scrollIntoView({ block: "start" }); listRef.current?.focus({ preventScroll: true }) }}>Quay lại danh sách phiếu</button>}
          <ClinicalDetailPanel
            selectedCase={selectedCase}
            isReplying={replyMutation.isPending}
            isTogglingQrPass={qrPassMutation.isPending}
            isCalling={callMutation.isPending}
            isServing={serveMutation.isPending}
            onSendQuickReply={handleSendReply}
            onToggleQrPass={handleToggleQrPass}
            onCallPatient={handleCallPatient}
            onServeCase={handleServeCase}
          />
        </div>
      </div>
    </div>
  )
}

