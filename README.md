# 2027학년도 신입생 단톡방 인증

사이트: https://내아이디.github.io/airobot-chat-verification/ (관리자 화면은 `admin.html`)

신입생은 `index.html`에서 합격증을 제출하고 조회 코드로 결과를 확인합니다. 학생회는 `admin.html`에서 검토 대기 사유와 원본을 열어 승인·반려할 수 있습니다.

## 판독 기준

서버 함수(`supabase/functions/verify-certificate`)가 신청서에 연결된 원본을 Google Gemini API로 보내 제목, 성명, 모집단위, 발급 학교, 합격 문장의 학년도를 읽고, 각 글자가 선명한지도 함께 받습니다. 판정은 `decision.mjs`가 합니다.

자동 승인을 켠 경우에도 제목과 발급 학교, 성명, 정확한 학과명, 대상 학년도 및 명시적인 합격 문장이 모두 일치해야 합니다. 필수 글자가 흐리거나 판독이 확실하지 않으면 원본을 보존하고 검토 대기로 둡니다. IT계열, 동명이인, 중복 파일, 판독 오류, API 한도 초과도 검토 대상입니다. 이 검사는 문서 내용을 대조하며 학교 발급 기록의 진위 확인은 별도입니다.

Gemini 무료 등급은 보낸 데이터를 Google이 서비스 개선에 사용할 수 있습니다. 신청 화면의 개인정보 안내에 이 내용을 적어 두었습니다.

## 배포

1. 새 DB는 Supabase SQL Editor에서 `supabase/schema.sql`을 실행해 초기화합니다.
2. Edge Function Secrets에 `GEMINI_API_KEY`를 등록합니다. 선택 값: `GEMINI_MODEL`(기본 `gemini-3.8-flash`), `TARGET_YEAR`(기본 `2027`), `TARGET_UNIVERSITY`(기본 `세종대학교`), `TARGET_DEPARTMENTS`(기본 `AI로봇학과`, 쉼표로 별칭 구분). IT계열은 항상 검토합니다.
3. `supabase functions deploy verify-certificate --no-verify-jwt`로 함수를 배포합니다.
4. 정적 파일(`index.html`, `admin.html`, `css/`, `js/`)을 배포합니다. 신청 화면의 공개 Supabase 설정은 `index.html`, 관리자 화면은 `js/config.js`에 있습니다. 여기에는 공개(publishable) 키만 넣고, secret/service_role 키는 절대 넣지 않습니다.
5. Supabase Authentication › URL Configuration의 Site URL과 Redirect URLs에 관리자 화면 주소(`https://내아이디.github.io/airobot-chat-verification/admin.html`)를 넣습니다. 초대·비밀번호 재설정 메일 링크가 이 주소로 돌아옵니다.
6. Supabase Auth에서 임원 계정을 만든 뒤 `insert into public.admins (user_id) values ('<계정 id>');`로 등록합니다.
