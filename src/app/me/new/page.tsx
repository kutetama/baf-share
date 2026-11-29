import { redirect } from "next/navigation";
import { Shell } from "@/components/Shell";
import { carryOverMetrics, parseBlocks } from "@/lib/blocks";
import { isUuid } from "@/lib/photos";
import { getReadablePictorial } from "@/lib/pictorials";
import { getServerClient, getUserId } from "@/lib/supabase/server";
import { getViewer } from "@/lib/viewer";
import { CreateWizard, type WizardPrev } from "./CreateWizard";

export default async function NewPictorialPage({ searchParams }: { searchParams: Promise<{ prev?: string }> }) {
  const supabase = await getServerClient();
  const uid = await getUserId(supabase);
  if (!uid) redirect("/login?next=/me/new");

  // 후속 화보 (FR-15): ?prev=<내 화보 id>
  const { prev: prevId } = await searchParams;
  let prev: WizardPrev = null;
  if (isUuid(prevId)) {
    const p = await getReadablePictorial(supabase, prevId);
    if (p && p.owner_id === uid) {
      prev = { id: p.id, title: p.title, template: p.template, theme: p.theme, blocks: carryOverMetrics(parseBlocks(p.blocks)) };
    }
  }

  return (
    <Shell back="/me" title="새 화보">
      <CreateWizard uid={uid} prev={prev} isAdmin={(await getViewer()).isAdmin} />
    </Shell>
  );
}
