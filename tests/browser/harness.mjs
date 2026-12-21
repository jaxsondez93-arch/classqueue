import { access, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { chromium } from "playwright";

export async function classQueueBrowser(t) {
  const extension = resolve(process.env.CLASSQUEUE_EXTENSION_DIR ?? "dist/ClassQueue");
  await access(join(extension, "manifest.json"));
  const profile = await mkdtemp(join(tmpdir(), "classqueue-test-"));
  let context;
  t.after(async () => {
    try {
      await context?.close();
    } finally {
      await rm(profile, { recursive: true, force: true });
    }
  });
  context = await chromium.launchPersistentContext(profile, {
    channel: "chromium",
    args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`],
    viewport: { width: 320, height: 680 },
  });
  context.setDefaultTimeout(5_000);
  const worker = context.serviceWorkers()[0] ?? await context.waitForEvent("serviceworker");
  return { context, origin: `chrome-extension://${new URL(worker.url()).hostname}` };
}
