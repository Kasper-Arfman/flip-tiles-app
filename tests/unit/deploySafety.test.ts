// A test deploy can't change the live leaderboards: its store is picked by its address, the live
// store it reads is read-only, and the backup job refuses anywhere but the live address.
import { describe, expect, it, vi } from "vitest";
import { readOnly, storeName } from "../../netlify/blobStore";
import type { KeyValueStore } from "../../netlify/leaderboard";

describe("a test deploy and the live store", () => {
  it("a test address (with --) uses the test store; only the live address the live one", () => {
    expect(storeName("https://fliptilespuzzle.netlify.app/api/ranked/leaderboard")).toBe("ranked");
    expect(storeName("https://test--fliptilespuzzle.netlify.app/api/ranked/leaderboard")).toBe("ranked-test");
    expect(storeName("https://6b259aed879a221b3f715020--fliptilespuzzle.netlify.app/api/ranked/x")).toBe("ranked-test");
  });

  it("the live store as a test deploy sees it: reads go through, every write throws", async () => {
    const written: string[] = [];
    const store: KeyValueStore = {
      get: async () => "x", getBytes: async () => null, list: async () => ["a"],
      set: async (k) => void written.push(k), setBytes: async (k) => void written.push(k),
      delete: async (k) => void written.push(k), claim: async (k) => (written.push(k), true),
    };
    const live = readOnly(store);
    expect(await live.get("players/a")).toBe("x");
    expect(await live.list("players/")).toEqual(["a"]);
    expect(() => live.set("k", "v")).toThrow(/read-only/);
    expect(() => live.setBytes("k", new Uint8Array())).toThrow(/read-only/);
    expect(() => live.delete("k")).toThrow(/read-only/);
    expect(() => live.claim("k", "v")).toThrow(/read-only/);
    expect(written).toEqual([]);
  });

  it("the backup job refuses at a test address, before it touches any store", async () => {
    vi.stubEnv("RANKED_ADMIN_TOKEN", "secret");
    vi.doMock("../../netlify/blobStore", async (original) => ({
      ...(await original<typeof import("../../netlify/blobStore")>()),
      blobStore: () => { throw new Error("a store was opened"); },
    }));
    const { runBackgroundJob } = await import("../../netlify/backupJob");
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const request = new Request("https://test--fliptilespuzzle.netlify.app/.netlify/functions/ranked-backup-background", {
      method: "POST", headers: { authorization: "Bearer secret" }, body: JSON.stringify({ action: "restore", date: "2026-12-01" }),
    });
    await expect(runBackgroundJob(request)).resolves.toBeUndefined();
    expect(error).toHaveBeenCalledWith(expect.stringMatching(/live site only/), "test--fliptilespuzzle.netlify.app");
    error.mockRestore();
    vi.doUnmock("../../netlify/blobStore");
    vi.unstubAllEnvs();
  });

  it("the test deploy marker is committed off (the website workflow turns it on for test deploys)", async () => {
    const { TEST_DEPLOY } = await import("../../netlify/deploy");
    expect(TEST_DEPLOY).toBe(false);
  });
});
