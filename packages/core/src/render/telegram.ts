import type { FinalNewsletterDigest, FinalNewsletterPick } from "../schemas.js";

const DEFAULT_MAX_CHUNK_LENGTH = 4_000; // Safely below Telegram's 4,096 char sendMessage limit

/**
 * Escapes the three special characters required for Telegram HTML parse_mode.
 * Untrusted titles/snippets must always pass through this helper.
 */
export function escapeTelegramHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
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

function formatTimestampShort(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

function withTimestampParam(baseUrl: string, timeSec: number): string {
  try {
    const parsed = new URL(baseUrl);
    parsed.searchParams.set("t", `${Math.max(0, Math.floor(timeSec))}s`);
    return parsed.toString();
  } catch {
    return baseUrl;
  }
}

function renderTelegramPick(
  pick: FinalNewsletterPick,
  index: number,
  includeKeyTakeaways: boolean,
  expandableArabic: boolean,
): string {
  const safeTitle = escapeTelegramHtml(pick.resource.title);
  const safeUrl = escapeHrefAttr(pick.resource.url);
  const safeCategory = escapeTelegramHtml(pick.category);
  const safeSource = escapeTelegramHtml(pick.resource.sourceName);
  const safeReadTime = escapeTelegramHtml(pick.estimatedReadTime);
  const safeTldr = escapeTelegramHtml(pick.tldr);
  const safeWhy = escapeTelegramHtml(pick.whyItMatters);

  const lines: string[] = [
    `<b>${index + 1}. <a href="${safeUrl}">${safeTitle}</a></b>`,
    `<i>${safeCategory} · ${pick.finalScore}/100 · ${safeSource} · ${safeReadTime}</i>`,
    "",
    safeTldr,
  ];

  if (includeKeyTakeaways && pick.keyTakeaways.length > 0) {
    lines.push("");
    for (const point of pick.keyTakeaways) {
      lines.push(`• ${escapeTelegramHtml(point)}`);
    }
  }

  if (pick.timestamps && pick.timestamps.length > 0) {
    lines.push("");
    const tsLinks = pick.timestamps.map(
      (ts) =>
        `<a href="${escapeHrefAttr(withTimestampParam(pick.resource.url, ts.timeSec))}">${formatTimestampShort(ts.timeSec)}</a> ${escapeTelegramHtml(ts.label)}`,
    );
    lines.push(`⏱ ${tsLinks.join(" · ")}`);
  }

  lines.push("");
  lines.push(`<b>Why it matters:</b> ${safeWhy}`);

  if (pick.localized) {
    const arLines: string[] = [
      "<b>الشرح بالعربية ورأي وكيلك:</b>",
      escapeTelegramHtml(pick.localized.mentalModel),
      `<b>لماذا اخترته لك:</b> ${escapeTelegramHtml(pick.localized.scoutNote)}`,
    ];
    if (pick.localized.glossary.length > 0) {
      arLines.push("<b>مصطلحات مفتاحية:</b>");
      for (const item of pick.localized.glossary) {
        arLines.push(`• ${escapeTelegramHtml(item.term)}: ${escapeTelegramHtml(item.explanation)}`);
      }
    }
    const arBlock = arLines.join("\n");
    lines.push("");
    lines.push(
      expandableArabic
        ? `<blockquote expandable>${arBlock}</blockquote>`
        : `<blockquote>${arBlock}</blockquote>`,
    );
  }

  return lines.join("\n");
}

export interface TelegramRenderOptions {
  newsletterTitle?: string;
  includeKeyTakeaways?: boolean;
  expandableArabic?: boolean;
  maxChunkLength?: number;
}

/**
 * Formats a curated digest into one or more Telegram HTML messages,
 * automatically splitting at pick boundaries to stay within Telegram's 4,096 char limit.
 */
export function renderTelegramMessages(
  digest: FinalNewsletterDigest,
  options: TelegramRenderOptions = {},
): string[] {
  const title = options.newsletterTitle ?? "Majara · ماجَرى";
  const includeKeyTakeaways = options.includeKeyTakeaways ?? true;
  const expandableArabic = options.expandableArabic ?? true;
  const maxChunkLength = options.maxChunkLength ?? DEFAULT_MAX_CHUNK_LENGTH;
  const dateLabel = escapeTelegramHtml(formatDateLabel(digest.generatedAt));

  const header = [
    `<b>${escapeTelegramHtml(title)}</b> — ${dateLabel}`,
    "",
    escapeTelegramHtml(digest.intro),
  ].join("\n");

  const blocks = digest.picks.map((pick, idx) =>
    renderTelegramPick(pick, idx, includeKeyTakeaways, expandableArabic),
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

    // If a single block somehow exceeds maxChunkLength on its own, hard-slice it safely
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
