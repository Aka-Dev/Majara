import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { renderNewsletterHtml, SAMPLE_DIGEST } from "../render/email.js";
import { renderJobDigestHtml, renderJobTelegramMessages, SAMPLE_JOB_DIGEST } from "../render/job-renderers.js";
import { renderTelegramMessages } from "../render/telegram.js";
import type { FinalNewsletterDigest } from "../schemas.js";

describe("Bilingual EN/FR -> AR rendering & security", () => {
  it("renders RTL Arabic mental model and escaped glossary in Email HTML", () => {
    const bilingualDigest: FinalNewsletterDigest = {
      ...SAMPLE_DIGEST,
      picks: [
        {
          ...SAMPLE_DIGEST.picks[0]!,
          localized: {
            mentalModel: "شرح مبسط لكيفية تقليل الـ Latency باستخدام <b>PgBouncer</b>.",
            scoutNote: "مفيد لمشروعك في Next.js وNeon Postgres.",
            glossary: [{ term: "Tail Latency (p99)", explanation: "أبطأ 1% من الطلبات." }],
          },
        },
      ],
    };

    const html = renderNewsletterHtml(bilingualDigest);
    assert.equal(html.includes('dir="rtl" lang="ar"'), true);
    assert.equal(html.includes("الشرح بالعربية"), true);
    assert.equal(html.includes("Tail Latency (p99)"), true);
    // Untrusted tags inside Arabic mental model must be escaped
    assert.equal(html.includes("<b>PgBouncer</b>"), false);
    assert.equal(html.includes("&lt;b&gt;PgBouncer&lt;/b&gt;"), true);
  });

  it("renders expandable Arabic blockquote in Telegram HTML", () => {
    const bilingualDigest: FinalNewsletterDigest = {
      ...SAMPLE_DIGEST,
      picks: [
        {
          ...SAMPLE_DIGEST.picks[0]!,
          localized: {
            mentalModel: "الفكرة الأساسية في المقال.",
            scoutNote: "مناسب لأهدافك هذا الشهر.",
            glossary: [{ term: "RAG", explanation: "الاسترجاع المعزز للتوليد." }],
          },
        },
      ],
    };

    const messages = renderTelegramMessages(bilingualDigest, { expandableArabic: true });
    assert.ok(messages.length >= 1);
    assert.equal(messages.join("\n").includes("<blockquote expandable>"), true);
    assert.equal(messages.join("\n").includes("الشرح بالعربية ورأي وكيلك"), true);
  });

  it("renders Moroccan job alert cards with RTL Arabic fit analysis", () => {
    const html = renderJobDigestHtml(SAMPLE_JOB_DIGEST);
    assert.equal(html.includes("Atlas FinTech Labs"), true);
    assert.equal(html.includes('dir="rtl" lang="ar"'), true);

    const tg = renderJobTelegramMessages(SAMPLE_JOB_DIGEST, { expandableArabic: true });
    assert.equal(tg.join("\n").includes("<blockquote expandable>"), true);
    assert.equal(tg.join("\n").includes("الشرح والملاءمة بالعربية"), true);
  });
});
