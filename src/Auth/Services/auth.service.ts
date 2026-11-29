import jwt, { type SignOptions } from "jsonwebtoken";
import { prisma } from "../../Shared/Lib/prisma.js";
import { env } from "../../Shared/Config/env.js";
import { generateOtp, storeOtp, verifyOtp } from "../../Shared/Services/otp.service.js";
import { sendLoginOtpEmail } from "../../Shared/Services/email.service.js";
import { logger } from "../../Shared/Utils/logger.js";
import type { UserRole } from "../../Shared/Middleware/requireAuth.js";

export interface AuthUser {
  id: string;
  email: string;
  role: UserRole;
  name: string;
  status: string;
  avatarUrl: string | null;
  city: string;
  country: string;
}

async function findAccountsByEmail(email: string): Promise<AuthUser[]> {
  const [business, creator] = await Promise.all([
    prisma.business.findUnique({
      where: { email },
      select: {
        id: true,
        email: true,
        businessName: true,
        status: true,
        logoUrl: true,
        city: true,
        country: true,
      },
    }),
    prisma.creator.findUnique({
      where: { email },
      select: {
        id: true,
        email: true,
        fullName: true,
        status: true,
        profilePhotoUrl: true,
        city: true,
        country: true,
      },
    }),
  ]);

  const accounts: AuthUser[] = [];

  if (business) {
    accounts.push({
      id: business.id,
      email: business.email,
      role: "business",
      name: business.businessName,
      status: business.status,
      avatarUrl: business.logoUrl,
      city: business.city,
      country: business.country,
    });
  }

  if (creator) {
    accounts.push({
      id: creator.id,
      email: creator.email,
      role: "creator",
      name: creator.fullName,
      status: creator.status,
      avatarUrl: creator.profilePhotoUrl,
      city: creator.city,
      country: creator.country,
    });
  }

  return accounts;
}

export async function requestLoginOtp(email: string): Promise<
  | { success: true; availableRoles: UserRole[] }
  | { success: false; status: number; error: string }
> {
  const accounts = await findAccountsByEmail(email);

  if (accounts.length === 0) {
    return {
      success: false,
      status: 404,
      error: "No account found with this email. Please join early access first.",
    };
  }

  const code = generateOtp();
  await storeOtp(email, code, "login");

  const emailRes = await sendLoginOtpEmail(email, code);
  if (!emailRes.success) {
    return {
      success: false,
      status: 500,
      error: "Failed to send login code. Please try again.",
    };
  }

  return {
    success: true,
    availableRoles: accounts.map((acc) => acc.role),
  };
}

export function signAuthToken(payload: {
  id: string;
  email: string;
  role: UserRole;
}): string {
  return jwt.sign(
    {
      sub: payload.id,
      email: payload.email,
      role: payload.role,
    },
    env.ACCESS_TOKEN_KEY,
    {
      expiresIn: env.ACCESS_TOKEN_EXPIRES_IN as SignOptions["expiresIn"],
    }
  );
}

export async function verifyLoginOtpAndSign(
  email: string,
  otpCode: string,
  preferredRole?: UserRole
): Promise<
  | { success: true; user: AuthUser; token: string }
  | { success: false; status: number; error: string }
> {
  const isValid = await verifyOtp(email, otpCode, "login");
  if (!isValid) {
    return {
      success: false,
      status: 400,
      error: "Invalid or expired login code.",
    };
  }

  const accounts = await findAccountsByEmail(email);
  if (accounts.length === 0) {
    return {
      success: false,
      status: 404,
      error: "Account no longer exists.",
    };
  }

  const selected =
    (preferredRole
      ? accounts.find((acc) => acc.role === preferredRole)
      : accounts[0]) || accounts[0];

  const token = signAuthToken({
    id: selected.id,
    email: selected.email,
    role: selected.role,
  });

  return {
    success: true,
    user: selected,
    token,
  };
}

export async function getAuthenticatedUser(
  id: string,
  role: UserRole
): Promise<AuthUser | null> {
  try {
    if (role === "business") {
      const business = await prisma.business.findUnique({
        where: { id },
        select: {
          id: true,
          email: true,
          businessName: true,
          status: true,
          logoUrl: true,
          city: true,
          country: true,
        },
      });
      if (!business) return null;
      return {
        id: business.id,
        email: business.email,
        role: "business",
        name: business.businessName,
        status: business.status,
        avatarUrl: business.logoUrl,
        city: business.city,
        country: business.country,
      };
    }

    const creator = await prisma.creator.findUnique({
      where: { id },
      select: {
        id: true,
        email: true,
        fullName: true,
        status: true,
        profilePhotoUrl: true,
        city: true,
        country: true,
      },
    });
    if (!creator) return null;
    return {
      id: creator.id,
      email: creator.email,
      role: "creator",
      name: creator.fullName,
      status: creator.status,
      avatarUrl: creator.profilePhotoUrl,
      city: creator.city,
      country: creator.country,
    };
  } catch (err) {
    logger.error({ err, id, role }, "Failed to fetch authenticated user");
    return null;
  }
}
