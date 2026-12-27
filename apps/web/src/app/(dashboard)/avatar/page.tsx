import { AvatarStudioClient } from "@/components/avatar-studio-client";
import { getCachedEffectiveConfig } from "@/lib/queries";
import { getActiveStreamContext } from "@/lib/stream-context";

export default async function AvatarPage() {
  const { activeStream } = await getActiveStreamContext();
  const config = await getCachedEffectiveConfig(activeStream.id);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Owner Avatar &amp; Bilingual Studio</h1>
        <p className="text-sm text-slate-500 mt-1">
          Define how your AI Scout judges content and translates complex English/French articles and job offers into clear Arabic.
        </p>
      </div>
      <AvatarStudioClient
        key={config.avatar.id}
        initialAvatar={config.avatar}
        activeStreamName={activeStream.name}
      />
    </div>
  );
}
