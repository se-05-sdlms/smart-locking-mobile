import { router } from "expo-router";
import { Button, PressableFeedback, Typography } from "heroui-native";
import type { JSX } from "react";
import { useEffect, useState } from "react";
import { View } from "react-native";
import { GravityIcon } from "@/components/icons/gravity-icon";
import { ScreenHeader } from "@/components/ui/resident-ui";
import { ResidentFeed } from "@/components/ui/resident-feed";
import { StatusBadge } from "@/components/ui/status-badge";
import { useResidentFeed } from "@/features/navigation/use-resident-feed";
import {
  formatEtaCountdown,
  incidentApi,
  WORKFLOW_STAGE_LABEL,
  type IncidentItem,
} from "@/features/incidents/api";

export default function IncidentListScreen(): JSX.Element {
  const feed = useResidentFeed(incidentApi.getPage);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const hasEnRouteEta = feed.items.some(
    (item) =>
      item.status !== 0 &&
      item.status !== 2 &&
      item.status !== 3 &&
      item.activeDispatch?.status === 1 &&
      (item.workflowStage === undefined || item.workflowStage === 4) &&
      Boolean(item.activeDispatch?.estimatedArrivalAt)
  );

  useEffect(() => {
    if (!hasEnRouteEta) return undefined;
    setNowMs(Date.now());
    const timer = setInterval(() => {
      setNowMs(Date.now());
    }, 15_000);
    return () => clearInterval(timer);
  }, [hasEnRouteEta]);

  return (
    <ResidentFeed
      {...feed}
      onRefresh={feed.refresh}
      onLoadMore={feed.loadMore}
      onRetryMore={feed.retryMore}
      keyExtractor={(item) => item.id}
      renderItem={({ item }) => <IncidentRow item={item} nowMs={nowMs} />}
      empty="Bạn chưa báo cáo sự cố nào."
      icon="alert-circle"
      header={
        <ScreenHeader
          title="Sự cố của tôi"
          action={
            <Button size="sm" className="min-h-12" onPress={() => router.push("/incidents/new")}>
              <Button.Label>Báo sự cố</Button.Label>
            </Button>
          }
        />
      }
    />
  );
}

function IncidentRow({ item, nowMs }: { item: IncidentItem; nowMs: number }): JSX.Element {
  const status = incidentDisplay(item);
  const isEnRoute =
    item.status !== 0 &&
    item.status !== 2 &&
    item.status !== 3 &&
    item.activeDispatch?.status === 1 &&
    (item.workflowStage === undefined || item.workflowStage === 4);
  const etaInfo = isEnRoute
    ? formatEtaCountdown(item.activeDispatch?.estimatedArrivalAt, nowMs)
    : null;
  const etaText = isEnRoute
    ? etaInfo
      ? ` · Dự kiến đến lúc ${etaInfo.etaClock} (${etaInfo.remainingLabel})`
      : " · Đang đến, chưa có giờ dự kiến"
    : "";

  return (
    <PressableFeedback
      accessibilityRole="button"
      accessibilityLabel={`Xem chi tiết sự cố: ${item.title}`}
      onPress={() => router.push({ pathname: "/incidents/[id]", params: { id: item.id } })}
    >
      <View className="flex-row items-center gap-3 rounded-2xl border border-default-200 px-4 py-4">
        <View className="flex-1 gap-1.5">
          <View className="gap-1.5">
            <Typography.Heading className="flex-1 text-base">{item.title}</Typography.Heading>
            <StatusBadge label={status.label} tone={status.tone} />
          </View>
          <Typography.Paragraph className="text-sm text-muted">
            {item.referenceCode ? `${item.referenceCode} · ` : ""}
            {item.lockerCode} · {new Intl.DateTimeFormat("vi-VN").format(new Date(item.createdAt))}
            {etaText}
          </Typography.Paragraph>
        </View>
        <GravityIcon name="chevron-right" size={18} />
      </View>
    </PressableFeedback>
  );
}

function incidentDisplay(item: IncidentItem): {
  label: string;
  tone: "warning" | "success" | "danger" | "default";
} {
  if (item.status === 2 || item.workflowStage === 8) {
    return { label: "Đã giải quyết", tone: "success" };
  }
  if (item.status === 3 || item.workflowStage === 7) {
    return { label: "Đã chuyển cấp quản trị", tone: "danger" };
  }
  if (item.status === 0 && (item.workflowStage === 4 || item.workflowStage === 5)) {
    return { label: "Chờ tiếp nhận xử lý", tone: "warning" };
  }
  if (item.workflowStage !== undefined && WORKFLOW_STAGE_LABEL[item.workflowStage]) {
    return { label: WORKFLOW_STAGE_LABEL[item.workflowStage], tone: "warning" };
  }
  return { label: item.status === 0 ? "Mới tạo" : "Đang xử lý", tone: "warning" };
}
