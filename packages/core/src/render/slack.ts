import {
  isJobDigest,
  type FinalJobDigest,
  type FinalNewsletterDigest,
  type StoredDigest,
} from "../schemas.js";

const MAX_BLOCKS_PER_PAYLOAD = 45; // Slack allows max 50 blocks per webhook message

export interface SlackBlockPayload {
  text: string;
  blocks: Array<Record<string, unknown>>;
}

export interface SlackRenderOptions {
  newsletterTitle?: string;
  includeArabic?: boolean;
}

/**
 * Escapes the three special characters required in Slack mrkdwn strings.
 */
export function escapeSlackMrkdwn(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function formatDateLabel(isoString: string): string {
  return new Date(isoString).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

function formatTs(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

function withTimestamp(url: string, timeSec: number): string {
  try {
    const u = new URL(url);
    u.searchParams.set("t", `${Math.max(0, Math.floor(timeSec))}s`);
    return u.toString();
  } catch {
    return url;
  }
}

function buildKnowledgeBlocks(
  digest: FinalNewsletterDigest,
  options: SlackRenderOptions,
): Array<Record<string, unknown>> {
  const title = options.newsletterTitle ?? "Majara · ماجَرى";
  const dateLabel = formatDateLabel(digest.generatedAt);
  const blocks: Array<Record<string, unknown>> = [
    {
      type: "header",
      text: {
        type: "plain_text",
        text: `${title} — ${dateLabel}`.slice(0, 150),
        emoji: true,
      },
    },
    {
      type: "section",
      text: {
        type: "mrkdwn",
        text: escapeSlackMrkdwn(digest.intro),
      },
    },
    { type: "divider" },
  ];

  digest.picks.forEach((pick, idx) => {
    const safeTitle = escapeSlackMrkdwn(pick.resource.title);
    const safeUrl = pick.resource.url.replace(/[<>]/g, "");
    const isRelease = pick.resource.sourceType === "release";
    const icon = isRelease ? "🚀" : pick.resource.sourceType === "youtube" ? "🎬" : "📌";
    const lines: string[] = [
      `${icon} *${idx + 1}. <${safeUrl}|${safeTitle}>*`,
      `_${escapeSlackMrkdwn(pick.category)} · ${pick.finalScore}/100 · ${escapeSlackMrkdwn(pick.resource.sourceName)} · ${escapeSlackMrkdwn(pick.estimatedReadTime)}_`,
      escapeSlackMrkdwn(pick.tldr),
    ];

    if (pick.keyTakeaways.length > 0) {
      for (const bullet of pick.keyTakeaways) {
        lines.push(`• ${escapeSlackMrkdwn(bullet)}`);
      }
    }

    if (pick.timestamps && pick.timestamps.length > 0) {
      const tsParts = pick.timestamps.map(
        (ts) =>
          `<${withTimestamp(safeUrl, ts.timeSec)}|${formatTs(ts.timeSec)}> ${escapeSlackMrkdwn(ts.label)}`,
      );
      lines.push(`⏱ ${tsParts.join(" · ")}`);
    }

    lines.push(`*Why it matters:* ${escapeSlackMrkdwn(pick.whyItMatters)}`);

    if (options.includeArabic && pick.localized) {
      lines.push(`> *الشرح بالعربية:* ${escapeSlackMrkdwn(pick.localized.mentalModel)}`);
    }

    blocks.push({
      type: "section",
      text: {
        type: "mrkdwn",
        text: lines.join("\n").slice(0, 2900),
      },
    });
    blocks.push({ type: "divider" });
  });

  return blocks;
}

function buildJobBlocks(
  digest: FinalJobDigest,
  options: SlackRenderOptions,
): Array<Record<string, unknown>> {
  const title = options.newsletterTitle ?? "Majara Job Radar";
  const dateLabel = formatDateLabel(digest.generatedAt);
  const blocks: Array<Record<string, unknown>> = [
    {
      type: "header",
      text: {
        type: "plain_text",
        text: `${title} (${digest.market}) — ${dateLabel}`.slice(0, 150),
        emoji: true,
      },
    },
    {
      type: "section",
      text: {
        type: "mrkdwn",
        text: escapeSlackMrkdwn(digest.intro),
      },
    },
    { type: "divider" },
  ];

  digest.picks.forEach((pick, idx) => {
    const safeUrl = pick.resource.url.replace(/[<>]/g, "");
    const lines = [
      `💼 *${idx + 1}. <${safeUrl}|${escapeSlackMrkdwn(pick.roleTitle)}>* — *${escapeSlackMrkdwn(pick.companyName)}*`,
      `_Match ${pick.matchScore}/100 · ${escapeSlackMrkdwn(pick.cityAndWorkMode)} · ${escapeSlackMrkdwn(pick.contractType)} · ${escapeSlackMrkdwn(pick.employerTypeBadge)}_`,
      pick.matchedSkills.length > 0
        ? `✅ ${pick.matchedSkills.map(escapeSlackMrkdwn).join(" · ")}`
        : "",
      `*Why it fits:* ${escapeSlackMrkdwn(pick.whyItFitsYou)}`,
    ].filter(Boolean);

    if (options.includeArabic && pick.localized) {
      lines.push(`> *بالعربية:* ${escapeSlackMrkdwn(pick.localized.summaryAr)}`);
    }

    blocks.push({
      type: "section",
      text: {
        type: "mrkdwn",
        text: lines.join("\n").slice(0, 2900),
      },
    });
    blocks.push({ type: "divider" });
  });

  return blocks;
}

/**
 * Renders any Majara digest (Knowledge or Job Alerts) into one or more Slack Block Kit
 * webhook payloads safely below Slack's 50-block per message limit.
 */
export function renderSlackDigestPayloads(
  digest: StoredDigest,
  options: SlackRenderOptions = {},
): SlackBlockPayload[] {
  const title = options.newsletterTitle ?? "Majara · ماجَرى";
  const allBlocks = isJobDigest(digest)
    ? buildJobBlocks(digest, options)
    : buildKnowledgeBlocks(digest, options);

  const payloads: SlackBlockPayload[] = [];
  for (let i = 0; i < allBlocks.length; i += MAX_BLOCKS_PER_PAYLOAD) {
    payloads.push({
      text: `${title} — ${digest.picks.length} curated items`,
      blocks: allBlocks.slice(i, i + MAX_BLOCKS_PER_PAYLOAD),
    });
  }
  return payloads;
}
