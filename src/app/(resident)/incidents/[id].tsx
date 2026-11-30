import { LockerSupportCard } from "@/features/support/locker-support-card";
import { ParcelImage } from "@/components/ui/parcel-image";
import { useFocusEffect, useLocalSearchParams } from "expo-router";
import { Button, Card, Skeleton, Typography } from "heroui-native";
import type { JSX } from "react";
import { useCallback, useEffect, useState } from "react";
import { RefreshControl, ScrollView, View } from "react-native";
import { SafeAreaView } from "@/components/ui/themed-safe-area-view";
import { GravityIcon } from "@/components/icons/gravity-icon";
import { ScreenHeader } from "@/components/ui/resident-ui";
import { StatusBadge } from "@/components/ui/status-badge";
import {
  formatEtaCountdown,
  INCIDENT_CATEGORY_LABEL,
  incidentApi,
  type IncidentActionItem,
  type IncidentDetail,
} from "@/features/incidents/api";
import { useMobileDataRevision } from "@/features/notifications/data-sync";

const ACTION_LABELS: Record<string, string> = {
  Created: "Hệ thống đã nhận báo cáo",
  NoteAdded: "Cập nhật từ nhân viên",
  StatusChanged: "Cập nhật trạng thái",
  OperatorEnRoute: "Nhân viên đang đến tủ",
  DispatchEtaUpdated: "Cập nhật thời gian dự kiến đến tủ",
  OperatorOnSite: "Nhân viên đã có mặt tại tủ",
  DispatchSynced: "Đã ghép vào chuyến hỗ trợ tủ",
  DispatchSyncedEnRoute: "Đã ghép vào chuyến đang đến tủ",
  DispatchSyncedOnSite: "Nhân viên vận hành đã tiếp nhận tại tủ",
  SiteVisitRequested: "Đã xếp lịch kiểm tra tại tủ",
  SiteVisitAutoQueued: "Đã tự xếp lịch kiểm tra tại tủ",
  EmergencyUnlockAttempted: "Thử mở khóa khẩn cấp từ xa",
  OperatorAssigned: "Phân công nhân viên hỗ trợ",
  DispatchAssigned: "Đã phân công nhân viên hỗ trợ",
  MaintenanceCreated: "Đã tạo phiếu bảo trì",
  MaintenanceClosed: "Đã hoàn tất bảo trì",
  MaintenanceCancelled: "Đã hủy bảo trì",
  AutoResolved: "Hệ thống tự đóng sự cố",
};

export default function IncidentDetailScreen(): JSX.Element {
  const { id } = useLocalSearchParams<{ id: string }>();
  const revision = useMobileDataRevision();
  const [item, setItem] = useState<IncidentDetail | null>(null);
  const [error, setError] = useState("");
  const [refreshing, setRefreshing] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const load = useCallback(async () => {
    if (!id) return;
    try {
      const next = await incidentApi.get(id);
      setItem(next);
      setNowMs(Date.now());
      setError("");
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Không thể tải sự cố.");
    }
  }, [id]);

  useEffect(() => {
    void load();
  }, [load, revision]);

  useFocusEffect(
    useCallback(() => {
      void load();
      if (item?.status === 2) return undefined;
      const timer = setInterval(() => {
        void load();
      }, 15_000);
      return () => clearInterval(timer);
    }, [load, item?.status])
  );

  const hasActiveCountdown =
    item !== null &&
    item.status !== 0 &&
    item.status !== 2 &&
    item.status !== 3 &&
    item.workflowStage === 4 &&
    item.activeDispatch?.status === 1 &&
    Boolean(item.activeDispatch?.estimatedArrivalAt);

  useFocusEffect(
    useCallback(() => {
      if (!hasActiveCountdown) return undefined;
      setNowMs(Date.now());
      const timer = setInterval(() => {
        setNowMs(Date.now());
      }, 15_000);
      return () => clearInterval(timer);
    }, [hasActiveCountdown])
  );

  const onRefresh = async () => {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  };

  const summary = item ? buildStatusSummary(item, nowMs) : null;
  const steps = item ? buildProgressSteps(item, nowMs) : [];
  const actions: IncidentActionItem[] = item?.actions
    ? [...item.actions].sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    : [];

  return (
    <SafeAreaView className="flex-1 bg-background">
      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        contentContainerClassName="gap-5 px-5 pb-10 pt-4"
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={() => void onRefresh()} />
        }
      >
        <ScreenHeader title="Chi tiết sự cố" />
        {!item && !error ? <Skeleton className="h-96 rounded-3xl" /> : null}
        {item ? (
          <>
            <LockerSupportCard lockerCode={item.lockerCode} reference={item.referenceCode ?? item.id} />

            <View className="gap-3">
              <Typography.Heading className="text-xl">{item.title}</Typography.Heading>
              {item.referenceCode ? (
                <Typography.Paragraph className="text-xs text-muted">
                  Mã theo dõi: {item.referenceCode}
                </Typography.Paragraph>
              ) : null}
              {summary ? <StatusSummaryCard summary={summary} /> : null}
            </View>

            <Card>
              <Card.Body className="gap-3">
                <Meta
                  label="Ngày gửi"
                  value={new Intl.DateTimeFormat("vi-VN", {
                    dateStyle: "medium",
                    timeStyle: "short",
                  }).format(new Date(item.createdAt))}
                />
                <Meta
                  label="Loại sự cố"
                  value={
                    INCIDENT_CATEGORY_LABEL[item.category ?? item.type] ??
                    INCIDENT_CATEGORY_LABEL[item.type] ??
                    item.type
                  }
                />
                <Meta
                  label="Tủ / Ngăn"
                  value={
                    item.lockerCompartmentCode
                      ? `${item.lockerCode} · Ngăn ${item.lockerCompartmentCode}`
                      : item.lockerCode
                  }
                />
                <Typography.Paragraph>{item.description}</Typography.Paragraph>
                {item.resolutionSummary ? (
                  <View className="rounded-xl bg-success-soft p-3">
                    <Typography.Heading className="text-sm text-success-soft-foreground">
                      Kết quả xử lý
                    </Typography.Heading>
                    <Typography.Paragraph className="mt-1 text-sm text-success-soft-foreground">
                      {item.resolutionSummary}
                    </Typography.Paragraph>
                  </View>
                ) : null}
                {item.evidenceUrl ? (
                  <ParcelImage uri={item.evidenceUrl} className="h-48 w-full rounded-2xl" />
                ) : null}
              </Card.Body>
            </Card>

            <View className="gap-3">
              <Typography.Heading className="text-lg">Tiến độ xử lý</Typography.Heading>
              {steps.map((step, index) => (
                <TimelineStep
                  key={`${step.title}-${index}`}
                  icon={step.done ? "check" : "clock"}
                  title={step.title}
                  detail={step.detail}
                  active={step.done || step.current}
                  current={step.current}
                />
              ))}
            </View>

            <View className="gap-3">
              <Typography.Heading className="text-lg">Nhật ký cập nhật</Typography.Heading>
              {actions.length > 0 ? (
                <Card>
                  <Card.Body className="gap-4">
                    {actions.map((action) => (
                      <View
                        key={action.id}
                        className="gap-1 border-l-2 border-default-300 pl-3"
                      >
                        <Typography.Heading className="text-sm">
                          {ACTION_LABELS[action.actionType] ?? action.actionType}
                        </Typography.Heading>
                        <Typography.Paragraph className="text-xs text-muted">
                          {action.actionByName === "Hệ thống"
                            ? "Hệ thống"
                            : "Bộ phận vận hành"}{" "}
                          ·{" "}
                          {new Intl.DateTimeFormat("vi-VN", {
                            dateStyle: "short",
                            timeStyle: "short",
                          }).format(new Date(action.createdAt))}
                        </Typography.Paragraph>
                        {action.notes ? (
                          <Typography.Paragraph className="text-sm">
                            {action.notes}
                          </Typography.Paragraph>
                        ) : null}
                      </View>
                    ))}
                  </Card.Body>
                </Card>
              ) : (
                <Card>
                  <Card.Body>
                    <Typography.Paragraph className="text-sm text-muted">
                      Chưa có mốc cập nhật mới.
                    </Typography.Paragraph>
                  </Card.Body>
                </Card>
              )}
            </View>
          </>
        ) : null}
        {error ? (
          <Card className="border border-danger bg-danger-soft">
            <Card.Body className="gap-3">
              <Typography.Paragraph className="text-danger-soft-foreground">
                {error}
              </Typography.Paragraph>
              <Button size="sm" variant="secondary" onPress={() => void load()}>
                <Button.Label>Thử lại</Button.Label>
              </Button>
            </Card.Body>
          </Card>
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}

function formatDateTimeLabel(iso?: string | null): string | null {
  if (!iso) return null;
  const date = new Date(iso);
  return Number.isNaN(date.getTime())
    ? null
    : new Intl.DateTimeFormat("vi-VN", {
        dateStyle: "short",
        timeStyle: "short",
      }).format(date);
}

type StatusSummary = {
  statusLabel: string;
  nextStepLabel: string;
  etaLine: string | null;
  tone: "warning" | "success" | "danger" | "default";
};

function hasAcknowledgementEvidence(item: IncidentDetail, siteWorkflow: boolean): {
  isAcknowledged: boolean;
  ackIso: string | null;
} {
  const stage =
    item.workflowStage ??
    (item.status === 2 ? 8 : item.status === 3 ? 7 : item.status === 1 ? 1 : 0);
  const resolved = item.status === 2 || stage === 8;
  const escalated = item.status === 3 || stage === 7;
  const ackActionIso =
    (item.actions ?? []).find((a) => a.actionType === "StatusChanged" && a.toStatus === 1)
      ?.createdAt ?? null;
  const ackIso = item.acknowledgedAt ?? ackActionIso;
  const isAcknowledged =
    Boolean(item.acknowledgedAt) ||
    Boolean(ackActionIso) ||
    item.status === 1 ||
    resolved ||
    escalated ||
    (!siteWorkflow && (stage === 1 || stage === 2));
  return { isAcknowledged, ackIso };
}

function buildStatusSummary(item: IncidentDetail, nowMs: number): StatusSummary {
  const stage =
    item.workflowStage ??
    (item.status === 2 ? 8 : item.status === 3 ? 7 : item.status === 1 ? 1 : 0);
  const resolved = item.status === 2 || stage === 8;
  const escalated = item.status === 3 || stage === 7;
  const actions = item.actions ?? [];
  const siteWorkflow =
    Boolean(item.requiresSiteVisit) ||
    Boolean(item.activeDispatch) ||
    stage === 3 ||
    stage === 4 ||
    stage === 5 ||
    actions.some((a) =>
      [
        "SiteVisitRequested",
        "SiteVisitAutoQueued",
        "DispatchAssigned",
        "OperatorEnRoute",
        "OperatorOnSite",
        "DispatchSyncedEnRoute",
        "DispatchSyncedOnSite",
      ].includes(a.actionType)
    );
  const { isAcknowledged } = hasAcknowledgementEvidence(item, siteWorkflow);

  if (resolved) {
    return {
      statusLabel: "Đã giải quyết",
      nextStepLabel: "Sự cố đã được đóng",
      etaLine: null,
      tone: "success",
    };
  }
  if (escalated) {
    return {
      statusLabel: "Đã chuyển cấp quản trị",
      nextStepLabel: "Bộ phận quản trị đang xử lý",
      etaLine: null,
      tone: "danger",
    };
  }
  if (!isAcknowledged) {
    return {
      statusLabel: "Đã gửi báo cáo",
      nextStepLabel: "Nhân viên vận hành sẽ tiếp nhận",
      etaLine: null,
      tone: "warning",
    };
  }
  if (stage === 6) {
    return {
      statusLabel: "Đang chờ bảo trì",
      nextStepLabel: "Chờ kỹ thuật viên xử lý bảo trì",
      etaLine: null,
      tone: "warning",
    };
  }
  if (stage === 5 && (!item.activeDispatch || item.activeDispatch.status === 2)) {
    return {
      statusLabel: "Nhân viên đã có mặt tại tủ",
      nextStepLabel: "Nhân viên kiểm tra tại tủ",
      etaLine: null,
      tone: "success",
    };
  }
  if (stage === 4 && (!item.activeDispatch || item.activeDispatch.status === 1)) {
    const etaInfo = formatEtaCountdown(item.activeDispatch?.estimatedArrivalAt, nowMs);
    return {
      statusLabel: "Nhân viên đang đến tủ",
      nextStepLabel: "Nhân viên kiểm tra tại tủ",
      etaLine: etaInfo
        ? `Dự kiến đến lúc ${etaInfo.etaClock} (${etaInfo.remainingLabel})`
        : "Chưa có giờ đến dự kiến",
      tone: "warning",
    };
  }
  if (stage === 3 || item.activeDispatch?.status === 0) {
    return {
      statusLabel: "Đã xếp lịch kiểm tra tại tủ",
      nextStepLabel: "Chờ nhân viên xuất phát đến tủ",
      etaLine: null,
      tone: "warning",
    };
  }
  if (stage === 2) {
    return {
      statusLabel: "Đang xử lý từ xa",
      nextStepLabel: "Chờ kết quả xử lý",
      etaLine: null,
      tone: "warning",
    };
  }
  return {
    statusLabel: "Nhân viên vận hành đã tiếp nhận",
    nextStepLabel: "Đang kiểm tra sự cố",
    etaLine: null,
    tone: "warning",
  };
}

function StatusSummaryCard({ summary }: { summary: StatusSummary }): JSX.Element {
  const cardClass =
    summary.tone === "success"
      ? "border border-success bg-success-soft"
      : summary.tone === "danger"
        ? "border border-danger bg-danger-soft"
        : "border border-warning bg-warning-soft";
  return (
    <Card className={cardClass}>
      <Card.Body className="gap-2">
        <View className="flex-row flex-wrap items-center justify-between gap-2">
          <Typography.Paragraph className="text-xs text-muted">Trạng thái hiện tại</Typography.Paragraph>
          <StatusBadge label={summary.statusLabel} tone={summary.tone} />
        </View>
        <View className="flex-row flex-wrap items-baseline justify-between gap-2">
          <Typography.Paragraph className="text-xs text-muted">Bước tiếp theo</Typography.Paragraph>
          <Typography.Heading className="flex-1 text-right text-sm">
            {summary.nextStepLabel}
          </Typography.Heading>
        </View>
        {summary.etaLine ? (
          <Typography.Paragraph className="text-sm font-medium text-warning-soft-foreground">
            {summary.etaLine}
          </Typography.Paragraph>
        ) : null}
      </Card.Body>
    </Card>
  );
}

function buildAcknowledgedStep(
  stage: number,
  isAcknowledged: boolean,
  ackTime: string | null,
  resolved: boolean,
  escalated: boolean,
  siteWorkflow: boolean
): {
  title: string;
  detail: string;
  done: boolean;
  current: boolean;
} {
  return {
    title: isAcknowledged
      ? "Nhân viên vận hành đã tiếp nhận"
      : "Chờ nhân viên vận hành tiếp nhận",
    detail:
      !siteWorkflow && (stage === 1 || stage === 2)
        ? ackTime
          ? `Đang kiểm tra từ xa (${ackTime})`
          : "Đang kiểm tra từ xa"
        : isAcknowledged
          ? ackTime
            ? `Tiếp nhận lúc ${ackTime}`
            : "Đã xác nhận tiếp nhận xử lý"
          : "Nhân viên vận hành sẽ tiếp nhận",
    done: isAcknowledged,
    current:
      !resolved &&
      !escalated &&
      (siteWorkflow ? !isAcknowledged : isAcknowledged && (stage === 1 || stage === 2)),
  };
}

function buildProgressSteps(
  item: IncidentDetail,
  nowMs: number = Date.now()
): Array<{
  title: string;
  detail: string;
  done: boolean;
  current: boolean;
}> {
  const stage =
    item.workflowStage ??
    (item.status === 2 ? 8 : item.status === 3 ? 7 : item.status === 1 ? 1 : 0);
  const resolved = item.status === 2 || stage === 8;
  const escalated = item.status === 3 || stage === 7;
  const actions = item.actions ?? [];
  const hasMaintenance =
    stage === 6 || actions.some((a) => a.actionType === "MaintenanceCreated");
  const siteWorkflow =
    Boolean(item.requiresSiteVisit) ||
    Boolean(item.activeDispatch) ||
    stage === 3 ||
    stage === 4 ||
    stage === 5 ||
    actions.some((a) =>
      [
        "SiteVisitRequested",
        "SiteVisitAutoQueued",
        "DispatchAssigned",
        "OperatorEnRoute",
        "OperatorOnSite",
        "DispatchSyncedEnRoute",
        "DispatchSyncedOnSite",
      ].includes(a.actionType)
    );

  const createdDetail = formatDateTimeLabel(item.createdAt) ?? "";
  const { isAcknowledged, ackIso } = hasAcknowledgementEvidence(item, siteWorkflow);
  const ackTime = formatDateTimeLabel(ackIso);

  if (!siteWorkflow) {
    const steps: Array<{
      title: string;
      detail: string;
      done: boolean;
      current: boolean;
    }> = [
      {
        title: "Hệ thống đã nhận báo cáo",
        detail: createdDetail,
        done: true,
        current: !resolved && !escalated && stage === 0,
      },
      buildAcknowledgedStep(
        stage,
        isAcknowledged,
        ackTime,
        resolved,
        escalated,
        false
      ),
    ];

    if (hasMaintenance) {
      steps.push({
        title: "Chờ bảo trì kỹ thuật",
        detail:
          stage === 6
            ? "Đã lập phiếu bảo trì kỹ thuật cho tủ, đang chờ xử lý."
            : "Đã ghi nhận bước bảo trì kỹ thuật.",
        done: resolved || stage > 6,
        current: !resolved && stage === 6,
      });
    }

    if (escalated) {
      steps.push({
        title: "Đã chuyển cấp xử lý",
        detail: "Sự cố đã được chuyển cấp để bộ phận quản trị xử lý tiếp.",
        done: resolved,
        current: !resolved && escalated,
      });
    }

    steps.push({
      title: "Đã giải quyết",
      detail: resolved
        ? item.resolutionSummary ?? "Sự cố đã được giải quyết."
        : "Sẽ cập nhật ngay khi hoàn tất.",
      done: resolved,
      current: resolved,
    });

    return steps;
  }

  const dispatch = isAcknowledged ? item.activeDispatch : null;
  const parseActionMs = (iso?: string | null): number => {
    if (!iso) return 0;
    const ms = Date.parse(iso);
    return Number.isNaN(ms) ? 0 : ms;
  };
  const findLatestAction = (
    predicate: (a: IncidentActionItem) => boolean
  ): IncidentActionItem | undefined => {
    let best: IncidentActionItem | undefined;
    let bestMs = -1;
    for (const a of actions) {
      if (!predicate(a)) continue;
      const ms = parseActionMs(a.createdAt);
      if (ms >= bestMs) {
        best = a;
        bestMs = ms;
      }
    }
    return best;
  };
  const lastReopenMs = actions.reduce<number>((max, a) => {
    if (
      a.actionType === "StatusChanged" &&
      a.fromStatus === 3 &&
      a.toStatus === 1
    ) {
      const ms = parseActionMs(a.createdAt);
      if (ms > max) return ms;
    }
    return max;
  }, 0);
  const lastMaintResetMs = actions.reduce<number>((max, a) => {
    if (
      a.actionType === "MaintenanceClosed" ||
      a.actionType === "MaintenanceCancelled"
    ) {
      const ms = parseActionMs(a.createdAt);
      if (ms > max) return ms;
    }
    return max;
  }, 0);
  const lastMaintCreatedMs = actions.reduce<number>((max, a) => {
    if (a.actionType === "MaintenanceCreated") {
      const ms = parseActionMs(a.createdAt);
      if (ms > max) return ms;
    }
    return max;
  }, 0);
  // Tolerate legacy payloads where MaintenanceClosed/Cancelled wasn't public by
  // advancing the cycle boundary if a new site-visit milestone occurred afterward.
  const hasPostMaintVisitMilestone =
    lastMaintCreatedMs > 0 &&
    lastMaintResetMs < lastMaintCreatedMs &&
    actions.some(
      (a) =>
        parseActionMs(a.createdAt) > lastMaintCreatedMs &&
        [
          "SiteVisitRequested",
          "SiteVisitAutoQueued",
          "DispatchAssigned",
          "OperatorEnRoute",
          "DispatchSyncedEnRoute",
          "OperatorOnSite",
          "DispatchSyncedOnSite",
          "DispatchSynced",
        ].includes(a.actionType)
    );
  const cycleResetMs = Math.max(
    lastReopenMs,
    lastMaintResetMs,
    hasPostMaintVisitMilestone ? lastMaintCreatedMs : 0
  );
  const departedFloorMs = dispatch?.departedAt
    ? Math.max(cycleResetMs, parseActionMs(dispatch.departedAt))
    : cycleResetMs;
  const arrivedFloorMs = dispatch?.arrivedAt
    ? Math.max(cycleResetMs, parseActionMs(dispatch.arrivedAt))
    : cycleResetMs;

  const isEnRouteMilestone = (a: IncidentActionItem) =>
    a.actionType === "OperatorEnRoute" ||
    a.actionType === "DispatchSyncedEnRoute";
  const isOnSiteMilestone = (a: IncidentActionItem) =>
    a.actionType === "OperatorOnSite" ||
    a.actionType === "DispatchSyncedOnSite";

  const isStageWaitingOrPreDispatch = stage <= 3 || dispatch?.status === 0;

  const onSiteAction =
    !isAcknowledged || isStageWaitingOrPreDispatch
      ? undefined
      : dispatch
        ? dispatch.status !== 2
          ? undefined
          : findLatestAction(
              (a) =>
                isOnSiteMilestone(a) &&
                parseActionMs(a.createdAt) >= arrivedFloorMs
            )
        : findLatestAction(
            (a) =>
              isOnSiteMilestone(a) && parseActionMs(a.createdAt) >= cycleResetMs
          );

  const enRouteAction =
    !isAcknowledged || isStageWaitingOrPreDispatch
      ? undefined
      : dispatch
        ? dispatch.status === 1 || dispatch.status === 2
          ? dispatch.departedAt
            ? findLatestAction(
                (a) =>
                  isEnRouteMilestone(a) &&
                  parseActionMs(a.createdAt) >= departedFloorMs
              )
            : undefined
          : undefined
        : onSiteAction?.actionType === "DispatchSyncedOnSite"
          ? undefined
          : findLatestAction(
              (a) =>
                isEnRouteMilestone(a) &&
                parseActionMs(a.createdAt) >= cycleResetMs
            );

  const enRouteDone =
    isAcknowledged &&
    !isStageWaitingOrPreDispatch &&
    (dispatch
      ? (dispatch.status === 1 &&
          (Boolean(enRouteAction) || Boolean(dispatch.departedAt) || stage === 4)) ||
        (dispatch.status === 2 && Boolean(dispatch.departedAt))
      : Boolean(enRouteAction) || stage === 4);
  const onSiteDone =
    isAcknowledged &&
    !isStageWaitingOrPreDispatch &&
    (dispatch
      ? dispatch.status === 2
      : Boolean(onSiteAction) || stage === 5);
  const etaInfo =
    isAcknowledged && stage === 4 && (!dispatch || dispatch.status === 1)
      ? formatEtaCountdown(dispatch?.estimatedArrivalAt, nowMs)
      : null;

  const siteVisitAction = findLatestAction(
    (a) =>
      ["SiteVisitRequested", "SiteVisitAutoQueued"].includes(a.actionType) &&
      parseActionMs(a.createdAt) >= cycleResetMs
  );
  const siteVisitTime = formatDateTimeLabel(siteVisitAction?.createdAt);
  const siteVisitMs = parseActionMs(siteVisitAction?.createdAt);
  const ackMs = parseActionMs(ackIso);
  const scheduledDone =
    Boolean(siteVisitAction) ||
    stage === 3 ||
    enRouteDone ||
    onSiteDone ||
    hasMaintenance ||
    Boolean(dispatch);
  const createdStep = {
    title: "Hệ thống đã nhận báo cáo",
    detail: createdDetail,
    done: true,
    current: false,
  };
  const ackStep = buildAcknowledgedStep(
    stage,
    isAcknowledged,
    ackTime,
    resolved,
    escalated,
    true
  );
  const scheduledStep = {
    title: "Đã xếp lịch kiểm tra tại tủ",
    detail: siteVisitTime
      ? `Xếp lịch lúc ${siteVisitTime}`
      : "Đã ghi nhận xếp lịch kiểm tra tại tủ",
    done: scheduledDone,
    current: false,
  };
  const scheduledBeforeAck =
    scheduledDone &&
    ((!isAcknowledged && Boolean(siteVisitAction)) ||
      (siteVisitMs > 0 && ackMs > 0 && siteVisitMs < ackMs));

  const steps: Array<{
    title: string;
    detail: string;
    done: boolean;
    current: boolean;
  }> = [
    createdStep,
    ...(scheduledBeforeAck ? [scheduledStep, ackStep] : [ackStep, scheduledStep]),
  ];

  if (enRouteDone || (!resolved && !escalated && !onSiteDone && stage < 5)) {
    const enRouteTime = formatDateTimeLabel(
      enRouteAction?.createdAt ?? (enRouteDone ? dispatch?.departedAt : null)
    );
    steps.push({
      title: !enRouteDone
        ? "Chờ nhân viên xuất phát đến tủ"
        : "Nhân viên đang đến tủ",
      detail:
        isAcknowledged && stage === 4
          ? etaInfo
            ? `Dự kiến đến lúc ${etaInfo.etaClock} (${etaInfo.remainingLabel})`
            : "Chưa có giờ đến dự kiến"
          : enRouteDone
            ? enRouteTime
              ? `Ghi nhận lúc ${enRouteTime}`
              : "Nhân viên đã xuất phát tới tủ"
            : isAcknowledged
              ? "Đã xếp lịch, đang chờ nhân viên xuất phát."
              : "Nhân viên vận hành sẽ tiếp nhận trước khi xuất phát.",
      done: enRouteDone,
      current:
        !resolved &&
        !escalated &&
        isAcknowledged &&
        (stage === 4 || stage === 3),
    });
  }

  const onSiteTime = formatDateTimeLabel(
    onSiteAction?.createdAt ?? (onSiteDone ? dispatch?.arrivedAt : null)
  );
  if (onSiteDone || (!resolved && !escalated && stage !== 6)) {
    steps.push({
      title:
        !enRouteAction && onSiteDone
          ? "Đã tiếp nhận trực tiếp tại tủ"
          : "Đã có mặt tại tủ & xử lý",
      detail:
        isAcknowledged && stage === 5
          ? `Nhân viên vận hành đã có mặt và đang kiểm tra tại tủ${
              onSiteTime ? ` (${onSiteTime})` : ""
            }`
          : onSiteDone
            ? onSiteTime
              ? `Đã có mặt tại tủ lúc ${onSiteTime}`
              : "Đã có mặt tại tủ"
            : "Sẽ cập nhật khi nhân viên tới tủ",
      done: onSiteDone,
      current: !resolved && !escalated && isAcknowledged && stage === 5,
    });
  } else if (resolved && !onSiteDone && !hasMaintenance) {
    steps.push({
      title: "Đã có mặt tại tủ & xử lý",
      detail: "Đã xử lý trước khi tới tủ",
      done: false,
      current: false,
    });
  }

  if (hasMaintenance) {
    steps.push({
      title: "Chờ bảo trì kỹ thuật",
      detail:
        stage === 6
          ? "Đã lập phiếu bảo trì kỹ thuật cho tủ, đang chờ xử lý."
          : "Đã ghi nhận bước bảo trì kỹ thuật.",
      done: resolved || stage > 6,
      current: !resolved && stage === 6,
    });
  }

  if (escalated) {
    steps.push({
      title: "Đã chuyển cấp xử lý",
      detail: "Sự cố đã được chuyển cấp để bộ phận quản trị xử lý tiếp.",
      done: resolved,
      current: !resolved && escalated,
    });
  }

  steps.push({
    title: "Đã giải quyết",
    detail: resolved
      ? item.resolutionSummary ?? "Sự cố đã được giải quyết."
      : "Sự cố sẽ được đóng sau khi xử lý xong.",
    done: resolved,
    current: resolved,
  });

  return steps;
}

function Meta({ label, value }: { label: string; value: string }): JSX.Element {
  return (
    <View className="flex-row justify-between gap-4">
      <Typography.Paragraph className="text-muted">{label}</Typography.Paragraph>
      <Typography.Paragraph className="flex-1 text-right">{value}</Typography.Paragraph>
    </View>
  );
}

function TimelineStep({
  icon,
  title,
  detail,
  active,
  current,
}: {
  icon: "check" | "clock";
  title: string;
  detail: string;
  active: boolean;
  current: boolean;
}): JSX.Element {
  return (
    <View className="flex-row gap-3">
      <View
        className={
          current
            ? "h-8 w-8 items-center justify-center rounded-full bg-warning"
            : active
              ? "h-8 w-8 items-center justify-center rounded-full bg-success"
              : "h-8 w-8 items-center justify-center rounded-full bg-default"
        }
      >
        <GravityIcon
          name={icon}
          size={17}
          tone={current ? "warning-foreground" : active ? "success-foreground" : "muted"}
        />
      </View>
      <View className="flex-1">
        <Typography.Heading className="text-base">{title}</Typography.Heading>
        <Typography.Paragraph className="text-sm text-muted">{detail}</Typography.Paragraph>
      </View>
    </View>
  );
}
