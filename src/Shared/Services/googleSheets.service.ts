import { GoogleSpreadsheet } from "google-spreadsheet";
import { JWT } from "google-auth-library";
import { env } from "../Config/env.js";
import { logger } from "../Utils/logger.js";

const SCOPES = [
  "https://www.googleapis.com/auth/spreadsheets",
  "https://www.googleapis.com/auth/drive.file",
];

function resolvePrivateKey(): string {
  if (env.GOOGLE_PRIVATE_KEY_BASE64) {
    return Buffer.from(env.GOOGLE_PRIVATE_KEY_BASE64, "base64").toString("utf8");
  }
  let rawKey = env.GOOGLE_PRIVATE_KEY || "";
  if (
    (rawKey.startsWith('"') && rawKey.endsWith('"')) ||
    (rawKey.startsWith("'") && rawKey.endsWith("'"))
  ) {
    rawKey = rawKey.slice(1, -1);
  }
  return rawKey.replace(/\\n/g, "\n");
}

function createJwtClient(): JWT | null {
  const key = resolvePrivateKey();
  if (!env.GOOGLE_SERVICE_ACCOUNT_EMAIL || !key || !env.GOOGLE_SHEET_ID) {
    return null;
  }
  return new JWT({
    email: env.GOOGLE_SERVICE_ACCOUNT_EMAIL,
    key,
    scopes: SCOPES,
  });
}

function formatCategories(items: string[], otherValue?: string): string {
  return items
    .map((item) => (item.toLowerCase() === "other" ? otherValue || item : item))
    .join(", ");
}

/**
 * Appends a row to the target worksheet, creating the tab or header row if missing.
 */
async function appendToSheet(
  title: string,
  headers: string[],
  row: Record<string, string>
): Promise<void> {
  const jwt = createJwtClient();
  if (!jwt || !env.GOOGLE_SHEET_ID) return;

  try {
    const doc = new GoogleSpreadsheet(env.GOOGLE_SHEET_ID, jwt);
    await doc.loadInfo();

    let sheet = doc.sheetsByTitle[title];
    if (!sheet) {
      sheet = await doc.addSheet({ headerValues: headers, title });
    } else {
      try {
        await sheet.loadHeaderRow();
      } catch {
        await sheet.setHeaderRow(headers);
      }
    }

    await sheet.addRow(row);
  } catch (err) {
    logger.error({ err, sheetTitle: title }, "Failed to append to Google Sheet");
  }
}

export interface BusinessSheetRow {
  businessName: string;
  category: string[];
  categoryOther?: string;
  country: string;
  state: string;
  city: string;
  whatsapp: string;
  email: string;
  feedback?: string;
}

export async function appendToBusinessSheet(data: BusinessSheetRow): Promise<void> {
  await appendToSheet(
    "Business",
    ["Date", "Business Name", "Category", "Country", "State", "City", "WhatsApp", "Email", "Feedback"],
    {
      Date: new Date().toLocaleString("en-IN", { timeZone: "Asia/Kolkata" }),
      "Business Name": data.businessName,
      Category: formatCategories(data.category, data.categoryOther),
      Country: data.country,
      State: data.state,
      City: data.city,
      WhatsApp: data.whatsapp,
      Email: data.email,
      Feedback: data.feedback || "",
    }
  );
}

export interface CreatorSheetRow {
  fullName: string;
  country: string;
  state: string;
  city: string;
  instagramOrPortfolio: string;
  createsContent: string[];
  createsContentOther?: string;
  whatsapp?: string;
  email: string;
  feedback?: string;
}

export async function appendToCreatorSheet(data: CreatorSheetRow): Promise<void> {
  await appendToSheet(
    "Creator",
    ["Date", "Full Name", "Country", "State", "City", "Instagram/Portfolio", "Content Creation", "WhatsApp", "Email", "Feedback"],
    {
      Date: new Date().toLocaleString("en-IN", { timeZone: "Asia/Kolkata" }),
      "Full Name": data.fullName,
      Country: data.country,
      State: data.state,
      City: data.city,
      "Instagram/Portfolio": data.instagramOrPortfolio,
      "Content Creation": formatCategories(data.createsContent, data.createsContentOther),
      WhatsApp: data.whatsapp || "",
      Email: data.email,
      Feedback: data.feedback || "",
    }
  );
}
