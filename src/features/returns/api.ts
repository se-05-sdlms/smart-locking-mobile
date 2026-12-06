import { File } from "expo-file-system";

import type { ReturnRequestItem, ReturnUnlock } from "@/features/returns/types";
import { apiRequest, pageItems, type PageResponse } from "@/lib/api-client";

export const returnApi = {
  uploadImage: async (uri: string): Promise<string> => {
    const form = new FormData();
    form.append("file", new File(uri), `return-${Date.now()}.jpg`);
    const result = await apiRequest<{ url: string }>("/uploads/images", {
      method: "POST",
      body: form,
      authenticated: true,
      timeoutMs: 90_000,
    });
    return result.url;
  },
  create: (imageUrl: string, note: string, recipientPhone?: string) => {
    const trimmedNote = note.trim();
    if (!trimmedNote) return Promise.reject(new Error("Hãy nhập ghi chú về món đồ cần gửi."));
    const trimmedPhone = recipientPhone?.trim();
    return apiRequest<ReturnRequestItem>("/returns", {
      method: "POST",
      body: JSON.stringify({
        imageUrl,
        note: trimmedNote,
        ...(trimmedPhone ? { recipientPhone: trimmedPhone } : {}),
      }),
      authenticated: true,
    });
  },
  resolveRecipient: (phone: string) =>
    apiRequest<{ registered: boolean; fullName: string | null; phone: string }>(
      "/returns/resolve-recipient",
      {
        method: "POST",
        body: JSON.stringify({ phone: phone.trim() }),
        authenticated: true,
      }
    ),
  getIncoming: (lockerCode?: string) =>
    apiRequest<
      Array<{
        id: string;
        status: string | number;
        senderName: string;
        lockerId: string;
        lockerCode: string;
        lockerName: string;
        lockerAddress: string;
        compartmentCode: string | null;
        imageUrl: string;
        note: string | null;
        pickupCode: string;
        depositedAt: string | null;
        pickedUpAt: string | null;
      }>
    >(`/returns/incoming${lockerCode ? `?lockerCode=${encodeURIComponent(lockerCode)}` : ""}`, {
      authenticated: true,
    }),
  getPage: (page = 1) =>
    apiRequest<PageResponse<ReturnRequestItem>>(`/returns?pageNumber=${page}&pageSize=30`, {
      authenticated: true,
    }),
  getMine: () =>
    apiRequest<PageResponse<ReturnRequestItem>>("/returns?pageSize=100", {
      authenticated: true,
    }).then(pageItems),
  get: (id: string) => apiRequest<ReturnRequestItem>(`/returns/${id}`, { authenticated: true }),
  cancel: (id: string) =>
    apiRequest<ReturnRequestItem>(`/returns/${id}:cancel`, { method: "POST", authenticated: true }),
  allocateAndOpen: (id: string, scannedLockerCode?: string) =>
    apiRequest<ReturnUnlock>(`/returns/${id}:openCompartment`, {
      method: "POST",
      authenticated: true,
      ...(scannedLockerCode ? { body: JSON.stringify({ scannedLockerCode }) } : {}),
    }),
  recipientOpenCompartment: (id: string, scannedLockerCode: string) =>
    apiRequest<ReturnUnlock>(`/returns/${id}:recipientOpenCompartment`, {
      method: "POST",
      authenticated: true,
      body: JSON.stringify({ scannedLockerCode }),
    }),
};
