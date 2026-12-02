import { describe, it, expect } from "vitest";
import { isOlderVersion, agoText, statusLine, type UploaderStatus } from "./desktop";

const DICT: Record<string, string> = {
  upMinAgo: "{n} min ago",
  upHoursAgo: "{n} h ago",
  upDaysAgo: "{n} d ago",
};
const t = (k: string) => DICT[k] ?? k;

function st(p: Partial<UploaderStatus>): UploaderStatus {
  return { state: "idle", teamName: "Team", lastUploadAt: null, queued: 0, message: null, ...p };
}

describe("isOlderVersion", () => {
  it("compares dotted versions numerically", () => {
    expect(isOlderVersion("1.0.0", "1.0.0")).toBe(false);
    expect(isOlderVersion("0.9.9", "1.0.0")).toBe(true);
    expect(isOlderVersion("1.10.0", "1.9.0")).toBe(false);
    expect(isOlderVersion("1.2", "1.2.1")).toBe(true);
    expect(isOlderVersion("2.0.0", "1.9.9")).toBe(false);
  });
});

describe("agoText", () => {
  const now = 10_000_000;
  it("formats elapsed time", () => {
    expect(agoText(null, now, t)).toBe("upNever");
    expect(agoText(now - 30_000, now, t)).toBe("upJustNow");
    expect(agoText(now - 5 * 60_000, now, t)).toBe("5 min ago");
    expect(agoText(now - 3 * 3_600_000, now, t)).toBe("3 h ago");
    expect(agoText(now - 2 * 86_400_000, now, t)).toBe("2 d ago");
  });
});

describe("statusLine", () => {
  const now = 10_000_000;
  it("describes every state", () => {
    expect(statusLine(st({ state: "off" }), t, now)).toBe("upOff");
    expect(statusLine(st({ state: "signed-out" }), t, now)).toBe("upSignedOut");
    expect(statusLine(st({ state: "no-team" }), t, now)).toBe("upNoTeam");
    expect(statusLine(st({ state: "offline", queued: 2 }), t, now)).toBe("upOffline · 2 upQueued");
    expect(statusLine(st({ state: "error", message: "quota" }), t, now)).toBe("upError: quota");
    expect(statusLine(st({ state: "uploading" }), t, now)).toBe("upUploadingTo Team …");
    expect(statusLine(st({ lastUploadAt: now - 2 * 60_000, queued: 1 }), t, now)).toBe(
      "upUploadingTo Team · upLastUpload 2 min ago · 1 upQueued",
    );
  });
});
