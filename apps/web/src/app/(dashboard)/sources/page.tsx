import { JobSourcesClient } from "@/components/job-sources-client";
import { SourcesClient } from "@/components/sources-client";
import { getCachedEffectiveConfig } from "@/lib/queries";
import { getActiveStreamContext } from "@/lib/stream-context";

export default async function SourcesPage() {
  const { activeStream } = await getActiveStreamContext();
  const { sources, sourcesMeta, jobSources, careerProfile } = await getCachedEffectiveConfig(
    activeStream.id,
  );

  if (activeStream.streamType === "jobs") {
    return (
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">
            Job Radar Sources — {activeStream.name}
          </h1>
          <p className="text-sm text-slate-500 mt-1">
            Configure Moroccan &amp; regional job portals, ATS company boards, job RSS feeds, and your Career Match Profile.
          </p>
        </div>
        <JobSourcesClient
          key={activeStream.id}
          initialJobSources={jobSources}
          initialCareerProfile={careerProfile}
          initialFeeds={sources.rssFeeds}
        />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">
          Sources &amp; Topics — {activeStream.name}
        </h1>
        <p className="text-sm text-slate-500 mt-1">
          Configure RSS feeds, YouTube channels, GitHub releases, Hacker News filters, and AI curation topics.
        </p>
      </div>
      <SourcesClient
        key={activeStream.id}
        initialFeeds={sources.rssFeeds}
        initialMeta={sourcesMeta}
      />
    </div>
  );
}
