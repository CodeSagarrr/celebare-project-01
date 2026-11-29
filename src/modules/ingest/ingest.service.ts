import * as ingestRepo from "./ingest.repo";
import { verifyEmail } from "./verify.service";
import { matchPayment } from "@/src/modules/payments/payment.service";
import * as simulatorRepo from "./demo-simulator.repo";

export async function acceptIncomingEmail(rawEmail: string, inboxAddress: string, orderId?: string) {
  return ingestRepo.saveIncomingEmail(rawEmail, inboxAddress, orderId);
}

export async function resetSimulationPayment(paymentId: string, rawEmail: string, orderId: string, inboxAddress: string) {
  await simulatorRepo.resetSimulationPayment(paymentId, rawEmail, orderId);
  await processIncomingEmail(paymentId, rawEmail, inboxAddress);
  return paymentId;
}

export async function processIncomingEmail(
  paymentId: string,
  rawEmail: string,
  inboxAddress: string,
): Promise<void> {
  try {
    const verified = await verifyEmail(rawEmail, inboxAddress);
    await matchPayment({
      paymentId,
      photographerId: verified.photographerId,
      amountPaise: verified.transaction.amountPaise,
      utr: verified.transaction.utr,
      txnTime: verified.transaction.txnTime,
    });
  } catch (error) {
    await ingestRepo.rejectPayment(
      paymentId,
      error instanceof Error ? error.message : "Email verification failed",
    );
  }
}
