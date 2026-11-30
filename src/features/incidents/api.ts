import { apiRequest, pageItems, type PageResponse } from "@/lib/api-client";

export type IncidentStatus = 0 | 1 | 2 | 3;
export type IncidentWorkflowStage = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;
export type LockerDispatchStatus = 0 | 1 | 2 | 3 | 4;

export type LockerDispatchSummary = {
  id: string;
  status: LockerDispatchStatus;
  operatorUserId: string | null;
  operatorName: string | null;
  estimatedMinutes: number | null;
  estimatedArrivalAt: string | null;
  departedAt: string | null;
  arrivedAt: string | null;
  affectedIncidentCount: number;
};

export type IncidentActionItem = {
  id: string;
  actionByUserId: string;
  actionByName: string;
  actionType: string;
  fromStatus: IncidentStatus | null;
  toStatus: IncidentStatus | null;
  notes: string | null;
  createdAt: string;
  isPublic?: boolean;
};

export type IncidentItem = {
  id: string;
  type: string;
  status: IncidentStatus;
  title: string;
  lockerCode: string;
  createdAt: string;
  updatedAt: string;
  referenceCode?: string;
  category?: string | null;
  priority?: string;
  workflowStage?: IncidentWorkflowStage;
  requiresSiteVisit?: boolean;
  dueAt?: string | null;
  isOverdue?: boolean;
  assignedOperatorName?: string | null;
  activeDispatch?: LockerDispatchSummary | null;
};

export type IncidentDetail = IncidentItem & {
  description: string;
  evidenceUrl: string | null;
  lockerCompartmentCode?: string | null;
  resolutionSummary: string | null;
  acknowledgedAt?: string | null;
  resolvedAt?: string | null;
  actions?: IncidentActionItem[];
};

export const WORKFLOW_STAGE_LABEL: Record<number, string> = {
  0: "Đã gửi báo cáo",
  1: "Đã tiếp nhận",
  2: "Đang xử lý từ xa",
  3: "Chờ nhân viên đến tủ",
  4: "Nhân viên đang đến tủ",
  5: "Nhân viên đã có mặt tại tủ",
  6: "Đang chờ bảo trì",
  7: "Đã chuyển cấp quản trị",
  8: "Đã giải quyết",
};

export const INCIDENT_CATEGORY_LABEL: Record<string, string> = {
  CannotOpenCompartment: "Không mở được ngăn / Kẹt cửa",
  LockerMalfunction: "Tủ lỗi / Mất điện",
  DoorOpenTooLong: "Cửa ngăn mở quá lâu",
  RetrievalIssue: "Sự cố khi nhận hàng",
  ParcelIssue: "Sự cố bưu kiện",
  ReturnIssue: "Sự cố gửi trả hàng",
  PaymentIssue: "Sự cố thanh toán",
  Other: "Vấn đề khác",
  Compartment: "Ngăn tủ",
  Locker: "Tủ locker",
  Retrieval: "Nhận hàng",
  Parcel: "Bưu kiện",
  Return: "Gửi trả hàng",
  Payment: "Thanh toán",
};

export type EtaCountdownInfo = {
  etaClock: string;
  remainingLabel: string;
  isOverdue: boolean;
};

export function formatEtaCountdown(
  estimatedArrivalAt?: string | null,
  nowMs: number = Date.now()
): EtaCountdownInfo | null {
  if (!estimatedArrivalAt) return null;
  const targetMs = Date.parse(estimatedArrivalAt);
  if (Number.isNaN(targetMs)) return null;
  const etaClock = new Intl.DateTimeFormat("vi-VN", {
    timeStyle: "short",
  }).format(new Date(targetMs));
  const diffMs = targetMs - nowMs;
  if (diffMs <= 0) {
    return {
      etaClock,
      remainingLabel: "Đã quá giờ dự kiến",
      isOverdue: true,
    };
  }
  const remainingMinutes = Math.ceil(diffMs / 60_000);
  return {
    etaClock,
    remainingLabel: `còn khoảng ${remainingMinutes} phút`,
    isOverdue: false,
  };
}

export const incidentApi = {
  getPage: (page = 1) =>
    apiRequest<PageResponse<IncidentItem>>(`/incidents/mine?pageNumber=${page}&pageSize=30`, {
      authenticated: true,
    }),
  getMine: () =>
    apiRequest<PageResponse<IncidentItem>>("/incidents/mine", { authenticated: true }).then(
      pageItems
    ),
  get: (id: string) => apiRequest<IncidentDetail>(`/incidents/${id}`, { authenticated: true }),
  create: (body: {
    type: string;
    category?: string;
    title: string;
    description: string;
    lockerId: string;
    parcelId?: string;
    returnRequestId?: string;
    paymentTransactionId?: string;
    evidenceUrl?: string;
  }) =>
    apiRequest<IncidentDetail>("/incidents", {
      method: "POST",
      body: JSON.stringify(body),
      authenticated: true,
    }),
};
