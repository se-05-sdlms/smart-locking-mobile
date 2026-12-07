import { CameraView, useCameraPermissions } from "expo-camera";
import { Button, Typography } from "heroui-native";
import type { JSX } from "react";
import { useEffect, useRef, useState } from "react";
import { Modal, View } from "react-native";

type LockerQrScannerModalProps = {
  visible: boolean;
  onClose: () => void;
  onScanned: (lockerCode: string) => void;
};

export function extractLockerCodeFromQr(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const url = new URL(trimmed);
    const param = url.searchParams.get("locker");
    if (param && param.trim()) return param.trim();
  } catch {
    const match = trimmed.match(/locker=([^&\s]+)/i);
    if (match?.[1]) return decodeURIComponent(match[1]).trim();
  }
  return trimmed;
}

export function LockerQrScannerModal({
  visible,
  onClose,
  onScanned,
}: LockerQrScannerModalProps): JSX.Element {
  const [permission, requestPermission] = useCameraPermissions();
  const [scanError, setScanError] = useState("");
  const handledRef = useRef(false);

  useEffect(() => {
    if (visible) {
      handledRef.current = false;
      const id = setTimeout(() => setScanError(""), 0);
      if (permission && !permission.granted && permission.canAskAgain) {
        void requestPermission();
      }
      return () => clearTimeout(id);
    }
  }, [visible, permission, requestPermission]);

  const handleBarcodeScanned = ({ data }: { data: string }) => {
    if (handledRef.current) return;
    const code = extractLockerCodeFromQr(data);
    if (!code) {
      setScanError("Mã QR không hợp lệ. Vui lòng quét tem QR dán trên tủ.");
      return;
    }
    handledRef.current = true;
    onScanned(code);
  };

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <View className="flex-1 justify-end bg-black/70">
        <View className="rounded-t-[26px] bg-background p-5 pb-8">
          <View className="mb-3 flex-row items-center justify-between">
            <Typography.Heading className="text-lg font-semibold">
              Quét mã QR trên tủ
            </Typography.Heading>
            <Button size="sm" variant="ghost" onPress={onClose}>
              Đóng
            </Button>
          </View>
          <Typography.Paragraph className="mb-4 text-sm text-muted">
            Đưa camera vào tem QR dán trên cụm tủ để xác nhận bạn đang đứng trước tủ và mở ngăn
            ngay.
          </Typography.Paragraph>

          {!permission?.granted ? (
            <View className="items-center gap-3 rounded-[20px] border border-border p-6">
              <Typography.Paragraph className="text-center text-sm">
                Cần cấp quyền camera để quét mã QR trên tủ.
              </Typography.Paragraph>
              <Button onPress={() => void requestPermission()}>Cấp quyền camera</Button>
            </View>
          ) : (
            <View className="h-72 overflow-hidden rounded-[20px] bg-black">
              <CameraView
                style={{ flex: 1 }}
                facing="back"
                barcodeScannerSettings={{ barcodeTypes: ["qr"] }}
                onBarcodeScanned={handleBarcodeScanned}
              />
            </View>
          )}

          {scanError ? (
            <Typography.Paragraph className="mt-3 text-sm text-danger">
              {scanError}
            </Typography.Paragraph>
          ) : null}
        </View>
      </View>
    </Modal>
  );
}
