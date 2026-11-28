"use client";
import { createBrowserClient } from "@supabase/ssr";
import { SUPABASE_PUBLISHABLE_KEY, SUPABASE_URL } from "../env";

let client: ReturnType<typeof createBrowserClient> | undefined;

/** 브라우저용. 사진 원본을 Storage 에 직접 올릴 때만 쓴다 (RLS: 자기 폴더만). */
export function getBrowserClient() {
  client ??= createBrowserClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY);
  return client;
}
