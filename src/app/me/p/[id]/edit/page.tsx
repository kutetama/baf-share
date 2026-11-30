import { notFound, redirect } from "next/navigation";
import { Shell } from "@/components/Shell";
import { parseBlocks } from "@/lib/blocks";
import { getPhotos, getReadablePictorial } from "@/lib/pictorials";
import { isUuid, signPhotoUrls } from "@/lib/photos";
import { getServerClient, getUserId } from "@/lib/supabase/server";
import { EditWizard } from "./EditWizard";

export default async function EditPictorialPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await getServerClient();
  const uid = await getUserId(supabase);
  if (!uid) redirect(`/login?next=/me/p/${id}/edit`);
  if (!isUuid(id)) notFound();
  const p = await getReadablePictorial(supabase, id);
  if (!p || p.owner_id !== uid) notFound();

  const photos = await getPhotos(supabase, id);
  const urls = await signPhotoUrls(
    supabase,
    photos.map((x) => x.storage_path),
    "thumb",
  );

  return (
    <Shell back={`/me/p/${id}`} title="화보 편집">
      <EditWizard
        uid={uid}
        p={{
          id: p.id,
          title: p.title,
          subtitle: p.subtitle,
          theme: p.theme,
          period: p.period,
          template: p.template,
          visibility: p.visibility,
          review: p.review,
        }}
        photos={photos.map((x, i) => ({ id: x.id, url: urls[i], width: x.width, height: x.height }))}
        blocks={parseBlocks(p.blocks)}
      />
    </Shell>
  );
}
