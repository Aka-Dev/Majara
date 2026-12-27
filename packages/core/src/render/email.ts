import {
  DEFAULT_EMAIL_DESIGN,
  type EmailDesignConfig,
  type FinalNewsletterDigest,
  type FinalNewsletterPick,
} from "../schemas.js";

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function formatDateLabel(isoString: string): string {
  return new Date(isoString).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

function sanitizeHexColor(hex: string): string {
  return /^#[0-9a-fA-F]{6}$/.test(hex) ? hex : DEFAULT_EMAIL_DESIGN.accentColor;
}

export function buildNewsletterSubject(
  digest: FinalNewsletterDigest,
  design: EmailDesignConfig = DEFAULT_EMAIL_DESIGN,
): string {
  const dateLabel = formatDateLabel(digest.generatedAt);
  return `${design.newsletterTitle} — Top ${digest.picks.length} Picks (${dateLabel})`;
}

function formatTimestampLabel(seconds: number): string {
  const hrs = Math.floor(seconds / 3600);
  const mins = Math.floor((seconds % 3600) / 60);
  const secs = Math.floor(seconds % 60);
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
  }
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

function buildTimestampUrl(baseUrl: string, timeSec: number): string {
  try {
    const parsed = new URL(baseUrl);
    parsed.searchParams.set("t", `${Math.max(0, Math.floor(timeSec))}s`);
    return parsed.toString();
  } catch {
    return baseUrl;
  }
}

function renderPickCard(
  pick: FinalNewsletterPick,
  index: number,
  design: EmailDesignConfig,
): string {
  const accent = sanitizeHexColor(design.accentColor);
  const safeTitle = escapeHtml(pick.resource.title);
  const safeUrl = escapeHtml(pick.resource.url);
  const safeSource = escapeHtml(pick.resource.sourceName);
  const safeCategory = escapeHtml(pick.category);
  const safeReadTime = escapeHtml(pick.estimatedReadTime);
  const safeTldr = escapeHtml(pick.tldr);
  const safeWhy = escapeHtml(pick.whyItMatters);

  const metaParts: string[] = [safeSource];
  if (design.showReadTime) {
    metaParts.push(safeReadTime);
  }
  if (pick.resource.communityScore !== undefined) {
    metaParts.push(`${pick.resource.communityScore} HN pts`);
  }

  const scoreBadgeHtml = design.showScores
    ? `<span style="display:inline-block;background-color:#ecfdf5;color:#065f46;font-size:11px;font-weight:700;padding:4px 10px;border-radius:999px;margin-left:6px;">
                      Score ${pick.finalScore}/100
                    </span>`
    : "";

  const bulletsHtml = pick.keyTakeaways
    .map(
      (point) =>
        `<li style="margin:0 0 6px 0;color:#334155;font-size:14px;line-height:1.55;">${escapeHtml(point)}</li>`,
    )
    .join("");

  const timestampsHtml =
    pick.timestamps && pick.timestamps.length > 0
      ? `<tr>
          <td style="padding-bottom:14px;">
            <div style="color:#0f172a;font-size:12px;font-weight:700;text-transform:uppercase;letter-spacing:0.5px;margin-bottom:6px;">
              Key Timestamps
            </div>
            <div>
              ${pick.timestamps
                .map(
                  (ts) =>
                    `<a href="${escapeHtml(buildTimestampUrl(pick.resource.url, ts.timeSec))}" target="_blank" rel="noopener noreferrer" style="display:inline-block;background-color:#f1f5f9;color:${accent};font-size:12px;font-weight:600;text-decoration:none;padding:4px 9px;border-radius:6px;margin:0 6px 6px 0;">⏱ ${formatTimestampLabel(ts.timeSec)} — ${escapeHtml(ts.label)}</a>`,
                )
                .join("")}
            </div>
          </td>
        </tr>`
      : "";

  const glossaryHtml =
    pick.localized && pick.localized.glossary.length > 0
      ? `<div style="margin-top:10px;padding-top:8px;border-top:1px solid #e2e8f0;">
          <div style="color:#0f172a;font-size:12px;font-weight:700;margin-bottom:6px;">مصطلحات مفتاحية:</div>
          <ul style="margin:0;padding-right:18px;padding-left:0;">
            ${pick.localized.glossary
              .map(
                (item) =>
                  `<li style="margin:0 0 4px 0;color:#334155;font-size:13px;line-height:1.6;"><strong dir="ltr" style="unicode-bidi:isolate;">${escapeHtml(item.term)}</strong>: ${escapeHtml(item.explanation)}</li>`,
              )
              .join("")}
          </ul>
        </div>`
      : "";

  const localizedHtml = pick.localized
    ? `<tr>
        <td style="padding-top:14px;">
          <div dir="rtl" lang="ar" style="background-color:#f8fafc;border-right:3px solid ${accent};padding:14px 16px;border-radius:8px 0 0 8px;text-align:right;font-family:'Segoe UI',Tahoma,'Noto Sans Arabic',Arial,sans-serif;">
            <div style="color:#0f172a;font-size:12px;font-weight:700;margin-bottom:6px;">
              الشرح بالعربية
            </div>
            <p style="margin:0 0 8px 0;color:#1e293b;font-size:14px;line-height:1.75;">
              ${escapeHtml(pick.localized.mentalModel)}
            </p>
            <p style="margin:0;color:#334155;font-size:13px;line-height:1.7;">
              <strong>لماذا اخترته لك؟</strong> ${escapeHtml(pick.localized.scoutNote)}
            </p>
            ${glossaryHtml}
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
                      #${index + 1} &middot; ${safeCategory}
                    </span>
                    ${scoreBadgeHtml}
                  </td>
                </tr>
                <tr>
                  <td style="padding-bottom:6px;">
                    <a href="${safeUrl}" target="_blank" rel="noopener noreferrer" style="color:#0f172a;font-size:19px;font-weight:700;line-height:1.35;text-decoration:none;">
                      ${safeTitle}
                    </a>
                  </td>
                </tr>
                <tr>
                  <td style="padding-bottom:14px;color:#64748b;font-size:13px;">
                    ${metaParts.join(" &middot; ")}
                  </td>
                </tr>
                <tr>
                  <td style="padding-bottom:14px;color:#1e293b;font-size:15px;line-height:1.6;">
                    ${safeTldr}
                  </td>
                </tr>
                <tr>
                  <td style="padding-bottom:14px;">
                    <div style="color:#0f172a;font-size:12px;font-weight:700;text-transform:uppercase;letter-spacing:0.5px;margin-bottom:8px;">
                      Key Takeaways
                    </div>
                    <ul style="margin:0;padding-left:18px;">
                      ${bulletsHtml}
                    </ul>
                  </td>
                </tr>
                ${timestampsHtml}
                <tr>
                  <td style="background-color:#f8fafc;border-left:3px solid ${accent};padding:10px 14px;border-radius:0 6px 6px 0;">
                    <span style="color:#0f172a;font-size:13px;font-weight:700;">Why it matters:</span>
                    <span style="color:#334155;font-size:13px;line-height:1.5;"> ${safeWhy}</span>
                  </td>
                </tr>
                ${localizedHtml}
                <tr>
                  <td style="padding-top:16px;">
                    <a href="${safeUrl}" target="_blank" rel="noopener noreferrer" style="display:inline-block;background-color:${accent};color:#ffffff;font-size:13px;font-weight:600;text-decoration:none;padding:9px 16px;border-radius:6px;">
                      Read Original &rarr;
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

/**
 * Renders a responsive, inline-styled, Gmail-safe HTML newsletter.
 * Shared byte-for-byte between Gmail SMTP delivery and the V2 Live Email Preview Studio.
 */
export function renderNewsletterHtml(
  digest: FinalNewsletterDigest,
  design: EmailDesignConfig = DEFAULT_EMAIL_DESIGN,
): string {
  const accent = sanitizeHexColor(design.accentColor);
  const dateLabel = escapeHtml(formatDateLabel(digest.generatedAt));
  const safeTitle = escapeHtml(design.newsletterTitle);
  const safeSubtitle = escapeHtml(design.subtitlePrefix);
  const safeIntro = escapeHtml(digest.intro);
  const cardsHtml = digest.picks.map((pick, idx) => renderPickCard(pick, idx, design)).join("\n");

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
          <!-- Header -->
          <tr>
            <td style="background-color:#0f172a;border-top:4px solid ${accent};border-radius:14px;padding:28px 28px 24px 28px;color:#ffffff;">
              <div style="font-size:12px;font-weight:700;letter-spacing:1px;text-transform:uppercase;color:${accent};filter:brightness(1.4);margin-bottom:8px;">
                ${safeSubtitle} &middot; ${dateLabel}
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
          <!-- Picks -->
          ${cardsHtml}
          <!-- Footer -->
          <tr>
            <td style="text-align:center;padding:12px 16px 24px 16px;color:#64748b;font-size:12px;line-height:1.6;">
              Curated automatically by ${safeTitle}.<br />
              Top ${digest.picks.length} highest-signal resources &middot; Zero duplicates.
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

/**
 * Plain-text fallback for email clients.
 */
export function renderNewsletterText(
  digest: FinalNewsletterDigest,
  design: EmailDesignConfig = DEFAULT_EMAIL_DESIGN,
): string {
  const dateLabel = formatDateLabel(digest.generatedAt);
  const lines: string[] = [
    `${design.newsletterTitle.toUpperCase()} (${dateLabel})`,
    "=".repeat(48),
    "",
    digest.intro,
    "",
  ];

  digest.picks.forEach((pick, index) => {
    const scorePart = design.showScores ? ` | ${pick.finalScore}/100` : "";
    const readPart = design.showReadTime ? ` (${pick.estimatedReadTime})` : "";
    lines.push(`${index + 1}. [${pick.category}${scorePart}] ${pick.resource.title}${readPart}`);
    lines.push(`   Source: ${pick.resource.sourceName}`);
    lines.push(`   Link: ${pick.resource.url}`);
    lines.push(`   TL;DR: ${pick.tldr}`);
    lines.push("   Key Takeaways:");
    for (const point of pick.keyTakeaways) {
      lines.push(`     - ${point}`);
    }
    lines.push(`   Why it matters: ${pick.whyItMatters}`);
    if (pick.localized) {
      lines.push(`   الشرح بالعربية: ${pick.localized.mentalModel}`);
      lines.push(`   لماذا اخترته لك: ${pick.localized.scoutNote}`);
      for (const term of pick.localized.glossary) {
        lines.push(`     * ${term.term}: ${term.explanation}`);
      }
    }
    lines.push("");
  });

  return lines.join("\n");
}

/**
 * Realistic sample digest used by the V2 Live Email Preview Studio
 * when no real pipeline run digest exists in the database yet.
 */
export const SAMPLE_DIGEST: FinalNewsletterDigest = {
  generatedAt: "2026-12-26T18:00:00.000Z",
  intro:
    "This week's standout reads focus on making AI agents faster and cheaper in production alongside practical React and edge-infrastructure deep dives.",
  picks: [
    {
      id: "sample-1",
      category: "AI Agents",
      finalScore: 95,
      estimatedReadTime: "7 min read",
      tldr: "An engineering breakdown showing how compact positional JSON schemas cut Stage 1 triage output tokens by 82% and latency by nearly 9x without sacrificing scoring accuracy.",
      keyTakeaways: [
        "Replace verbose echoed URL IDs with short integer batch indices mapped back in application code.",
        "Always compute weighted totals deterministically instead of trusting LLM arithmetic.",
        "Protect pipelines against evaluation regressions with a small golden dataset including prompt-injection cases.",
      ],
      whyItMatters:
        "Output tokens dominate LLM latency and spend—tightening structured schemas yields immediate savings at zero quality loss.",
      triageScore: 94,
      resource: {
        id: "sample-1",
        title: "Cutting AI Agent Token Costs by 68% with Compact Structured Outputs",
        url: "https://example.dev/blog/compact-structured-outputs",
        sourceName: "Engineering Deep Dive",
        sourceType: "article",
        publishedAt: "2026-12-24T12:00:00.000Z",
        communityScore: 412,
        commentsCount: 138,
      },
    },
    {
      id: "sample-2",
      category: "Web Infra",
      finalScore: 91,
      estimatedReadTime: "6 min read",
      tldr: "A practical walkthrough of securing user-supplied URL fetchers in Node.js serverless apps using strict HTTPS enforcement and pre-fetch DNS validation.",
      keyTakeaways: [
        "Block loopback, RFC1918 private networks, link-local metadata IPs (169.254.169.254), and IPv6 ULA ranges.",
        "Perform DNS resolution checks before fetching to mitigate DNS rebinding attacks.",
      ],
      whyItMatters:
        "Any dashboard that lets users test or add external RSS feeds is a prime SSRF target if unguarded.",
      triageScore: 89,
      resource: {
        id: "sample-2",
        title: "Hardening RSS Feed Testers Against SSRF in Next.js",
        url: "https://example.dev/blog/ssrf-hardening-nextjs",
        sourceName: "Vercel Engineering",
        sourceType: "article",
        publishedAt: "2026-12-23T09:30:00.000Z",
      },
    },
  ],
};
