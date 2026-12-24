import crypto from "crypto";
import type { Prisma } from "@prisma/client";
import Razorpay from "razorpay";
import { env } from "../../Shared/Config/env.js";
import { prisma } from "../../Shared/Lib/prisma.js";
import { redis } from "../../Shared/Lib/redis.js";
import { logger } from "../../Shared/Utils/logger.js";
import { formatInrFromPaise } from "../Constants/terms.js";
import { broadcastConversationEvent, createSystemMessageTx } from "../Utils/systemEvents.js";
import { holdRouteTransferForPayment } from "./routePayout.service.js";

let razorpayInstance: Razorpay | null = null;

function getRazorpayClient(): Razorpay | null {
  if (!env.RAZORPAY_KEY_ID || !env.RAZORPAY_KEY_SECRET) {
    return null;
  }
  if (!razorpayInstance) {
    razorpayInstance = new Razorpay({
      key_id: env.RAZORPAY_KEY_ID,
      key_secret: env.RAZORPAY_KEY_SECRET,
    });
  }
  return razorpayInstance;
}

async function withPaymentLock<T>(
  agreementId: string,
  fn: () => Promise<T>
): Promise<{ locked: false } | { locked: true; result: T }> {
  const key = `pay_lock:${agreementId}`;
  if (!redis.isOpen) {
    return { locked: true, result: await fn() };
  }

  const acquired = await redis.set(key, "1", { NX: true, EX: 15 });
  if (!acquired) {
    return { locked: false };
  }

  try {
    return { locked: true, result: await fn() };
  } finally {
    await redis.del(key).catch(() => undefined);
  }
}

async function markAgreementSecuredTx(params: {
  agreementId: string;
  provider: "RAZORPAY" | "DEMO";
  razorpayOrderId: string;
  razorpayPaymentId: string;
  razorpaySignature?: string | null;
  webhookVerified?: boolean;
  providerRaw?: Prisma.InputJsonValue;
}) {
  const agreement = await prisma.agreement.findUnique({
    where: { id: params.agreementId },
    include: { payment: true },
  });
  if (!agreement) return { status: "not_found" as const };

  if (agreement.payment?.status === "SECURED") {
    return {
      status: "already_secured" as const,
      agreement,
      payment: agreement.payment,
    };
  }

  if (agreement.status !== "BRAND_APPROVED") {
    return {
      status: "bad_request" as const,
      error: `Cannot apply payment to agreement in status ${agreement.status}.`,
    };
  }

  const now = new Date();

  const txResult = await prisma.$transaction(async (tx) => {
    const payment = await tx.escrowPayment.upsert({
      where: { agreementId: agreement.id },
      update: {
        provider: params.provider,
        razorpayOrderId: params.razorpayOrderId,
        razorpayPaymentId: params.razorpayPaymentId,
        razorpaySignature: params.razorpaySignature ?? null,
        webhookVerifiedAt: params.webhookVerified ? now : undefined,
        status: "SECURED",
        paidAt: now,
        providerRaw: params.providerRaw ?? undefined,
      },
      create: {
        agreementId: agreement.id,
        businessId: agreement.businessId,
        creatorId: agreement.creatorId,
        amountPaise: agreement.agreedAmountPaise,
        currency: agreement.currency,
        provider: params.provider,
        razorpayOrderId: params.razorpayOrderId,
        razorpayPaymentId: params.razorpayPaymentId,
        razorpaySignature: params.razorpaySignature ?? null,
        webhookVerifiedAt: params.webhookVerified ? now : null,
        status: "SECURED",
        paidAt: now,
        providerRaw: params.providerRaw ?? undefined,
      },
    });

    const updatedAgreement = await tx.agreement.update({
      where: { id: agreement.id },
      data: { status: "PAYMENT_SECURED" },
      include: { payment: true, project: true },
    });

    await tx.requirement.updateMany({
      where: { id: agreement.requirementId, status: "OPEN" },
      data: { status: "IN_PROGRESS" },
    });

    const amountLabel = formatInrFromPaise(agreement.agreedAmountPaise);
    const message = await createSystemMessageTx(tx, {
      conversationId: agreement.conversationId,
      senderRole: "system",
      senderId: agreement.businessId,
      type: "SYSTEM_PAYMENT",
      content: `Payment Secured (${amountLabel}) via ${params.provider === "DEMO" ? "WeColax Test Secured Mode" : "Razorpay"}. Creator can now run /work-start to review terms and begin!`,
      metadata: {
        event: "PAYMENT_SECURED",
        agreementId: agreement.id,
        paymentId: payment.id,
        amountPaise: agreement.agreedAmountPaise,
        amountLabel,
        provider: params.provider,
      } satisfies Prisma.InputJsonValue,
    });

    return { agreement: updatedAgreement, payment, message };
  });

  await holdRouteTransferForPayment(txResult.payment.id);
  const latestPayment =
    (await prisma.escrowPayment.findUnique({ where: { id: txResult.payment.id } })) ??
    txResult.payment;

  broadcastConversationEvent(
    agreement.conversationId,
    agreement.businessId,
    agreement.creatorId,
    "message:new",
    txResult.message
  );
  broadcastConversationEvent(
    agreement.conversationId,
    agreement.businessId,
    agreement.creatorId,
    "payment:updated",
    {
      conversationId: agreement.conversationId,
      payment: latestPayment,
    }
  );
  broadcastConversationEvent(
    agreement.conversationId,
    agreement.businessId,
    agreement.creatorId,
    "agreement:updated",
    {
      conversationId: agreement.conversationId,
      agreement: txResult.agreement,
    }
  );

  return {
    status: "ok" as const,
    agreement: { ...txResult.agreement, payment: latestPayment },
    payment: latestPayment,
  };
}

export async function createPaymentOrder(businessId: string, agreementId: string) {
  const locked = await withPaymentLock(agreementId, async () => {
    const agreement = await prisma.agreement.findUnique({
      where: { id: agreementId },
      include: { payment: true },
    });

    if (!agreement) return { status: "not_found" as const };
    if (agreement.businessId !== businessId) return { status: "forbidden" as const };

    if (agreement.payment?.status === "SECURED" || agreement.status !== "BRAND_APPROVED") {
      return {
        status: "conflict" as const,
        error:
          agreement.payment?.status === "SECURED"
            ? "Payment is already secured for this agreement."
            : "This agreement cannot accept payment in its current state.",
      };
    }

    const otherFunded = await prisma.agreement.findFirst({
      where: {
        requirementId: agreement.requirementId,
        id: { not: agreement.id },
        status: { in: ["PAYMENT_SECURED", "ACTIVE", "COMPLETED", "DISPUTED"] },
      },
      select: { id: true },
    });
    if (otherFunded) {
      return {
        status: "conflict" as const,
        error: "Another agreement for this requirement is already funded.",
      };
    }

    const useDemoMode = env.PAYMENT_MODE === "demo" || !getRazorpayClient();

    if (useDemoMode) {
      const demoOrderId = `order_demo_${agreement.id}`;
      const payment = await prisma.escrowPayment.upsert({
        where: { agreementId: agreement.id },
        update: {
          amountPaise: agreement.agreedAmountPaise,
          provider: "DEMO",
          razorpayOrderId: demoOrderId,
          status: "ORDER_CREATED",
        },
        create: {
          agreementId: agreement.id,
          businessId: agreement.businessId,
          creatorId: agreement.creatorId,
          amountPaise: agreement.agreedAmountPaise,
          currency: agreement.currency,
          provider: "DEMO",
          razorpayOrderId: demoOrderId,
          status: "ORDER_CREATED",
        },
      });

      return {
        status: "ok" as const,
        order: {
          mode: "demo" as const,
          keyId: null,
          orderId: payment.razorpayOrderId!,
          amountPaise: agreement.agreedAmountPaise,
          currency: agreement.currency,
          agreementId: agreement.id,
        },
      };
    }

    const existingOrder = agreement.payment;
    if (
      existingOrder &&
      existingOrder.status === "ORDER_CREATED" &&
      existingOrder.provider === "RAZORPAY" &&
      existingOrder.amountPaise === agreement.agreedAmountPaise &&
      existingOrder.razorpayOrderId
    ) {
      return {
        status: "ok" as const,
        order: {
          mode: "razorpay" as const,
          keyId: env.RAZORPAY_KEY_ID,
          orderId: existingOrder.razorpayOrderId,
          amountPaise: existingOrder.amountPaise,
          currency: existingOrder.currency,
          agreementId: agreement.id,
        },
      };
    }

    const rzp = getRazorpayClient()!;
    const order = await rzp.orders.create({
      amount: agreement.agreedAmountPaise,
      currency: agreement.currency,
      receipt: `agr_${agreement.id.slice(-28)}`,
      notes: {
        agreementId: agreement.id,
        conversationId: agreement.conversationId,
        businessId: agreement.businessId,
        creatorId: agreement.creatorId,
      },
    });

    await prisma.escrowPayment.upsert({
      where: { agreementId: agreement.id },
      update: {
        amountPaise: agreement.agreedAmountPaise,
        provider: "RAZORPAY",
        razorpayOrderId: order.id,
        status: "ORDER_CREATED",
      },
      create: {
        agreementId: agreement.id,
        businessId: agreement.businessId,
        creatorId: agreement.creatorId,
        amountPaise: agreement.agreedAmountPaise,
        currency: agreement.currency,
        provider: "RAZORPAY",
        razorpayOrderId: order.id,
        status: "ORDER_CREATED",
      },
    });

    return {
      status: "ok" as const,
      order: {
        mode: "razorpay" as const,
        keyId: env.RAZORPAY_KEY_ID,
        orderId: order.id,
        amountPaise: agreement.agreedAmountPaise,
        currency: agreement.currency,
        agreementId: agreement.id,
      },
    };
  });

  if (!locked.locked) {
    return {
      status: "conflict" as const,
      error: "Payment initialization is already in progress. Please wait a moment.",
    };
  }
  return locked.result;
}

export async function verifyRazorpayPayment(
  businessId: string,
  input: {
    agreementId: string;
    razorpayOrderId: string;
    razorpayPaymentId: string;
    razorpaySignature: string;
  }
) {
  const locked = await withPaymentLock(input.agreementId, async () => {
    const agreement = await prisma.agreement.findUnique({
      where: { id: input.agreementId },
      include: { payment: true },
    });

    if (!agreement) return { status: "not_found" as const };
    if (agreement.businessId !== businessId) return { status: "forbidden" as const };
    if (!env.RAZORPAY_KEY_SECRET) {
      return {
        status: "bad_request" as const,
        error: "Razorpay keys are not configured on this server.",
      };
    }

    if (
      agreement.payment?.razorpayOrderId &&
      agreement.payment.razorpayOrderId !== input.razorpayOrderId
    ) {
      return {
        status: "bad_request" as const,
        error: "Order ID mismatch.",
      };
    }

    const expectedSig = crypto
      .createHmac("sha256", env.RAZORPAY_KEY_SECRET)
      .update(`${input.razorpayOrderId}|${input.razorpayPaymentId}`)
      .digest("hex");

    const sigBuf = Buffer.from(input.razorpaySignature);
    const expBuf = Buffer.from(expectedSig);
    if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
      return {
        status: "bad_request" as const,
        error: "Invalid Razorpay payment signature.",
      };
    }

    return markAgreementSecuredTx({
      agreementId: agreement.id,
      provider: "RAZORPAY",
      razorpayOrderId: input.razorpayOrderId,
      razorpayPaymentId: input.razorpayPaymentId,
      razorpaySignature: input.razorpaySignature,
    });
  });

  if (!locked.locked) {
    return {
      status: "conflict" as const,
      error: "Payment verification already in progress.",
    };
  }
  return locked.result;
}

export async function completeDemoPayment(businessId: string, agreementId: string) {
  if (env.PAYMENT_MODE !== "demo") {
    return {
      status: "forbidden" as const,
      error: "Demo payments are disabled in live Razorpay mode.",
    };
  }

  const locked = await withPaymentLock(agreementId, async () => {
    const agreement = await prisma.agreement.findUnique({
      where: { id: agreementId },
      select: { id: true, businessId: true },
    });
    if (!agreement) return { status: "not_found" as const };
    if (agreement.businessId !== businessId) return { status: "forbidden" as const };

    return markAgreementSecuredTx({
      agreementId: agreement.id,
      provider: "DEMO",
      razorpayOrderId: `order_demo_${agreement.id}`,
      razorpayPaymentId: `pay_demo_${crypto.randomBytes(6).toString("hex")}`,
      razorpaySignature: "demo_verified",
    });
  });

  if (!locked.locked) {
    return {
      status: "conflict" as const,
      error: "Payment already in progress.",
    };
  }
  return locked.result;
}

export async function handleRazorpayWebhook(
  rawBody: Buffer,
  signatureHeader?: string
) {
  if (!env.RAZORPAY_WEBHOOK_SECRET) {
    return { status: "unconfigured" as const };
  }
  if (!signatureHeader) {
    return { status: "invalid_signature" as const };
  }

  const expected = crypto
    .createHmac("sha256", env.RAZORPAY_WEBHOOK_SECRET)
    .update(rawBody)
    .digest("hex");

  const sigBuf = Buffer.from(signatureHeader);
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return { status: "invalid_signature" as const };
  }

  let event: {
    event?: string;
    payload?: {
      payment?: {
        entity?: {
          id?: string;
          order_id?: string;
          amount?: number;
          currency?: string;
          notes?: Record<string, string>;
        };
      };
    };
  };

  try {
    event = JSON.parse(rawBody.toString("utf8"));
  } catch {
    return { status: "bad_payload" as const };
  }

  if (event.event === "payment.captured") {
    const entity = event.payload?.payment?.entity;
    const orderId = entity?.order_id;
    const paymentId = entity?.id;

    if (orderId && paymentId) {
      const escrow = await prisma.escrowPayment.findFirst({
        where: {
          OR: [
            { razorpayOrderId: orderId },
            ...(entity?.notes?.agreementId
              ? [{ agreementId: entity.notes.agreementId }]
              : []),
          ],
        },
        select: { agreementId: true, amountPaise: true },
      });

      if (escrow) {
        if (typeof entity?.amount === "number" && entity.amount !== escrow.amountPaise) {
          logger.error(
            { orderId, expected: escrow.amountPaise, actual: entity.amount },
            "Razorpay webhook amount mismatch"
          );
          return { status: "amount_mismatch" as const };
        }

        await markAgreementSecuredTx({
          agreementId: escrow.agreementId,
          provider: "RAZORPAY",
          razorpayOrderId: orderId,
          razorpayPaymentId: paymentId,
          webhookVerified: true,
          providerRaw: event as unknown as Prisma.InputJsonValue,
        });
      }
    }
  }

  return { status: "ok" as const };
}
