import { nanoid } from "nanoid";
import { createOrder } from "@/src/modules/orders/order.service";
import { acceptIncomingEmail, processIncomingEmail } from "./ingest.service";
import { makeDemoEmail, type DemoBank } from "./demo-email";
import * as simulatorRepo from "./demo-simulator.repo";
import { DEMO_PHOTOGRAPHER_IDS, type DemoCase } from "./demo-simulator.schema";

export async function listDemoPhotographers() {
  return Promise.all([
    simulatorRepo.findDemoPhotographer("photo-asha"),
    simulatorRepo.findDemoPhotographer("photo-rohan"),
  ]).then((rows) =>
    rows.filter((row) => row !== null).map(({ id, name }) => ({ id, name })),
  );
}

export async function simulatePayment(
  photographerId: (typeof DEMO_PHOTOGRAPHER_IDS)[number],
  demoCase: DemoCase,
  useLatestPendingOrder = false,
) {
  const pendingOrder = useLatestPendingOrder
    ? await simulatorRepo.findLatestPendingOrderWithoutPayment(photographerId)
    : null;
  const photographer = await simulatorRepo.findDemoPhotographer(photographerId);
  if (!photographer)
    throw new Error("Seed this photographer with an event photo first");
  const event = photographer.events[0];
  const photo = event?.photos[0];
  const selectedOrder = pendingOrder?.photographerId === photographerId ? pendingOrder : null;
  let orderId = selectedOrder?.id;
  let amountPaise = selectedOrder?.amountPaise;
  let expiresAt = selectedOrder?.expiresAt;
  const previousPaymentStatus: string | null = null;
  if (!selectedOrder) {
    if (!event || !photo)
      throw new Error("Seed this photographer with an event photo first");
    const created = await createOrder({
      eventId: event.id,
      photoIds: [photo.id],
    });
    if ("error" in created)
      throw new Error("Could not create a simulator order");
    orderId = created.result.orderId;
    amountPaise = created.result.amountPaise;
    expiresAt = created.result.expiresAt;
  }
  if (!orderId || amountPaise === undefined || !expiresAt)
    throw new Error("Could not prepare a simulator order");
  const simulationOrderId: string = orderId!;
  const previouslyUsedUtr = demoCase === "duplicate"
    ? await simulatorRepo.findPreviouslyUsedDemoUtr(photographer.id)
    : null;

  const bank: DemoBank = photographer.bankCode === "DEMO_A" ? "a" : "b";
  const transactionTime =
    demoCase === "late" ? new Date(expiresAt.getTime() + 6000) : new Date();
  const rawEmail = await makeDemoEmail({
    from:
      demoCase === "fake-sender"
        ? "fraud@unknown.example.test"
        : `alerts@bank-${bank}.example.test`,
    inboxAddress: photographer.inboxAddress,
    receiverUpiId:
      demoCase === "wrong-receiver"
        ? `${photographer.upiId}.wrong`
        : photographer.upiId,
    bank,
    amountPaise: demoCase === "wrong-amount" ? amountPaise + 1000 : amountPaise,
    utr: previouslyUsedUtr?.utr ?? `DEMO${nanoid(12).toUpperCase()}`,
    txnTime: transactionTime,
    signed: demoCase !== "fake-sender",
  });
  let paymentId: string;
  if (demoCase === "fake-sender") {
    paymentId = await simulatorRepo.createRejectedAudit(photographer.id, simulationOrderId, rawEmail);
  } else if (demoCase === "duplicate") {
    if (previouslyUsedUtr?.utr) {
      paymentId = await processEmail(rawEmail, photographer.inboxAddress, simulationOrderId);
    } else {
      const duplicate = await simulatorRepo.createDuplicateAuditForOrder({
        photographerId: photographer.id,
        orderId: simulationOrderId,
        amountPaise,
        txnTime: transactionTime,
        rawEmail,
      });
      paymentId = duplicate.id;
    }
  } else if (demoCase === "late") {
    paymentId = await simulateLate(photographer.inboxAddress, simulationOrderId, rawEmail);
    await markSimulationOrderExpired(simulationOrderId);
  } else {
    paymentId = await processEmail(rawEmail, photographer.inboxAddress, simulationOrderId);
    if (demoCase === "wrong-amount" || demoCase === "wrong-receiver")
      await markSimulationOrderPending(simulationOrderId);
  }
  const result = await simulatorRepo.readSimulationResult({
    photographerId,
    orderId: simulationOrderId,
    paymentId,
  });
  return {
    photographerId,
    photographerName: photographer.name,
    orderId: simulationOrderId,
    paymentId,
    case: demoCase,
    ...result,
    previousPaymentStatus,
  };
}

async function processEmail(rawEmail: string, inboxAddress: string, orderId: string) {
  const payment = await acceptIncomingEmail(rawEmail, inboxAddress, orderId);
  await processIncomingEmail(payment.id, rawEmail, inboxAddress);
  return payment.id;
}

async function markSimulationOrderPending(orderId: string) {
  await simulatorRepo.restorePendingOrder(orderId);
}

async function markSimulationOrderExpired(orderId: string) {
  await simulatorRepo.expireOrder(orderId);
}

async function simulateLate(inboxAddress: string, orderId: string, rawEmail: string) {
  const existing = await simulatorRepo.findOrderPayment(orderId);
  if (!existing) return processEmail(rawEmail, inboxAddress, orderId);
  const audit = await simulatorRepo.createLateAudit(existing.id, rawEmail);
  return audit.id;
}
