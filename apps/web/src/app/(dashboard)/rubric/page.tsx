import { RubricClient } from "@/components/rubric-client";
import { getCachedEffectiveConfig } from "@/lib/queries";
import { getActiveStreamContext } from "@/lib/stream-context";

export default async function RubricPage() {
  const { activeStream } = await getActiveStreamContext();
  const { rubric } = await getCachedEffectiveConfig(activeStream.id);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">
          Scoring Rubric — {activeStream.name}
        </h1>
        <p className="text-sm text-slate-500 mt-1">
          Tune funnel volume, minimum quality threshold, and weighted criteria (must sum to 100 pts).
        </p>
      </div>
      <RubricClient key={activeStream.id} initialRubric={rubric} />
    </div>
  );
}
