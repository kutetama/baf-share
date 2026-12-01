import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { Shell } from "@/components/Shell";

const mocks = vi.hoisted(() => ({
  viewer: { uid: null as string | null, isAdmin: false, partnerIds: [] as string[] },
  from: vi.fn(),
  client: vi.fn(),
}));
vi.mock("@/lib/viewer", () => ({ getViewer: async () => mocks.viewer }));
vi.mock("@/lib/supabase/server", () => ({ getServerClient: mocks.client }));

beforeEach(() => {
  vi.clearAllMocks();
  mocks.viewer = { uid: null, isAdmin: false, partnerIds: [] };
  mocks.from.mockReturnValue({ select: () => ({ in: () => ({ is: async () => ({ count: 3 }) }) }) });
  mocks.client.mockResolvedValue({ from: mocks.from });
});

describe("사용자 앱의 메뉴와 데이터 경계", () => {
  it("방문자에게 로그인만 제공하고 업무 데이터를 조회하지 않는다", async () => {
    const html = renderToStaticMarkup(await Shell({ children: "둘러보기" }));
    expect(html).toContain('href="/login"');
    expect(html).not.toContain('href="/admin"');
    expect(html).not.toContain('class="nav"');
    expect(mocks.client).not.toHaveBeenCalled();
  });

  it("관리자도 사용자 화면에서는 운영 큐를 조회하지 않고 전환 링크만 제공한다", async () => {
    mocks.viewer = { uid: "admin", isAdmin: true, partnerIds: [] };
    const html = renderToStaticMarkup(await Shell({ children: "내 화보", tab: "mine" }));
    expect(html).toContain("운영으로 전환");
    expect(html).toContain('href="/me"');
    expect(html).not.toContain('href="/partner"');
    expect(html).not.toContain('class="n"');
    expect(mocks.client).not.toHaveBeenCalled();
  });

  it.each([false, true])("파트너 소속은 관리자 겸임(%s)과 무관하게 소속 문의 배지를 유지한다", async (isAdmin) => {
    mocks.viewer = { uid: "partner", isAdmin, partnerIds: ["own-partner"] };
    const html = renderToStaticMarkup(await Shell({ children: "파트너 업무", tab: "partner" }));
    expect(html).toContain('href="/partner"');
    expect(html).toContain('aria-label="새 항목 3개"');
    expect(html.includes("운영으로 전환")).toBe(isAdmin);
    // 업무 조회가 사용자 Shell에 다시 섞이면 메뉴 모양이 같아도 이 검증이 실패한다.
    expect(mocks.from.mock.calls.map(([table]) => table)).toEqual(["leads"]);
  });
});
