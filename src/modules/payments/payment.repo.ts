import { Prisma } from "@/src/app/generated/prisma/client";
import { OrderStatus, PaymentStatus } from "@/src/app/generated/prisma/enums";
import { db } from "@/src/shared/db";
import { decidePaymentMatch } from "./match-rules";

export type MatchPaymentInput = {
  paymentId: string;
  photographerId: string;
  amountPaise: number;
  utr: string;
  txnTime: Date;
};

type LockedOrder = { id: string; expiresAt: Date };

export async function matchPayment(input: MatchPaymentInput): Promise<PaymentStatus> {
  if (await db.payment.findUnique({ where: { utr: input.utr }, select: { id: true } })) {
    return updateDuplicate(input.paymentId, input);
  }
  try {
    return await db.$transaction(async (tx) => {
      const [order] = await tx.$queryRaw<LockedOrder[]>(Prisma.sql`
        SELECT "id", "expiresAt" FROM "Order"
        WHERE "photographerId" = ${input.photographerId}
          AND "amountPaise" = ${input.amountPaise}
          AND "status" = 'PENDING'
        ORDER BY "createdAt" ASC
        LIMIT 1
        FOR UPDATE
      `);
      const decision = decidePaymentMatch({ duplicateUtr: false, order, txnTime: input.txnTime });
      if (decision === "UNMATCHED") {
        const incoming = await tx.payment.findUnique({
          where: { id: input.paymentId },
          select: { orderId: true },
        });
        const orderId = incoming?.orderId ?? await findUnmatchedOrder(input);
        await tx.payment.update({ where: { id: input.paymentId }, data: { ...paymentFields(input, {
          status: PaymentStatus.UNMATCHED,
          reason: "No matching pending order; refund may be needed",
        }), orderId } });
        return PaymentStatus.UNMATCHED;
      }
      if (!order) throw new Error("Locked order missing");
      if (decision === "LATE") {
        await tx.order.update({ where: { id: order.id }, data: { status: OrderStatus.EXPIRED } });
        await tx.payment.update({ where: { id: input.paymentId }, data: paymentFields(input, {
          status: PaymentStatus.LATE,
          reason: "Transaction arrived after order expiry",
        }) });
        return PaymentStatus.LATE;
      }
      await tx.order.update({ where: { id: order.id }, data: { status: OrderStatus.PAID, paidAt: new Date() } });
      await tx.payment.update({ where: { id: input.paymentId }, data: paymentFields(input, {
        orderId: order.id,
        status: PaymentStatus.MATCHED,
        reason: null,
      }) });
      return PaymentStatus.MATCHED;
    });
  } catch (error) {
    if (!(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== "P2002") throw error;
    return updateDuplicate(input.paymentId, input);
  }
}

function paymentFields(
  input: MatchPaymentInput,
  result: { orderId?: string; status: PaymentStatus; reason: string | null },
) {
  return {
    utr: result.status === PaymentStatus.DUPLICATE ? null : input.utr,
    photographerId: input.photographerId,
    amountPaise: input.amountPaise,
    txnTime: input.txnTime,
    status: result.status,
    reason: result.reason,
    ...(result.orderId ? { orderId: result.orderId } : {}),
  };
}

async function updateDuplicate(paymentId: string, input: MatchPaymentInput) {
  const incoming = await db.payment.findUnique({
    where: { id: paymentId },
    select: { orderId: true },
  });
  await db.payment.update({
    where: { id: paymentId },
    data: {
      utr: null,
      photographerId: input.photographerId,
      amountPaise: input.amountPaise,
      txnTime: input.txnTime,
      status: PaymentStatus.DUPLICATE,
      reason: "UTR was already used",
      orderId: incoming?.orderId ?? await findAvailableDuplicateOrder(input),
    },
  });
  return PaymentStatus.DUPLICATE;
}

async function findAvailableDuplicateOrder(input: MatchPaymentInput) {
  const [sameAmount, anyOrder] = await Promise.all([
    db.order.findFirst({
      where: { photographerId: input.photographerId, amountPaise: input.amountPaise, payment: null },
      orderBy: { createdAt: "desc" },
      select: { id: true },
    }),
    db.order.findFirst({
      where: { photographerId: input.photographerId, payment: null },
      orderBy: { createdAt: "desc" },
      select: { id: true },
    }),
  ]);
  return sameAmount?.id ?? anyOrder?.id ?? null;
}

async function findUnmatchedOrder(input: MatchPaymentInput) {
  const latest = await db.order.findFirst({
    where: { photographerId: input.photographerId, payment: null },
    orderBy: { createdAt: "desc" },
    select: { id: true },
  });
  return latest?.id ?? null;
}

