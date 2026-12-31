import { createClient } from "npm:@supabase/supabase-js@2";
import { decide } from "./decision.mjs";

function serverKey() {
  try {
    const keys = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") ?? "{}");
    if (keys?.default) return keys.default as string;
  } catch { /* fall back */ }
  return Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
}

const db = createClient(Deno.env.get("SUPABASE_URL")!, serverKey(), {
  auth: { persistSession: false }
});
const year = Deno.env.get("TARGET_YEAR") ?? "2027";
const school = Deno.env.get("TARGET_UNIVERSITY") ?? "세종대학교";
const universities = [school === "세종대" ? "세종대학교" : school];
const departments = (Deno.env.get("TARGET_DEPARTMENTS") ?? "AI로봇학과").split(",").map(s => s.trim()).filter(Boolean);
const types: Record<string,string> = { jpg:"image/jpeg", png:"image/png", webp:"image/webp", pdf:"application/pdf" };
const cors = {
  "Access-Control-Allow-Origin":"*", "Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods":"POST, OPTIONS"
};
function json(body: unknown, status = 200) {
  return Response.json(body, {status, headers:cors});
}

// 합격증 판독: Gemini API (무료 등급). 저장소 OCR 서버와 같은 필드 형식을 돌려줌.
const GEMINI_MODEL = Deno.env.get("GEMINI_MODEL") ?? "gemini-3.8-flash";
const FIELD_KEYS = ["title","name","department","issuer","year"] as const;
const PROMPT = `첨부된 대학 합격증(합격통지서) 이미지를 읽고 아래 JSON만 출력하세요.
각 항목은 {"value": 문서에 적힌 그대로의 글자 또는 null, "clear": 글자가 선명해서 확실히 읽었으면 true, 흐리거나 잘렸거나 추측이면 false} 형식입니다.
- title: 문서 제목 (예: 합격통지서, 합격증, 합격확인서). 제목이 없으면 null.
- name: "성명" 칸의 값만 (예: 홍길동).
- department: "모집단위" 칸의 값만 (예: AI로봇학과, IT계열).
- issuer: 발급 학교명만, "총장"은 빼고 (예: 세종대학교).
- year: "위 사람은 20XX학년도 ... 모집에 합격하였음을 알립니다" 같은 명시적인 합격 문장이 있을 때만 그 학년도 4자리 숫자 (예: "2027"). 합격 문장이 없거나 불합격·예비·추가합격 대기 문구면 null.
추측하거나 고쳐 쓰지 말고, 문서에 없는 내용은 null 로 두세요. 합격증이 아닌 이미지면 모든 value 를 null 로 두세요.`;

function cleanField(raw: any) {
  const value = typeof raw?.value === "string" && raw.value.trim() ? raw.value.trim().slice(0, 80) : null;
  return { value, clear: raw?.clear === true && value !== null };
}

async function readCertificate(file: Blob, mime: string) {
  const key = Deno.env.get("GEMINI_API_KEY");
  if (!key || !mime) throw new Error("Gemini configuration missing");
  const bytes = new Uint8Array(await file.arrayBuffer());
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-goog-api-key": key },
    body: JSON.stringify({
      contents: [{ role: "user", parts: [
        { inline_data: { mime_type: mime, data: btoa(binary) } },
        { text: PROMPT }
      ] }],
      generationConfig: { responseMimeType: "application/json", temperature: 0 }
    }),
    signal: AbortSignal.timeout(50000)
  });
  if (!response.ok) {
    console.error("gemini", response.status, (await response.text()).slice(0, 500));
    throw new Error("Gemini unavailable");
  }
  const result = await response.json();
  const text = (result?.candidates?.[0]?.content?.parts ?? []).map((p: any) => p?.text ?? "").join("");
  const parsed = JSON.parse(text.replace(/^```(?:json)?\s*|\s*```$/g, ""));
  const fields: Record<string, {value: string | null, clear: boolean}> = {};
  for (const k of FIELD_KEYS) fields[k] = cleanField(parsed?.[k]);
  // 저장소 OCR 과 같은 기준: 학년도는 4자리 숫자만 인정
  if (fields.year.value && !/^20\d{2}$/.test(fields.year.value)) fields.year = { value: null, clear: false };
  return fields;
}

Deno.serve(async req => {
  if (req.method === "OPTIONS") return new Response("ok", {headers:cors});
  if (req.method !== "POST") return json({error:"method"},405);
  const body = await req.json().catch(() => null);
  const credentials = body?.ocr_application ?? body;
  const phone = String(credentials?.phone ?? "").replace(/\D/g,"");
  const code = String(credentials?.code ?? "").trim().toUpperCase();
  if (!/^01[0-9]{8,9}$/.test(phone) || !/^[A-Z0-9]{6}$/.test(code)) return json({error:"bad_request"},400);

  const {data:app,error} = await db.from("applications").select("id,name,status,file_path,ai_checked_at,ai_attempts")
    .eq("phone",phone).eq("lookup_code",code).maybeSingle();
  if (error) return json({error:"database"},503);
  if (!app) return json({error:"not_found"},404);
  if (app.status !== "pending" || app.ai_checked_at) return json({status:app.status,already:true});

  const {data:claim,error:claimError} = await db.from("applications").update({
    ai_checked_at:new Date().toISOString(), ai_attempts:(app.ai_attempts ?? 0)+1
  }).eq("id",app.id).eq("lookup_code",code).eq("status","pending").is("ai_checked_at",null).select("id");
  if (claimError) return json({error:"database"},503);
  if (!claim?.length) return json({already:true});

  let fields: any;
  let decision = {status:"pending",passed:false,reasons:["자동 판독을 완료하지 못했어요. 원본을 직접 확인해 주세요."]};
  try {
    const path = app.file_path;
    if (!path) throw new Error("missing file");
    const {data:file,error:downloadError} = await db.storage.from("certificates").download(path);
    if (downloadError || !file || file.size > 5*1024*1024) throw new Error("unavailable file");
    const digest = new Uint8Array(await crypto.subtle.digest("SHA-256",await file.arrayBuffer()));
    const fileHash = Array.from(digest,b => b.toString(16).padStart(2,"0")).join("");
    const hash = await db.from("applications").update({file_hash:fileHash}).eq("id",app.id).eq("lookup_code",code)
      .eq("status","pending").select("id");
    if (hash.error?.code === "23505") {
      decision.reasons = ["다른 신청과 동일한 파일이에요. 학생회가 확인해 주세요."];
    } else {
      if (hash.error) throw hash.error;
      if (!hash.data?.length) return json({already:true});
      fields = await readCertificate(file,types[path.split(".").pop() ?? ""]);
      const {data:settings} = await db.from("settings").select("auto_approve").eq("id",1).maybeSingle();
      decision = decide(fields,{name:app.name, universities, departments, year, autoApprove:settings?.auto_approve});
      if (decision.status === "approved") {
        const {data:others,error:lookupError} = await db.from("applications").select("name").neq("id",app.id).neq("status","rejected");
        const normalize = (s:string) => s.normalize("NFKC").replace(/\s/g,"").toLowerCase();
        if (lookupError || !others || others.length >= 1000 || others.some(row => normalize(row.name) === normalize(app.name))) {
          decision = {status:"pending",passed:false,reasons:["동명이인 또는 중복 신청 여부를 확인해 주세요."]};
        }
      }
    }
  } catch {
    decision = {status:"pending",passed:false,reasons:["자동 판독을 완료하지 못했어요. 원본을 직접 확인해 주세요."]};
  }
  const approved = decision.status === "approved";
  const saved = await db.from("applications").update({
    status:decision.status, ai_passed:decision.passed, ai_reasons:decision.reasons,
    ai_extracted:{engine:"gemini", university:fields?.issuer?.value ?? null, department:fields?.department?.value ?? null,
      applicant_name:fields?.name?.value ?? null, year:fields?.year?.value ?? null},
    reviewed_at:approved ? new Date().toISOString() : null
  }).eq("id",app.id).eq("lookup_code",code).eq("status","pending").select("id");
  if (saved.error) return json({error:"database"},503);
  if (!saved.data?.length) return json({already:true});
  if (approved && app.file_path) {
    const removal = await db.storage.from("certificates").remove([app.file_path]);
    if (!removal.error) await db.from("applications").update({file_path:null}).eq("id",app.id)
      .eq("lookup_code",code).eq("file_path",app.file_path);
  }
  return json({status:decision.status});
});
