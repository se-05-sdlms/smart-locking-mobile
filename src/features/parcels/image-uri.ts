import { ENV } from "@/config/env";

export function resolveParcelImageUri(uri: string | null | undefined): string | null {
  if (!uri) return null;
  if (uri.startsWith("/") && !uri.startsWith("//")) {
    return new URL(ENV.API_URL).origin + uri;
  }
  return uri;
}
