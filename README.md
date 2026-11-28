# 바프공유 (가제)

바디프로필 사진을 잡지형 온라인 화보로 만들어 공유하는 웹 서비스. 현재 MVP 개발 단계.

- 요구사항: [docs/requirements-mvp.md](docs/requirements-mvp.md)
- 클릭 프로토타입 v2 (흐름 기준): [docs/prototype-v2.html](docs/prototype-v2.html) — 브라우저로 열면 동작함
- 스택: Next.js 16 (App Router, TypeScript) + Supabase (Postgres · Auth · Storage) + Vercel(나중)

## 파일럿 범위 결정 (2026-11-28)

- 파일럿은 오너 혼자 사용. 성인인증·동의·신고 법률 처리·유출 추적은 실출시 전 과제.
- 화보 이야기는 필수 항목 없이 자유 블록(비포/애프터·운동 기록·인터뷰·자유 글·한 줄 인용)을 골라 순서대로 구성.
- **가입은 닫혀 있음.** 오너 계정만 씀. 계정 만드는 법은 아래 [오너 계정 만들기](#오너-계정-만들기).
- **다시 공개할 때 심사**: 승인받은 뒤 내용이 바뀌었을 때만 다시 심사함. 내용이 그대로면 공개를 내렸다 다시 올려도 바로 노출됨.
- **공유 링크 토큰**: 지금의 24자 무작위 토큰 유지.

## 로컬에서 실행하기

필요한 것: Node.js 20.9 이상(24 권장), Docker(로컬 Supabase용). Supabase CLI는 devDependency로 들어 있어 따로 설치하지 않아도 됨.

```bash
npm install
npm run db:start      # 로컬 Supabase 시작 (처음엔 이미지 내려받느라 몇 분 걸림). 마이그레이션·시드 자동 적용
npm run env:local     # 로컬 키로 .env.local 생성
npm run owner:create -- --email me@example.com --name 보스   # 오너 계정 (비밀번호는 화면에서 물음)
npm run dev           # http://localhost:3000
```

1. http://localhost:3000 → 만든 오너 계정의 이메일·비밀번호로 로그인. (가입 화면은 없음)
2. **새 화보 만들기** → 템플릿 → 사진 3~20장 + 본인 서약 → 이야기 블록 → 초대코드·공개 범위.
3. 샘플 초대코드: `LUMEN-7K2Q`, `LUMEN-4WPN`, `OFFSET-81PD`, `FITROAD-5MZA` (1회용. 다 쓰면 `npm run db:reset`).
4. **메일 링크** 로그인을 쓰면 메일은 로컬 Mailpit(http://127.0.0.1:54324)에 쌓임.

그 밖의 주소: Supabase Studio http://127.0.0.1:54323 (DB·Storage 들여다보기).

`npm run db:reset` 은 계정까지 지우므로, 리셋한 뒤에는 `npm run owner:create` 를 다시 돌림.

### 오너 계정 만들기

파일럿 동안은 가입을 닫았음(`supabase/config.jsonc` 의 `auth.enable_signup = false`). 로그인 화면에도 가입 탭이 없고, 메일 링크 로그인은 이미 있는 계정에만 링크를 보냄(`shouldCreateUser: false`). 계정은 아래 둘 중 하나로만 만듦.

- **스크립트 (권장)**: `npm run owner:create -- --email <메일> --name <이름>`. 비밀번호는 화면에서 물음(셸 기록에 안 남음). `.env.local` 의 `NEXT_PUBLIC_SUPABASE_URL` · `SUPABASE_SECRET_KEY` 로 Auth 관리 API 를 불러 메일 확인 없이 바로 만듦. 클라우드 프로젝트에 만들 때는 그 프로젝트의 두 값을 환경 변수로 주고 같은 명령을 돌림.
- **대시보드·Studio**: Authentication → Users → *Add user* → *Create new user* (Auto Confirm User 켬). 로컬은 Studio http://127.0.0.1:54323 의 같은 메뉴.

**클라우드 프로젝트를 만들 때 (나중)**: 로컬 설정 파일은 클라우드에 자동으로 안 들어감. 둘 중 하나로 가입을 닫음.

- 대시보드 Authentication → Sign In / Providers → **Allow new users to sign up** 끔.
- 또는 `npx supabase link --project-ref <ref>` 뒤 `npx supabase config diff` 로 확인하고 `npx supabase config push` (이 저장소의 `enable_signup = false` 를 그대로 올림. 파일에 적힌 다른 auth 설정도 같이 올라가니 diff 를 꼭 볼 것).

그다음 위 스크립트로 오너 계정을 만듦.

### 자주 쓰는 명령

| 명령 | 하는 일 |
| --- | --- |
| `npm run dev` | 개발 서버 |
| `npm run check` | 타입체크 + 린트 + 단위 테스트 |
| `npm run test:db` | RLS·Storage·RPC 통합 테스트 (로컬 Supabase 필요) |
| `npm run build` | 프로덕션 빌드 |
| `npm run db:reset` | DB를 마이그레이션+시드 상태로 초기화 (만든 화보 모두 지워짐) |
| `npm run db:stop` | 로컬 Supabase 중지 |

### 공개 화보 승인 (운영 화면이 생기기 전 임시)

"공개"를 고르면 심사 대기(`review = 'pending'`)가 됨. 운영자 화면은 다음 슬라이스라서, 지금은 Studio의 SQL 편집기에서 직접 승인함.

```sql
update public.pictorials set review = 'approved' where id = '<화보 id>';
```

승인하면 그 순간의 내용 지문이 `approved_content_hash` 에 남음(트리거). 이후 규칙은 아래 "다시 공개할 때 심사" 참고.

## 구조

```
src/
  app/
    login/            이메일+비밀번호 / 매직 링크 로그인 (가입 없음)
    auth/             매직 링크 콜백, 로그아웃
    me/               내 화보 목록 · actions.ts(서버 액션 전부)
    me/new/           만들기 4단계 (CreateWizard, BlocksEditor)
    me/p/[id]/        관리: 공개 범위·공유 링크·파트너 노출 동의·삭제
    p/[id]/           뷰어 (주인 미리보기 또는 공개+승인 화보)
    s/[token]/        링크 공유본 뷰어 (+ 비밀번호)
  components/Viewer   잡지 페이지 뷰어 (템플릿 3종, 블록 페이지, 가로 스와이프)
  lib/blocks.ts       이야기 블록 타입·정리(cleanBlocks)·검증
  lib/pages.ts        페이지 순서 (프로토타입 pagesOf)
  lib/photos.ts       축소본 생성(sharp)·서명 URL
  proxy.ts            요청마다 Supabase 세션 갱신 (Next 16의 middleware)
supabase/
  migrations/         스키마·RLS·RPC·Storage 정책
  seed.sql            샘플 파트너·초대코드
scripts/
  write-env.mjs       로컬 Supabase 키로 .env.local 생성
  create-owner.mjs    오너 계정 만들기 (가입이 닫혀 있으므로)
tests/unit            블록 정리·페이지 순서·단계 검증 등
tests/db              RLS 통합 테스트 (사용자 A·B·익명 시점)
```

### 데이터와 권한 요약

- **화보는 주인만 읽고 씀.** 남이 볼 수 있는 길은 두 개뿐임: ① 공개 + 승인 + 비노출 아님(RLS), ② 유효한 공유 링크 토큰(`resolve_share_link` RPC).
- `verified`(촬영 인증) · `partner_id` · `review` · `hidden`은 **컬럼 권한으로 사용자 쓰기를 막음**. 인증 배지는 1회용 초대코드를 쓸 때만 DB 함수가 붙임.
- 공유 링크는 화보당 살아 있는 것 하나. 재발급하면 이전 토큰은 바로 무효. 만료(7/30/90일/없음)와 비밀번호(bcrypt)는 재발급해도 유지됨. 화보를 비공개로 바꾸면 링크도 즉시 막힘.
- 사진은 비공개 버킷 `photos/{owner}/{pictorial}/{photo}/`에 `original`(원본) · `display.jpg`(긴 변 1440px) · `thumb.jpg`(480px)로 저장. **화면에는 서명 URL(1시간)로 축소본만 나가고 원본은 누구에게도 서명하지 않음.** 축소본은 EXIF(위치 정보 포함)를 지움.
- 공개 범위 변경·심사 상태·링크 발급/재발급·삭제는 `audit_log`에 남음.

### 다시 공개할 때 심사 (승인 뒤 내용이 바뀐 경우만)

- 트리거가 화보의 **내용 지문** `content_hash` 를 늘 계산함. 내용 = 커버(템플릿·제목·부제·첫 사진) + 테마·기간 + 이야기 블록 + 사진 순서. 공개 범위·파트너 노출 동의·신고 비노출은 내용이 아님.
- 승인하면 그때의 지문을 `approved_content_hash`, 시각을 `approved_at` 에 남김. 세 칸 모두 사용자는 못 씀(컬럼 권한).
- 공개 범위나 내용이 바뀔 때마다: 지문이 승인 지문과 같으면 `approved`(공개 중이면 바로 노출), 공개 중인데 다르면 `pending`, 공개가 아니면 `none`. 그래서 내렸다 다시 올리면 바로 노출되고, 내용이 바뀌었으면 심사 대기로 감. 승인된 내용으로 되돌리면 다시 승인 상태가 됨.
- 운영자가 **반려**하면 승인 지문을 지움. 예전 내용으로 되돌려도 다시 심사받음.
- 지금 사용자는 만든 뒤 내용을 바꿀 수 없지만(컬럼 권한), 사진·블록·커버가 어떤 경로로 바뀌든 DB 트리거가 이 규칙을 지킴. 편집 슬라이스는 권한만 열면 됨.

## 1차 뼈대에서 정한 것 (오너 확인용)

- **HEIC**: 서버(sharp)가 HEIC를 못 읽어서, 브라우저가 열 수 있으면(Safari 등) 올리기 전에 JPEG로 바꾸고 못 열면 분명한 문구로 거절함. 아이폰 Safari에서 바로 고르면 iOS가 JPEG로 넘겨줘서 문제없음. LGPL 라이브러리(libheif wasm)는 넣지 않았음.
- **공유 링크 비밀번호**: 맞힌 비밀번호를 그 링크 경로 전용 httpOnly 쿠키로 6시간 보관함. 주인이 비밀번호를 바꾸거나 재발급하면 바로 다시 막힘.
- **후속 화보**: 이전 화보의 템플릿·테마와 비포/애프터의 '촬영일' 값을 새 화보의 '시작' 값으로 가져옴. 프로토타입과 달리 촬영 인증 배지는 복사하지 않음(배지는 초대코드로만).
- **삭제**: 행을 지워 즉시 비노출(링크·사진 행 cascade) → Storage 원본·축소본까지 바로 지움.
- **Next.js Cache Components는 끔**: 모든 화면이 사용자별 비공개 데이터라 서버 캐시에 남지 않도록 요청마다 렌더함.

## 다음 슬라이스가 붙을 자리 (코드에 `TODO(...)`로 표시)

- 탐색·큐레이션(`/`가 지금은 내 화보로 이동), 응원 버튼, 공급자 통계
- 파트너 페이지·문의(리드)·파트너 계정, 신고 접수(즉시 비노출)
- 운영 어드민: 심사 큐(승인·반려), 신고 큐, 큐레이션, 감사 로그 열람
- 화보 내용 편집 (재심사 규칙은 DB 트리거에 이미 있음. 컬럼 권한·편집 화면만 열면 됨)
- 출시 전: 성인인증, 약관·개인정보 동의, 열람자 워터마크(NFR-02), 비밀번호·초대코드 시도 횟수 제한, 업로드 도중 이탈로 남은 Storage 파일 정리
