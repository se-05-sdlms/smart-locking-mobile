import type {
  AccountPackage,
  ResidentSubscription,
  SubscriptionCheckout,
} from "@/features/account-packages/types";
import { apiRequest } from "@/lib/api-client";

export const accountPackageApi = {
  getPlans: () => apiRequest<AccountPackage[]>("/subscription-plans"),
  getCurrent: () =>
    apiRequest<ResidentSubscription | null | undefined>("/resident-subscriptions/current", {
      authenticated: true,
    }).then((subscription) => subscription ?? null),
  getHistory: () =>
    apiRequest<ResidentSubscription[]>("/resident-subscriptions/history", { authenticated: true }),
  getLockerOptions: (lockerId: string) =>
    apiRequest<{
      lockerId: string;
      lockerCode: string;
      lockerName: string;
      lockerAddress: string;
      totalCompartments: number;
      availableCompartments: number;
      plans: Array<
        AccountPackage & {
          isEligible: boolean;
          ineligibleReason?: string | null;
          isRenewal?: boolean;
        }
      >;
    }>(`/lockers/${lockerId}/subscription-options`, { authenticated: true }),
  subscribe: (planId: string, lockerId?: string) =>
    apiRequest<SubscriptionCheckout>("/resident-subscriptions/subscribe", {
      method: "POST",
      authenticated: true,
      body: JSON.stringify({ planId, ...(lockerId ? { lockerId } : {}) }),
    }),
};
