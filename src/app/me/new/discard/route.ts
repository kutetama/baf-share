// 새로고침·창 닫기로 만들기 화면을 떠날 때 navigator.sendBeacon 으로 부른다.
// 끝까지 못 올린 사진 폴더(원본·반쯤 만든 축소본)를 지운다. 화면 안에서 떠날 때는 discardPhoto 를 쓴다.
// 놓친 것은 다음에 '이어서 만들기'(resumeDraft) 나 '새로 만들기'(discardDraft) 때 한 번 더 치운다.
import { NextResponse, type NextRequest } from "next/server";
import { isUuid, photoPrefix, removePhotoObjects } from "@/lib/photos";
import { PHOTO_MAX } from "@/lib/constants";
import { getServerClient, getUserId } from "@/lib/supabase/server";

export async function POST(request: NextRequest) {
  // 다른 사이트에서 보낸 요청은 받지 않는다 (sendBeacon 은 같은 출처면 Origin 을 붙인다)
  const origin = request.headers.get("origin");
  if (origin && origin !== request.nextUrl.origin) return new NextResponse(null, { status: 403 });

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return new NextResponse(null, { status: 400 });
  }
  const { draftId, ids } = (body ?? {}) as { draftId?: unknown; ids?: unknown };
  if (!isUuid(draftId) || !Array.isArray(ids) || !ids.length || ids.length > PHOTO_MAX || !ids.every(isUuid))
    return new NextResponse(null, { status: 400 });

  const supabase = await getServerClient();
  const uid = await getUserId(supabase);
  if (!uid) return new NextResponse(null, { status: 401 });
  // 이미 화보에 묶인 사진은 건드리지 않는다 (Storage RLS 도 막지만 한 번 더)
  const { data } = await supabase.from("pictorials").select("id").eq("id", draftId).maybeSingle();
  if (!data) await removePhotoObjects(supabase, ids.map((id) => photoPrefix(uid, draftId, id)));
  return new NextResponse(null, { status: 204 });
}
