import { afterEach, describe, expect, it } from "vitest";
import { resetSessionRunQueue, runInSessionQueue } from "./run-queue.js";

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

afterEach(() => {
  resetSessionRunQueue();
});

describe("session run queue", () => {
  it("serializes runs for same session", async () => {
    const log: string[] = [];

    const p1 = runInSessionQueue("s1", async () => {
      log.push("start1");
      await sleep(30);
      log.push("end1");
    });
    const p2 = runInSessionQueue("s1", async () => {
      log.push("start2");
      log.push("end2");
    });

    await Promise.all([p1, p2]);
    expect(log).toEqual(["start1", "end1", "start2", "end2"]);
  });

  it("allows parallel runs for different sessions", async () => {
    let overlap = false;
    let runningA = false;

    const p1 = runInSessionQueue("a", async () => {
      runningA = true;
      await sleep(40);
      runningA = false;
    });

    const p2 = runInSessionQueue("b", async () => {
      await sleep(5);
      overlap = runningA;
    });

    await Promise.all([p1, p2]);
    expect(overlap).toBe(true);
  });
});
