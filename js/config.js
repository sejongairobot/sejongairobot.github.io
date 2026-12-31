// =====================================================================
// 여기만 고치면 됩니다.
// Supabase 대시보드 > Project Settings > API 에서 값을 복사하세요.
// anon key 는 공개되어도 괜찮은 키입니다. (service_role key 는 절대 넣지 마세요!)
// =====================================================================

export const CONFIG = {
  SUPABASE_URL: "https://nczfdduyyghdqlqpmegn.supabase.co",
  SUPABASE_ANON_KEY: "sb_publishable_B35rZsLRq6Myvmh9e5BRgw_OHTb9naG",

  // 화면에 표시될 이름
  DEPT_NAME: "AI로봇학과",
  COUNCIL_NAME: "AI로봇학과 학생회",
  // ※ 자동 판독에서 확인할 학과명은 여기가 아니라 서버 함수 Secrets 의 TARGET_DEPARTMENTS 에서 정합니다.

  // 개인정보 보관 기한 (동의 문구에 표시됨)
  RETENTION_UNTIL: "2027년 3월 31일",

  // 문의처 (동의 문구와 안내에 표시됨)
  CONTACT: "AI로봇학과 인스타그램 @airsejong",
};
