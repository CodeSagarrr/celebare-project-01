import { db } from "@/src/shared/db";
import { OrderStatus } from "@/src/app/generated/prisma/enums";

export function findDemoPhotographer(photographerId: "photo-asha" | "photo-rohan") {
  return db.photographer.findFirst({
    where: { id: photographerId },
    select: {
      id: true,
      name: true,
      upiId: true,
      inboxAddress: true,
      bankCode: true,
      events: {
        where: { photos: { some: {} } },
        orderBy: { name: "asc" },
        take: 1,
        select: { id: true, photos: { take: 1, select: { id: true } } },
      },
    },
  });
}

export function findLatestPendingOrder(photographerId: string) {
  return db.order.findFirst({
    where: {
      photographerId,
      status: OrderStatus.PENDING,
      expiresAt: { gt: new Date() },
    },
    orderBy: { createdAt: "desc" },
    select: { id: true, photographerId: true, amountPaise: true, expiresAt: true },
  });
}

export function findLatestPendingOrderWithoutPayment(photographerId: string) {
  return db.order.findFirst({
    where: {
      photographerId,
      status: OrderStatus.PENDING,
      expiresAt: { gt: new Date() },
      payment: null,
    },
    orderBy: { createdAt: "desc" },
    select: { id: true, photographerId: true, amountPaise: true, expiresAt: true },
  });
}

export function findPreviouslyUsedDemoUtr(photographerId: string) {
  return db.payment.findFirst({
    where: {
      photographerId,
      status: "MATCHED",
      utr: { not: null },
    },
    orderBy: { receivedAt: "desc" },
    select: { utr: true },
  });
}

export async function readSimulationResult(input: {
  photographerId: string;
  orderId: string;
  paymentId: string;
}) {
  const [order, payment] = await Promise.all([
    db.order.findFirst({ where: { id: input.orderId, photographerId: input.photographerId }, select: { status: true } }),
    db.payment.findFirst({
      where: { id: input.paymentId, photographerId: input.photographerId },
      select: { status: true, reason: true },
    }),
  ]);
  return { orderStatus: order?.status ?? null, paymentStatus: payment?.status ?? null, paymentReason: payment?.reason ?? null };
}

export async function findOrderPayment(orderId: string) {
  return db.payment.findUnique({ where: { orderId }, select: { id: true, utr: true } });
}

export async function createRejectedAudit(photographerId: string, orderId: string, rawEmail: string) {
  const payment = await db.payment.create({
    data: {
      rawEmail,
      status: "REJECTED",
      reason: "Sender domain is not allowlisted",
      photographerId,
      orderId,
    },
    select: { id: true },
  });
  return payment.id;
}

export async function resetSimulationPayment(paymentId: string, rawEmail: string, orderId: string) {
  return db.payment.update({
    where: { id: paymentId },
    data: {
      utr: null,
      status: "REJECTED",
      reason: "Processing",
      rawEmail,
      orderId,
    },
  });
}

export async function createDuplicateAudit(existingPaymentId: string, rawEmail: string, orderId: string) {
  const source = await db.payment.findUniqueOrThrow({ where: { id: existingPaymentId } });
  const audit = await db.payment.create({
    data: {
      rawEmail,
      status: "DUPLICATE",
      reason: "UTR was already used",
      photographerId: source.photographerId,
      amountPaise: source.amountPaise,
      txnTime: source.txnTime,
    },
  });
  await db.order.update({ where: { id: orderId }, data: { status: "PENDING", paidAt: null } });
  return { paymentId: audit.id, previousStatus: source.status };
}

export async function createDuplicateAuditForOrder(input: {
  photographerId: string;
  orderId: string;
  amountPaise: number;
  txnTime: Date;
  rawEmail: string;
}) {
  return db.payment.create({
    data: {
      rawEmail: input.rawEmail,
      status: "DUPLICATE",
      reason: "UTR was already used",
      photographerId: input.photographerId,
      orderId: input.orderId,
      amountPaise: input.amountPaise,
      txnTime: input.txnTime,
    },
    select: { id: true },
  });
}

export async function createLateAudit(existingPaymentId: string, rawEmail: string) {
  const source = await db.payment.findUniqueOrThrow({ where: { id: existingPaymentId } });
  return db.payment.create({
    data: {
      rawEmail,
      status: "LATE",
      reason: "Transaction arrived after order expiry",
      photographerId: source.photographerId,
      amountPaise: source.amountPaise,
      txnTime: source.txnTime,
    },
    select: { id: true },
  });
}

export function restorePendingOrder(orderId: string) {
  return db.order.update({ where: { id: orderId }, data: { status: "PENDING", paidAt: null } });
}

export function expireOrder(orderId: string) {
  return db.order.update({ where: { id: orderId }, data: { status: "EXPIRED", paidAt: null } });
}

export function readPaymentStatus(photographerId: string, paymentId: string) {
  return db.payment.findFirst({ where: { id: paymentId, photographerId }, select: { status: true } });
}
