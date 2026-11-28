import { redirect } from "next/navigation";
import { getUserId } from "@/lib/supabase/server";

// TODO(탐색 슬라이스): 여기가 '둘러보기'(에디터 픽·테마·최신순)가 된다. 지금은 바로 내 화보로.
export default async function Home() {
  const uid = await getUserId();
  redirect(uid ? "/me" : "/login");
}
