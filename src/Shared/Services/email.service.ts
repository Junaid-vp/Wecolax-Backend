import { Resend } from "resend";
import { env } from "../Config/env.js";
import { SITE_NAME, SITE_TAGLINE } from "../Utils/constants.js";
import { logger } from "../Utils/logger.js";

let resendClient: Resend | null = null;

function getResend(): Resend | null {
  if (!env.RESEND_API_KEY) {
    return null;
  }
  if (!resendClient) {
    resendClient = new Resend(env.RESEND_API_KEY);
  }
  return resendClient;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function emailTemplate(heading: string, bodyHtml: string): string {
  return `
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${escapeHtml(heading)}</title>
</head>
<body style="margin:0;padding:0;background-color:#000000;font-family:'Helvetica Neue',Helvetica,Arial,sans-serif;">
  <table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="background-color:#000000;">
    <tr>
      <td align="center" style="padding:40px 20px;">
        <table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="max-width:560px;">
          <tr>
            <td style="padding-bottom:32px;border-bottom:1px solid #222222; text-align: left;">
              <table role="presentation" cellpadding="0" cellspacing="0" style="margin: 0;">
                <tr>
                  <td style="padding-right: 12px; vertical-align: middle;">
                    <img src="https://wecolax.com/icon-square.png" alt="${SITE_NAME}" height="32" style="display:block;border:0;outline:none;text-decoration:none;" />
                  </td>
                  <td style="vertical-align: middle;">
                    <span style="font-size:24px;font-weight:800;color:#ffffff;letter-spacing:-0.5px;font-family:'Helvetica Neue',Helvetica,Arial,sans-serif;">${SITE_NAME}</span>
                  </td>
                </tr>
              </table>
            </td>
          </tr>
          <tr>
            <td style="padding:40px 0 16px 0;">
              <h1 style="margin:0;font-size:28px;font-weight:700;color:#ffffff;letter-spacing:-0.5px;line-height:1.3;">
                ${escapeHtml(heading)}
              </h1>
            </td>
          </tr>
          <tr>
            <td style="padding-bottom:32px;font-size:16px;line-height:1.7;color:#a0a0a0;">
              ${bodyHtml}
            </td>
          </tr>
          <tr>
            <td style="padding-top:32px;border-top:1px solid #222222;">
              <p style="margin:0;font-size:13px;color:#555555;line-height:1.6;">
                ${SITE_NAME} · ${SITE_TAGLINE}<br/>
                You're receiving this because you signed up for early access.
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

async function sendEmail(
  to: string,
  subject: string,
  heading: string,
  bodyHtml: string
): Promise<{ success: boolean; error?: string }> {
  const client = getResend();
  if (!client) {
    logger.error("RESEND_API_KEY is not configured");
    return { success: false, error: "Email service is not configured" };
  }

  try {
    await client.emails.send({
      from: `${SITE_NAME} <${env.RESEND_FROM_EMAIL}>`,
      to,
      subject,
      html: emailTemplate(heading, bodyHtml),
    });
    return { success: true };
  } catch (err) {
    logger.error({ err, subject }, "Failed to send email");
    return { success: false, error: "Failed to send email" };
  }
}

export async function sendBusinessConfirmationEmail(
  email: string,
  businessName: string
): Promise<{ success: boolean; error?: string }> {
  return sendEmail(
    email,
    `Welcome to ${SITE_NAME} — You're on the early-access list!`,
    "You're on the early-access list!",
    `
      <p style="color:#ffffff;font-size:16px;margin:0 0 16px 0;">
        Hey <strong>${escapeHtml(businessName)}</strong>,
      </p>
      <p>
        Thanks for joining our early business community. We're building something that makes finding content creators effortless — no more scrolling through hundreds of profiles.
      </p>
      <p>
        We'll reach out personally when we're ready to onboard our first businesses. In the meantime, sit tight — you're in.
      </p>
      <p style="color:#ffffff;margin-top:24px;">
        — The ${SITE_NAME} Team
      </p>
    `
  );
}

export async function sendCreatorConfirmationEmail(
  email: string,
  fullName: string
): Promise<{ success: boolean; error?: string }> {
  return sendEmail(
    email,
    `Welcome to ${SITE_NAME} — You're in the creator community!`,
    "You're in the creator community!",
    `
      <p style="color:#ffffff;font-size:16px;margin:0 0 16px 0;">
        Hey <strong>${escapeHtml(fullName)}</strong>,
      </p>
      <p>
        Thanks for joining our early creator community. We're building a platform where real paid opportunities come to you — no more chasing clients.
      </p>
      <p>
        We'll contact you when we're ready for launch. You'll be among the first creators to receive opportunities.
      </p>
      <p style="color:#ffffff;margin-top:24px;">
        — The ${SITE_NAME} Team
      </p>
    `
  );
}

export async function sendOtpEmail(
  email: string,
  code: string
): Promise<{ success: boolean; error?: string }> {
  return sendEmail(
    email,
    `${code} is your ${SITE_NAME} verification code`,
    "Verify your email",
    `
      <p style="color:#ffffff;font-size:16px;margin:0 0 24px 0;">
        Your one-time verification code is:
      </p>
      <div style="background-color:#111111; border: 1px solid #333333; border-radius:12px; padding:32px; text-align:center; margin-bottom: 24px; box-shadow: 0 4px 20px rgba(0,0,0,0.5);">
        <p style="font-size:42px; font-weight:800; letter-spacing:8px; color:#ffffff; margin:0; line-height: 1; user-select: all; -webkit-user-select: all;">
          ${escapeHtml(code)}
        </p>
      </div>
      <p style="font-size:14px; color:#888888; margin:0;">
        This code will expire in 10 minutes. If you didn't request this, you can safely ignore this email.
      </p>
    `
  );
}

export async function sendLoginOtpEmail(
  email: string,
  code: string
): Promise<{ success: boolean; error?: string }> {
  return sendEmail(
    email,
    `${code} is your ${SITE_NAME} login code`,
    "Sign in to WeColax",
    `
      <p style="color:#ffffff;font-size:16px;margin:0 0 24px 0;">
        Use this one-time code to sign in to your ${SITE_NAME} dashboard:
      </p>
      <div style="background-color:#111111; border: 1px solid #333333; border-radius:12px; padding:32px; text-align:center; margin-bottom: 24px; box-shadow: 0 4px 20px rgba(0,0,0,0.5);">
        <p style="font-size:42px; font-weight:800; letter-spacing:8px; color:#ffffff; margin:0; line-height: 1; user-select: all; -webkit-user-select: all;">
          ${escapeHtml(code)}
        </p>
      </div>
      <p style="font-size:14px; color:#888888; margin:0;">
        This code will expire in 10 minutes. If you didn't request this login, you can safely ignore this email.
      </p>
    `
  );
}

export async function sendDeliveryApprovalReceiptEmail(input: {
  email: string;
  businessName: string;
  projectTitle: string;
  creatorName: string;
  version: number;
  amountLabel: string;
  approvedAtIso: string;
  proofHash: string;
}): Promise<{ success: boolean; error?: string }> {
  return sendEmail(
    input.email,
    `Approval Receipt — ${input.projectTitle} (v${input.version})`,
    "Delivery Approved & Unlocked",
    `
      <p style="color:#ffffff;font-size:16px;margin:0 0 16px 0;">
        Hi <strong>${escapeHtml(input.businessName)}</strong>,
      </p>
      <p>
        This email confirms you explicitly approved deliverable <strong>v${input.version}</strong> for
        <strong>${escapeHtml(input.projectTitle)}</strong> by <strong>${escapeHtml(input.creatorName)}</strong>.
      </p>
      <div style="background-color:#111111;border:1px solid #2b2b2b;border-radius:12px;padding:18px;margin:20px 0;color:#d4d4d4;font-size:14px;line-height:1.7;">
        <div><strong>Amount Released Queue:</strong> ${escapeHtml(input.amountLabel)}</div>
        <div><strong>Approved At (UTC):</strong> ${escapeHtml(input.approvedAtIso)}</div>
        <div><strong>Verification Proof (SHA-256):</strong> <code style="color:#ffffff;word-break:break-all;">${escapeHtml(input.proofHash)}</code></div>
      </div>
      <p style="font-size:14px;color:#888888;">
        Original high-resolution deliverable links and vault downloads are now unlocked in your WeColax workspace.
      </p>
    `
  );
}
