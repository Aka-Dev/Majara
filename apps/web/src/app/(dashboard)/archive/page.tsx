import { ArchiveClient, type ArchiveRow } from "@/components/archive-client";
import { getCachedArchiveEntries } from "@/lib/queries";
import { getActiveStreamContext } from "@/lib/stream-context";

export default async function ArchivePage() {
  const { activeStream } = await getActiveStreamContext();
  const initialEntries: ArchiveRow[] = await getCachedArchiveEntries(activeStream.id);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">
          Deduplication Archive — {activeStream.name}
        </h1>
        <p className="text-sm text-slate-500 mt-1">
          {initialEntries.length} URLs previously delivered in this stream. Remove an entry to allow it to be sent again.
        </p>
      </div>
      <ArchiveClient key={activeStream.id} initialEntries={initialEntries} />
    </div>
  );
}
