// 편집 화면에서 새로고침·창 닫기로 떠날 때 navigator.sendBeacon 으로 부른다.
// 저장하지 않은 새 사진 폴더(업로드 완료·처리 중 모두)를 지운다.
import { NextResponse, type NextRequest } from "next/server";
import { PHOTO_MAX } from "@/lib/constants";
import { isUuid, photoPrefix, removePhotoObjects } from "@/lib/photos";
import { getServerClient, getUserId } from "@/lib/supabase/server";

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  // 다른 사이트에서 보낸 요청은 받지 않는다 (sendBeacon 은 같은 출처면 Origin 을 붙인다)
  const origin = request.headers.get("origin");
  if (origin && origin !== request.nextUrl.origin) return new NextResponse(null, { status: 403 });

  const { id } = await params;
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return new NextResponse(null, { status: 400 });
  }
  const { ids } = (body ?? {}) as { ids?: unknown };
  if (!isUuid(id) || !Array.isArray(ids) || !ids.length || ids.length > PHOTO_MAX || !ids.every(isUuid))
    return new NextResponse(null, { status: 400 });

  const supabase = await getServerClient();
  const uid = await getUserId(supabase);
  if (!uid) return new NextResponse(null, { status: 401 });

  const { data: owned, error: ownedError } = await supabase.from("pictorials").select("id").eq("id", id).eq("owner_id", uid).maybeSingle();
  if (ownedError) return new NextResponse(null, { status: 503 });
  if (!owned) return new NextResponse(null, { status: 204 });

  // 이미 사진 행이 있는(화보에 들어간) 사진은 건드리지 않는다
  const { data: rows, error } = await supabase.from("pictorial_photos").select("id").eq("pictorial_id", id).in("id", ids);
  if (error) return new NextResponse(null, { status: 503 });
  const taken = new Set((rows ?? []).map((r) => r.id));
  const free = ids.filter((photoId) => !taken.has(photoId));
  if (free.length) {
    const result = await removePhotoObjects(supabase, free.map((photoId) => photoPrefix(uid, id, photoId)));
    if (result.error) return new NextResponse(null, { status: 503 });
  }
  return new NextResponse(null, { status: 204 });
}
