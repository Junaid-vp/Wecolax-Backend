import crypto from "crypto";
import Razorpay from "razorpay";
import { env } from "../../Shared/Config/env.js";
import { prisma } from "../../Shared/Lib/prisma.js";
import { logger } from "../../Shared/Utils/logger.js";
import { encryptVaultPayload } from "../Utils/vaultCrypto.js";
import type { CreatorPayoutSetupInput } from "../Validator/project.validator.js";

let razorpayClient: Razorpay | null = null;

export function getRazorpayRouteClient(): Razorpay | null {
  if (!env.RAZORPAY_KEY_ID || !env.RAZORPAY_KEY_SECRET) {
    return null;
  }
  if (!razorpayClient) {
    razorpayClient = new Razorpay({
      key_id: env.RAZORPAY_KEY_ID,
      key_secret: env.RAZORPAY_KEY_SECRET,
    });
  }
  return razorpayClient;
}

export async function getCreatorPayoutSummary(creatorId: string) {
  return prisma.creator.findUnique({
    where: { id: creatorId },
    select: {
      payoutStatus: true,
      razorpayAccountId: true,
      payoutAccountHolderName: true,
      payoutAccountLast4: true,
      payoutIfsc: true,
      payoutPanMasked: true,
      payoutBankName: true,
      payoutUpdatedAt: true,
    },
  });
}

export async function setupCreatorPayoutAccount(
  creatorId: string,
  input: CreatorPayoutSetupInput
) {
  const creator = await prisma.creator.findUnique({
    where: { id: creatorId },
    select: {
      id: true,
      email: true,
      whatsapp: true,
      fullName: true,
      city: true,
      state: true,
      razorpayAccountId: true,
      razorpayProductId: true,
    },
  });

  if (!creator) return { status: "not_found" as const };

  const encryptedVault = encryptVaultPayload({
    accountHolderName: input.accountHolderName,
    accountNumber: input.accountNumber,
    ifscCode: input.ifscCode,
    panNumber: input.panNumber,
    bankName: input.bankName,
  });

  const last4 = input.accountNumber.slice(-4);
  const panMasked = `${input.panNumber.slice(0, 5)}••••${input.panNumber.slice(-1)}`;
  const now = new Date();

  const rzp = getRazorpayRouteClient();
  const useDemo = env.PAYMENT_MODE === "demo" || !rzp;

  let razorpayAccountId = creator.razorpayAccountId;
  let razorpayProductId = creator.razorpayProductId;
  let payoutStatus = "ACTIVE";

  if (useDemo) {
    razorpayAccountId =
      razorpayAccountId || `acc_demo_${creator.id.slice(-14)}`;
    razorpayProductId =
      razorpayProductId || `prd_demo_${creator.id.slice(-10)}`;
    payoutStatus = "ACTIVE";
  } else {
    try {
      const normalizedPhone =
        creator.whatsapp.replace(/[^0-9]/g, "").slice(-10) || "9999999999";

      if (!razorpayAccountId) {
        const account = await rzp.accounts.create({
          email: creator.email,
          phone: normalizedPhone,
          type: "route",
          reference_id: creator.id,
          legal_business_name: input.accountHolderName.slice(0, 200),
          business_type: "individual",
          contact_name: creator.fullName.slice(0, 255),
          legal_info: {
            pan: input.panNumber,
          },
          profile: {
            category: "services",
            subcategory: "professional_services",
            addresses: {
              registered: {
                street1: creator.city || "Main Street",
                street2: creator.state || "India",
                city: creator.city || "Kochi",
                state: creator.state || "Kerala",
                postal_code: "682001",
                country: "IN",
              },
            },
          },
          notes: {
            wecolaxCreatorId: creator.id,
          },
        });
        razorpayAccountId = account.id;
      }

      if (!razorpayProductId) {
        const product = await rzp.products.requestProductConfiguration(
          razorpayAccountId,
          {
            product_name: "route",
            tnc_accepted: true,
          }
        );
        razorpayProductId = product.id;
      }

      const updatedProduct = await rzp.products.edit(
        razorpayAccountId,
        razorpayProductId,
        {
          settlements: {
            account_number: input.accountNumber,
            ifsc_code: input.ifscCode,
            beneficiary_name: input.accountHolderName,
          },
          tnc_accepted: true,
        }
      );

      payoutStatus =
        updatedProduct.activation_status === "activated"
          ? "ACTIVE"
          : "PENDING_KYC";
    } catch (err) {
      logger.error(
        { err, creatorId },
        "Razorpay Route linked account setup failed"
      );
      return {
        status: "provider_error" as const,
        error:
          err instanceof Error
            ? err.message
            : "Razorpay Route account onboarding failed.",
      };
    }
  }

  const updated = await prisma.creator.update({
    where: { id: creator.id },
    data: {
      razorpayAccountId,
      razorpayProductId,
      payoutStatus,
      payoutAccountHolderName: input.accountHolderName,
      payoutAccountLast4: last4,
      payoutIfsc: input.ifscCode,
      payoutPanMasked: panMasked,
      payoutBankName: input.bankName || null,
      payoutEncryptedVault: encryptedVault,
      payoutUpdatedAt: now,
    },
    select: {
      payoutStatus: true,
      razorpayAccountId: true,
      payoutAccountHolderName: true,
      payoutAccountLast4: true,
      payoutIfsc: true,
      payoutPanMasked: true,
      payoutBankName: true,
      payoutUpdatedAt: true,
    },
  });

  return { status: "ok" as const, payout: updated };
}

/**
 * Creates a Razorpay Route on-hold transfer right after payment capture.
 * Funds stay on hold until /approve + clearance or dispute resolution.
 */
export async function holdRouteTransferForPayment(paymentId: string): Promise<void> {
  const payment = await prisma.escrowPayment.findUnique({
    where: { id: paymentId },
    include: {
      agreement: true,
      creator: { select: { id: true, razorpayAccountId: true } },
    },
  });

  if (!payment || payment.status !== "SECURED" || payment.razorpayTransferId) {
    return;
  }

  if (payment.provider === "DEMO") {
    const demoTransferId = `trf_demo_${crypto.randomBytes(6).toString("hex")}`;
    await prisma.escrowPayment.update({
      where: { id: payment.id },
      data: {
        razorpayTransferId: demoTransferId,
        transferError: null,
      },
    });
    return;
  }

  const rzp = getRazorpayRouteClient();
  if (!rzp || !payment.razorpayPaymentId || !payment.creator.razorpayAccountId) {
    if (!payment.creator.razorpayAccountId) {
      await prisma.escrowPayment.update({
        where: { id: payment.id },
        data: {
          transferError:
            "Creator Razorpay Route linked account not configured yet; holding funds in platform account.",
        },
      });
    }
    return;
  }

  try {
    const transferRes = await rzp.payments.transfer(payment.razorpayPaymentId, {
      transfers: [
        {
          account: payment.creator.razorpayAccountId,
          amount: payment.agreement.creatorPayoutPaise,
          currency: payment.currency,
          on_hold: 1,
          notes: {
            agreementId: payment.agreementId,
            creatorId: payment.creatorId,
          },
        },
      ],
    });

    const firstTransfer = transferRes.items?.[0];
    if (firstTransfer?.id) {
      await prisma.escrowPayment.update({
        where: { id: payment.id },
        data: {
          razorpayTransferId: firstTransfer.id,
          transferError: null,
        },
      });
    }
  } catch (err) {
    const msg =
      err instanceof Error ? err.message : "Razorpay Route transfer creation failed";
    logger.error({ err, paymentId }, "Failed to create Route on-hold transfer");
    await prisma.escrowPayment.update({
      where: { id: payment.id },
      data: { transferError: msg.slice(0, 500) },
    });
  }
}

/**
 * Releases an on-hold Razorpay Route transfer to the creator's linked bank.
 */
export async function releaseRouteTransferForPayment(paymentId: string): Promise<{
  ok: boolean;
  error?: string;
}> {
  const payment = await prisma.escrowPayment.findUnique({
    where: { id: paymentId },
  });
  if (!payment) return { ok: false, error: "Payment not found" };

  if (payment.status === "RELEASED") {
    return { ok: true };
  }

  const now = new Date();

  if (payment.provider === "DEMO") {
    await prisma.escrowPayment.update({
      where: { id: payment.id },
      data: {
        status: "RELEASED",
        releasedAt: now,
        transferError: null,
      },
    });
    return { ok: true };
  }

  const rzp = getRazorpayRouteClient();
  if (!rzp) {
    return { ok: false, error: "Razorpay credentials not configured" };
  }

  try {
    if (payment.razorpayTransferId) {
      await rzp.transfers.edit(payment.razorpayTransferId, {
        on_hold: false,
      });
    }
    await prisma.escrowPayment.update({
      where: { id: payment.id },
      data: {
        status: "RELEASED",
        releasedAt: now,
        transferError: null,
      },
    });
    return { ok: true };
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Route transfer release failed";
    logger.error({ err, paymentId }, "Failed to release Route transfer");
    await prisma.escrowPayment.update({
      where: { id: payment.id },
      data: { transferError: msg.slice(0, 500) },
    });
    return { ok: false, error: msg };
  }
}

/**
 * Issues a Razorpay refund to the business (reversing any linked-account transfer).
 */
export async function refundRazorpayPayment(
  paymentId: string,
  reason: string
): Promise<{ ok: boolean; refundId?: string; error?: string }> {
  const payment = await prisma.escrowPayment.findUnique({
    where: { id: paymentId },
  });
  if (!payment) return { ok: false, error: "Payment not found" };

  if (payment.status === "REFUNDED" && payment.razorpayRefundId) {
    return { ok: true, refundId: payment.razorpayRefundId };
  }

  const now = new Date();

  if (payment.provider === "DEMO") {
    const refundId = `rfnd_demo_${crypto.randomBytes(6).toString("hex")}`;
    await prisma.escrowPayment.update({
      where: { id: payment.id },
      data: {
        razorpayRefundId: refundId,
        status: "REFUNDED",
        refundedAt: now,
        refundReason: reason,
        transferError: null,
      },
    });
    return { ok: true, refundId };
  }

  const rzp = getRazorpayRouteClient();
  if (!rzp || !payment.razorpayPaymentId) {
    return {
      ok: false,
      error: "Razorpay credentials or payment ID missing for automated refund.",
    };
  }

  try {
    const refund = await rzp.payments.refund(payment.razorpayPaymentId, {
      amount: payment.amountPaise,
      ...(payment.razorpayTransferId ? { reverse_all: 1 } : {}),
      notes: {
        agreementId: payment.agreementId,
        reason: reason.slice(0, 200),
      },
    });

    await prisma.escrowPayment.update({
      where: { id: payment.id },
      data: {
        razorpayRefundId: refund.id,
        status: "REFUNDED",
        refundedAt: now,
        refundReason: reason,
        transferError: null,
      },
    });

    return { ok: true, refundId: refund.id };
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Razorpay refund failed";
    logger.error({ err, paymentId }, "Failed to refund Razorpay payment");
    await prisma.escrowPayment.update({
      where: { id: payment.id },
      data: { transferError: msg.slice(0, 500) },
    });
    return { ok: false, error: msg };
  }
}
