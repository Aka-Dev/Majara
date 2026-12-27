import {
  DEFAULT_EMAIL_DESIGN,
  type EmailDesignConfig,
  type FinalJobDigest,
  type FinalJobPick,
} from "../schemas.js";
import { escapeTelegramHtml, type TelegramRenderOptions } from "./telegram.js";

const DEFAULT_MAX_CHUNK_LENGTH = 4_000;

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function escapeHrefAttr(url: string): string {
  return url.replace(/&/g, "&amp;").replace(/"/g, "&quot;");
}

function formatDateLabel(isoString: string): string {
  return new Date(isoString).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

function sanitizeHexColor(hex: string): string {
  return /^#[0-9a-fA-F]{6}$/.test(hex) ? hex : "#059669";
}

export function buildJobDigestSubject(
  digest: FinalJobDigest,
  design: EmailDesignConfig = DEFAULT_EMAIL_DESIGN,
): string {
  const dateLabel = formatDateLabel(digest.generatedAt);
  return `${design.newsletterTitle} — ${digest.picks.length} Matched Jobs (${dateLabel})`;
}

function renderJobCardHtml(
  pick: FinalJobPick,
  index: number,
  design: EmailDesignConfig,
): string {
  const accent = sanitizeHexColor(design.accentColor);
  const safeRole = escapeHtml(pick.roleTitle);
  const safeCompany = escapeHtml(pick.companyName);
  const safeLocation = escapeHtml(pick.cityAndWorkMode);
  const safeContract = escapeHtml(pick.contractType);
  const safeEmployerBadge = escapeHtml(pick.employerTypeBadge);
  const safeComp = escapeHtml(pick.compensationHint);
  const safeUrl = escapeHtml(pick.resource.url);
  const safeSource = escapeHtml(pick.resource.sourceName);
  const safeWhy = escapeHtml(pick.whyItFitsYou);

  const scoreBadge = design.showScores
    ? `<span style="display:inline-block;background-color:#ecfdf5;color:#065f46;font-size:11px;font-weight:700;padding:4px 10px;border-radius:999px;margin-left:6px;">
        Match ${pick.matchScore}/100
      </span>`
    : "";

  const matchedSkillsHtml =
    pick.matchedSkills.length > 0
      ? `<div style="margin-bottom:10px;">
          ${pick.matchedSkills
            .map(
              (skill) =>
                `<span style="display:inline-block;background-color:#ecfdf5;color:#047857;border:1px solid #a7f3d0;font-size:12px;font-weight:600;padding:3px 9px;border-radius:999px;margin:0 6px 6px 0;">✓ ${escapeHtml(skill)}</span>`,
            )
            .join("")}
        </div>`
      : "";

  const watchoutsHtml =
    pick.watchouts.length > 0
      ? `<div style="margin-bottom:12px;">
          ${pick.watchouts
            .map(
              (w) =>
                `<span style="display:inline-block;background-color:#fffbeb;color:#92400e;border:1px solid #fde68a;font-size:12px;padding:3px 9px;border-radius:999px;margin:0 6px 6px 0;">⚠ ${escapeHtml(w)}</span>`,
            )
            .join("")}
        </div>`
      : "";

  const arabicBlockHtml = pick.localized
    ? `<tr>
        <td style="padding-top:12px;">
          <div dir="rtl" lang="ar" style="background-color:#f8fafc;border-right:3px solid ${accent};padding:12px 14px;border-radius:6px 0 0 6px;text-align:right;font-family:'Segoe UI',Tahoma,'Noto Sans Arabic',Arial,sans-serif;">
            <div style="color:#0f172a;font-size:12px;font-weight:700;margin-bottom:6px;">
              الشرح والملاءمة بالعربية
            </div>
            <p style="margin:0 0 8px 0;color:#1e293b;font-size:14px;line-height:1.7;">
              ${escapeHtml(pick.localized.summaryAr)}
            </p>
            <p style="margin:0;color:#334155;font-size:13px;line-height:1.65;">
              <strong>نصيحة الوكيل:</strong> ${escapeHtml(pick.localized.fitAndAdviceAr)}
            </p>
          </div>
        </td>
      </tr>`
    : "";

  return `
    <tr>
      <td style="padding:0 0 20px 0;">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:#ffffff;border:1px solid #e2e8f0;border-radius:12px;">
          <tr>
            <td style="padding:22px 24px;">
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
                <tr>
                  <td style="padding-bottom:10px;">
                    <span style="display:inline-block;background-color:#f1f5f9;color:${accent};font-size:11px;font-weight:700;letter-spacing:0.4px;text-transform:uppercase;padding:4px 10px;border-radius:999px;">
                      #${index + 1} &middot; ${safeEmployerBadge}
                    </span>
                    ${scoreBadge}
                  </td>
                </tr>
                <tr>
                  <td style="padding-bottom:4px;">
                    <a href="${safeUrl}" target="_blank" rel="noopener noreferrer" style="color:#0f172a;font-size:19px;font-weight:700;line-height:1.35;text-decoration:none;">
                      ${safeRole}
                    </a>
                  </td>
                </tr>
                <tr>
                  <td style="padding-bottom:12px;color:#475569;font-size:13px;font-weight:500;">
                    ${safeCompany} &middot; ${safeLocation} &middot; ${safeContract} &middot; ${safeComp} &middot; <span style="color:#64748b;">${safeSource}</span>
                  </td>
                </tr>
                <tr>
                  <td>
                    ${matchedSkillsHtml}
                    ${watchoutsHtml}
                  </td>
                </tr>
                <tr>
                  <td style="background-color:#f8fafc;border-left:3px solid ${accent};padding:10px 14px;border-radius:0 6px 6px 0;">
                    <span style="color:#0f172a;font-size:13px;font-weight:700;">Why it fits you:</span>
                    <span style="color:#334155;font-size:13px;line-height:1.55;"> ${safeWhy}</span>
                  </td>
                </tr>
                ${arabicBlockHtml}
                <tr>
                  <td style="padding-top:16px;">
                    <a href="${safeUrl}" target="_blank" rel="noopener noreferrer" style="display:inline-block;background-color:${accent};color:#ffffff;font-size:13px;font-weight:600;text-decoration:none;padding:9px 16px;border-radius:6px;">
                      Voir l'offre / Apply &rarr;
                    </a>
                  </td>
                </tr>
              </table>
            </td>
          </tr>
        </table>
      </td>
    </tr>`;
}

export function renderJobDigestHtml(
  digest: FinalJobDigest,
  design: EmailDesignConfig = DEFAULT_EMAIL_DESIGN,
): string {
  const accent = sanitizeHexColor(design.accentColor);
  const dateLabel = escapeHtml(formatDateLabel(digest.generatedAt));
  const safeTitle = escapeHtml(design.newsletterTitle);
  const safeSubtitle = escapeHtml(design.subtitlePrefix);
  const safeIntro = escapeHtml(digest.intro);
  const cardsHtml = digest.picks.map((pick, idx) => renderJobCardHtml(pick, idx, design)).join("\n");

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${safeTitle} — ${dateLabel}</title>
</head>
<body style="margin:0;padding:0;background-color:#f1f5f9;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:#f1f5f9;padding:28px 12px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:640px;">
          <tr>
            <td style="background-color:#0f172a;border-top:4px solid ${accent};border-radius:14px;padding:28px 28px 24px 28px;color:#ffffff;">
              <div style="font-size:12px;font-weight:700;letter-spacing:1px;text-transform:uppercase;color:${accent};filter:brightness(1.4);margin-bottom:8px;">
                ${safeSubtitle} &middot; Market: ${escapeHtml(digest.market)} &middot; ${dateLabel}
              </div>
              <h1 style="margin:0 0 12px 0;font-size:26px;line-height:1.25;color:#ffffff;">
                ${safeTitle}
              </h1>
              <p style="margin:0;font-size:15px;line-height:1.6;color:#cbd5e1;">
                ${safeIntro}
              </p>
            </td>
          </tr>
          <tr>
            <td style="height:20px;"></td>
          </tr>
          ${cardsHtml}
          <tr>
            <td style="text-align:center;padding:12px 16px 24px 16px;color:#64748b;font-size:12px;line-height:1.6;">
              Curated automatically by Majara · ماجَرى (${escapeHtml(digest.market)} Job Radar).<br />
              ${digest.picks.length} high-signal offers &middot; Zero duplicate alerts.
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

export function renderJobDigestText(
  digest: FinalJobDigest,
  design: EmailDesignConfig = DEFAULT_EMAIL_DESIGN,
): string {
  const dateLabel = formatDateLabel(digest.generatedAt);
  const lines: string[] = [
    `${design.newsletterTitle.toUpperCase()} (${digest.market} · ${dateLabel})`,
    "=".repeat(48),
    "",
    digest.intro,
    "",
  ];

  digest.picks.forEach((pick, idx) => {
    lines.push(
      `${idx + 1}. [${pick.matchScore}/100 | ${pick.employerTypeBadge}] ${pick.roleTitle} — ${pick.companyName}`,
    );
    lines.push(`   ${pick.cityAndWorkMode} | ${pick.contractType} | ${pick.compensationHint}`);
    lines.push(`   Source: ${pick.resource.sourceName} | Link: ${pick.resource.url}`);
    if (pick.matchedSkills.length > 0) {
      lines.push(`   Matched: ${pick.matchedSkills.join(", ")}`);
    }
    if (pick.watchouts.length > 0) {
      lines.push(`   Watchouts: ${pick.watchouts.join("; ")}`);
    }
    lines.push(`   Why it fits: ${pick.whyItFitsYou}`);
    if (pick.localized) {
      lines.push(`   الشرح بالعربية: ${pick.localized.summaryAr}`);
      lines.push(`   نصيحة الوكيل: ${pick.localized.fitAndAdviceAr}`);
    }
    lines.push("");
  });

  return lines.join("\n");
}

function renderJobTelegramPick(
  pick: FinalJobPick,
  index: number,
  expandableArabic: boolean,
): string {
  const safeRole = escapeTelegramHtml(pick.roleTitle);
  const safeCompany = escapeTelegramHtml(pick.companyName);
  const safeLocation = escapeTelegramHtml(pick.cityAndWorkMode);
  const safeContract = escapeTelegramHtml(pick.contractType);
  const safeEmployer = escapeTelegramHtml(pick.employerTypeBadge);
  const safeUrl = escapeHrefAttr(pick.resource.url);
  const safeWhy = escapeTelegramHtml(pick.whyItFitsYou);

  const lines: string[] = [
    `<b>${index + 1}. <a href="${safeUrl}">${safeRole}</a> — ${safeCompany}</b>`,
    `<i>Match ${pick.matchScore}/100 · ${safeLocation} · ${safeContract} · ${safeEmployer}</i>`,
  ];

  if (pick.matchedSkills.length > 0) {
    lines.push(`✅ ${pick.matchedSkills.map(escapeTelegramHtml).join(" · ")}`);
  }
  if (pick.watchouts.length > 0) {
    lines.push(`⚠️ ${pick.watchouts.map(escapeTelegramHtml).join(" · ")}`);
  }
  lines.push(`<b>Fit:</b> ${safeWhy}`);

  if (pick.localized) {
    const arContent = [
      `<b>الشرح والملاءمة بالعربية:</b>`,
      escapeTelegramHtml(pick.localized.summaryAr),
      `<b>نصيحة الوكيل:</b> ${escapeTelegramHtml(pick.localized.fitAndAdviceAr)}`,
    ].join("\n");
    lines.push(
      expandableArabic
        ? `<blockquote expandable>${arContent}</blockquote>`
        : `<blockquote>${arContent}</blockquote>`,
    );
  }

  return lines.join("\n");
}

export function renderJobTelegramMessages(
  digest: FinalJobDigest,
  options: TelegramRenderOptions & { expandableArabic?: boolean } = {},
): string[] {
  const title = options.newsletterTitle ?? "Majara Job Radar";
  const maxChunkLength = options.maxChunkLength ?? DEFAULT_MAX_CHUNK_LENGTH;
  const expandableArabic = options.expandableArabic ?? true;
  const dateLabel = escapeTelegramHtml(formatDateLabel(digest.generatedAt));

  const header = [
    `<b>${escapeTelegramHtml(title)} (${escapeTelegramHtml(digest.market)})</b> — ${dateLabel}`,
    "",
    escapeTelegramHtml(digest.intro),
  ].join("\n");

  const blocks = digest.picks.map((pick, idx) =>
    renderJobTelegramPick(pick, idx, expandableArabic),
  );

  const messages: string[] = [];
  let current = header;

  for (const block of blocks) {
    const candidate = `${current}\n\n${block}`;
    if (candidate.length <= maxChunkLength) {
      current = candidate;
      continue;
    }
    if (current.length > 0) {
      messages.push(current);
    }
    if (block.length > maxChunkLength) {
      messages.push(`${block.slice(0, maxChunkLength - 3)}...`);
      current = "";
    } else {
      current = block;
    }
  }

  if (current.length > 0) {
    messages.push(current);
  }

  return messages;
}

export const SAMPLE_JOB_DIGEST: FinalJobDigest = {
  kind: "jobs",
  market: "MA",
  generatedAt: "2026-12-26T08:00:00.000Z",
  intro:
    "Today's Moroccan tech radar surfaced 2 high-match engineering roles in Casablanca and Rabat offering hybrid flexibility and modern TypeScript/AI stacks.",
  picks: [
    {
      id: "sample-ma-job-1",
      matchScore: 92,
      roleTitle: "Senior Full-Stack Engineer (TypeScript / Next.js / AI)",
      companyName: "Atlas FinTech Labs",
      cityAndWorkMode: "Casablanca (CFC) · Hybride (3j télétravail)",
      contractType: "CDI",
      employerTypeBadge: "Client Final",
      compensationHint: "Not disclosed",
      matchedSkills: ["TypeScript", "Next.js", "PostgreSQL", "AI Agents"],
      watchouts: ["Salary band not published — clarify during screening"],
      whyItFitsYou:
        "Direct product engineering role at a Casablanca final client matching your exact Next.js + Postgres + AI stack with strong hybrid flexibility.",
      localized: {
        summaryAr:
          "منصب مهندس Full-Stack لدى شركة منتج (Client Final) بالدار البيضاء لبناء منصات ويب باستخدام TypeScript وNext.js وPostgreSQL مع دمج خصائص AI Agents، بنظام عمل هجين (3 أيام عن بُعد).",
        fitAndAdviceAr:
          "تطابق قوي مع مهاراتك الأساسية؛ تأكد في المقابلة الأولى من نطاق الراتب وتفاصيل فريق الهندسة.",
      },
      triageScore: 90,
      resource: {
        id: "sample-ma-job-1",
        title: "Senior Full-Stack Engineer (TypeScript / Next.js / AI) — Atlas FinTech Labs",
        url: "https://www.rekrute.com/offre-emploi-sample-1.html",
        sourceName: "ReKrute.com",
        sourceType: "job",
        publishedAt: "2026-12-26T07:00:00.000Z",
        jobMeta: {
          market: "MA",
          companyName: "Atlas FinTech Labs",
          city: "Casablanca",
          workMode: "hybrid",
          contractType: "CDI",
          employerType: "final_client",
        },
      },
    },
  ],
};
