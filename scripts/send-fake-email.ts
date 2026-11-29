import "dotenv/config";
import { db } from "../src/shared/db";
import { simulatePayment } from "../src/modules/ingest/demo-simulator.service";
import { DEMO_PHOTOGRAPHER_IDS, type DemoCase } from "../src/modules/ingest/demo-simulator.schema";

async function runCase(demoCase: DemoCase, photographerId: (typeof DEMO_PHOTOGRAPHER_IDS)[number]) {
  const result = await simulatePayment(photographerId, demoCase, true);
  console.log(JSON.stringify(result, null, 2));
}

async function main() {
  const demoCase = process.argv[2] as DemoCase | undefined;
  const photographerId = process.argv[3] as (typeof DEMO_PHOTOGRAPHER_IDS)[number] | undefined;
  const supported: DemoCase[] = [
    "success",
    "fake-sender",
    "duplicate",
    "late",
    "wrong-amount",
    "wrong-receiver",
  ];
  if (!demoCase || !supported.includes(demoCase) || (photographerId && !DEMO_PHOTOGRAPHER_IDS.includes(photographerId)))
    throw new Error("Usage: npm run demo -- " + supported.join("|") + " [" + DEMO_PHOTOGRAPHER_IDS.join("|") + "]");
  try {
    await runCase(demoCase, photographerId ?? DEMO_PHOTOGRAPHER_IDS[0]);
  } finally {
    await db.$disconnect();
  }
}

void main();
