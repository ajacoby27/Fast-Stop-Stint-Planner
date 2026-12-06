// Contract between the Fast Stop site and the Fast Stop desktop app (desktop/preload.cjs).
export const MIN_DESKTOP_VERSION = "1.0.0";

export type UploaderState = "off" | "signed-out" | "no-team" | "idle" | "uploading" | "offline" | "error";

export interface UploaderStatus {
  state: UploaderState;
  teamName: string | null;
  lastUploadAt: number | null;
  queued: number;
  message: string | null;
}

export interface UploadSettings {
  enabled: boolean;
  shareLive: boolean;
  teamId: string | null;
  teamName: string | null;
  telemetryDir: string | null;
}

export interface DesktopAuth {
  accessToken: string;
  userId: string;
  driverName: string | null;
  supabaseUrl: string;
  supabaseKey: string;
}

export interface FastStopDesktop {
  isApp: true;
  /** null when the loaded page is not the Fast Stop site. */
  version: string | null;
  setAuth(auth: DesktopAuth): Promise<void>;
  clearAuth(): Promise<void>;
  getSettings(): Promise<UploadSettings>;
  setSettings(patch: Partial<UploadSettings>): Promise<UploadSettings>;
  getStatus(): Promise<UploaderStatus>;
  onStatus(cb: (s: UploaderStatus) => void): () => void;
  uploadPastSessions(): Promise<void>;
  pickFolder(): Promise<string | null>;
}

declare global {
  interface Window {
    fastStop?: FastStopDesktop;
  }
}

export function getDesktop(): FastStopDesktop | null {
  if (typeof window === "undefined") return null;
  return window.fastStop?.isApp ? window.fastStop : null;
}

export function isOlderVersion(version: string, min: string): boolean {
  const parse = (v: string) => v.split(".").map((x) => parseInt(x, 10) || 0);
  const a = parse(version);
  const b = parse(min);
  for (let i = 0; i < 3; i++) {
    const d = (a[i] ?? 0) - (b[i] ?? 0);
    if (d !== 0) return d < 0;
  }
  return false;
}

type T = (key: string) => string;

export function agoText(ms: number | null, nowMs: number, t: T): string {
  if (ms === null) return t("upNever");
  const min = Math.floor((nowMs - ms) / 60_000);
  if (min < 1) return t("upJustNow");
  if (min < 60) return t("upMinAgo").replace("{n}", String(min));
  const h = Math.floor(min / 60);
  if (h < 24) return t("upHoursAgo").replace("{n}", String(h));
  return t("upDaysAgo").replace("{n}", String(Math.floor(h / 24)));
}

export function statusLine(s: UploaderStatus, t: T, nowMs: number): string {
  switch (s.state) {
    case "off":
      return t("upOff");
    case "signed-out":
      return t("upSignedOut");
    case "no-team":
      return t("upNoTeam");
    case "offline":
      return `${t("upOffline")} · ${s.queued} ${t("upQueued")}`;
    case "error":
      return `${t("upError")}: ${s.message ?? ""}`;
    case "uploading":
      return `${t("upUploadingTo")} ${s.teamName ?? ""} …`;
    default:
      return `${t("upUploadingTo")} ${s.teamName ?? ""} · ${t("upLastUpload")} ${agoText(s.lastUploadAt, nowMs, t)} · ${s.queued} ${t("upQueued")}`;
  }
}
