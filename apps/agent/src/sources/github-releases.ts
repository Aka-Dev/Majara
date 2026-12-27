const OWNER_REPO_SHORTHAND_RE = /^([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)$/;

/**
 * Resolves "owner/repo", "https://github.com/owner/repo", or an existing releases.atom URL
 * into a canonical GitHub Releases Atom feed URL.
 */
export function resolveGitHubReleasesFeedUrl(rawInput: string): {
  feedUrl: string;
  repoFullName: string;
} {
  const trimmed = rawInput.trim().replace(/\/+$/, "");
  if (!trimmed) {
    throw new Error("GitHub repository (owner/repo or URL) is required.");
  }

  const shorthand = trimmed.match(OWNER_REPO_SHORTHAND_RE);
  if (shorthand?.[1] && shorthand?.[2]) {
    const repoFullName = `${shorthand[1]}/${shorthand[2]}`;
    return {
      feedUrl: `https://github.com/${repoFullName}/releases.atom`,
      repoFullName,
    };
  }

  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    throw new Error(`Invalid GitHub repository reference: "${rawInput}"`);
  }

  const host = url.hostname.toLowerCase().replace(/^www\./, "");
  if (host !== "github.com") {
    throw new Error(`Expected github.com URL or "owner/repo", got "${url.hostname}"`);
  }

  const parts = url.pathname.split("/").filter(Boolean);
  if (parts.length < 2 || !parts[0] || !parts[1]) {
    throw new Error(`Could not parse owner/repo from "${rawInput}"`);
  }

  const repoFullName = `${parts[0]}/${parts[1].replace(/\.git$/, "")}`;
  return {
    feedUrl: `https://github.com/${repoFullName}/releases.atom`,
    repoFullName,
  };
}

/**
 * Strips noisy auto-generated commit SHA lists from release notes while preserving
 * breaking changes, security advisories/CVEs, and feature highlights.
 */
export function cleanReleaseNotesText(raw: string, maxChars = 6_000): string {
  const stripped = raw
    .replace(/<[^>]+>/g, " ")
    .replace(/\b[0-9a-f]{40}\b/g, "")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

  return stripped.length > maxChars
    ? `${stripped.slice(0, maxChars)}\n\n[Truncated for length]`
    : stripped;
}
