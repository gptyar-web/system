(() => {
"use strict";

const cfg = window.APP_CONFIG || {};
const dbSchema = cfg.SUPABASE_DB_SCHEMA || "public";
const assignmentBucket = cfg.ASSIGNMENT_BUCKET || "assignment-files";
const assignmentFileTypes=[
  {id:"pdf",label:"PDF",accept:".pdf,application/pdf"},
  {id:"word",label:"Word",accept:".doc,.docx,.odt,.rtf"},
  {id:"excel",label:"Excel",accept:".xls,.xlsx,.ods,.csv"},
  {id:"powerpoint",label:"PowerPoint",accept:".ppt,.pptx,.odp"},
  {id:"image",label:"تصویر",accept:"image/*"},
  {id:"video",label:"ویدئو",accept:"video/*"}
];
const assignmentFileTypeLabel=types=>!Array.isArray(types)||types.includes("all")?"همه نوع فایل":assignmentFileTypes.filter(x=>types.includes(x.id)).map(x=>x.label).join("، ")||"بدون فرمت مجاز";
const assignmentFileAccept=types=>!Array.isArray(types)||types.includes("all")?"":assignmentFileTypes.filter(x=>types.includes(x.id)).map(x=>x.accept).join(",");
const assignmentFileAllowed=(file,types)=>{
  if(!Array.isArray(types)||types.includes("all"))return true;
  const ext=(file.name.split(".").pop()||"").toLowerCase();
  const byExtension={pdf:["pdf"],word:["doc","docx","odt","rtf"],excel:["xls","xlsx","ods","csv"],powerpoint:["ppt","pptx","odp"],image:["jpg","jpeg","png","gif","webp","bmp","tif","tiff","heic","heif","svg","avif"],video:["mp4","mov","m4v","webm","avi","mkv","mpeg","mpg","3gp"]};
  return types.some(type=>(byExtension[type]||[]).includes(ext));
};
const authOptions = typeof cfg.SUPABASE_AUTH_STORAGE_KEY === "string" && cfg.SUPABASE_AUTH_STORAGE_KEY
  ? {auth:{storageKey:cfg.SUPABASE_AUTH_STORAGE_KEY}} : {};
const configured = cfg.SUPABASE_URL && cfg.SUPABASE_ANON_KEY &&
  !cfg.SUPABASE_URL.includes("YOUR_PROJECT") && !cfg.SUPABASE_ANON_KEY.includes("YOUR_");

const $ = (s) => document.querySelector(s);
const esc = (v="") => String(v ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;","\"":"&quot;","'":"&#39;"}[c]));
const faRole = {manager:"مدیر مدرسه", teacher:"معلم", student:"دانش‌آموز"};
const faStatus = {pending:"در انتظار",approved:"تأیید شده",rejected:"رد شده"};
const faComponent = {continuous:"تکوینی",final:"پایانی"};
const disciplineLabels={1:"عالی",2:"خیلی خوب",3:"خوب",4:"قابل قبول",5:"نیاز به تلاش"};
const toFaDigits=(v="")=>String(v)
  .replace(/[0-9]/g,d=>"۰۱۲۳۴۵۶۷۸۹"[d])
  .replace(/[٠-٩]/g,d=>"۰۱۲۳۴۵۶۷۸۹"["٠١٢٣٤٥٦٧٨٩".indexOf(d)]);
const toEnDigits=(v="")=>String(v)
  .replace(/[۰-۹]/g,d=>"0123456789"["۰۱۲۳۴۵۶۷۸۹".indexOf(d)])
  .replace(/[٠-٩]/g,d=>"0123456789"["٠١٢٣٤٥٦٧٨٩".indexOf(d)]);
const faDateTime=(v)=>v?new Intl.DateTimeFormat("fa-IR-u-ca-persian",{dateStyle:"medium",timeStyle:"short",timeZone:"Asia/Tehran"}).format(new Date(v)):"-";

function persianizeNode(root){
  if(!root)return;
  const walker=document.createTreeWalker(root,NodeFilter.SHOW_TEXT);
  const nodes=[];
  while(walker.nextNode())nodes.push(walker.currentNode);
  nodes.forEach(n=>{
    if(n.parentElement?.closest("script,style,[data-machine-text]"))return;
    const next=toFaDigits(n.nodeValue);
    if(next!==n.nodeValue)n.nodeValue=next;
  });
  if(root.querySelectorAll){
    root.querySelectorAll("input,textarea").forEach(inp=>{
      if(inp.closest("[data-machine-text]"))return;
      if(["password","file","hidden","checkbox","radio","number","date","time","datetime-local"].includes(inp.type))return;
      const next=toFaDigits(inp.value);
      if(next!==inp.value)inp.value=next;
    });
  }
}
function setupPersianDigits(){
  document.addEventListener("input",e=>{
    const el=e.target;
    if(!(el instanceof HTMLInputElement||el instanceof HTMLTextAreaElement))return;
    if(el.closest("[data-machine-text]"))return;
    if(["password","file","hidden","checkbox","radio","number","date","time","datetime-local"].includes(el.type))return;
    const pos=el.selectionStart, next=toFaDigits(el.value);
    if(next!==el.value){
      el.value=next;
      try{el.setSelectionRange(pos,pos)}catch(_){}
    }
  },true);
  const pendingNodes=new Set();
  let persianizeScheduled=false;
  const flushPersianNodes=()=>{
    persianizeScheduled=false;
    const nodes=[...pendingNodes];
    pendingNodes.clear();
    nodes.forEach(n=>{
      if(!n?.isConnected)return;
      if(n.nodeType===Node.TEXT_NODE){
        if(n.parentElement?.closest("[data-machine-text]"))return;
        const next=toFaDigits(n.nodeValue);
        if(next!==n.nodeValue)n.nodeValue=next;
      }else if(n.nodeType===Node.ELEMENT_NODE){
        persianizeNode(n);
      }
    });
  };
  const observer=new MutationObserver(items=>{
    items.forEach(m=>m.addedNodes.forEach(n=>pendingNodes.add(n)));
    if(!persianizeScheduled){
      persianizeScheduled=true;
      requestAnimationFrame(flushPersianNodes);
    }
  });
  observer.observe(document.body,{childList:true,subtree:true});
  persianizeNode(document.body);
}
const state = {
  sb: configured ? window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY, {db:{schema:dbSchema},...authOptions}) : null,
  session:null, profile:null, route:"dashboard",
  profiles:[], grades:[], classes:[], subjects:[], assignments:[], classStudents:[], representatives:[],
  refsLoadedAt:0, refsPromise:null, pageCache:new Map()
};
const externalScripts=new Map();
function loadExternalScript(src,globalName){
  if(globalName&&window[globalName])return Promise.resolve(window[globalName]);
  if(externalScripts.has(src))return externalScripts.get(src);
  const promise=new Promise((resolve,reject)=>{
    const s=document.createElement("script");
    let settled=false;
    const finish=(error)=>{
      if(settled)return;settled=true;clearTimeout(timer);
      if(error){s.remove();externalScripts.delete(src);reject(error);return;}
      if(globalName&&!window[globalName]){externalScripts.delete(src);reject(new Error("کتابخانه بارگذاری شد اما در دسترس نیست."));return;}
      resolve(globalName?window[globalName]:true);
    };
    const timer=setTimeout(()=>finish(new Error("اتصال به منبع کتابخانه زمان‌بر شد.")),12000);
    s.src=src;s.async=true;
    s.onload=()=>finish(null);
    s.onerror=()=>finish(new Error("دریافت کتابخانه از این منبع ممکن نشد."));
    document.head.appendChild(s);
  });
  externalScripts.set(src,promise);
  return promise;
}
async function uploadAssignmentFile(path,file,onProgress=()=>{}){
  const {data:{session}}=await state.sb.auth.getSession();
  if(!session?.access_token)throw new Error("نشست کاربری معتبر نیست.");

  const safePath=path.split("/").map(encodeURIComponent).join("/");
  const url=`${cfg.SUPABASE_URL.replace(/\/$/,"")}/storage/v1/object/${encodeURIComponent(assignmentBucket)}/${safePath}`;

  await new Promise((resolve,reject)=>{
    const xhr=new XMLHttpRequest();
    xhr.open("POST",url,true);
    xhr.setRequestHeader("Authorization",`Bearer ${session.access_token}`);
    xhr.setRequestHeader("apikey",cfg.SUPABASE_ANON_KEY);
    xhr.setRequestHeader("x-upsert","false");
    xhr.setRequestHeader("cache-control","3600");
    xhr.setRequestHeader("content-type",file.type||"application/octet-stream");
    xhr.timeout=120000;

    xhr.upload.onprogress=e=>{
      if(e.lengthComputable)onProgress(e.loaded/e.total);
    };
    xhr.onerror=()=>reject(new Error("UPLOAD_NETWORK_ERROR"));
    xhr.ontimeout=()=>reject(new Error("UPLOAD_TIMEOUT"));
    xhr.onload=()=>{
      if(xhr.status>=200&&xhr.status<300){
        onProgress(1);
        resolve();
        return;
      }
      let message=`UPLOAD_FAILED: HTTP ${xhr.status}`;
      try{
        const data=JSON.parse(xhr.responseText||"{}");
        message=data.message||data.error||message;
      }catch(_){}
      reject(new Error(message));
    };
    onProgress(.01);
    xhr.send(file);
  });
}
async function ensureSheetJS(){
  if(window.XLSX)return window.XLSX;
  const sources=[
    "https://cdn.sheetjs.com/xlsx-0.20.3/package/dist/xlsx.full.min.js",
    "https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js",
    "https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js",
    "https://unpkg.com/xlsx@0.18.5/dist/xlsx.full.min.js"
  ];
  const failures=[];
  for(const url of sources){
    try{
      const library=await loadExternalScript(url,"XLSX");
      if(library?.read&&library?.utils?.sheet_to_json)return library;
      throw new Error("نسخه دریافت‌شده معتبر نیست.");
    }catch(error){failures.push(error?.message||String(error));}
  }
  throw new Error("دریافت کتابخانه اکسل از همه منابع جایگزین ناموفق بود. احتمالاً دسترسی شبکه به CDNها محدود است؛ اتصال اینترنت یا فیلترشکن را بررسی کنید.");
}


function toast(message, error=false){
  const t=$("#toast"); t.textContent=message; t.className="toast show"+(error?" error":"");
  clearTimeout(toast.timer); toast.timer=setTimeout(()=>t.className="toast",3500);
}
function errText(e){
  const m=e?.message||String(e||"خطای نامشخص");
  const map={ACCESS_DENIED:"دسترسی مجاز نیست.",CONTINUOUS_LOCKED:"نمره تکوینی قفل است.",FINAL_LOCKED:"نمره پایانی قفل است.",
    MANAGER_ONLY:"این عملیات فقط برای مدیر مجاز است.",INVALID_NATIONAL_ID:"کد ملی باید ۱۰ رقم باشد.",
    USER_INACTIVE:"حساب مدیر غیرفعال است.",
    CANNOT_DELETE_SELF:"مدیر نمی‌تواند حساب خودش را حذف کند.",
    DEADLINE_PASSED:"مهلت تحویل این تکلیف به پایان رسیده است.",
    ALREADY_GRADED:"برای این تکلیف نمره نهایی ثبت شده است.",
    FEEDBACK_REQUIRED:"برای وضعیت «نیاز به اصلاح» توضیح دبیر الزامی است.",
    INVALID_FILE_PATH:"مسیر فایل معتبر نیست.",
    INVALID_SCORE:"نمره واردشده معتبر نیست.",
    INVALID_STATUS:"وضعیت انتخاب‌شده معتبر نیست.",
    UPLOAD_NETWORK_ERROR:"ارتباط هنگام آپلود قطع شد. دوباره تلاش کنید.",
    UPLOAD_TIMEOUT:"آپلود بیش از حد طول کشید. اتصال اینترنت را بررسی کنید.",
    NO_SELECTION:"حداقل یک نمره را برای بایگانی انتخاب کنید.",
    NOTHING_ARCHIVED:"هیچ نمره‌ای به بایگانی منتقل نشد.",
    ACCOUNT_NOT_READY:"برای ادامه، رمز اولیه را تغییر دهید و ورود امن را کامل کنید.",
    TIMETABLE_CONFLICT:"برای این ساعت برنامه دیگری ثبت شده است.",INVALID_ASSIGNMENT:"کلاس، درس و دبیر با تخصیص‌های مدرسه سازگار نیستند.",
    INVALID_STUDENT:"دانش‌آموز عضو این کلاس نیست.",INVALID_SESSION:"جلسه انتخاب‌شده با کلاس، درس یا روز سازگار نیست.",
    INVALID_DATA:"اطلاعات واردشده کامل یا معتبر نیست.",INVALID_OPTIONS:"گزینه‌های انتخاب‌شده معتبر نیستند.",
    EXAM_NOT_STARTED:"زمان شروع آزمون نرسیده است.",EXAM_EXPIRED:"مهلت شرکت در آزمون پایان یافته است.",
    EXAM_LOCKED:"آزمون منتشرشده یا شروع‌شده قابل تغییر نیست.",EXAM_SCORE_MISMATCH:"مجموع بارم سؤال‌ها با نمره آزمون سازگار نیست.",
    INVALID_QUESTION:"سؤال انتخاب‌شده معتبر نیست.",FORM_CLOSED:"مهلت ارسال این فرم باز نیست.",
    FORM_ALREADY_SUBMITTED:"این فرم قبلاً ارسال شده است.",FIELD_REQUIRED:"فیلدهای الزامی را تکمیل کنید.",
    INVALID_FIELD:"پاسخ یکی از فیلدها معتبر نیست.",POLL_CLOSED:"مهلت رأی‌گیری باز نیست.",ALREADY_VOTED:"شما قبلاً رأی داده‌اید.",
    RESULTS_HIDDEN:"نمایش نتایج هنوز فعال نشده است.",POLL_LOCKED:"پس از ثبت رأی، مشخصات نظرسنجی قابل تغییر نیست.",
    REGISTRATION_CLOSED:"مهلت ثبت‌نام این کلاس باز نیست.",CAPACITY_FULL:"ظرفیت تکمیل شده است.",
    APPOINTMENT_CONFLICT:"برای این ساعت ملاقات دیگری ثبت شده است.",APPOINTMENT_EXISTS:"این زمان قبلاً رزرو شده است.",
    SLOT_CLOSED:"این زمان قابل رزرو نیست.",SLOT_LOCKED:"زمان دارای رزرو قابل تغییر نیست.",
    WRONG_PASSWORD:"رمز فعلی نادرست است.",WEAK_PASSWORD:"رمز جدید باید حداقل ۸ کاراکتر و متفاوت از کد ملی و رمز فعلی باشد.",
    INVALID_REPORT:"نوع گزارش معتبر نیست.",UNAUTHORIZED:"نشست شما معتبر نیست؛ دوباره وارد شوید."};
  if(map[m])return map[m];
  if(e?.code==="23505")return "این مورد قبلاً ثبت شده است.";
  if(e?.code==="42501")return "شما اجازه انجام این عملیات را ندارید.";
  return /[آ-ی]/.test(m)&&!/[A-Za-z]/.test(m)?m:"عملیات انجام نشد. اتصال و اطلاعات واردشده را بررسی کنید و دوباره تلاش کنید.";
}
async function invokeFunction(name, body){
  const {data,error}=await state.sb.functions.invoke(name,{body});
  if(error){
    let details=null;
    try{
      if(error.context && typeof error.context.json==="function") details=await error.context.json();
    }catch(_){}
    const raw = details?.error ?? details?.message ?? error.message ?? "خطا در اجرای Edge Function";
    const message = typeof raw === "string" ? raw : (()=>{ try { return JSON.stringify(raw); } catch(_) { return String(raw); } })();
    throw new Error(message);
  }
  if(!data?.ok) throw new Error(data?.error||"عملیات سمت سرور ناموفق بود.");
  return data;
}
function roleBadge(role){return `<span class="badge">${faRole[role]||esc(role)}</span>`;}
function byId(arr,id){return arr.find(x=>x.id===id);}
function className(id){const c=byId(state.classes,id); const g=c&&byId(state.grades,c.grade_id); return c?`${g?g.title+" - ":""}${c.title}`:"-";}
function subjectName(id){return byId(state.subjects,id)?.title||"-";}
function userName(id){return byId(state.profiles,id)?.full_name||"-";}
function modal(title, body, onSubmit, submitText="ذخیره"){
  $("#modalTitle").textContent=title; $("#modalBody").innerHTML=body; $("#modalSubmit").textContent=submitText;
  $("#modalSubmit").onclick=async()=>{
    const missingDate=[...$("#modalBody").querySelectorAll("[data-date-picker][data-required='true']")].some(root=>!$("#"+root.dataset.target)?.value);
    if(missingDate){toast("تاریخ را از تقویم شمسی انتخاب کنید.",true);return;}
    const badTime=[...$("#modalBody").querySelectorAll("[data-time-field]")].find(input=>{input.value=toEnDigits(input.value);return input.value!==""&&!/^([01]\d|2[0-3]):[0-5]\d$/.test(input.value);});
    if(badTime){toast("ساعت را به صورت ۱۴:۳۰ وارد کنید.",true);badTime.focus();return;}
    if(!$("#modalForm").reportValidity())return;
    const btn=$("#modalSubmit"), old=btn.textContent;
    btn.disabled=true; btn.textContent="در حال ذخیره…";
    try{await onSubmit(); $("#modal").close();}
    catch(e){toast(errText(e),true)}
    finally{btn.disabled=false; btn.textContent=old;}
  };
  $("#modal").showModal();
  $("#modalBody").querySelectorAll("[data-date-picker]").forEach(root=>{
    const target=$("#"+root.dataset.target),required=root.dataset.required!=="false";if(required&&target&&!target.value)target.value=root.dataset.initial||"";
    if(root.dataset.mounted)return;root.dataset.mounted="true";
    mountJalaliPicker(root.id,root.dataset.target,new Date(root.dataset.initial||Date.now()),true,root.dataset.required!=='false');
  });  window.SchoolV7?.mountTimePickers?.($("#modalBody"));
}
function num(v){if(v===""||v===null||v===undefined)return null; const n=Number(toEnDigits(v)); if(Number.isNaN(n)||n<0||n>20) throw new Error("نمره باید بین ۰ تا ۲۰ باشد."); return n;}
function setPage(title,subtitle){$("#pageTitle").textContent=title;$("#pageSubtitle").textContent=subtitle||"";}
function setLoading(){ $("#content").innerHTML='<div class="card empty">در حال دریافت اطلاعات…</div>'; }
function table(headers,rows,empty="اطلاعاتی ثبت نشده است."){
  if(!rows.length)return `<div class="empty">${empty}</div>`;
  return `<div class="table-wrap"><table><thead><tr>${headers.map(h=>`<th>${h}</th>`).join("")}</tr></thead><tbody>${rows.join("")}</tbody></table></div>`;
}
async function cachedPage(key,ttl,loader){
  const user=state.profile?.id||"anon", cacheKey=`${user}:${key}`;
  const hit=state.pageCache.get(cacheKey);
  if(hit && Date.now()-hit.at<ttl)return hit.value;
  const value=await loader();
  state.pageCache.set(cacheKey,{at:Date.now(),value});
  return value;
}
function clearPageCache(prefix=""){
  const user=state.profile?.id||"anon", start=`${user}:${prefix}`;
  for(const key of state.pageCache.keys())if(key.startsWith(start))state.pageCache.delete(key);
}


function showOnlyView(view){
  ["#loginView","#appView","#passwordView"].forEach(sel=>$(sel)?.classList.add("hidden"));
  $(view)?.classList.remove("hidden");
}

document.addEventListener("DOMContentLoaded", init);
const symbols={
  "dashboard": "M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z",
  "users": "M8 3a4 4 0 1 1 0 8 4 4 0 1 1 0-8M1 21v-2a7 6 0 0 1 14 0v2M16 4q6 3 0 7m1 3q5 1 5 7",
  "structure": "M2 9l10-6 10 6M4 10v10h16V10M9 20v-6h6v6M12 8v1",
  "assignments": "M4 7h16l-4-4M20 17H4l4 4",
  "scores": "M4 3h16v18H4zM8 9l2 2 5-5M8 16h8",
  "homework": "M4 3h16v18H4zM8 8h8M8 12h8M8 16h4",
  "announcements": "M3 9h6l11-5v16L9 15H3zM6 15l1 5h4l-1-4M9 9v6",
  "settings": "M4 7h4m4 0h8M4 17h8m4 0h4M8 4h4v6H8zM12 14h4v6h-4z",
  "calendar": "M3 5h18v16H3zM7 3v4m10-4v4M3 10h18M8 15h1m5 0h1",
  "timetable": "M3 12a9 9 0 1 0 18 0 9 9 0 1 0-18 0M12 7v5l4 2",
  "notifications": "M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9ZM10 21h4",
  "attendance": "M3 6l2 2 4-5M3 16l2 2 4-5M12 7h9m-9 10h9",
  "reports": "M3 3v18h18M8 16v-5m5 5V5m5 11V8",
  "search": "M3 10a7 7 0 1 0 14 0 7 7 0 1 0-14 0M15 15l6 6",
  "security": "M12 2l9 4v5q0 7-9 11-9-4-9-11V6zM8 12l3 3 5-6",
  "behavior": "M12 2l3 7 7 1-5 5 1 7-6-4-6 4 1-7-5-5 7-1z",
  "appointments": "M3 4h18v13H9l-6 4zM7 9h10M7 13h5",
  "student-profile": "M2 5h20v14H2zM5 15q3-4 6 0M8 8a2 2 0 1 0 .1 0M14 10h4m-4 4h3",
  "extracurricular": "M2 5q5-2 10 1 5-3 10-1v15q-5-2-10 1-5-3-10-1zM12 6v15",
  "excel": "M3 4h18v16H3zM3 9h18M3 14h18M10 4v16"
};
const aliases={
  "teachers": "users",
  "students": "users",
  "groups": "users",
  "classes": "structure",
  "absences_today": "attendance",
  "pending_homework": "homework",
  "homeworkGrades": "scores",
  "audit": "attendance",
  "report": "reports",
  "exams": "scores",
  "forms": "homework",
  "polls": "reports",
  "objections": "appointments",
  "discipline": "behavior"
};
function glyph(key){
  return `<svg class="glyph" viewBox="0 0 24 24" aria-hidden="true"><path d="${symbols[aliases[key]||key]||symbols.homework}"/></svg>`;
}
function drawer(open){
  $(".sidebar").classList.toggle("open",open);
  $("#mobileMenuBtn").setAttribute("aria-expanded",String(open));
  if(open) $("#closeNav").focus();
}
function concealPassword(){
  $("#loginPassword").type="password";
  $("#reveal").setAttribute("aria-pressed","false");
}
function navigation(items){
  const sections=[
    ["",["dashboard","timetable","attendance","calendar","notifications"]],
    ["آموزش",["student-profile","teachers","groups","assignments","homework","homeworkGrades","scores","exams","report","objections","behavior","discipline"]],
    ["ارتباطات",["announcements","forms","polls","extracurricular","appointments"]],
    ["مدیریت مدرسه",["users","structure","excel","reports","audit","settings"]],
    ["حساب کاربری",["search","security"]]
  ];
  const remaining=new Map(items);
  const button=(route,title)=>`<button class="nav-btn${state.route===route?' active':''}" data-route="${route}">${glyph(route)}${esc(title)}</button>`;
  const html=sections.map(([heading,routes])=>{
    const available=routes.filter(r=>remaining.has(r));
    if(!available.length)return "";
    return (heading?`<strong class="nav-section">${heading}</strong>`:"")+available.map(r=>{
      const title=remaining.get(r);remaining.delete(r);return button(r,title);
    }).join("");
  }).join("");
  return html+[...remaining].map(([r,t])=>button(r,t)).join("");
}
let initStarted=false;
async function init(){
  if(initStarted)return;
  initStarted=true;
  setupPersianDigits();
  $("#schoolTitle").textContent=cfg.SCHOOL_NAME||"سامانه مدرسه";
  $("#todayText").textContent=new Intl.DateTimeFormat("fa-IR-u-ca-persian",{dateStyle:"long",timeZone:"Asia/Tehran"}).format(new Date());
  $("#configWarning").classList.toggle("hidden",configured);
  $("#loginForm").addEventListener("submit",login);
  $("#logoutBtn").onclick=logout;
  $("#mobileMenuBtn").onclick=()=>drawer(true);
  $("#closeNav").onclick=$("#shade").onclick=()=>{drawer(false);$("#mobileMenuBtn").focus();};
  document.addEventListener("keydown",ev=>{
    if(ev.key==="Escape" && $(".sidebar").classList.contains("open"))$("#closeNav").click();
  });
  $("#reveal").onclick=()=>{
    if($("#loginPassword").type==="text")return concealPassword();
    $("#loginPassword").type="text";
    $("#reveal").setAttribute("aria-pressed","true");
  };
  $("#modalClose").onclick=()=>$("#modal").close();
  $("#modalCancel").onclick=()=>$("#modal").close();
  if(!configured)return;

  const {data:{session}}=await state.sb.auth.getSession();
  if(session){state.session=session; await enterApp();}
  state.sb.auth.onAuthStateChange(async(_event,session)=>{
    state.session=session;
    if(!session){showLogin();}
  });
}

async function login(e){
  e.preventDefault(); concealPassword(); if(!configured)return toast("ابتدا config.js را تنظیم کنید.",true);
  const nid=toEnDigits($("#loginNationalId").value.trim()), password=toEnDigits($("#loginPassword").value);
  if(!/^\d{10}$/.test(nid))return toast("کد ملی باید ۱۰ رقم باشد.",true);
  const btn=$("#loginForm button[type=submit]"),status=$("#loginStatus"),original=btn.innerHTML;
  const setStatus=(message)=>{if(status)status.textContent=message;};
  btn.disabled=true;btn.textContent="در حال بررسی…";setStatus("در حال اتصال امن به سامانه…");
  try{
    let {data,error}=await state.sb.auth.signInWithPassword({email:`${nid}@school.local`,password});
    if(error){
      setStatus("در حال بررسی نوع حساب…");
      const fallback=await state.sb.auth.signInWithPassword({email:`${nid}@student.school.local`,password});
      data=fallback.data;error=fallback.error;
    }
    if(error){
      const fallback=await state.sb.auth.signInWithPassword({email:`${nid}@teacher.school.local`,password});
      data=fallback.data;error=fallback.error;
    }
    if(error){setStatus("");return toast("نام کاربری یا رمز عبور نادرست است.",true);}
    $("#loginPassword").value="";
    state.session=data.session;
    setStatus("ورود تأیید شد؛ در حال دریافت اطلاعات و آماده‌سازی داشبورد…");
    btn.textContent="در حال بارگذاری اطلاعات…";
    await enterApp();
    setStatus("");
  }catch(error){setStatus("ورود انجام شد اما بارگذاری اطلاعات کامل نشد: "+errText(error));toast(errText(error),true)}
  finally{btn.disabled=false;btn.innerHTML=original;}
}
function signOutApp(){return dbSchema==="public"?state.sb.auth.signOut():state.sb.auth.signOut({scope:"local"});}
async function logout(){await signOutApp();showLogin();}
function showLogin(){
  window.SchoolV7?.cleanup?.();
  state.profile=null; state.refsLoadedAt=0; state.pageCache.clear();
  $("#appView").classList.add("hidden");
  $("#passwordView")?.classList.add("hidden");
  $("#loginView").classList.remove("hidden");
}
function refsStorageKey(){return state.session?.user?.id?`school-refs-v7:${cfg.SUPABASE_URL.replace(/\/$/,"")}:${dbSchema}:${state.session.user.id}`:null;}
function applyRefBundle(data){
  if(!data||typeof data!=="object")return false;
  const keys=["profiles","grades","classes","subjects","assignments","classStudents","representatives"];
  if(!keys.every(k=>Array.isArray(data[k])))return false;
  keys.forEach(k=>state[k]=data[k]);
  state.refsLoadedAt=Date.now();
  return true;
}
function loadRefsFromSession(){
  const key=refsStorageKey();if(!key)return false;
  try{
    const raw=sessionStorage.getItem(key);if(!raw)return false;
    const parsed=JSON.parse(raw);
    if(!parsed?.savedAt||Date.now()-parsed.savedAt>10*60*1000)return false;
    return applyRefBundle(parsed.data);
  }catch(_){return false}
}
function saveRefsToSession(){
  const key=refsStorageKey();if(!key)return;
  try{
    sessionStorage.setItem(key,JSON.stringify({
      savedAt:Date.now(),
      data:{
        profiles:state.profiles,grades:state.grades,classes:state.classes,subjects:state.subjects,
        assignments:state.assignments,classStudents:state.classStudents,representatives:state.representatives
      }
    }));
  }catch(_){}
}
function setRoleLabel(){
  const data=state.profile;if(!data)return;
  if(data.role==="student"){
    const repClasses=state.representatives
      .filter(r=>r.student_id===data.id)
      .map(r=>byId(state.classes,r.class_id)?.title||className(r.class_id))
      .filter(Boolean);
    $("#userRole").textContent=repClasses.length?`نماینده کلاس (${repClasses.join("، ")})`:faRole[data.role];
  }else $("#userRole").textContent=faRole[data.role];
}

async function enterApp(){
  const {data,error}=await state.sb.from("profiles").select("*").eq("id",state.session.user.id).single();
  if(error||!data?.active){await signOutApp();return toast("حساب کاربری فعال نیست.",true);}
  state.profile=data;


  if(window.SchoolV7?.requirePassword())return;
  showOnlyView("#appView");
  window.SchoolV7?.afterEnter?.();
  $("#userName").textContent=data.full_name;
  $("#avatar").textContent=(data.full_name||"ک").trim().charAt(0);

  const warm=loadRefsFromSession();
  if(warm){
    setRoleLabel();
    buildNav();
    navigate("dashboard");
    refreshRefs(true).then(()=>{
      setRoleLabel();
      buildNav();
    }).catch(()=>{});
    return;
  }

  await refreshRefs();
  setRoleLabel();
  buildNav();
  navigate("dashboard");
}
function buildNav(){
  const studentMenu=[
    ["dashboard","داشبورد"],["report","کارنامه من"],["homework","تکالیف"],
    ["groups","گروه من"],["announcements","اطلاعیه‌ها"],["teachers","معلمان دروس"],["objections","اعتراضات من"]
  ];
  if(state.representatives.some(r=>r.student_id===state.profile.id)) studentMenu.splice(4,0,["discipline","ثبت انضباط"]);
  const menus={
    manager:[["dashboard","داشبورد"],["classroom","دفتر کلاسی"],["users","کاربران"],["structure","پایه، کلاس و درس"],["assignments","تخصیص‌ها و نماینده"],["class292","تخصیص دبیران کلاس ۲۹۲"],["scores","ثبت نمرات"],["homeworkGrades","نمرات تکالیف"],["excel","ورود از اکسل"],["teacherExcel","ورود گروهی دبیران"],["announcements","اطلاعیه‌ها"],["settings","تنظیمات سامانه"]],
    teacher:[["dashboard","داشبورد"],["classroom","دفتر کلاسی"],["scores","ثبت نمرات"],["homework","تکالیف"],["groups","گروه‌های کلاسی"],["announcements","اطلاعیه‌ها"],["objections","اعتراضات"]],
    student:studentMenu
  };
  menus[state.profile.role].push(...(window.SchoolV7?.menu()||[]));
  $("#mainNav").innerHTML=navigation(menus[state.profile.role]);
  $("#mainNav").querySelectorAll("button").forEach(b=>b.onclick=()=>navigate(b.dataset.route));
}
async function refreshRefs(force=false){
  const maxAge=5*60*1000;
  if(!force&&state.refsLoadedAt&&Date.now()-state.refsLoadedAt<maxAge)return;
  if(state.refsPromise){
    await state.refsPromise;
    if(!force&&Date.now()-state.refsLoadedAt<maxAge)return;
  }

  state.refsPromise=(async()=>{
    const {data,error}=await state.sb.rpc("get_app_bootstrap");
    if(!error&&applyRefBundle(data)){
      saveRefsToSession();
      return;
    }

    // سازگاری با دیتابیس قبل از اجرای migration نسخه ۶.۱.۰
    const queries=[
      ["profiles","profiles","id,national_id,full_name,role,active","full_name"],
      ["grades","grade_levels","id,title,sort_order","sort_order"],
      ["classes","classes","id,grade_id,title,academic_year","title"],
      ["subjects","subjects","id,grade_id,title","title"],
      ["assignments","teacher_assignments","id,teacher_id,class_id,subject_id","id"],
      ["classStudents","class_students","class_id,student_id","class_id"],
      ["representatives","class_representatives","class_id,student_id","class_id"]
    ];
    const results=await Promise.all(queries.map(async([stateKey,tableName,select,order])=>{
      const {data,error}=await state.sb.from(tableName).select(select).order(order,{ascending:true});
      if(error)throw error;
      return [stateKey,data||[]];
    }));
    results.forEach(([key,data])=>state[key]=data);
    state.refsLoadedAt=Date.now();
    saveRefsToSession();
  })().finally(()=>{state.refsPromise=null;});

  return state.refsPromise;
}
async function navigate(route){
  try{await window.SchoolV7?.beforeLeave?.();}catch(e){toast(errText(e),true);return;}
  window.SchoolV7?.leave?.();
  state.route=route; drawer(false);
  document.querySelectorAll(".nav-btn").forEach(b=>b.classList.toggle("active",b.dataset.route===route));
  setLoading();
  try{
    if(window.SchoolV7?.routes[route])return await window.SchoolV7.routes[route]();
    if(route==="dashboard")return await renderDashboard();
    if(route==="users")return await renderUsers();
    if(route==="structure")return await renderStructure();
    if(route==="assignments")return await renderAssignments();
    if(route==="class292")return await renderAssignments();
    if(route==="classroom")return await renderClassroomJournal();
    if(route==="scores")return await renderScores();
    if(route==="announcements")return await renderAnnouncements();
    if(route==="objections")return await renderObjections();
    if(route==="report")return await renderReport();
    if(route==="teachers")return await renderTeachers();
    if(route==="settings")return await renderSettings();
    if(route==="homework")return await renderHomework();
    if(route==="groups")return await renderGroups();
    if(route==="discipline")return await renderDiscipline();
    if(route==="homeworkGrades")return await renderManagerHomeworkGrades();
    if(route==="excel")return await renderExcelImport();
    if(route==="teacherExcel")return await renderTeacherExcelImport();
  }catch(e){$("#content").innerHTML=`<div class="alert alert-warning">${esc(errText(e))}</div>`;}
}

async function renderDashboard(){
  setPage("داشبورد","نمای کلی سامانه");
  if(state.profile.role==="manager"){
    const teachers=state.profiles.filter(x=>x.role==="teacher").length, students=state.profiles.filter(x=>x.role==="student").length;
    const {count:pending}=await state.sb.from("objections").select("*",{count:"exact",head:true}).eq("status","pending");
    $("#content").innerHTML=`<div class="stats">
      <div class="stat"><span>معلمان</span><b>${teachers}</b></div><div class="stat"><span>دانش‌آموزان</span><b>${students}</b></div>
      <div class="stat"><span>کلاس‌ها</span><b>${state.classes.length}</b></div><div class="stat"><span>اعتراضات باز</span><b>${pending||0}</b></div>
    </div><div class="card"><h3>راهنمای سریع</h3><p class="muted">ابتدا پایه، کلاس و درس را بسازید؛ سپس دانش‌آموزان را به کلاس و معلمان را به درس/کلاس تخصیص دهید. بعد از آن ثبت نمره فعال است.</p></div>`;
  } else if(state.profile.role==="teacher"){
    const {count:pending}=await state.sb.from("objections").select("*",{count:"exact",head:true}).eq("status","pending");
    $("#content").innerHTML=`<div class="stats"><div class="stat"><span>دسترسی‌های تدریس</span><b>${state.assignments.filter(a=>a.teacher_id===state.profile.id).length}</b></div>
    <div class="stat"><span>اعتراضات در انتظار</span><b>${pending||0}</b></div></div>
    <div class="card"><h3>ثبت نمره</h3><p class="muted">«ثبت نمرات» موقت است. با «ثبت نهایی» بخش تکوینی یا پایانی قفل می‌شود و بازگشایی فقط توسط مدیر انجام می‌شود.</p></div>`;
  }else{
    const {data:scores}=await state.sb.from("scores").select("*").eq("student_id",state.profile.id);
    const complete=(scores||[]).filter(s=>s.lesson_score!==null).length;
    $("#content").innerHTML=`<div class="stats"><div class="stat"><span>دروس دارای نمره کامل</span><b>${complete}</b></div>
    <div class="stat"><span>کلاس‌های ثبت‌شده</span><b>${state.classStudents.filter(x=>x.student_id===state.profile.id).length}</b></div></div>
    <div class="card"><h3>نمره درس</h3><p class="muted">نمره درس به‌صورت خودکار از فرمول (تکوینی + پایانی) ÷ ۲ محاسبه می‌شود.</p></div>`;
  }
}

async function renderUsers(){
  setPage("مدیریت کاربران","افزودن، ویرایش، غیرفعال‌سازی دسترسی مدرسه و تغییر رمز کاربران");
  await refreshRefs();
  const users=window.SchoolV7.sortStudents(state.profiles.filter(x=>x.role!=="manager"));
  $("#content").innerHTML=`<div class="card"><div class="panel-head"><div><h3>کاربران</h3><p class="muted">نام کاربری و رمز اولیه دانش‌آموز: کد ملی؛ دبیر: کد معلم. تغییر رمز اجباری نیست.</p></div>
  <button class="btn btn-primary" id="addUser">+ کاربر جدید</button></div><br>
  ${table(["نام","کد ملی","نقش","وضعیت","عملیات"],users.map(u=>`<tr><td>${esc(u.full_name)}</td><td>${esc(u.national_id)}</td><td>${roleBadge(u.role)}</td>
  <td>${u.active?'<span class="badge">فعال</span>':'<span class="badge danger">غیرفعال</span>'}</td>
  <td><div class="actions"><button class="btn btn-ghost edit-user" data-id="${u.id}">ویرایش</button><button class="btn btn-ghost danger del-user" data-id="${u.id}">${u.active?"قطع دسترسی":"فعال‌سازی"}</button></div></td></tr>`))}</div>`;
  $("#addUser").onclick=()=>userModal();
  document.querySelectorAll(".edit-user").forEach(b=>b.onclick=()=>userModal(byId(users,b.dataset.id)));
  document.querySelectorAll(".del-user").forEach(b=>b.onclick=()=>b.dataset.active==="true"?deleteUser(b.dataset.id):setUserAccess(b.dataset.id,true));
  document.querySelectorAll(".del-user").forEach(b=>b.dataset.active=String(byId(users,b.dataset.id)?.active!==false));
}
function userModal(u=null){
  modal(u?"ویرایش کاربر":"کاربر جدید",`<div class="form-grid">
  <label><span>نام و نام خانوادگی</span><input id="fName" value="${esc(u?.full_name||"")}" required></label>
  <label><span id="fNidLabel">${u?.role==="teacher"||!u?"کد معلم (نام کاربری)":"کد ملی (نام کاربری)"}</span><input id="fNid" maxlength="10" inputmode="numeric" value="${esc(u?.national_id||"")}" required></label>
  <label><span>نقش</span><select id="fRole"><option value="teacher" ${u?.role==="teacher"?"selected":""}>معلم</option><option value="student" ${u?.role==="student"?"selected":""}>دانش‌آموز</option></select></label>
  ${u?'<label><span>رمز جدید (اختیاری)</span><input id="fPassword" type="password" placeholder="خالی = بدون تغییر"></label>':""}
  </div>`,async()=>{
    const payload={action:u?"update":"create",user_id:u?.id,national_id:toEnDigits($("#fNid").value.trim()),full_name:$("#fName").value.trim(),role:$("#fRole").value};
    if(u&&$("#fPassword").value)payload.password=$("#fPassword").value;
    await invokeFunction("admin-user",payload);
    toast("اطلاعات کاربر ذخیره شد.");await refreshRefs(true);renderUsers();
  });
  $("#fRole").onchange=()=>{$("#fNidLabel").textContent=$("#fRole").value==="teacher"?"کد معلم (نام کاربری)":"کد ملی (نام کاربری)";};
}
async function deleteUser(id){
  if(!confirm("دسترسی این کاربر به سامانه مدرسه قطع شود؟ حساب اصلی و اطلاعات او در سرویس‌های دیگر حفظ می‌شوند."))return;
  try{
    await invokeFunction("admin-user",{action:"delete",user_id:id});
    toast("دسترسی کاربر به سامانه مدرسه قطع شد؛ حساب اصلی حذف نشد.");await refreshRefs(true);renderUsers();
  }catch(e){toast(errText(e),true);}
}
async function setUserAccess(id,active){
  if(!confirm("دسترسی این کاربر به سامانه مدرسه فعال شود؟"))return;
  try{
    await invokeFunction("admin-user",{action:"set_active",user_id:id,active});
    toast("دسترسی کاربر به سامانه مدرسه فعال شد.");await refreshRefs(true);renderUsers();
  }catch(e){toast(errText(e),true);}
}

async function renderStructure(){
  setPage("ساختار آموزشی","ثبت پایه، کلاس و درس برای هر پایه");
  await refreshRefs();
  const gradeRows=state.grades.map(g=>`<tr><td>${esc(g.title)}</td><td>${g.sort_order}</td><td><div class="actions"><button class="btn btn-ghost edit-grade" data-id="${g.id}">ویرایش</button><button class="btn btn-ghost danger del-grade" data-id="${g.id}">حذف</button></div></td></tr>`);
  const classRows=state.classes.map(c=>`<tr><td>${esc(className(c.id))}</td><td>${esc(c.academic_year)}</td><td><div class="actions"><button class="btn btn-ghost edit-class" data-id="${c.id}">ویرایش</button><button class="btn btn-ghost danger del-class" data-id="${c.id}">حذف</button></div></td></tr>`);
  const subjectRows=state.subjects.map(s=>`<tr><td>${esc(s.title)}</td><td>${esc(byId(state.grades,s.grade_id)?.title||"-")}</td><td><div class="actions"><button class="btn btn-ghost edit-subject" data-id="${s.id}">ویرایش</button><button class="btn btn-ghost danger del-subject" data-id="${s.id}">حذف</button></div></td></tr>`);
  $("#content").innerHTML=`<div class="grid-3">
    <div class="card"><div class="panel-head"><h3>پایه‌ها</h3><button class="btn btn-primary" id="addGrade">+</button></div>${table(["عنوان","ترتیب","عملیات"],gradeRows)}</div>
    <div class="card"><div class="panel-head"><h3>کلاس‌ها</h3><button class="btn btn-primary" id="addClass">+</button></div>${table(["کلاس","سال","عملیات"],classRows)}</div>
    <div class="card"><div class="panel-head"><h3>دروس</h3><button class="btn btn-primary" id="addSubject">+</button></div>${table(["درس","پایه","عملیات"],subjectRows)}</div>
  </div>`;
  $("#addGrade").onclick=()=>gradeModal(); $("#addClass").onclick=()=>classModal(); $("#addSubject").onclick=()=>subjectModal();
  document.querySelectorAll(".edit-grade").forEach(b=>b.onclick=()=>gradeModal(byId(state.grades,b.dataset.id)));
  document.querySelectorAll(".edit-class").forEach(b=>b.onclick=()=>classModal(byId(state.classes,b.dataset.id)));
  document.querySelectorAll(".edit-subject").forEach(b=>b.onclick=()=>subjectModal(byId(state.subjects,b.dataset.id)));
  document.querySelectorAll(".del-grade").forEach(b=>b.onclick=()=>remove("grade_levels",b.dataset.id));
  document.querySelectorAll(".del-class").forEach(b=>b.onclick=()=>remove("classes",b.dataset.id));
  document.querySelectorAll(".del-subject").forEach(b=>b.onclick=()=>remove("subjects",b.dataset.id));
}
function gradeModal(g=null){modal(g?"ویرایش پایه":"پایه جدید",`<div class="form-grid"><label><span>عنوان پایه</span><input id="gTitle" value="${esc(g?.title||"")}"></label><label><span>ترتیب</span><input id="gSort" type="text" inputmode="decimal" value="${g?.sort_order??0}"></label></div>`,async()=>{const payload={title:$("#gTitle").value.trim(),sort_order:Number(toEnDigits($("#gSort").value||0))};const q=g?state.sb.from("grade_levels").update(payload).eq("id",g.id):state.sb.from("grade_levels").insert(payload);const {error}=await q;if(error)throw error;await refreshRefs(true);renderStructure();});}
function classModal(c=null){modal(c?"ویرایش کلاس":"کلاس جدید",`<div class="form-grid"><label><span>پایه</span><select id="cGrade">${state.grades.map(g=>`<option value="${g.id}" ${c?.grade_id===g.id?"selected":""}>${esc(g.title)}</option>`).join("")}</select></label><label><span>نام کلاس</span><input id="cTitle" value="${esc(c?.title||"")}"></label><label><span>سال تحصیلی</span><input id="cYear" value="${esc(c?.academic_year||"1405-1406")}"></label></div>`,async()=>{const payload={grade_id:$("#cGrade").value,title:$("#cTitle").value.trim(),academic_year:$("#cYear").value.trim()};const q=c?state.sb.from("classes").update(payload).eq("id",c.id):state.sb.from("classes").insert(payload);const {error}=await q;if(error)throw error;await refreshRefs(true);renderStructure();});}
function subjectModal(s=null){modal(s?"ویرایش درس":"درس جدید",`<div class="form-grid"><label><span>پایه</span><select id="sGrade">${state.grades.map(g=>`<option value="${g.id}" ${s?.grade_id===g.id?"selected":""}>${esc(g.title)}</option>`).join("")}</select></label><label><span>نام درس</span><input id="sTitle" value="${esc(s?.title||"")}"></label></div>`,async()=>{const payload={grade_id:$("#sGrade").value,title:$("#sTitle").value.trim()};const q=s?state.sb.from("subjects").update(payload).eq("id",s.id):state.sb.from("subjects").insert(payload);const {error}=await q;if(error)throw error;await refreshRefs(true);renderStructure();});}
async function remove(tbl,id){if(!confirm("این مورد حذف شود؟ داده‌های وابسته نیز ممکن است حذف شوند."))return;const {error}=await state.sb.from(tbl).delete().eq("id",id);if(error)return toast(errText(error),true);toast("حذف شد.");await refreshRefs(true);renderStructure();}

async function renderAssignments(){
  setPage("تخصیص‌ها و نماینده کلاس","عضویت دانش‌آموز، معلم هر درس و نماینده کلاس");
  await refreshRefs();
  const teachers=state.profiles.filter(p=>p.role==="teacher"),students=window.SchoolV7.sortStudents(state.profiles.filter(p=>p.role==="student"));
  const ar=state.assignments.map(a=>`<tr><td>${esc(userName(a.teacher_id))}</td><td>${esc(className(a.class_id))}</td><td>${esc(subjectName(a.subject_id))}</td><td><button class="btn btn-ghost danger del-asg" data-id="${a.id}">حذف</button></td></tr>`);
  const teacherOptions=teachers.filter(t=>t.active!==false).sort((a,b)=>a.full_name.localeCompare(b.full_name,"fa"));
  const initialQuickClass=state.classes.find(x=>x.title==="292")||state.classes[0];
  let quickClassId=initialQuickClass?.id||"";
  const quickSubjects=(classId)=>{const c=state.classes.find(x=>x.id===classId);return c?state.subjects.filter(x=>x.grade_id===c.grade_id).sort((a,b)=>a.title.localeCompare(b.title,"fa")):[];};
  const quickExisting=(classId)=>state.assignments.filter(a=>a.class_id===classId);
  const quickRows=(classId)=>{const subs=quickSubjects(classId),existing=quickExisting(classId);return subs.map((sub,i)=>{const old=existing.find(a=>a.subject_id===sub.id);return '<tr><td>'+(i+1)+'</td><td><strong>'+esc(sub.title)+'</strong></td><td><div class="quick292-picker" style="position:relative;min-width:230px"><input type="search" class="quick292-picker-input" data-subject="'+sub.id+'" value="'+esc(old?userName(old.teacher_id):"")+'" placeholder="جستجو و انتخاب دبیر…" autocomplete="off" style="width:100%"><div class="quick292-picker-results" data-subject="'+sub.id+'" hidden style="position:absolute;z-index:9999;top:calc(100% + 5px);right:0;left:0;max-height:190px;overflow-y:auto;overflow-x:hidden;background:#fff;color:#123b35;opacity:1;border:1px solid #b7d8d0;border-radius:10px;box-shadow:0 10px 28px rgba(0,40,35,.18);isolation:isolate"></div><select class="quick292-teacher" data-subject="'+sub.id+'" hidden><option value="">— انتخاب دبیر —</option>'+teacherOptions.map(t=>'<option value="'+t.id+'" '+(old?.teacher_id===t.id?'selected':'')+'>'+esc(t.full_name)+'</option>').join("")+'</select></div></td><td class="quick292-status">'+(old?esc(userName(old.teacher_id)):'<span class="muted">تخصیص‌نیافته</span>')+'</td></tr>';}).join("");};
  const quickAssignHtml='<div class="card wide" style="border:2px solid var(--brand)"><div class="panel-head"><div><h3>تخصیص سریع دبیران به کلاس</h3><p class="muted">کلاس را انتخاب کنید؛ سپس برای هر درس دبیر مربوط را جستجو و انتخاب کنید.</p></div><span class="badge" id="quickClassAssigned">'+quickExisting(quickClassId).length+' تخصیص فعلی</span></div><label style="display:block;max-width:420px;margin:12px 0"><span style="display:block;margin-bottom:6px;font-weight:600">انتخاب کلاس</span><select id="quickClassSelect" style="width:100%">'+state.classes.slice().sort((a,b)=>className(a.id).localeCompare(className(b.id),"fa")).map(c=>'<option value="'+c.id+'" '+(c.id===quickClassId?'selected':'')+'>'+esc(className(c.id))+'</option>').join("")+'</select></label><div class="table-wrap"><table><thead><tr><th>ردیف</th><th>درس</th><th>جستجو و انتخاب دبیر</th><th>وضعیت فعلی</th></tr></thead><tbody id="quickClassSubjects">'+quickRows(quickClassId)+'</tbody></table></div><div class="panel-head" style="margin-top:16px"><span id="quick292Count" class="muted">۰ درس انتخاب شده</span><button class="btn btn-primary" id="saveQuick292">ذخیره تخصیص‌های کلاس</button></div></div>';
  const rr=state.representatives.map(x=>`<tr><td>${esc(className(x.class_id))}</td><td>${esc(userName(x.student_id))}</td><td><button class="btn btn-ghost danger del-rep" data-c="${x.class_id}">حذف</button></td></tr>`);
  $("#content").innerHTML=`<div class="grid-2">${quickAssignHtml}
  <div class="card"><div class="panel-head"><h3>معلم ↔ کلاس ↔ درس</h3><button class="btn btn-primary" id="addAsg">+ تخصیص</button></div>${table(["معلم","کلاس","درس",""],ar)}</div>
  
  <div class="card"><div class="panel-head"><h3>نماینده کلاس</h3><button class="btn btn-primary" id="addRep">+ نماینده</button></div>${table(["کلاس","نماینده",""],rr)}</div></div>`;
  const allTeacherOptions=teacherOptions.map(t=>({id:t.id,name:t.full_name}));
  let quickInputs=[];
  const updateQuickCount=()=>{const n=quickInputs.filter(x=>x.value).length;const counter=$("#quick292Count");if(counter)counter.textContent=toFaDigits(n)+" درس انتخاب شده";};
  const bindQuickPickers=()=>{
    quickInputs=[...document.querySelectorAll(".quick292-teacher")];
    const pickerInputs=[...document.querySelectorAll(".quick292-picker-input")];
    const renderPickerResults=input=>{
      const subject=input.dataset.subject,box=document.querySelector('.quick292-picker-results[data-subject="'+subject+'"]');if(!box)return;
      const q=input.value.trim().toLocaleLowerCase("fa");
      const matches=allTeacherOptions.filter(t=>!q||String(t.name||"").toLocaleLowerCase("fa").includes(q));
      box.innerHTML=matches.length?matches.map(t=>'<div role="option" tabindex="0" class="quick292-picker-option" data-subject="'+subject+'" data-teacher="'+t.id+'" style="display:flex;align-items:center;min-height:42px;padding:9px 13px;border-bottom:1px solid #e4efeb;background:#fff;color:#123b35;cursor:pointer;direction:rtl">'+esc(t.name)+'</div>').join(""):'<div style="padding:12px;background:#fff;color:#526b65">دبیری با این نام پیدا نشد.</div>';
      box.hidden=false;
    };
    pickerInputs.forEach(input=>{
      input.addEventListener("focus",()=>{const p=input.closest(".quick292-picker"),td=input.closest("td");if(p)p.style.zIndex="100";if(td){td.style.position="relative";td.style.zIndex="100";}renderPickerResults(input);});
      input.addEventListener("input",()=>renderPickerResults(input));
      input.addEventListener("keydown",e=>{if(e.key==="Escape"){const box=document.querySelector('.quick292-picker-results[data-subject="'+input.dataset.subject+'"]');if(box)box.hidden=true;}});
    });
    updateQuickCount();
  };
  bindQuickPickers();
  const classSelect=$("#quickClassSelect");
  if(classSelect)classSelect.addEventListener("change",()=>{
    quickClassId=classSelect.value;
    $("#quickClassSubjects").innerHTML=quickRows(quickClassId);
    $("#quickClassAssigned").textContent=quickExisting(quickClassId).length+" تخصیص فعلی";
    $("#saveQuick292").textContent="ذخیره تخصیص‌های کلاس";
    bindQuickPickers();
  });
  $("#content").addEventListener("click",event=>{
    const option=event.target.closest(".quick292-picker-option");
    if(option){
      const subject=option.dataset.subject,teacher=option.dataset.teacher;
      const input=[...document.querySelectorAll(".quick292-picker-input")].find(x=>x.dataset.subject===subject);
      const select=quickInputs.find(x=>x.dataset.subject===subject),box=document.querySelector('.quick292-picker-results[data-subject="'+subject+'"]');
      const person=allTeacherOptions.find(x=>x.id===teacher);
      if(input&&select&&person){input.value=person.name;select.value=teacher;updateQuickCount();}
      if(box)box.hidden=true;return;
    }
    if(!event.target.closest(".quick292-picker"))document.querySelectorAll(".quick292-picker-results").forEach(box=>box.hidden=true);
  });
  const quickSave=$("#saveQuick292");
  if(quickSave)quickSave.onclick=async()=>{
    const chosen=quickInputs.filter(x=>x.value);
    if(!chosen.length)return toast("ابتدا حداقل یک دبیر برای یک درس انتخاب کنید.",true);
    if(!confirm(toFaDigits(chosen.length)+" تخصیص برای کلاس "+className(quickClassId)+" ذخیره شود؟"))return;
    quickSave.disabled=true;quickSave.textContent="در حال ذخیره…";
    try{
      const current=quickExisting(quickClassId);
      for(const input of chosen){
        const subjectId=input.dataset.subject,teacherId=input.value,old=current.find(a=>a.subject_id===subjectId);
        const q=old?state.sb.from("teacher_assignments").update({teacher_id:teacherId}).eq("id",old.id):state.sb.from("teacher_assignments").insert({teacher_id:teacherId,class_id:quickClassId,subject_id:subjectId});
        const {error}=await q;if(error)throw error;
      }
      toast(toFaDigits(chosen.length)+" تخصیص برای "+className(quickClassId)+" ذخیره شد.");
      await refreshRefs(true);renderAssignments();
    }catch(error){toast(errText(error),true);}
    finally{quickSave.disabled=false;quickSave.textContent="ذخیره تخصیص‌های کلاس";}
  };
  $("#addAsg").onclick=()=>modal("تخصیص معلم",`<div class="form-grid"><label><span>معلم</span><select id="aTeacher">${teachers.map(x=>`<option value="${x.id}">${esc(x.full_name)}</option>`).join("")}</select></label><label><span>کلاس</span><select id="aClass">${state.classes.map(x=>`<option value="${x.id}">${esc(className(x.id))}</option>`).join("")}</select></label><label><span>درس</span><select id="aSubject">${state.subjects.map(x=>`<option value="${x.id}">${esc(x.title)}</option>`).join("")}</select></label></div>`,async()=>{const {error}=await state.sb.from("teacher_assignments").insert({teacher_id:$("#aTeacher").value,class_id:$("#aClass").value,subject_id:$("#aSubject").value});if(error)throw error;await refreshRefs(true);renderAssignments();});
  $("#addRep").onclick=()=>{
    modal("ثبت نماینده کلاس",`<div class="form-grid"><label><span>کلاس</span><select id="rClass">${state.classes.map(x=>`<option value="${x.id}">${esc(className(x.id))}</option>`).join("")}</select></label><label><span>دانش‌آموز عضو کلاس</span><select id="rStudent" required></select></label></div>`,async()=>{
      const classId=$("#rClass").value,studentId=$("#rStudent").value;
      if(!studentId||!state.classStudents.some(cs=>cs.class_id===classId&&cs.student_id===studentId))throw new Error("نماینده باید عضو همان کلاس باشد.");
      const {error}=await state.sb.from("class_representatives").upsert({class_id:classId,student_id:studentId});
      if(error)throw error;
      await refreshRefs(true);await renderAssignments();
    });
    const updateStudents=()=>{
      const classId=$("#rClass").value;
      const enrolled=students.filter(student=>student.active!==false&&state.classStudents.some(cs=>cs.class_id===classId&&cs.student_id===student.id));
      $("#rStudent").innerHTML=enrolled.map(student=>`<option value="${student.id}">${esc(student.full_name)}</option>`).join("");
      $("#rStudent").required=true;
      $("#rStudent").disabled=!enrolled.length;
    };
    $("#rClass").onchange=updateStudents;
    updateStudents();
  };
  document.querySelectorAll(".del-asg").forEach(b=>b.onclick=async()=>{await state.sb.from("teacher_assignments").delete().eq("id",b.dataset.id);await refreshRefs(true);renderAssignments();});
  document.querySelectorAll(".del-cs").forEach(b=>b.onclick=async()=>{await state.sb.from("class_students").delete().eq("class_id",b.dataset.c).eq("student_id",b.dataset.s);await refreshRefs(true);renderAssignments();});
  document.querySelectorAll(".del-rep").forEach(b=>b.onclick=async()=>{await state.sb.from("class_representatives").delete().eq("class_id",b.dataset.c);await refreshRefs(true);renderAssignments();});
}

async function renderClassroomJournal(){
  setPage("دفتر کلاسی","حضور و غیاب، نمرات، انضباط و دعوت اولیا");
  await refreshRefs();
  const isManager=state.profile.role==="manager";
  const courses=isManager?state.classes.flatMap(c=>state.subjects.filter(x=>x.grade_id===c.grade_id).map(x=>({class_id:c.id,subject_id:x.id}))):state.assignments.filter(x=>x.teacher_id===state.profile.id);
  const unique=[...new Map(courses.map(x=>[x.class_id+"|"+x.subject_id,x])).values()];
  if(!unique.length){$("#content").innerHTML='<div class="card empty">هیچ کلاس و درسی به حساب شما تخصیص داده نشده است.</div>';return;}
  const options=unique.map(x=>'<option value="'+x.class_id+'|'+x.subject_id+'">'+esc(className(x.class_id))+' — '+esc(subjectName(x.subject_id))+'</option>').join("");
  $("#content").innerHTML='<div class="card"><div class="toolbar"><label><span>کلاس و درس</span><select id="journalCourse">'+options+'</select></label><label><span>جلسه</span><select id="journalSession" disabled></select></label><button class="btn btn-primary" id="newJournalSession">+ جلسه جدید</button></div><div id="journalMeta" class="muted" style="margin-top:10px"></div><div id="journalSessionFields" class="form-grid" style="margin-top:12px"></div></div><div class="card"><div id="journalTabs" class="actions" style="display:flex;flex-wrap:wrap;gap:8px"><button class="btn btn-primary" data-jtab="attendance">حضور و غیاب</button><button class="btn btn-ghost" data-jtab="scores">ثبت نمره</button><button class="btn btn-ghost" data-jtab="behavior">ثبت بی‌انضباطی و تشویقی</button><button class="btn btn-ghost" data-jtab="invitations">ثبت دعوت از اولیا</button></div><div id="journalArea" style="margin-top:16px"></div></div>';
  let course=null,session=null,sessions=[],students=[],activeTab="attendance",attendanceMap=new Map(),journalScorePeriod="نوبت اول";
  const collator=new Intl.Collator("fa-IR",{sensitivity:"base",ignorePunctuation:true});
  const normalize=v=>String(v||"").normalize("NFC").replace(/[يى]/g,"ی").replace(/ك/g,"ک").replace(/[\u200c\u200f\u200e]/g," ").trim().replace(/\s+/g," ");
  const dateFa=v=>v?new Intl.DateTimeFormat("fa-IR-u-ca-persian",{dateStyle:"full",timeZone:"Asia/Tehran"}).format(new Date(v+"T12:00:00")):"—";
  const statusOptions=[["present","حاضر"],["absent","غایب"],["excused","غیبت موجه"],["late","تأخیر"]];
  const statusLabel=v=>statusOptions.find(x=>x[0]===v)?.[1]||"ثبت نشده";
  const loadSessions=async()=>{
    const parts=$("#journalCourse").value.split("|");course={classId:parts[0],subjectId:parts[1]};
    const ids=state.classStudents.filter(x=>x.class_id===course.classId).map(x=>x.student_id);
    students=state.profiles.filter(x=>ids.includes(x.id)&&x.role==="student").sort((a,b)=>collator.compare(normalize(a.last_name||a.full_name),normalize(b.last_name||b.full_name))||collator.compare(normalize(a.first_name),normalize(b.first_name))||collator.compare(normalize(a.full_name),normalize(b.full_name)));
    const result=await state.sb.from("classroom_sessions").select("*").eq("class_id",course.classId).eq("subject_id",course.subjectId).order("session_number");
    if(result.error)throw result.error;sessions=result.data||[];
    const sel=$("#journalSession");
    sel.innerHTML=sessions.length?sessions.map(x=>'<option value="'+x.id+'">جلسه '+toFaDigits(x.session_number)+' — '+dateFa(x.session_date)+'</option>').join(""):'<option value="">جلسه‌ای ثبت نشده</option>';
    sel.disabled=!sessions.length;session=sessions.length?sessions[sessions.length-1]:null;if(session)sel.value=session.id;
    await renderJournalTab();
  };
  const setTab=()=>document.querySelectorAll("[data-jtab]").forEach(b=>{b.classList.toggle("btn-primary",b.dataset.jtab===activeTab);b.classList.toggle("btn-ghost",b.dataset.jtab!==activeTab);});
  const renderJournalTab=async()=>{
    setTab();const area=$("#journalArea");
    if(!session){$("#journalMeta").textContent="برای این درس هنوز جلسه‌ای ایجاد نشده است.";area.innerHTML='<div class="empty">برای شروع روی «جلسه جدید» بزنید.</div>';return;}
    $("#journalMeta").textContent="جلسه "+toFaDigits(session.session_number)+" · "+dateFa(session.session_date)+" · "+toFaDigits(students.length)+" دانش‌آموز";
    $("#journalSessionFields").innerHTML='<label class="wide"><span>تاریخ جلسه</span><div id="journalEditDatePicker" class="jalali-picker"></div><input id="journalEditDate" type="hidden" value="'+session.session_date+'"></label><label><span>موضوع تدریس</span><input id="journalLessonTopic" maxlength="500" value="'+esc(session.lesson_topic||"")+'" placeholder="موضوع تدریس این جلسه"></label><label class="wide"><span>یادداشت جلسه</span><input id="journalLessonNotes" maxlength="3000" value="'+esc(session.notes||"")+'" placeholder="توضیحات تکمیلی"></label>';
    mountJalaliPicker("journalEditDatePicker","journalEditDate",new Date(session.session_date+"T12:00:00"),true,true);
    const saveSessionMeta=async()=>{const patch={session_date:$("#journalEditDate").value,lesson_topic:$("#journalLessonTopic").value.trim()||null,notes:$("#journalLessonNotes").value.trim()||null,updated_at:new Date().toISOString()};if(!patch.session_date)return toast("تاریخ جلسه را انتخاب کنید.",true);const r=await state.sb.from("classroom_sessions").update(patch).eq("id",session.id);if(r.error)return toast(errText(r.error),true);if(patch.session_date!==session.session_date){const ar=await state.sb.from("attendance_records").update({attendance_date:patch.session_date,updated_at:new Date().toISOString()}).eq("classroom_session_id",session.id);if(ar.error)return toast("تاریخ جلسه ذخیره شد اما بروزرسانی تاریخ حضور و غیاب انجام نشد: "+errText(ar.error),true);}Object.assign(session,patch);const ix=sessions.findIndex(x=>x.id===session.id);if(ix>=0)sessions[ix]=session;$("#journalMeta").textContent="جلسه "+toFaDigits(session.session_number)+" · "+dateFa(session.session_date)+" · "+toFaDigits(students.length)+" دانش‌آموز";toast("مشخصات جلسه ذخیره شد.");};
    ["journalEditDate","journalLessonTopic","journalLessonNotes"].forEach(id=>$("#"+id).addEventListener("change",saveSessionMeta));
    $("#journalEditDatePicker").addEventListener("click",e=>{if(e.target.closest(".days-grid button"))saveSessionMeta();});
    if(activeTab==="attendance"){
      const res=await state.sb.from("attendance_records").select("*").eq("classroom_session_id",session.id);if(res.error)throw res.error;
      attendanceMap=new Map((res.data||[]).map(x=>[x.student_id,x]));
      const rows=students.map((st,i)=>{const old=attendanceMap.get(st.id),v=old?.status||"";return '<tr><td>'+toFaDigits(i+1)+'</td><td>'+esc(st.full_name)+'</td><td><div class="journal-status-grid">'+statusOptions.map(x=>'<button type="button" class="journal-status-cell '+(x[0]===v?'active':'')+'" data-student="'+st.id+'" data-status="'+x[0]+'" title="'+x[1]+'" aria-label="'+x[1]+'">'+({present:"ح",absent:"غ",excused:"م",late:"ت"}[x[0]])+'</button>').join("")+'</div></td><td class="journal-save-state">'+(old?'<span class="badge">ذخیره شده</span>':'<span class="muted">ذخیره نشده</span>')+'</td></tr>';}).join("");
      area.innerHTML='<div class="panel-head"><div><h3>حضور و غیاب</h3><p class="muted">تغییر وضعیت هر دانش‌آموز خودکار ذخیره می‌شود.</p></div></div>'+table(["ردیف","نام و نام خانوادگی","وضعیت","ذخیره"],rows,"دانش‌آموزی در این کلاس ثبت نشده است.");
      area.querySelectorAll(".journal-status-cell").forEach(btn=>btn.onclick=async()=>{
        const id=btn.dataset.student,tr=btn.closest("tr"),old=attendanceMap.get(id),status=btn.dataset.status;tr.querySelectorAll(".journal-status-cell").forEach(x=>{x.disabled=true;x.classList.toggle("active",x===btn);});tr.querySelector(".journal-save-state").textContent="در حال ذخیره…";
        try{const payload={student_id:id,class_id:course.classId,subject_id:course.subjectId,classroom_session_id:session.id,attendance_date:session.session_date,status:status,delay_minutes:0,recorded_by:state.profile.id,updated_at:new Date().toISOString()};
          if(old){const r=await state.sb.from("attendance_records").update(payload).eq("id",old.id);if(r.error)throw r.error;Object.assign(old,payload);}
          else{const r=await state.sb.from("attendance_records").insert(payload).select("*").single();if(r.error)throw r.error;attendanceMap.set(id,r.data);}
          tr.querySelector(".journal-save-state").innerHTML='<span class="badge">ذخیره شد</span>';
        }catch(e){toast(errText(e),true);tr.querySelector(".journal-save-state").textContent="خطا در ذخیره";tr.querySelectorAll(".journal-status-cell").forEach(x=>x.classList.toggle("active",x.dataset.status===(old?.status||"")));}finally{tr.querySelectorAll(".journal-status-cell").forEach(x=>x.disabled=false);}
      });
    }else if(activeTab==="scores"){
      const res=await state.sb.from("scores").select("*").eq("class_id",course.classId).eq("subject_id",course.subjectId).eq("period",journalScorePeriod);if(res.error)throw res.error;
      const map=new Map((res.data||[]).map(x=>[x.student_id,x]));
      const rows=students.map((st,i)=>{const sc=map.get(st.id)||{};return '<tr data-student="'+st.id+'"><td>'+toFaDigits(i+1)+'</td><td>'+esc(st.full_name)+'</td><td><input class="journal-cont" inputmode="decimal" value="'+(sc.continuous_score??"")+'" placeholder="—"></td><td><input class="journal-final" inputmode="decimal" value="'+(sc.final_score??"")+'" placeholder="—"></td></tr>';}).join("");
      area.innerHTML='<h3>ثبت نمرات</h3><div class="toolbar" style="margin:12px 0"><label><span>نمره یکسان برای همه</span><input id="journalBulkScore" inputmode="decimal" placeholder="مثلاً ۲۰"></label><label><span>نوع نمره</span><select id="journalBulkType"><option value="continuous">تکوینی</option><option value="final">پایانی</option></select></label><button class="btn btn-ghost" id="journalBulkApply">اعمال برای همه</button><label><span>دوره</span><select id="journalPeriod"><option value="نوبت اول" '+(journalScorePeriod==="نوبت اول"?"selected":"")+' >نوبت اول</option><option value="نوبت دوم" '+(journalScorePeriod==="نوبت دوم"?"selected":"")+' >نوبت دوم</option></select></label></div>'+table(["ردیف","نام دانش‌آموز","تکوینی","پایانی"],rows)+ '<div class="actions" style="justify-content:flex-end;margin-top:14px"><button class="btn btn-primary" id="journalSaveScores">ذخیره نمرات</button></div>';
      $("#journalPeriod").onchange=async()=>{journalScorePeriod=$("#journalPeriod").value;await renderJournalTab();};
      $("#journalBulkApply").onclick=()=>{const raw=toEnDigits($("#journalBulkScore").value.trim()),v=Number(raw);if(raw===""||!Number.isFinite(v)||v<0||v>20)return toast("نمره باید بین ۰ تا ۲۰ باشد.",true);area.querySelectorAll($("#journalBulkType").value==="continuous"?".journal-cont":".journal-final").forEach(x=>x.value=String(v));};
      $("#journalSaveScores").onclick=async()=>{const jobs=[...area.querySelectorAll("tbody tr")].map(tr=>({p_student:tr.dataset.student,p_class:course.classId,p_subject:course.subjectId,p_period:$("#journalPeriod").value,p_continuous:num(tr.querySelector(".journal-cont").value),p_final:num(tr.querySelector(".journal-final").value)}));const btn=$("#journalSaveScores");btn.disabled=true;try{for(let i=0;i<jobs.length;i+=10){const out=await Promise.all(jobs.slice(i,i+10).map(x=>state.sb.rpc("save_score",x)));const bad=out.find(x=>x.error);if(bad)throw bad.error;}toast("نمرات ذخیره شدند.");}catch(e){toast(errText(e),true);}finally{btn.disabled=false;}};
    }else if(activeTab==="behavior"){
      const res=await state.sb.from("behavior_categories").select("id,title").order("title");if(res.error)throw res.error;const cats=res.data||[],catOptions=cats.map(x=>'<option value="'+x.id+'">'+esc(x.title)+'</option>').join("");
      const rows=students.map((st,i)=>'<tr data-student="'+st.id+'"><td>'+toFaDigits(i+1)+'</td><td>'+esc(st.full_name)+'</td><td><select class="journal-behavior-type"><option value="positive">تشویقی</option><option value="negative">بی‌انضباطی</option></select></td><td><select class="journal-behavior-category">'+catOptions+'</select><input class="journal-behavior-note" placeholder="شرح کوتاه" style="margin-top:6px"></td><td><button class="btn btn-primary journal-behavior-save">ثبت</button></td></tr>').join("");
      area.innerHTML='<h3>ثبت بی‌انضباطی و تشویقی</h3>'+table(["ردیف","دانش‌آموز","نوع","دسته و شرح","عملیات"],rows);
      area.querySelectorAll(".journal-behavior-save").forEach(btn=>btn.onclick=async()=>{const tr=btn.closest("tr"),type=tr.querySelector(".journal-behavior-type").value,cat=tr.querySelector(".journal-behavior-category").value,note=tr.querySelector(".journal-behavior-note").value.trim();if(!cat||!note)return toast("دسته و شرح رویداد را وارد کنید.",true);btn.disabled=true;try{const r=await state.sb.from("behavior_events").insert({student_id:tr.dataset.student,class_id:course.classId,subject_id:course.subjectId,event_date:session.session_date,category:cat,event_type:type,title:cats.find(x=>x.id===cat)?.title||"رویداد کلاسی",description:note,points:type==="positive"?1:-1,recorded_by:state.profile.id});if(r.error)throw r.error;toast("رویداد ثبت شد.");tr.querySelector(".journal-behavior-note").value="";}catch(e){toast(errText(e),true);}finally{btn.disabled=false;}});
    }else if(activeTab==="invitations"){
      const res=await state.sb.from("classroom_parent_invitations").select("*").eq("class_id",course.classId).eq("subject_id",course.subjectId).order("invitation_date",{ascending:false}).limit(50);if(res.error)throw res.error;
      const studentOptions=students.map(x=>'<option value="'+x.id+'">'+esc(x.full_name)+'</option>').join("");
      const rows=(res.data||[]).map(x=>'<tr><td>'+esc(userName(x.student_id))+'</td><td>'+dateFa(x.invitation_date)+'</td><td>'+esc(x.reason)+'</td><td>'+esc(({planned:"برنامه‌ریزی‌شده",sent:"دعوت‌شده",attended:"حاضر شد",cancelled:"لغو"})[x.status]||x.status)+'</td></tr>').join("");
      area.innerHTML='<h3>ثبت دعوت از اولیا</h3><div class="form-grid"><label><span>دانش‌آموز</span><select id="journalInviteStudent">'+studentOptions+'</select></label><label><span>تاریخ دعوت</span><div id="journalInviteDatePicker" class="jalali-picker"></div><input id="journalInviteDate" type="hidden" value="'+session.session_date+'"></label><label><span>نام ولی</span><input id="journalGuardianName" placeholder="نام پدر یا مادر"></label><label><span>شماره تماس</span><input id="journalGuardianPhone" inputmode="tel" placeholder="اختیاری"></label><label class="wide"><span>علت دعوت</span><input id="journalInviteReason" maxlength="500" placeholder="علت دعوت از اولیا"></label><label class="wide"><span>توضیحات</span><textarea id="journalInviteNotes" rows="2"></textarea></label></div><div class="actions" style="justify-content:flex-end;margin:12px 0"><button class="btn btn-primary" id="journalSaveInvite">ثبت دعوت</button></div><h3>سوابق دعوت‌ها</h3>'+table(["دانش‌آموز","تاریخ","علت","وضعیت"],rows,"هنوز دعوتی ثبت نشده است.");
      mountJalaliPicker("journalInviteDatePicker","journalInviteDate",new Date(session.session_date+"T12:00:00"),true,true);
      $("#journalInviteDatePicker").addEventListener("click",e=>{if(e.target.closest(".days-grid button"))$("#journalInviteDate").dataset.changed="1";});
      $("#journalSaveInvite").onclick=async()=>{const reason=$("#journalInviteReason").value.trim();if(reason.length<2)return toast("علت دعوت را وارد کنید.",true);const btn=$("#journalSaveInvite");btn.disabled=true;try{const r=await state.sb.from("classroom_parent_invitations").insert({student_id:$("#journalInviteStudent").value,class_id:course.classId,subject_id:course.subjectId,teacher_id:state.profile.id,invitation_date:$("#journalInviteDate").value,guardian_name:$("#journalGuardianName").value.trim()||null,contact_phone:$("#journalGuardianPhone").value.trim()||null,reason,notes:$("#journalInviteNotes").value.trim()||null});if(r.error)throw r.error;toast("دعوت اولیا ثبت شد.");await renderJournalTab();}catch(e){toast(errText(e),true);}finally{btn.disabled=false;}};
    }
  };
  $("#journalCourse").onchange=async()=>{session=null;await loadSessions();};
  $("#journalSession").onchange=async()=>{session=sessions.find(x=>x.id===$("#journalSession").value)||null;await renderJournalTab();};
  $("#newJournalSession").onclick=async()=>{const max=Math.max(0,...sessions.map(x=>Number(x.session_number)||0)),d=new Date(),date=new Date(d.getTime()-d.getTimezoneOffset()*60000).toISOString().slice(0,10);const r=await state.sb.from("classroom_sessions").insert({class_id:course.classId,subject_id:course.subjectId,teacher_id:state.profile.id,session_number:max+1,session_date:date}).select("*").single();if(r.error)return toast(errText(r.error),true);sessions.push(r.data);session=r.data;$("#journalSession").disabled=false;$("#journalSession").innerHTML=sessions.map(x=>'<option value="'+x.id+'">جلسه '+toFaDigits(x.session_number)+' — '+dateFa(x.session_date)+'</option>').join("");$("#journalSession").value=session.id;await renderJournalTab();};
  $("#journalTabs").querySelectorAll("[data-jtab]").forEach(b=>b.onclick=async()=>{activeTab=b.dataset.jtab;try{await renderJournalTab();}catch(e){toast(errText(e),true);}});
  await loadSessions();
}

async function renderScores(){
  setPage("ثبت نمرات","نمره تکوینی، پایانی و محاسبه خودکار نمره درس");
  await refreshRefs();
  const asgs=state.profile.role==="manager"
    ? state.classes.flatMap(c=>state.subjects.filter(s=>s.grade_id===c.grade_id).map(s=>({class_id:c.id,subject_id:s.id,teacher_id:null})))
    : state.assignments.filter(a=>a.teacher_id===state.profile.id);
  if(!asgs.length){$("#content").innerHTML='<div class="card empty">هیچ کلاس/درسی برای ثبت نمره در دسترس نیست.</div>';return;}
  const opts=asgs.map(a=>`<option value="${a.class_id}|${a.subject_id}">${esc(className(a.class_id))} — ${esc(subjectName(a.subject_id))}</option>`).join("");
  $("#content").innerHTML=`<div class="card"><div class="toolbar"><label><span>کلاس و درس</span><select id="scoreCourse">${opts}</select></label>
  <label><span>دوره</span><select id="scorePeriod"><option value="نوبت اول">نوبت اول</option><option value="نوبت دوم">نوبت دوم</option></select></label><button class="btn btn-primary" id="loadScores">نمایش دانش‌آموزان</button></div></div><div id="scoreArea"></div>`;
  $("#loadScores").onclick=loadScoreGrid; await loadScoreGrid();
}
async function loadScoreGrid(){
  const [classId,subjectId]=($("#scoreCourse").value||"|").split("|"), period=$("#scorePeriod").value||"نوبت اول";
  const memberships=state.classStudents.filter(x=>x.class_id===classId), ids=memberships.map(x=>x.student_id);
  const faCollator=new Intl.Collator("fa-IR",{usage:"sort",sensitivity:"base",ignorePunctuation:true,numeric:false});
  const normalizeFa=value=>String(value||"").normalize("NFC").replace(/[يى]/g,"ی").replace(/ك/g,"ک").replace(/[\u200c\u200f\u200e]/g," ").trim().replace(/\s+/g," ");
  // Sort using the exact first_name and last_name columns imported from the official Excel roster.
  const students=state.profiles.filter(p=>ids.includes(p.id)&&p.role==="student")
    .sort((a,b)=>faCollator.compare(normalizeFa(a.last_name),normalizeFa(b.last_name))
      ||faCollator.compare(normalizeFa(a.first_name),normalizeFa(b.first_name))
      ||String(a.id).localeCompare(String(b.id)));
  const {data:scores,error}=await state.sb.from("scores").select("*").eq("class_id",classId).eq("subject_id",subjectId).eq("period",period);
  if(error)throw error; const sm=new Map((scores||[]).map(s=>[s.student_id,s]));
  const {data:globalScoreSettings,error:globalSettingsError}=await state.sb.from("school_settings").select("continuous_scores_open,final_scores_open").eq("id",true).single();
  if(globalSettingsError)throw globalSettingsError;
  const isManager=state.profile.role==="manager";
  const continuousGloballyLocked=!isManager&&globalScoreSettings.continuous_scores_open===false;
  const finalGloballyLocked=!isManager&&globalScoreSettings.final_scores_open===false;
  const rows=students.map((st,index)=>{const s=sm.get(st.id)||{};const contLocked=s.continuous_locked||continuousGloballyLocked,finLocked=s.final_locked||finalGloballyLocked; return `<tr data-student="${st.id}"><td class="row-number">${toFaDigits(index+1)}</td><td>${esc(st.full_name)}</td>
    <td><input class="score-input cont ${contLocked?"locked-input":""}" type="text" inputmode="decimal" min="0" max="20" step=".25" value="${s.continuous_score??""}" ${contLocked?"disabled":""}></td>
    <td><input class="score-input fin ${finLocked?"locked-input":""}" type="text" inputmode="decimal" min="0" max="20" step=".25" value="${s.final_score??""}" ${finLocked?"disabled":""}></td>
    <td class="score-summary">${s.lesson_score??"-"}</td><td>${contLocked?'<span class="badge warn">تکوینی قفل</span>':""} ${finLocked?'<span class="badge warn">پایانی قفل</span>':""}</td></tr>`;});
  const lockButtons=isManager?"":`<button class="btn btn-ghost" id="finalizeBtn">ثبت نهایی نمرات</button>`;
  $("#scoreArea").innerHTML=`<div class="card"><div class="panel-head"><div><h3>${esc(className(classId))} — ${esc(subjectName(subjectId))}</h3><p class="muted">فرمول: (تکوینی + پایانی) ÷ ۲</p></div>
  <div class="actions"><button class="btn btn-primary" id="saveScores">ثبت نمرات</button>${lockButtons}</div></div><br>
  ${table(["ردیف","نام و نام خانوادگی","تکوینی","پایانی","نمره درس","وضعیت"],rows,"دانش‌آموزی در این کلاس ثبت نشده است.")}</div>`;
  document.querySelectorAll("#scoreArea tbody input").forEach(inp=>inp.addEventListener("input",e=>{const tr=e.target.closest("tr"),a=tr.querySelector(".cont").value,b=tr.querySelector(".fin").value;tr.querySelector(".score-summary").textContent=(a!==""&&b!=="")?((Number(toEnDigits(a))+Number(toEnDigits(b)))/2).toFixed(2):"-";}));
  $("#saveScores").onclick=()=>saveScores(classId,subjectId,period);
  if($("#finalizeBtn"))$("#finalizeBtn").onclick=()=>chooseLock(classId,subjectId,period,true,false);
}
async function saveScores(classId,subjectId,period){
  const rows=[...document.querySelectorAll("#scoreArea tbody tr")];
  const jobs=rows.map(tr=>({
    p_student:tr.dataset.student,
    p_class:classId,
    p_subject:subjectId,
    p_period:period,
    p_continuous:num(tr.querySelector(".cont").value),
    p_final:num(tr.querySelector(".fin").value)
  }));

  // درخواست‌ها در دسته‌های کوچک موازی می‌شوند تا هم سریع باشد و هم به API فشار ناگهانی وارد نشود.
  const batchSize=10;
  for(let i=0;i<jobs.length;i+=batchSize){
    const results=await Promise.all(
      jobs.slice(i,i+batchSize).map(args=>state.sb.rpc("save_score",args))
    );
    const failed=results.find(r=>r.error);
    if(failed?.error) throw failed.error;
  }

  toast("نمرات به‌صورت موقت ذخیره شدند.");
  await loadScoreGrid();
}
function chooseLock(classId,subjectId,period,locked,isManager){
  const options=isManager?'<option value="continuous">تکوینی</option><option value="final">پایانی</option><option value="both">هر دو</option>':'<option value="continuous">تکوینی</option><option value="final">پایانی</option>';
  modal(locked?"انتخاب بخش برای قفل":"بازگشایی نمرات",`<label><span>بخش</span><select id="lockPart">${options}</select></label><div class="alert alert-info" style="margin-top:12px">${locked?"پس از قفل، معلم امکان تغییر این بخش را ندارد.":"بخش انتخاب‌شده دوباره قابل ویرایش می‌شود."}</div>`,async()=>{
    await saveScores(classId,subjectId,period);
    const {error}=await state.sb.rpc("set_score_lock",{p_class:classId,p_subject:subjectId,p_period:period,p_component:$("#lockPart").value,p_locked:locked});
    if(error)throw error;toast(locked?"نمرات قفل شدند.":"نمرات بازگشایی شدند.");await loadScoreGrid();
  },locked?"قفل":"بازگشایی");
}

async function renderAnnouncements(){
  const canCreate=["manager","teacher"].includes(state.profile.role);
  setPage("اطلاعیه‌ها",state.profile.role==="manager"?"ارسال گروهی یا انفرادی":state.profile.role==="teacher"?"ارسال برای دانش‌آموزان، کلاس‌ها و گروه‌های خود":"اطلاعیه‌های دریافتی");
  const {data,error}=await state.sb.from("announcements").select("*").order("created_at",{ascending:false});
  if(error)throw error;
  const add=canCreate?'<button class="btn btn-primary" id="addAnn">+ اطلاعیه جدید</button>':"";
  $("#content").innerHTML=`<div class="card"><div class="panel-head"><h3>اطلاعیه‌ها</h3>${add}</div><br>
  ${(data||[]).length?(data||[]).map(a=>`<article class="announcement"><h4>${esc(a.title)}</h4><p>${esc(a.body)}</p><small class="muted">${new Intl.DateTimeFormat("fa-IR-u-ca-persian",{dateStyle:"medium",timeStyle:"short",timeZone:"Asia/Tehran"}).format(new Date(a.created_at))}</small></article>`).join(""):'<div class="empty">اطلاعیه‌ای وجود ندارد.</div>'}</div>`;
  if($("#addAnn"))$("#addAnn").onclick=announcementModal;
}
async function announcementModal(){
  const isTeacher=state.profile.role==="teacher";
  let teacherGroups=[],teacherClassIds=[],teacherStudents=[];
  if(isTeacher){
    teacherClassIds=[...new Set(state.assignments.filter(a=>a.teacher_id===state.profile.id).map(a=>a.class_id))];
    teacherStudents=window.SchoolV7.sortStudents(state.profiles.filter(p=>p.role==="student"&&state.classStudents.some(cs=>cs.student_id===p.id&&teacherClassIds.includes(cs.class_id))));
    const {data,error}=await state.sb.from("student_groups").select("id,name,class_id,subject_id").eq("teacher_id",state.profile.id).order("name");
    if(error)return toast(errText(error),true);
    teacherGroups=data||[];
  }
  const classes=isTeacher?state.classes.filter(x=>teacherClassIds.includes(x.id)):state.classes;
  const users=isTeacher?teacherStudents:state.profiles.filter(p=>p.role!=="manager");
  const typeOptions=isTeacher
    ? '<option value="class">یک کلاس</option><option value="group">یک گروه</option><option value="user">یک دانش‌آموز</option>'
    : '<option value="all">همه</option><option value="role">گروه نقش</option><option value="class">یک کلاس</option><option value="user">یک شخص</option>';
  modal("اطلاعیه جدید",`<div class="form-grid">
    <label class="wide"><span>عنوان</span><input id="anTitle"></label>
    <label class="wide"><span>متن اطلاعیه</span><textarea id="anBody"></textarea></label>
    <label><span>نوع گیرنده</span><select id="anType">${typeOptions}</select></label>
    ${!isTeacher?'<label><span>نقش</span><select id="anRole"><option value="teacher">معلمان</option><option value="student">دانش‌آموزان</option></select></label>':""}
    <label><span>کلاس</span><select id="anClass"><option value="">-</option>${classes.map(x=>`<option value="${x.id}">${esc(className(x.id))}</option>`).join("")}</select></label>
    ${isTeacher?`<label><span>گروه</span><select id="anGroup"><option value="">-</option>${teacherGroups.map(g=>`<option value="${g.id}">${esc(g.name)} — ${esc(className(g.class_id))}</option>`).join("")}</select></label>`:""}
    <label class="wide"><span>${isTeacher?"دانش‌آموز":"شخص"}</span><select id="anUser"><option value="">-</option>${users.map(p=>`<option value="${p.id}">${esc(p.full_name)}${isTeacher?"":" - "+faRole[p.role]}</option>`).join("")}</select></label>
  </div>`,async()=>{
    const type=$("#anType").value;
    const p={
      title:$("#anTitle").value.trim(),
      body:$("#anBody").value.trim(),
      target_type:type,
      created_by:state.profile.id,
      target_role:null,target_class_id:null,target_user_id:null,target_group_id:null
    };
    if(type==="role")p.target_role=$("#anRole")?.value||null;
    if(type==="class")p.target_class_id=$("#anClass").value||null;
    if(type==="user")p.target_user_id=$("#anUser").value||null;
    if(type==="group")p.target_group_id=$("#anGroup").value||null;
    if(!p.title||!p.body)throw new Error("عنوان و متن اطلاعیه الزامی است.");
    if(type!=="all"&&!p.target_role&&!p.target_class_id&&!p.target_user_id&&!p.target_group_id)throw new Error("گیرنده اطلاعیه را انتخاب کنید.");
    const {error}=await state.sb.from("announcements").insert(p);
    if(error)throw error;
    toast("اطلاعیه ارسال شد.");
    renderAnnouncements();
  },"ارسال");
}

async function renderReport(){
  setPage("کارنامه من","کارنامه سال تحصیلی بر اساس الگوی رسمی");
  const {data:settings,error:settingsError}=await state.sb.from("school_settings").select("objections_open,report_cards_open").eq("id",true).maybeSingle();
  if(settingsError)throw settingsError;
  if(state.profile.role==="student"&&settings?.report_cards_open===false){
    $("#content").innerHTML='<div class="card report-closed"><div class="setting-icon">▤</div><h3>نمایش کارنامه غیرفعال است</h3><p class="muted">مدیر مدرسه در حال حاضر امکان مشاهده کارنامه را بسته است.</p></div>';
    return;
  }
  const myClassLink=state.classStudents.find(x=>x.student_id===state.profile.id);
  const myClass=myClassLink?byId(state.classes,myClassLink.class_id):null;
  const grade=myClass?byId(state.grades,myClass.grade_id):null;

  const [{data:scores,error:scoreError},{data:discipline,error:disciplineError}]=await Promise.all([
    state.sb.from("scores").select("*").eq("student_id",state.profile.id).order("period"),
    state.sb.from("discipline_scores").select("*").eq("student_id",state.profile.id)
  ]);
  if(scoreError)throw scoreError;
  if(disciplineError)throw disciplineError;

  const subjects=grade?state.subjects.filter(s=>s.grade_id===grade.id):[...new Set((scores||[]).map(s=>s.subject_id))].map(id=>byId(state.subjects,id)).filter(Boolean);
  const scoreFor=(sid,needle)=>(scores||[]).find(s=>s.subject_id===sid&&String(s.period||"").includes(needle));
  const values=[];

  const rows=subjects.map((sub,i)=>{
    const p1=scoreFor(sub.id,"اول")||{}, p2=scoreFor(sub.id,"دوم")||{};
    const lesson1=p1.lesson_score==null?null:Number(p1.lesson_score);
    const lesson2=p2.lesson_score==null?null:Number(p2.lesson_score);
    const annual=lesson1!=null&&lesson2!=null?(lesson1+lesson2)/2:null;
    if(annual!=null)values.push(annual);
    const status=annual==null?"-":annual>=10?"قبول":"نیاز به تلاش";
    const objectionScore=p2.id||p1.id;
    const objectionSubject=sub.id;
    return `<tr>
      <td>${i+1}</td><td class="subject-cell">${esc(sub.title)}</td>
      <td>${p1.continuous_score??"-"}</td><td>${p1.final_score??"-"}</td><td class="term-score">${lesson1==null?"-":lesson1.toFixed(2)}</td>
      <td>${p2.continuous_score??"-"}</td><td>${p2.final_score??"-"}</td><td class="term-score">${lesson2==null?"-":lesson2.toFixed(2)}</td>
      <td class="annual-score">${annual==null?"-":annual.toFixed(2)}</td>
      <td><span class="badge ${annual!=null&&annual<10?"warn":""}">${status}</span></td>
      <td class="no-print">${objectionScore?`<button class="btn btn-ghost obj-btn" data-id="${objectionScore}" data-subject="${objectionSubject}" ${settings?.objections_open?"":"disabled"}>اعتراض</button>`:"-"}</td>
    </tr>`;
  }).join("");

  const average=values.length?values.reduce((a,b)=>a+b,0)/values.length:null;
  const disciplineScore=(discipline||[])[0]?.score;
  const disciplineText=disciplineScore?disciplineLabels[disciplineScore]:"ثبت نشده";

  $("#content").innerHTML=`
    <div class="report-actions no-print">
      <div class="alert ${settings?.objections_open?"alert-info":"alert-warning"}">
        ${settings?.objections_open?"ثبت اعتراض توسط مدیر فعال است.":"ثبت اعتراض در حال حاضر توسط مدیر بسته است."}
      </div>
      <button class="btn btn-primary" id="printReport">چاپ کارنامه</button>
    </div>
    <section class="report-sheet">
      <div class="report-title">
        <img class="report-emblem" src="./assets/icons/logo.svg?v=2" alt="">
        <div><h2>کارنامه تحصیلی دانش‌آموز</h2><p>سامانه آموزش و پرورش استان اصفهان</p></div>
        <div class="report-year">سال تحصیلی<br><strong>${esc(myClass?.academic_year||"-")}</strong></div>
      </div>
      <div class="report-meta">
        <span><b>نام دانش‌آموز:</b> ${esc(state.profile.full_name)}</span>
        <span><b>کد ملی:</b> ${esc(state.profile.national_id)}</span>
        <span><b>پایه:</b> ${esc(grade?.title||"-")}</span>
        <span><b>کلاس:</b> ${esc(myClass?.title||"-")}</span>
      </div>
      <div class="table-wrap report-table-wrap">
        <table class="report-table">
          <thead>
            <tr>
              <th rowspan="2">ردیف</th><th rowspan="2">نام درس</th>
              <th colspan="3">نوبت اول</th><th colspan="3">نوبت دوم</th>
              <th rowspan="2">نمره سالانه</th><th rowspan="2">وضعیت</th><th rowspan="2" class="no-print">اعتراض</th>
            </tr>
            <tr><th>تکوینی</th><th>پایانی</th><th>نمره درس</th><th>تکوینی</th><th>پایانی</th><th>نمره درس</th></tr>
          </thead>
          <tbody>${rows||'<tr><td colspan="11" class="empty">هنوز نمره‌ای ثبت نشده است.</td></tr>'}</tbody>
        </table>
      </div>
      <div class="report-summary">
        <div><small>معدل</small><strong>${average==null?"-":average.toFixed(2)}</strong></div>
        <div><small>انضباط</small><strong>${esc(disciplineText)}</strong></div>
        <div><small>نتیجه</small><strong>${average==null?"-":average>=10?"قبول":"نیاز به تلاش"}</strong></div>
      </div>
      <div class="report-signatures"><span>امضای مدیر مدرسه</span><span>امضای ولی دانش‌آموز</span></div>
    </section>`;

  $("#printReport").onclick=()=>window.print();
  document.querySelectorAll(".obj-btn").forEach(b=>b.onclick=()=>studentObjectionModal(b.dataset.id,b.dataset.subject));
}

async function studentObjectionModal(scoreId,subjectId){
  const {data:settings,error}=await state.sb.from("school_settings").select("objections_open").eq("id",true).single();
  if(error)throw error;
  if(!settings?.objections_open)return toast("ثبت اعتراض توسط مدیر بسته است.",true);

  modal("ثبت اعتراض",`<div class="form-grid"><label><span>درس</span><input value="${esc(subjectName(subjectId))}" disabled></label>
  <label><span>بخش نمره</span><select id="objComp"><option value="continuous">تکوینی</option><option value="final">پایانی</option></select></label>
  <label class="wide"><span>علت اعتراض</span><textarea id="objReason" required></textarea></label></div>`,async()=>{
    const reason=$("#objReason").value.trim();if(!reason)throw new Error("علت اعتراض را بنویسید.");
    const {error}=await state.sb.from("objections").insert({score_id:scoreId,student_id:state.profile.id,component:$("#objComp").value,reason});
    if(error)throw error;toast("اعتراض ثبت شد.");
  },"ارسال اعتراض");
}


async function renderSettings(){
  setPage("تنظیمات سامانه","کنترل امکانات عمومی برای دانش‌آموزان");
  const {data,error}=await state.sb.from("school_settings").select("*").eq("id",true).single();
  if(error)throw error;
  $("#content").innerHTML=`
    <div class="settings-grid">
      <div class="card setting-card">
        <div><span class="setting-icon">!</span><div><h3>ثبت اعتراض به نمره</h3><p class="muted">وقتی بسته باشد، دانش‌آموز امکان ارسال اعتراض جدید ندارد.</p></div></div>
        <label class="switch"><input id="objectionSwitch" type="checkbox" ${data.objections_open?"checked":""}><span></span></label>
      </div>
      <div class="card setting-card">
        <div><span class="setting-icon">▤</span><div><h3>مشاهده کارنامه</h3><p class="muted">نمایش یا مخفی‌کردن کارنامه برای همه دانش‌آموزان.</p></div></div>
        <label class="switch"><input id="reportSwitch" type="checkbox" ${data.report_cards_open!==false?"checked":""}><span></span></label>
      </div>
      <div class="card settings-status-card">
        <h3>وضعیت سامانه</h3>
        <div class="pill-row">
          <span class="badge ${data.objections_open?"":"warn"}">${data.objections_open?"اعتراض فعال":"اعتراض بسته"}</span>
          <span class="badge ${data.report_cards_open!==false?"":"warn"}">${data.report_cards_open!==false?"کارنامه فعال":"کارنامه بسته"}</span>
        </div>
      </div>
    </div>`;
  const updateSetting=async(field,value,input,messageOn,messageOff)=>{
    const {error}=await state.sb.from("school_settings").update({
      [field]:value,updated_at:new Date().toISOString(),updated_by:state.profile.id
    }).eq("id",true);
    if(error){input.checked=!value;return toast(errText(error),true)}
    toast(value?messageOn:messageOff);
    renderSettings();
  };
  $("#objectionSwitch").onchange=e=>updateSetting("objections_open",e.target.checked,e.target,"ثبت اعتراض فعال شد.","ثبت اعتراض بسته شد.");
  $("#reportSwitch").onchange=e=>updateSetting("report_cards_open",e.target.checked,e.target,"نمایش کارنامه فعال شد.","نمایش کارنامه برای دانش‌آموزان بسته شد.");
}

async function renderDiscipline(){
  setPage("ثبت انضباط","ویژه نماینده کلاس؛ ۱ عالی تا ۵ نیاز به تلاش");
  const myReps=state.representatives.filter(r=>r.student_id===state.profile.id);
  if(!myReps.length){
    $("#content").innerHTML='<div class="card empty">شما به عنوان نماینده هیچ کلاسی ثبت نشده‌اید.</div>';
    return;
  }
  const classIds=myReps.map(r=>r.class_id);
  const {data:existing,error}=await state.sb.from("discipline_scores").select("*").in("class_id",classIds);
  if(error)throw error;
  const scoreMap=new Map((existing||[]).map(x=>[`${x.class_id}|${x.student_id}`,x]));
  const cards=myReps.map(rep=>{
    const students=window.SchoolV7.sortStudents(state.classStudents.filter(x=>x.class_id===rep.class_id).map(x=>byId(state.profiles,x.student_id)).filter(Boolean));
    const rows=students.map(st=>{
      const old=scoreMap.get(`${rep.class_id}|${st.id}`);
      return `<tr data-class="${rep.class_id}" data-student="${st.id}"><td>${esc(st.full_name)}</td>
        <td><input class="discipline-input" inputmode="numeric" maxlength="1" value="${old?.score??""}" placeholder="۱ تا ۵"></td>
        <td class="discipline-label">${old?.score?disciplineLabels[old.score]:"-"}</td>
        <td><input class="discipline-note" value="${esc(old?.note||"")}" placeholder="توضیح اختیاری"></td></tr>`;
    }).join("");
    return `<div class="card discipline-card"><div class="panel-head"><div><h3>${esc(className(rep.class_id))}</h3><p class="muted">عدد انضباط را برای هر دانش‌آموز وارد کنید.</p></div><button class="btn btn-primary save-discipline" data-class="${rep.class_id}">ذخیره انضباط</button></div>
      <div class="discipline-legend">${Object.entries(disciplineLabels).map(([n,t])=>`<span><b>${n}</b> ${t}</span>`).join("")}</div>
      <div class="table-wrap"><table><thead><tr><th>دانش‌آموز</th><th>عدد</th><th>وضعیت</th><th>توضیح</th></tr></thead><tbody>${rows}</tbody></table></div></div>`;
  }).join("");
  $("#content").innerHTML=cards;
  document.querySelectorAll(".discipline-input").forEach(inp=>inp.addEventListener("input",()=>{
    const n=Number(toEnDigits(inp.value)); inp.closest("tr").querySelector(".discipline-label").textContent=disciplineLabels[n]||"-";
  }));
  document.querySelectorAll(".save-discipline").forEach(btn=>btn.onclick=async()=>{
    const classId=btn.dataset.class;
    const rows=[...document.querySelectorAll(`tr[data-class="${classId}"]`)];
    const payload=[];
    for(const tr of rows){
      const raw=toEnDigits(tr.querySelector(".discipline-input").value.trim());
      if(!raw)continue;
      const score=Number(raw);
      if(!Number.isInteger(score)||score<1||score>5)throw new Error("نمره انضباط باید عددی بین ۱ تا ۵ باشد.");
      payload.push({class_id:classId,student_id:tr.dataset.student,score,note:tr.querySelector(".discipline-note").value.trim()||null,updated_by:state.profile.id,updated_at:new Date().toISOString()});
    }
    if(!payload.length)return toast("حداقل یک نمره انضباط وارد کنید.",true);
    const {error}=await state.sb.from("discipline_scores").upsert(payload,{onConflict:"class_id,student_id"});
    if(error)return toast(errText(error),true);
    toast("نمرات انضباط ذخیره شد.");
  });
}

function homeworkStatusBadge(status){
  const map={pending:["در انتظار بررسی","info"],graded:["نمره ثبت شده",""],needs_revision:["نیاز به اصلاح","warn"]};
  const [text,cls]=map[status]||["ارسال نشده",""];
  return `<span class="badge ${cls}">${text}</span>`;
}

async function renderHomework(){
  setPage("تکالیف",state.profile.role==="teacher"?"تعریف تکلیف، فایل‌های ارسالی و ارزیابی":"مشاهده تکالیف و ارسال فایل");
  if(state.profile.role==="teacher")return renderTeacherHomework();
  if(state.profile.role==="student")return renderStudentHomework();
  $("#content").innerHTML='<div class="card empty">این بخش برای معلم و دانش‌آموز است.</div>';
}

async function renderTeacherHomework(){
  const {tasks,groups,submissions}=await cachedPage("homework:teacher",20000,async()=>{
    const [{data:tasks,error},{data:groups,error:groupsError}]=await Promise.all([
      state.sb.from("assignments").select("id,teacher_id,class_id,subject_id,group_id,title,description,due_at,allowed_file_types,created_at").order("created_at",{ascending:false}),
      state.sb.from("student_groups").select("id,teacher_id,class_id,subject_id,name,leader_id").order("name")
    ]);
    if(error)throw error;
    if(groupsError)throw groupsError;
    const ids=(tasks||[]).map(x=>x.id);
    let submissions=[];
    if(ids.length){
      const r=await state.sb.from("assignment_submissions").select("id,assignment_id,student_id,status,score,submitted_at").in("assignment_id",ids).order("submitted_at",{ascending:false});
      if(r.error)throw r.error;
      submissions=r.data||[];
    }
    return {tasks:tasks||[],groups:groups||[],submissions};
  });
  const cards=(tasks||[]).map(t=>{
    const group=t.group_id?(groups||[]).find(g=>g.id===t.group_id):null;
    const subs=submissions.filter(s=>s.assignment_id===t.id);
    return `<article class="homework-card">
      <div class="homework-top"><div><span class="badge info">${group?"گروهی":"کلاسی"}</span><h3>${esc(t.title)}</h3><p>${esc(t.description||"بدون توضیح")}</p></div>
      <div class="deadline-box"><small>مهلت</small><strong>${faDateTime(t.due_at)}</strong></div></div>
      <div class="homework-meta"><span>${esc(className(t.class_id))}</span><span>${esc(subjectName(t.subject_id))}</span>${group?`<span>گروه: ${esc(group.name)}</span>`:""}<span>فرمت مجاز: ${esc(assignmentFileTypeLabel(t.allowed_file_types))}</span><span>ارسال‌ها: ${subs.length}</span></div>
      <div class="actions"><button class="btn btn-primary show-submissions" data-id="${t.id}">مشاهده ارسال‌ها</button><button class="btn btn-ghost del-homework" data-id="${t.id}">حذف تکلیف</button></div>
    </article>`;
  }).join("");
  $("#content").innerHTML=`<div class="panel-head page-actions"><div><h3>تکالیف تعریف‌شده</h3><p class="muted">تکلیف برای کل کلاس یا یک گروه خاص قابل ثبت است.</p></div><div class="actions"><button class="btn btn-ghost" id="homeworkAverages">معدل تکالیف</button><button class="btn btn-primary" id="newHomework">+ تکلیف جدید</button></div></div>
    <div class="homework-grid">${cards||'<div class="card empty">هنوز تکلیفی ثبت نشده است.</div>'}</div>`;
  $("#newHomework").onclick=openHomeworkModal;
  $("#homeworkAverages").onclick=showHomeworkAverages;
  document.querySelectorAll(".show-submissions").forEach(b=>b.onclick=()=>showHomeworkSubmissions(b.dataset.id));
  document.querySelectorAll(".del-homework").forEach(b=>b.onclick=async()=>{
    if(!confirm("این تکلیف و ارسال‌های وابسته حذف شود؟"))return;
    const {error}=await state.sb.from("assignments").delete().eq("id",b.dataset.id);
    if(error)return toast(errText(error),true); clearPageCache("homework:"); toast("تکلیف حذف شد.");renderHomework();
  });
}

async function openHomeworkModal(){
  const teaching=state.assignments.filter(a=>a.teacher_id===state.profile.id);
  if(!teaching.length)return toast("ابتدا باید کلاس و درس توسط مدیر به شما تخصیص داده شود.",true);
  const {data:groups,error}=await state.sb.from("student_groups").select("*").eq("teacher_id",state.profile.id).order("name");
  if(error)throw error;
  const defaultCourse=`${teaching[0].class_id}|${teaching[0].subject_id}`;
  modal("تکلیف جدید",`<div class="form-grid">
    <label><span>کلاس و درس</span><select id="hwCourse">${teaching.map(a=>`<option value="${a.class_id}|${a.subject_id}">${esc(className(a.class_id))} — ${esc(subjectName(a.subject_id))}</option>`).join("")}</select></label>
    <label><span>نوع تکلیف</span><select id="hwTarget"><option value="class">کل کلاس</option><option value="group">یک گروه</option></select></label>
    <label id="hwGroupWrap" class="wide hidden"><span>گروه</span><select id="hwGroup"></select></label>
    <label class="wide"><span>عنوان تکلیف</span><input id="hwTitle" required></label>
    <label class="wide"><span>توضیحات</span><textarea id="hwDescription"></textarea></label>
    <fieldset class="wide hw-file-types"><legend>فرمت‌های مجاز ارسال تکلیف</legend>
      <p class="muted">دانش‌آموز فقط می‌تواند فایل‌هایی با فرمت‌های انتخاب‌شده را ارسال کند.</p>
      <label class="hw-file-type"><input type="checkbox" id="hwTypeAll" value="all" checked><span><b>همه نوع فایل</b><small>بدون محدودیت فرمت</small></span></label>
      <div class="hw-file-type-grid">${assignmentFileTypes.map(t=>`<label class="hw-file-type"><input type="checkbox" class="hw-type-option" value="${t.id}"><span>${t.label}</span></label>`).join("")}</div>
    </fieldset>
    <div class="wide"><span class="field-title">مهلت تحویل (تقویم شمسی)</span><div id="duePicker" class="jalali-picker"></div><input id="hwDueIso" type="hidden"></div>
  </div>`,async()=>{
    const [class_id,subject_id]=$("#hwCourse").value.split("|");
    const group_id=$("#hwTarget").value==="group"?$("#hwGroup").value:null;
    if($("#hwTarget").value==="group"&&!group_id)throw new Error("گروه را انتخاب کنید.");
    const title=$("#hwTitle").value.trim(), due_at=$("#hwDueIso").value;
    if(!title||!due_at)throw new Error("عنوان و مهلت تکلیف الزامی است.");
    const allowed_file_types=$("#hwTypeAll").checked?["all"]:[...document.querySelectorAll(".hw-type-option:checked")].map(x=>x.value);
    if(!allowed_file_types.length)throw new Error("حداقل یک فرمت مجاز برای ارسال انتخاب کنید.");
    const {error}=await state.sb.from("assignments").insert({
      teacher_id:state.profile.id,class_id,subject_id,group_id,title,
      description:$("#hwDescription").value.trim()||null,due_at,allowed_file_types
    });
    if(error)throw error; clearPageCache("homework:"); toast("تکلیف ثبت شد.");renderHomework();
  },"ثبت تکلیف");
  const refreshGroups=()=>{
    const [c,s]=$("#hwCourse").value.split("|");
    const list=(groups||[]).filter(g=>g.class_id===c&&g.subject_id===s);
    $("#hwGroup").innerHTML=list.map(g=>`<option value="${g.id}">${esc(g.name)}</option>`).join("");
    if($("#hwTarget").value==="group"&&!list.length)toast("برای این کلاس و درس هنوز گروهی ساخته نشده است.",true);
  };
  $("#hwCourse").onchange=refreshGroups;
  $("#hwTarget").onchange=()=>{$("#hwGroupWrap").classList.toggle("hidden",$("#hwTarget").value!=="group");refreshGroups()};
  $("#hwTypeAll").onchange=()=>{if($("#hwTypeAll").checked)document.querySelectorAll(".hw-type-option").forEach(x=>x.checked=false);};
  document.querySelectorAll(".hw-type-option").forEach(x=>x.onchange=()=>{if(x.checked)$("#hwTypeAll").checked=false;else if(!document.querySelector(".hw-type-option:checked"))$("#hwTypeAll").checked=true;});
  refreshGroups();
  mountJalaliPicker("duePicker","hwDueIso",new Date(Date.now()+24*60*60*1000));
}

async function renderStudentHomework(){
  const {tasks,subs}=await cachedPage("homework:student",20000,async()=>{
    const [{data:tasks,error},{data:subs,error:subsError}]=await Promise.all([
      state.sb.from("assignments").select("id,class_id,subject_id,group_id,title,description,due_at,allowed_file_types,created_at").order("due_at",{ascending:true}),
      state.sb.from("assignment_submissions").select("id,assignment_id,student_id,file_path,original_name,status,score,feedback,attempt,submitted_at").eq("student_id",state.profile.id)
    ]);
    if(error)throw error;
    if(subsError)throw subsError;
    return {tasks:tasks||[],subs:subs||[]};
  });
  const subMap=new Map((subs||[]).map(s=>[s.assignment_id,s]));
  const cards=(tasks||[]).map(t=>{
    const sub=subMap.get(t.id);
    const late=new Date()>new Date(t.due_at);
    const canSend=!sub? !late : sub.status==="needs_revision" || (sub.status==="pending"&&!late);
    return `<article class="homework-card student-homework">
      <div class="homework-top"><div><h3>${esc(t.title)}</h3><p>${esc(t.description||"بدون توضیح")}</p></div><div class="deadline-box ${late?"late":""}"><small>مهلت</small><strong>${faDateTime(t.due_at)}</strong></div></div>
      <div class="homework-meta"><span>${esc(className(t.class_id))}</span><span>${esc(subjectName(t.subject_id))}</span><span>${homeworkStatusBadge(sub?.status)}</span></div>
      ${sub?.feedback?`<div class="feedback-box"><b>بازخورد دبیر:</b> ${esc(sub.feedback)}</div>`:""}
      ${sub?.status==="graded"?`<div class="assignment-score">نمره: <strong>${sub.score}/۲۰</strong></div>`:""}
      <div class="actions">${canSend?`<button class="btn btn-primary submit-homework" data-id="${t.id}">${sub?.status==="needs_revision"?"ارسال نسخه اصلاح‌شده":sub?"ارسال مجدد":"ارسال فایل"}</button>`:""}
      ${sub?`<button class="btn btn-ghost open-file" data-path="${esc(sub.file_path)}">مشاهده فایل ارسالی</button>`:""}</div>
      ${late&&!sub?'<small class="danger">مهلت تحویل به پایان رسیده است.</small>':""}
    </article>`;
  }).join("");
  $("#content").innerHTML=`<div class="homework-grid">${cards||'<div class="card empty">تکلیفی برای شما ثبت نشده است.</div>'}</div>`;
  document.querySelectorAll(".submit-homework").forEach(b=>b.onclick=()=>{
    const task=(tasks||[]).find(x=>x.id===b.dataset.id); openStudentSubmission(task,subMap.get(task.id));
  });
  document.querySelectorAll(".open-file").forEach(b=>b.onclick=()=>openStoredFile(b.dataset.path));
}

function openStudentSubmission(task,existing){
  let uploaded=null;
  let uploading=false;

  modal(existing?"ارسال مجدد تکلیف":"ارسال تکلیف",`
    <div class="submission-uploader">
      <h3>${esc(task.title)}</h3>
      <p class="muted">فرمت‌های مجاز: <b>${esc(assignmentFileTypeLabel(task.allowed_file_types))}</b>. پس از انتخاب و آپلود فایل، دکمه ارسال فعال می‌شود.</p>

      <input id="hwFile" class="upload-file-input" type="file" accept="${esc(assignmentFileAccept(task.allowed_file_types))}" hidden>
      <label for="hwFile" id="uploadCircle" class="upload-circle" tabindex="0">
        <span class="upload-circle-icon" id="uploadCircleIcon">↑</span>
        <strong id="uploadCircleTitle">انتخاب فایل</strong>
        <small id="uploadCircleHint">برای انتخاب فایل کلیک کنید</small>
      </label>

      <div class="upload-file-info" id="uploadFileInfo">
        <span id="uploadFileName">فایلی انتخاب نشده است</span>
        <span id="uploadFileSize"></span>
      </div>
      <div class="upload-progress-track" aria-hidden="true"><span id="uploadProgressBar"></span></div>
      <div id="uploadState" class="upload-state">حداکثر حجم فایل: ۲۰ مگابایت</div>
    </div>`,async()=>{
      if(uploading)throw new Error("آپلود فایل هنوز تمام نشده است.");
      if(!uploaded)throw new Error("ابتدا فایل را آپلود کنید.");

      const {error}=await state.sb.rpc("submit_assignment",{
        p_assignment:task.id,
        p_file_path:uploaded.path,
        p_original_name:uploaded.name
      });

      if(error){
        await state.sb.storage.from(assignmentBucket).remove([uploaded.path]);
        uploaded=null;
        setUploadState("error","ارسال ثبت نشد؛ فایل موقت حذف شد. دوباره تلاش کنید.");
        $("#modalSubmit").disabled=true;
        throw error;
      }

      if(existing?.file_path && existing.file_path!==uploaded.path){
        await state.sb.storage.from(assignmentBucket).remove([existing.file_path]);
      }
      clearPageCache("homework:");
      toast(existing?"تکلیف اصلاح‌شده ارسال شد.":"تکلیف با موفقیت ارسال شد.");
      renderHomework();
    },"ارسال تکلیف");

  const submitBtn=$("#modalSubmit");
  submitBtn.disabled=true;

  const fileInput=$("#hwFile");
  const circle=$("#uploadCircle");
  const icon=$("#uploadCircleIcon");
  const title=$("#uploadCircleTitle");
  const hint=$("#uploadCircleHint");
  const nameEl=$("#uploadFileName");
  const sizeEl=$("#uploadFileSize");
  const progress=$("#uploadProgressBar");
  const stateEl=$("#uploadState");

  function formatBytes(bytes){
    if(bytes<1024)return `${bytes} بایت`;
    if(bytes<1024*1024)return `${(bytes/1024).toFixed(1)} کیلوبایت`;
    return `${(bytes/(1024*1024)).toFixed(1)} مگابایت`;
  }

  function setUploadState(mode,message){
    circle.classList.remove("is-uploading","is-uploaded","is-error");
    stateEl.className="upload-state";
    if(mode==="uploading"){
      circle.classList.add("is-uploading");
      stateEl.classList.add("uploading");
      icon.textContent="↻";
      title.textContent="در حال آپلود";
      hint.textContent="لطفاً منتظر بمانید";
      progress.style.width="55%";
    }else if(mode==="success"){
      circle.classList.add("is-uploaded");
      stateEl.classList.add("success");
      icon.textContent="✓";
      title.textContent="آپلود شد";
      hint.textContent="برای تعویض فایل دوباره کلیک کنید";
      progress.style.width="100%";
    }else if(mode==="error"){
      circle.classList.add("is-error");
      stateEl.classList.add("error");
      icon.textContent="!";
      title.textContent="آپلود ناموفق";
      hint.textContent="برای تلاش دوباره کلیک کنید";
      progress.style.width="0%";
    }else{
      icon.textContent="↑";
      title.textContent="انتخاب فایل";
      hint.textContent="برای انتخاب فایل کلیک کنید";
      progress.style.width="0%";
    }
    stateEl.textContent=message;
  }

  circle.addEventListener("keydown",e=>{
    if(e.key==="Enter"||e.key===" "){e.preventDefault();fileInput.click();}
  });

  fileInput.onchange=async()=>{
    const file=fileInput.files?.[0];
    if(!file)return;

    if(!assignmentFileAllowed(file,task.allowed_file_types)){
      fileInput.value="";uploaded=null;submitBtn.disabled=true;
      setUploadState("error","فرمت این فایل برای تکلیف انتخاب‌شده مجاز نیست.");
      return;
    }

    if(file.size>20*1024*1024){
      fileInput.value="";
      uploaded=null;
      submitBtn.disabled=true;
      nameEl.textContent="فایلی انتخاب نشده است";
      sizeEl.textContent="";
      setUploadState("error","حجم فایل نباید بیشتر از ۲۰ مگابایت باشد.");
      return;
    }

    if(uploading)return;
    uploading=true;
    submitBtn.disabled=true;
    nameEl.textContent=file.name;
    sizeEl.textContent=formatBytes(file.size);
    setUploadState("uploading","فایل در حال انتقال به سامانه است…");

    if(uploaded?.path){
      await state.sb.storage.from(assignmentBucket).remove([uploaded.path]);
      uploaded=null;
    }

    const rawExt=(file.name.split(".").pop()||"").toLowerCase();
    const safeExt=/^[a-z0-9]{1,10}$/.test(rawExt)?`.${rawExt}`:"";
    const path=`${state.profile.id}/${task.id}/${crypto.randomUUID()}${safeExt}`;

    try{
      await uploadAssignmentFile(path,file,p=>{
        const pct=Math.max(5,Math.min(100,Math.round(p*100)));
        progress.style.width=`${pct}%`;
        stateEl.textContent=`در حال آپلود… ${toFaDigits(pct)}٪`;
      });

      uploaded={path,name:file.name};
      setUploadState("success","آپلود کامل شد. اکنون روی «ارسال تکلیف» بزنید.");
      submitBtn.disabled=false;
    }catch(e){
      uploaded=null;
      fileInput.value="";
      submitBtn.disabled=true;
      setUploadState("error",errText(e));
      toast(errText(e),true);
    }finally{
      uploading=false;
    }
  };
}

async function openStoredFile(path){
  const {data,error}=await state.sb.storage.from(assignmentBucket).createSignedUrl(path,120);
  if(error)return toast(errText(error),true);
  window.open(data.signedUrl,"_blank","noopener");
}

async function showHomeworkSubmissions(assignmentId){
  const {data,error}=await state.sb.from("assignment_submissions").select("*").eq("assignment_id",assignmentId).order("submitted_at",{ascending:false});
  if(error)throw error;
  const rows=(data||[]).map(s=>`<tr><td>${esc(userName(s.student_id))}</td><td>${faDateTime(s.submitted_at)}</td><td>${homeworkStatusBadge(s.status)}</td><td>${s.score??"-"}</td>
    <td><div class="actions"><button type="button" class="btn btn-ghost modal-open-file" data-path="${esc(s.file_path)}">فایل</button><button type="button" class="btn btn-primary modal-review" data-id="${s.id}">ارزیابی</button></div></td></tr>`).join("");
  modal("ارسال‌های دانش‌آموزان",`<div class="table-wrap"><table><thead><tr><th>دانش‌آموز</th><th>زمان ارسال</th><th>وضعیت</th><th>نمره</th><th>عملیات</th></tr></thead><tbody>${rows||'<tr><td colspan="5" class="empty">هنوز فایلی ارسال نشده است.</td></tr>'}</tbody></table></div>`,async()=>$("#modal").close(),"بستن");
  $("#modalSubmit").textContent="بستن";
  document.querySelectorAll(".modal-open-file").forEach(b=>b.onclick=()=>openStoredFile(b.dataset.path));
  document.querySelectorAll(".modal-review").forEach(b=>b.onclick=()=>{
    const s=(data||[]).find(x=>x.id===b.dataset.id);$("#modal").close();reviewSubmissionModal(s);
  });
}

function reviewSubmissionModal(sub){
  modal("ارزیابی تکلیف",`<div class="form-grid">
    <label><span>وضعیت</span><select id="reviewStatus"><option value="graded">ثبت نمره</option><option value="needs_revision">نیاز به اصلاح</option></select></label>
    <label><span>نمره از ۲۰</span><input id="reviewScore" inputmode="decimal" value="${sub.score??""}" placeholder="۰ تا ۲۰"></label>
    <label class="wide"><span>بازخورد / علت نیاز به اصلاح</span><textarea id="reviewFeedback">${esc(sub.feedback||"")}</textarea></label>
  </div>`,async()=>{
    const status=$("#reviewStatus").value;
    const score=status==="graded"?num($("#reviewScore").value):null;
    if(status==="graded"&&(score===null||score<0||score>20))throw new Error("نمره باید بین ۰ تا ۲۰ باشد.");
    const {error}=await state.sb.rpc("review_assignment_submission",{p_submission:sub.id,p_status:status,p_score:score,p_feedback:$("#reviewFeedback").value.trim()||null});
    if(error)throw error;clearPageCache("homework:");toast(status==="graded"?"نمره تکلیف ثبت شد.":"تکلیف برای اصلاح بازگردانده شد.");renderHomework();
  },"ثبت ارزیابی");
}

async function showHomeworkAverages(){
  const [{data:tasks,error:taskError},{data:grades,error:gradeError}]=await Promise.all([
    state.sb.from("assignments").select("id,class_id,subject_id,title").eq("teacher_id",state.profile.id),
    state.sb.from("homework_grades").select("assignment_id,student_id,score,source")
  ]);
  if(taskError)throw taskError;
  if(gradeError)throw gradeError;
  const taskIds=new Set((tasks||[]).map(t=>t.id));
  const mine=(grades||[]).filter(g=>taskIds.has(g.assignment_id));
  const grouped=new Map();
  mine.forEach(g=>{
    const row=grouped.get(g.student_id)||{student_id:g.student_id,count:0,total:0,zeros:0};
    row.count++;
    row.total+=Number(g.score||0);
    if(Number(g.score||0)===0)row.zeros++;
    grouped.set(g.student_id,row);
  });
  const rows=[...grouped.values()]
    .sort((a,b)=>{const pa=byId(state.profiles,a.student_id)||{},pb=byId(state.profiles,b.student_id)||{};return window.SchoolV7.sortStudents([pa,pb])[0]===pa?-1:1;})
    .map(x=>`<tr><td>${esc(userName(x.student_id))}</td><td>${x.count}</td><td>${x.zeros}</td><td><strong>${x.count?(x.total/x.count).toFixed(2):"0.00"}</strong></td></tr>`)
    .join("");
  modal("معدل تکالیف دانش‌آموزان",`<div class="alert alert-info">تکلیف ارسال‌نشده یا تکلیفی که هنوز نمره نهایی نگرفته، در دفتر تکالیف نمره ۰ دارد.</div><br>
    <div class="table-wrap"><table><thead><tr><th>دانش‌آموز</th><th>تعداد تکلیف</th><th>نمره صفر</th><th>معدل از ۲۰</th></tr></thead><tbody>${rows||'<tr><td colspan="4" class="empty">داده‌ای وجود ندارد.</td></tr>'}</tbody></table></div>`,
    async()=>$("#modal").close(),"بستن");
}

async function renderManagerHomeworkGrades(){
  setPage("نمرات تکالیف","مشاهده و اصلاح نمرات دفتر تکالیف توسط مدیر");
  const [{data:tasks,error:taskError},{data:grades,error:gradeError}]=await Promise.all([
    state.sb.from("assignments").select("id,teacher_id,class_id,subject_id,title,due_at").order("created_at",{ascending:false}),
    state.sb.from("homework_grades").select("assignment_id,student_id,score,source,updated_at")
  ]);
  if(taskError)throw taskError;
  if(gradeError)throw gradeError;
  const taskMap=new Map((tasks||[]).map(t=>[t.id,t]));
  const rows=(grades||[]).map(g=>{
    const t=taskMap.get(g.assignment_id);
    if(!t)return "";
    const src={automatic:"خودکار / ارسال‌نشده",submission:"ثبت دبیر",manager:"اصلاح مدیر"}[g.source]||g.source;
    return `<tr><td>${esc(userName(g.student_id))}</td><td>${esc(t.title)}</td><td>${esc(className(t.class_id))}</td><td>${esc(subjectName(t.subject_id))}</td><td><strong>${g.score}</strong></td><td>${esc(src)}</td><td><button class="btn btn-ghost edit-homework-grade" data-a="${g.assignment_id}" data-s="${g.student_id}" data-score="${g.score}">ویرایش</button></td></tr>`;
  }).join("");
  $("#content").innerHTML=`<div class="card"><div class="panel-head"><div><h3>دفتر نمرات تکالیف</h3><p class="muted">برای تکلیف ارسال‌نشده نمره ۰ به‌صورت خودکار ثبت می‌شود.</p></div></div><br>
    <div class="table-wrap"><table><thead><tr><th>دانش‌آموز</th><th>تکلیف</th><th>کلاس</th><th>درس</th><th>نمره</th><th>منبع</th><th></th></tr></thead><tbody>${rows||'<tr><td colspan="7" class="empty">نمره‌ای ثبت نشده است.</td></tr>'}</tbody></table></div></div>`;
  document.querySelectorAll(".edit-homework-grade").forEach(b=>b.onclick=()=>managerHomeworkGradeModal(b.dataset.a,b.dataset.s,b.dataset.score));
}

function managerHomeworkGradeModal(assignmentId,studentId,current){
  modal("اصلاح نمره تکلیف",`<div class="form-grid"><label><span>دانش‌آموز</span><input value="${esc(userName(studentId))}" disabled></label><label><span>نمره از ۲۰</span><input id="managerHwScore" inputmode="decimal" value="${esc(current)}"></label></div>`,async()=>{
    const score=num($("#managerHwScore").value);
    if(score===null)throw new Error("نمره الزامی است.");
    const {error}=await state.sb.from("homework_grades").update({score,source:"manager",updated_by:state.profile.id,updated_at:new Date().toISOString()}).eq("assignment_id",assignmentId).eq("student_id",studentId);
    if(error)throw error;
    clearPageCache("homework:");
    toast("نمره تکلیف توسط مدیر اصلاح شد.");
    renderManagerHomeworkGrades();
  },"ثبت نمره");
}

async function renderGroups(){
  setPage(state.profile.role==="teacher"?"گروه‌های کلاسی":"گروه من",state.profile.role==="teacher"?"سرگروه، اعضا و فیلدهای ارزیابی":"مشاهده اعضا و ثبت امتیاز توسط سرگروه");
  const {groups,members,fields,entries}=await cachedPage("groups:page",20000,async()=>{
    const [{data:groups,error},{data:members,error:membersError},{data:fields,error:fieldsError},{data:entries,error:entriesError}]=await Promise.all([
      state.sb.from("student_groups").select("id,teacher_id,class_id,subject_id,name,leader_id,created_at").order("name"),
      state.sb.from("student_group_members").select("group_id,student_id,joined_at"),
      state.sb.from("group_score_fields").select("id,group_id,title,max_score,sort_order").order("sort_order"),
      state.sb.from("group_score_entries").select("field_id,student_id,score,submitted_by,updated_at")
    ]);
    if(error)throw error;
    if(membersError)throw membersError;
    if(fieldsError)throw fieldsError;
    if(entriesError)throw entriesError;
    return {groups:groups||[],members:members||[],fields:fields||[],entries:entries||[]};
  });
  const cards=(groups||[]).map(g=>{
    const gm=(members||[]).filter(m=>m.group_id===g.id);
    const gf=(fields||[]).filter(x=>x.group_id===g.id);
    const ge=(entries||[]).filter(e=>gf.some(f=>f.id===e.field_id));
    const memberNames=gm.map(m=>esc(userName(m.student_id))).join("، ");
    const scores=gm.map(m=>{
      const vals=ge.filter(e=>e.student_id===m.student_id).map(e=>Number(e.score));
      return vals.length?`${esc(userName(m.student_id))}: ${(vals.reduce((a,b)=>a+b,0)/vals.length).toFixed(1)}`:null;
    }).filter(Boolean);
    return `<article class="group-card"><div class="group-card-head"><div><span class="badge info">${esc(subjectName(g.subject_id))}</span><h3>${esc(g.name)}</h3><p>${esc(className(g.class_id))}</p></div><div class="leader-chip"><small>سرگروه</small><b>${esc(userName(g.leader_id))}</b></div></div>
      <div class="group-members"><b>اعضا:</b> ${memberNames||"-"}</div>
      <div class="pill-row">${gf.map(f=>`<span class="score-field-chip">${esc(f.title)} / ${f.max_score}</span>`).join("")||'<span class="muted">فیلد ارزیابی تعریف نشده است.</span>'}</div>
      ${state.profile.role==="teacher"&&scores.length?`<div class="group-score-summary">${scores.map(x=>`<span>${x}</span>`).join("")}</div>`:""}
      <div class="actions">
        ${state.profile.role==="teacher"?`<button class="btn btn-primary add-group-field" data-id="${g.id}">تعریف فیلد نمره</button><button class="btn btn-ghost view-group-scores" data-id="${g.id}">نمرات سرگروه</button><button class="btn btn-ghost view-group-archive" data-id="${g.id}">بایگانی</button><button class="btn btn-ghost del-group" data-id="${g.id}">حذف گروه</button>`:""}
        ${state.profile.id===g.leader_id?`<button class="btn btn-primary leader-score" data-id="${g.id}">ثبت امتیاز اعضا</button>`:""}
      </div>
    </article>`;
  }).join("");
  $("#content").innerHTML=`${state.profile.role==="teacher"?'<div class="panel-head page-actions"><div><h3>گروه‌های شما</h3><p class="muted">برای هر کلاس/درس گروه بسازید و سرگروه تعیین کنید.</p></div><button class="btn btn-primary" id="newGroup">+ گروه جدید</button></div>':""}<div class="group-grid">${cards||'<div class="card empty">گروهی ثبت نشده است.</div>'}</div>`;
  if($("#newGroup"))$("#newGroup").onclick=openNewGroupModal;
  document.querySelectorAll(".add-group-field").forEach(b=>b.onclick=()=>openGroupFieldModal((groups||[]).find(g=>g.id===b.dataset.id)));
  document.querySelectorAll(".del-group").forEach(b=>b.onclick=async()=>{if(!confirm("گروه حذف شود؟"))return;const {error}=await state.sb.from("student_groups").delete().eq("id",b.dataset.id);if(error)return toast(errText(error),true);clearPageCache("groups:");toast("گروه حذف شد.");renderGroups()});
  document.querySelectorAll(".leader-score").forEach(b=>b.onclick=()=>leaderScoreModal((groups||[]).find(g=>g.id===b.dataset.id),members||[],fields||[],entries||[]));
  document.querySelectorAll(".view-group-scores").forEach(b=>b.onclick=()=>showGroupScoresModal((groups||[]).find(g=>g.id===b.dataset.id)));
  document.querySelectorAll(".view-group-archive").forEach(b=>b.onclick=()=>showGroupScoreArchive((groups||[]).find(g=>g.id===b.dataset.id)));
}

async function openNewGroupModal(){
  const teaching=state.assignments.filter(a=>a.teacher_id===state.profile.id);
  if(!teaching.length)return toast("کلاس/درسی به شما تخصیص داده نشده است.",true);
  modal("گروه جدید",`<div class="form-grid">
    <label><span>کلاس و درس</span><select id="groupCourse">${teaching.map(a=>`<option value="${a.class_id}|${a.subject_id}">${esc(className(a.class_id))} — ${esc(subjectName(a.subject_id))}</option>`).join("")}</select></label>
    <label><span>نام گروه</span><input id="groupName" required></label>
    <label class="wide"><span>سرگروه</span><select id="groupLeader"></select></label>
    <div class="wide"><strong>اعضای گروه</strong><div class="check-grid" id="groupMemberChecks"></div></div>
  </div>`,async()=>{
    const [class_id,subject_id]=$("#groupCourse").value.split("|");
    const leader_id=$("#groupLeader").value, name=$("#groupName").value.trim();
    const selected=[...document.querySelectorAll("#groupMemberChecks input:checked")].map(x=>x.value);
    if(!name||!leader_id)throw new Error("نام گروه و سرگروه الزامی است.");
    if(!selected.includes(leader_id))selected.push(leader_id);
    const {data:g,error}=await state.sb.from("student_groups").insert({teacher_id:state.profile.id,class_id,subject_id,name,leader_id}).select("*").single();
    if(error)throw error;
    const {error:memberError}=await state.sb.from("student_group_members").insert(selected.map(student_id=>({group_id:g.id,student_id})));
    if(memberError){await state.sb.from("student_groups").delete().eq("id",g.id);throw memberError}
    clearPageCache("groups:");toast("گروه ایجاد شد.");renderGroups();
  },"ساخت گروه");
  const refresh=()=>{
    const [classId]=$("#groupCourse").value.split("|");
    const students=window.SchoolV7.sortStudents(state.classStudents.filter(x=>x.class_id===classId).map(x=>byId(state.profiles,x.student_id)).filter(Boolean));
    $("#groupLeader").innerHTML=students.map(s=>`<option value="${s.id}">${esc(s.full_name)}</option>`).join("");
    $("#groupMemberChecks").innerHTML=students.map(s=>`<label class="check-card"><input type="checkbox" value="${s.id}"><span><b>${esc(s.full_name)}</b><small>${esc(s.national_id)}</small></span></label>`).join("");
  };
  $("#groupCourse").onchange=refresh;refresh();
}

function openGroupFieldModal(group){
  modal("تعریف فیلدهای امتیازدهی",`<div class="alert alert-info">نام هر فیلد را در یک خط بنویسید. حداکثر نمره هر فیلد ۲۰ است.</div><br>
    <label><span>نام فیلدها</span><textarea id="fieldNames" placeholder="همکاری\\nمسئولیت‌پذیری\\nارائه"></textarea></label>`,async()=>{
    const names=$("#fieldNames").value.split("\\n").map(x=>x.trim()).filter(Boolean);
    if(!names.length)throw new Error("حداقل یک نام فیلد وارد کنید.");
    const {data:old}=await state.sb.from("group_score_fields").select("sort_order").eq("group_id",group.id).order("sort_order",{ascending:false}).limit(1);
    const base=(old?.[0]?.sort_order??-1)+1;
    const {error}=await state.sb.from("group_score_fields").insert(names.map((title,i)=>({group_id:group.id,title,max_score:20,sort_order:base+i})));
    if(error)throw error;clearPageCache("groups:");toast("فیلدهای امتیازدهی اضافه شد.");renderGroups();
  },"افزودن فیلدها");
}

async function showGroupScoresModal(group){
  const [{data:fields,error:fieldError},{data:entries,error:entryError}]=await Promise.all([
    state.sb.from("group_score_fields").select("id,title,max_score").eq("group_id",group.id).order("sort_order"),
    state.sb.from("group_score_entries").select("field_id,student_id,score,submitted_by,updated_at")
  ]);
  if(fieldError)throw fieldError;
  if(entryError)throw entryError;
  const fieldMap=new Map((fields||[]).map(f=>[f.id,f]));
  const active=(entries||[]).filter(e=>fieldMap.has(e.field_id));
  const rows=active.map(e=>`<tr><td><input class="archive-score-check" type="checkbox" data-key="${e.field_id}|${e.student_id}"></td><td>${esc(userName(e.student_id))}</td><td>${esc(fieldMap.get(e.field_id)?.title||"-")}</td><td><strong>${e.score}</strong></td><td>${esc(userName(e.submitted_by))}</td><td>${faDateTime(e.updated_at)}</td></tr>`).join("");
  modal(`نمرات سرگروه — ${group.name}`,`<div class="panel-head"><div><p class="muted">نمرات موردنظر را انتخاب کنید؛ پس از بایگانی از لیست فعال حذف می‌شوند.</p></div><button type="button" class="btn btn-ghost" id="selectAllGroupScores">انتخاب همه</button></div><br>
    <div class="table-wrap"><table><thead><tr><th></th><th>دانش‌آموز</th><th>فیلد</th><th>نمره</th><th>ثبت‌کننده</th><th>زمان</th></tr></thead><tbody>${rows||'<tr><td colspan="6" class="empty">نمره فعالی ثبت نشده است.</td></tr>'}</tbody></table></div>
    <div class="archive-action-bar"><span id="archiveSelectionCount">۰ مورد انتخاب شده</span><button type="button" class="btn btn-primary" id="archiveSelectedScores" ${active.length?"":"disabled"}>انتقال انتخاب‌شده‌ها به بایگانی</button></div>`,
    async()=>$("#modal").close(),"بستن");

  const checks=()=>[...document.querySelectorAll(".archive-score-check")];
  const updateCount=()=>$("#archiveSelectionCount").textContent=`${checks().filter(x=>x.checked).length} مورد انتخاب شده`;
  checks().forEach(x=>x.onchange=updateCount);
  $("#selectAllGroupScores").onclick=()=>{
    const list=checks(),all=list.length&&list.every(x=>x.checked);
    list.forEach(x=>x.checked=!all);updateCount();
  };
  $("#archiveSelectedScores").onclick=async()=>{
    const btn=$("#archiveSelectedScores");
    const keys=checks().filter(x=>x.checked).map(x=>x.dataset.key);
    if(!keys.length)return toast("حداقل یک نمره را انتخاب کنید.",true);
    const old=btn.textContent;btn.disabled=true;btn.textContent="در حال بایگانی…";
    try{
      const {data,error}=await state.sb.rpc("archive_group_scores_v2",{p_group:group.id,p_keys:keys});
      if(error)throw error;
      clearPageCache("groups:");
      toast(`${data||keys.length} نمره به بایگانی منتقل شد.`);
      $("#modal").close();
      renderGroups();
    }catch(e){
      toast(errText(e),true);
      btn.disabled=false;btn.textContent=old;
    }
  };
}

async function showGroupScoreArchive(group){
  const {data,error}=await state.sb.from("group_score_archives").select("*").eq("group_id",group.id).order("archived_at",{ascending:false});
  if(error)throw error;
  const rows=(data||[]).map(e=>`<tr><td>${esc(userName(e.student_id))}</td><td>${esc(e.field_title)}</td><td>${e.score} / ${e.field_max_score}</td><td>${esc(userName(e.submitted_by))}</td><td>${faDateTime(e.archived_at)}</td></tr>`).join("");
  modal(`بایگانی نمرات — ${group.name}`,`<div class="table-wrap"><table><thead><tr><th>دانش‌آموز</th><th>فیلد</th><th>نمره</th><th>ثبت‌کننده</th><th>تاریخ بایگانی</th></tr></thead><tbody>${rows||'<tr><td colspan="5" class="empty">بایگانی خالی است.</td></tr>'}</tbody></table></div>`,async()=>$("#modal").close(),"بستن");
}

function leaderScoreModal(group,members,fields,entries){
  const gm=members.filter(m=>m.group_id===group.id), gf=fields.filter(f=>f.group_id===group.id);
  if(!gf.length)return toast("دبیر هنوز فیلد امتیازدهی تعریف نکرده است.",true);
  const current=new Map(entries.map(e=>[`${e.field_id}|${e.student_id}`,e]));
  const head=gf.map(f=>`<th>${esc(f.title)}<small>از ${f.max_score}</small></th>`).join("");
  const rows=gm.map(m=>`<tr data-student="${m.student_id}"><td>${esc(userName(m.student_id))}</td>${gf.map(f=>`<td><input class="group-score-input" inputmode="decimal" data-field="${f.id}" data-max="${f.max_score}" value="${current.get(`${f.id}|${m.student_id}`)?.score??""}"></td>`).join("")}</tr>`).join("");
  modal("ثبت امتیاز اعضای گروه",`<div class="table-wrap"><table><thead><tr><th>عضو گروه</th>${head}</tr></thead><tbody>${rows}</tbody></table></div>`,async()=>{
    const payload=[];
    document.querySelectorAll("#modalBody tr[data-student]").forEach(tr=>{
      tr.querySelectorAll(".group-score-input").forEach(inp=>{
        if(!inp.value.trim())return;
        const score=num(inp.value), max=Number(inp.dataset.max);
        if(score===null||score<0||score>max)throw new Error(`نمره ${inp.dataset.field} باید بین ۰ تا ${max} باشد.`);
        payload.push({field_id:inp.dataset.field,student_id:tr.dataset.student,score,submitted_by:state.profile.id,updated_at:new Date().toISOString()});
      });
    });
    if(!payload.length)throw new Error("حداقل یک نمره وارد کنید.");
    const {error}=await state.sb.from("group_score_entries").upsert(payload,{onConflict:"field_id,student_id"});
    if(error)throw error;clearPageCache("groups:");toast("امتیازهای گروه ثبت شد.");renderGroups();
  },"ثبت امتیازها");
}

async function renderTeacherExcelImport(){
  if(state.profile.role!=="manager")throw new Error("ACCESS_DENIED");
  setPage("ورود گروهی دبیران","بارگذاری فهرست دبیران از اکسل؛ بدون تخصیص به کلاس یا درس");
  $("#content").innerHTML=`<div class="card"><h3>بارگذاری فهرست دبیران</h3>
    <p class="muted">فایل teachers.xlsx را انتخاب کنید. شیت اول خوانده می‌شود؛ ستون‌های «نام» و «کد معلم (نام کاربری)» الزامی‌اند. تمام ستون‌ها ذخیره می‌شوند.</p>
    <label class="excel-drop" for="teacherExcelFile"><strong>انتخاب فایل دبیران</strong><span>فرمت .xlsx یا .xls</span><input id="teacherExcelFile" type="file" accept=".xlsx,.xls"></label>
    <div id="teacherExcelPreview" class="excel-preview muted">هنوز فایلی انتخاب نشده است.</div>
    <div class="toolbar"><button class="btn btn-ghost" id="previewTeacherExcel" type="button">بررسی فایل</button><button class="btn btn-primary" id="startTeacherImport" type="button" disabled>ثبت دبیران</button></div></div>`;
  let rows=[];
  const fileInput=$("#teacherExcelFile"),preview=$("#teacherExcelPreview"),submit=$("#startTeacherImport");
  const inspectTeacherFile=async()=>{
    const file=fileInput.files&&fileInput.files[0];
    if(!file)throw new Error("ابتدا فایل اکسل را انتخاب کنید.");
    if(file.size>12*1024*1024)throw new Error("حجم فایل باید کمتر از ۱۲ مگابایت باشد.");
    preview.textContent="فایل انتخاب شد: "+file.name+"؛ در حال خواندن…";
    const XLSX=await ensureSheetJS();
    const wb=XLSX.read(await file.arrayBuffer(),{type:"array",raw:false});
    const ws=wb.Sheets[wb.SheetNames[0]];
    rows=XLSX.utils.sheet_to_json(ws,{defval:"",raw:false});
    if(!rows.length)throw new Error("فایل خالی است یا شیت اول داده‌ای ندارد.");
    const headers=Object.keys(rows[0]);
    const nameKey=headers.find(x=>normalizeTeacherHeader(x)==="نام");
    const codeKey=headers.find(x=>normalizeTeacherHeader(x)==="کد معلم (نام کاربری)");
    if(!nameKey||!codeKey)throw new Error("ستون‌های «نام» و «کد معلم (نام کاربری)» یافت نشدند. ستون‌ها: "+headers.join("، "));
    const codes=rows.map(r=>toEnDigits(String(r[codeKey]||"").trim()));
    const invalid=codes.filter(x=>!/^[0-9]{10}$/.test(x)).length;
    const dupes=codes.length-new Set(codes).size;
    const missing=rows.filter(r=>!String(r[nameKey]||"").trim()).length;
    if(invalid||dupes||missing)throw new Error("کد معلم نامعتبر: "+invalid+"؛ تکراری: "+dupes+"؛ نام خالی: "+missing);
    rows=rows.map((r,i)=>({...r,__teacher_code:codes[i],__teacher_name:String(r[nameKey]).trim()}));
    submit.disabled=false;
    preview.innerHTML="<strong class='success-text'>فایل معتبر است.</strong><br>"+toFaDigits(rows.length)+" دبیر · "+toFaDigits(headers.length)+" ستون<br><small>نام کاربری و رمز اولیه هر دو کد معلم هستند. تخصیص کلاس و درس انجام نمی‌شود.</small>";
  };
  fileInput.addEventListener("change",async()=>{
    rows=[];submit.disabled=true;
    try{await inspectTeacherFile();}catch(error){preview.textContent=errText(error);toast(errText(error),true);}
  });
  $("#previewTeacherExcel").onclick=async()=>{
    try{await inspectTeacherFile();}catch(error){preview.textContent=errText(error);toast(errText(error),true);}
  };
  submit.onclick=async()=>{
    if(!rows.length)return toast("ابتدا فایل را انتخاب و بررسی کنید.",true);
    if(!confirm("حساب "+rows.length+" دبیر ایجاد یا به‌روزرسانی شود؟ هیچ تخصیصی انجام نمی‌شود."))return;
    submit.disabled=true;
    const batches=[];for(let i=0;i<rows.length;i+=10)batches.push(rows.slice(i,i+10));
    const overlay=document.createElement("div");
    overlay.style.cssText="position:fixed;inset:0;z-index:99999;background:#001d1bcc;display:grid;place-items:center;padding:20px";
    overlay.innerHTML=`<section class="card" style="width:min(460px,100%);padding:24px"><h3>ثبت دبیران</h3><p id="teacherProgressLabel">در حال ثبت…</p><div style="height:14px;background:#dce8e5;border-radius:20px;overflow:hidden"><div id="teacherProgressBar" style="height:100%;width:0;background:#159b83"></div></div><p id="teacherProgressCount">۰٪</p><p id="teacherProgressStats" class="muted"></p></section>`;
    document.body.appendChild(overlay);
    let done=0,created=0,updated=0,failed=0,errors=[];
    try{
      for(const batch of batches){
        const {data,error}=await state.sb.functions.invoke("admin-user",{body:{action:"bulk_import_teachers",teachers:batch}});
        if(error)throw error;
        if(!data)throw new Error("پاسخ سرور خالی است.");
        created+=Number(data.created||0);updated+=Number(data.updated||0);failed+=Number(data.failed||0);errors.push(...(data.errors||[]));done+=batch.length;
        const percent=Math.floor(done/rows.length*100);
        overlay.querySelector("#teacherProgressBar").style.width=percent+"%";
        overlay.querySelector("#teacherProgressCount").textContent=toFaDigits(percent)+"٪ · "+toFaDigits(done)+" از "+toFaDigits(rows.length)+" دبیر";
        overlay.querySelector("#teacherProgressStats").textContent=toFaDigits(created)+" ثبت جدید · "+toFaDigits(updated)+" به‌روزرسانی · "+toFaDigits(failed)+" خطا";
      }
      overlay.querySelector("#teacherProgressLabel").textContent=failed?"ثبت با خطا تمام شد.":"ثبت با موفقیت پایان یافت.";
      preview.innerHTML="<strong>"+toFaDigits(created)+" حساب جدید، "+toFaDigits(updated)+" به‌روزرسانی، "+toFaDigits(failed)+" خطا</strong>";
      if(errors.length)preview.innerHTML+=table(["کد معلم","خطا"],errors.map(x=>"<tr><td>"+esc(x.teacher_code)+"</td><td>"+esc(x.error)+"</td></tr>"));
      toast(failed?"ثبت دبیران با خطا همراه بود.":"فهرست دبیران ثبت شد.");
    }catch(error){overlay.querySelector("#teacherProgressLabel").textContent="عملیات متوقف شد: "+errText(error);throw error;}
    finally{submit.disabled=false;setTimeout(()=>overlay.remove(),8000);}
  };
}
function normalizeTeacherHeader(value){return String(value||"").replace(/\u200c/g," ").replace(/\s+/g," ").trim();}
async function renderExcelImport(){
  setPage("ورود اطلاعات از اکسل","بارگذاری گروهی کلاس‌ها، دروس، دبیران، دانش‌آموزان و تخصیص‌ها");
  $("#content").innerHTML=`<div class="grid-2 excel-import-grid">
    <div class="card">
      <div class="panel-head"><div><h3>فایل اکسل مدرسه</h3><p class="muted">ابتدا نمونه را دانلود و ستون‌ها را بدون تغییر نام تکمیل کنید.</p></div><button class="btn btn-ghost" id="downloadExcelSample">دانلود نمونه اکسل</button></div>
      <label class="excel-drop" for="schoolExcelFile"><strong>انتخاب فایل Excel</strong><span>فرمت .xlsx</span><input id="schoolExcelFile" type="file" accept=".xlsx,.xls" hidden></label>
      <div id="excelPreview" class="excel-preview muted">هنوز فایلی انتخاب نشده است.</div>
      <button class="btn btn-primary full" id="startExcelImport" disabled>شروع ورود اطلاعات</button>
    </div>
    <div class="card"><h3>برگه‌های موردنیاز</h3><div class="excel-sheet-list">
      <span>کلاس‌ها</span><span>دروس</span><span>کاربران</span><span>تخصیص دبیران</span>
    </div><p class="muted">در برگه «کاربران» نقش کاربر، نام و نام خانوادگی و کد ملی الزامی است. برای دانش‌آموز می‌توان پایه، کلاس و سال تحصیلی را نیز درج کرد تا عضویت کلاس خودکار ثبت شود. نام کاربری و رمز اولیه همان کد ملی است.</p></div>
  </div>`;
  let parsed=null;
  $("#downloadExcelSample").onclick=downloadExcelTemplate;
  $("#schoolExcelFile").onchange=async e=>{
    const file=e.target.files?.[0];if(!file)return;
    try{
      $("#excelPreview").innerHTML='<span class="loading-dot">در حال خواندن فایل…</span>';
      parsed=await readSchoolExcel(file);
      const counts=Object.entries(parsed).map(([k,v])=>`${k}: ${toFaDigits(v.length)}`).join(" | ");
      $("#excelPreview").innerHTML=`<strong>فایل آماده است.</strong><br>${esc(counts)}`;
      $("#startExcelImport").disabled=false;
    }catch(err){
      parsed=null;$("#startExcelImport").disabled=true;$("#excelPreview").textContent=errText(err);toast(errText(err),true);
    }
  };
  $("#startExcelImport").onclick=async()=>{
    if(!parsed)return;
    const btn=$("#startExcelImport"),preview=$("#excelPreview");
    btn.disabled=true;
    try{
      await importSchoolExcel(parsed,msg=>preview.innerHTML=`<div class="excel-progress"><span class="spinner"></span>${esc(msg)}</div>`);
      preview.innerHTML='<strong class="success-text">ورود اطلاعات با موفقیت انجام شد.</strong>';
      toast("اطلاعات اکسل وارد سامانه شد.");
    }catch(err){
      preview.textContent=errText(err);toast(errText(err),true);
    }finally{btn.disabled=false}
  };
}

async function downloadExcelTemplate(){
  const XLSX=await ensureSheetJS();
  const wb=XLSX.utils.book_new();
  const add=(name,rows)=>XLSX.utils.book_append_sheet(wb,XLSX.utils.json_to_sheet(rows,{skipHeader:false}),name);
  add("کلاس‌ها",[
    {"پایه":"هفتم","کلاس":"۷/۱","سال تحصیلی":"۱۴۰۵-۱۴۰۶"},
    {"پایه":"هشتم","کلاس":"۸/۱","سال تحصیلی":"۱۴۰۵-۱۴۰۶"}
  ]);
  add("دروس",[
    {"پایه":"هفتم","درس":"ریاضی"},
    {"پایه":"هفتم","درس":"علوم"}
  ]);
  add("کاربران",[
    {"نقش کاربر":"دبیر","نام و نام خانوادگی":"علی رضایی","کد ملی":"0012345678","پایه":"","کلاس":"","سال تحصیلی":""},
    {"نقش کاربر":"دانش‌آموز","نام و نام خانوادگی":"محمد احمدی","کد ملی":"0012345679","پایه":"هفتم","کلاس":"۷/۱","سال تحصیلی":"۱۴۰۵-۱۴۰۶"}
  ]);
  add("تخصیص دبیران",[
    {"کد ملی دبیر":"0012345678","پایه":"هفتم","کلاس":"۷/۱","سال تحصیلی":"۱۴۰۵-۱۴۰۶","درس":"ریاضی"}
  ]);
  XLSX.writeFile(wb,"نمونه-ورود-اطلاعات-مدرسه-v6.1.0.xlsx",{compression:true});
}
function normalizeExcelText(v){return String(v??"").trim();}
function excelValue(row,...keys){
  for(const k of keys){
    if(row[k]!==undefined&&row[k]!==null&&String(row[k]).trim()!=="")return normalizeExcelText(row[k]);
  }
  return "";
}

async function readSchoolExcel(file){
  const XLSX=await ensureSheetJS();
  const wb=XLSX.read(await file.arrayBuffer(),{type:"array",cellDates:false});
  const read=names=>{
    const name=names.find(n=>wb.SheetNames.includes(n));
    if(!name)return [];
    return XLSX.utils.sheet_to_json(wb.Sheets[name],{defval:"",raw:false});
  };
  const classes=read(["کلاس‌ها","Classes"]).map(r=>({
    grade:excelValue(r,"پایه","grade","Grade"),
    title:excelValue(r,"کلاس","class","Class"),
    year:excelValue(r,"سال تحصیلی","year","Academic Year")||"۱۴۰۵-۱۴۰۶"
  }));
  const subjects=read(["دروس","Subjects"]).map(r=>({
    grade:excelValue(r,"پایه","grade","Grade"),
    title:excelValue(r,"درس","subject","Subject")
  }));

  const roleFrom=v=>{
    const x=normalizeExcelText(v).toLowerCase();
    if(["teacher","دبیر","معلم"].includes(x))return "teacher";
    if(["student","دانش‌آموز","دانش اموز"].includes(x))return "student";
    return "";
  };
  const unifiedUsers=read(["کاربران","Users"]).map(r=>({
    role:roleFrom(excelValue(r,"نقش کاربر","نقش","role","Role")),
    name:excelValue(r,"نام و نام خانوادگی","name","Full Name"),
    nid:toEnDigits(excelValue(r,"کد ملی","national_id","National ID")),
    grade:excelValue(r,"پایه","grade","Grade"),
    classTitle:excelValue(r,"کلاس","class","Class"),
    year:excelValue(r,"سال تحصیلی","year","Academic Year")||"۱۴۰۵-۱۴۰۶"
  }));
  const legacyTeachers=read(["دبیران","Teachers"]).map(r=>({
    role:"teacher",name:excelValue(r,"نام و نام خانوادگی","name","Full Name"),
    nid:toEnDigits(excelValue(r,"کد ملی","national_id","National ID")),grade:"",classTitle:"",year:""
  }));
  const legacyStudents=read(["دانش‌آموزان","Students"]).map(r=>({
    role:"student",name:excelValue(r,"نام و نام خانوادگی","name","Full Name"),
    nid:toEnDigits(excelValue(r,"کد ملی","national_id","National ID")),
    grade:excelValue(r,"پایه","grade","Grade"),
    classTitle:excelValue(r,"کلاس","class","Class"),
    year:excelValue(r,"سال تحصیلی","year","Academic Year")||"۱۴۰۵-۱۴۰۶"
  }));
  const users=unifiedUsers.length?unifiedUsers:[...legacyTeachers,...legacyStudents];
  const teachers=users.filter(u=>u.role==="teacher");
  const students=users.filter(u=>u.role==="student");

  const assignments=read(["تخصیص دبیران","TeacherAssignments","Assignments"]).map(r=>({
    nid:toEnDigits(excelValue(r,"کد ملی دبیر","teacher_national_id","Teacher National ID")),
    grade:excelValue(r,"پایه","grade","Grade"),
    classTitle:excelValue(r,"کلاس","class","Class"),
    year:excelValue(r,"سال تحصیلی","year","Academic Year")||"۱۴۰۵-۱۴۰۶",
    subject:excelValue(r,"درس","subject","Subject")
  }));

  if(!classes.length&&!subjects.length&&!users.length&&!assignments.length)throw new Error("هیچ‌کدام از برگه‌های نمونه در فایل پیدا نشد.");
  users.forEach(u=>{
    if(!u.role)throw new Error(`نقش کاربر برای ${u.name||u.nid||"یک ردیف"} باید «دبیر» یا «دانش‌آموز» باشد.`);
    if(!u.name||!/^\d{10}$/.test(u.nid))throw new Error(`نام یا کد ملی نامعتبر در فایل: ${u.name||u.nid||"ردیف نامشخص"}`);
    if(u.role==="student"&&((u.grade&&!u.classTitle)||(!u.grade&&u.classTitle)))throw new Error(`پایه و کلاس دانش‌آموز ${u.name} باید با هم تکمیل شوند.`);
  });
  classes.forEach(x=>{if(!x.grade||!x.title)throw new Error("در برگه کلاس‌ها، پایه و کلاس الزامی است.")});
  subjects.forEach(x=>{if(!x.grade||!x.title)throw new Error("در برگه دروس، پایه و درس الزامی است.")});
  assignments.forEach(x=>{if(!/^\d{10}$/.test(x.nid)||!x.grade||!x.classTitle||!x.subject)throw new Error("یک ردیف تخصیص دبیر ناقص یا نامعتبر است.")});

  return {"کلاس‌ها":classes,"دروس":subjects,"دبیران":teachers,"دانش‌آموزان":students,"کاربران":users,"تخصیص‌ها":assignments};
}

async function importSchoolExcel(data,onProgress=()=>{}){
  const classes=data["کلاس‌ها"],subjects=data["دروس"],teachers=data["دبیران"],students=data["دانش‌آموزان"],assignments=data["تخصیص‌ها"];
  const key=v=>normalizeExcelText(v).toLocaleLowerCase("fa");
  const gradeTitles=[...new Set([...classes.map(x=>x.grade),...subjects.map(x=>x.grade),...students.map(x=>x.grade),...assignments.map(x=>x.grade)].filter(Boolean))];

  onProgress("ثبت پایه‌ها…");
  const existingGrades=new Set(state.grades.map(g=>key(g.title)));
  const newGrades=gradeTitles.filter(x=>!existingGrades.has(key(x))).map((title,i)=>({title,sort_order:state.grades.length+i+1}));
  if(newGrades.length){
    const {error}=await state.sb.from("grade_levels").upsert(newGrades,{onConflict:"title",ignoreDuplicates:true});
    if(error)throw error;
  }
  await refreshRefs(true);
  let gradeMap=new Map(state.grades.map(g=>[key(g.title),g]));

  onProgress("ثبت کلاس‌ها…");
  const classPayload=[];const classSeen=new Set();
  const existingClassKeys=new Set(state.classes.map(cl=>`${cl.grade_id}|${key(cl.title)}|${toFaDigits(cl.academic_year)}`));
  for(const x of [...classes,...students.filter(x=>x.grade&&x.classTitle),...assignments]){
    const g=gradeMap.get(key(x.grade));if(!g)continue;
    const year=toFaDigits(x.year||"۱۴۰۵-۱۴۰۶"),k=`${g.id}|${key(x.classTitle)}|${year}`;
    if(!classSeen.has(k)&&!existingClassKeys.has(k)){classSeen.add(k);classPayload.push({grade_id:g.id,title:x.classTitle,academic_year:year})}
  }
  if(classPayload.length){
    const {error}=await state.sb.from("classes").upsert(classPayload,{onConflict:"grade_id,title,academic_year",ignoreDuplicates:true});
    if(error)throw error;
  }
  await refreshRefs(true);
  gradeMap=new Map(state.grades.map(g=>[key(g.title),g]));

  onProgress("ثبت دروس…");
  const subjectPayload=[];const subjectSeen=new Set();
  for(const x of [...subjects,...assignments.map(a=>({grade:a.grade,title:a.subject}))]){
    const g=gradeMap.get(key(x.grade));if(!g)continue;
    const k=`${g.id}|${key(x.title)}`;
    if(!subjectSeen.has(k)){subjectSeen.add(k);subjectPayload.push({grade_id:g.id,title:x.title})}
  }
  if(subjectPayload.length){
    const {error}=await state.sb.from("subjects").upsert(subjectPayload,{onConflict:"grade_id,title",ignoreDuplicates:true});
    if(error)throw error;
  }

  onProgress("ساخت حساب دبیران و دانش‌آموزان…");
  await refreshRefs(true);
  const people=[...teachers.map(x=>({...x,role:"teacher"})),...students.map(x=>({...x,role:"student"}))];
  const byNid=new Map();
  for(const p of people){
    if(byNid.has(p.nid)&&byNid.get(p.nid).role!==p.role)throw new Error(`کد ملی ${p.nid} هم برای دبیر و هم دانش‌آموز آمده است.`);
    byNid.set(p.nid,p);
  }
  const existing=new Map(state.profiles.map(p=>[toEnDigits(p.national_id),p]));
  const jobs=[...byNid.values()];
  for(let i=0;i<jobs.length;i+=6){
    const batch=jobs.slice(i,i+6);
    await Promise.all(batch.map(async p=>{
      const old=existing.get(p.nid);
      if(old){
        if(old.full_name!==p.name||old.role!==p.role){
          await invokeFunction("admin-user",{action:"update",user_id:old.id,national_id:p.nid,full_name:p.name,role:p.role});
        }
      }else{
        await invokeFunction("admin-user",{action:"create",national_id:p.nid,full_name:p.name,role:p.role});
      }
    }));
    onProgress(`ساخت کاربران… ${Math.min(i+6,jobs.length)} از ${jobs.length}`);
  }
  await refreshRefs(true);

  const classMap=new Map(state.classes.map(cl=>{
    const g=byId(state.grades,cl.grade_id);
    return [`${key(g?.title)}|${key(cl.title)}|${toFaDigits(cl.academic_year)}`,cl];
  }));
  const subjectMap=new Map(state.subjects.map(s=>{
    const g=byId(state.grades,s.grade_id);
    return [`${key(g?.title)}|${key(s.title)}`,s];
  }));
  const profileMap=new Map(state.profiles.map(p=>[toEnDigits(p.national_id),p]));

  onProgress("عضویت دانش‌آموزان در کلاس‌ها…");
  const studentRows=[];
  students.forEach(s=>{
    if(!s.grade||!s.classTitle)return;
    const cl=classMap.get(`${key(s.grade)}|${key(s.classTitle)}|${toFaDigits(s.year)}`);
    const p=profileMap.get(s.nid);
    if(!cl)throw new Error(`کلاس ${s.grade} / ${s.classTitle} برای ${s.name} پیدا نشد.`);
    if(p)studentRows.push({class_id:cl.id,student_id:p.id});
  });
  if(studentRows.length){
    const {error}=await state.sb.from("class_students").upsert(studentRows,{onConflict:"class_id,student_id",ignoreDuplicates:true});
    if(error)throw error;
  }

  onProgress("تخصیص دبیران به دروس…");
  const teacherRows=[];
  assignments.forEach(a=>{
    const p=profileMap.get(a.nid);
    const cl=classMap.get(`${key(a.grade)}|${key(a.classTitle)}|${toFaDigits(a.year)}`);
    const sub=subjectMap.get(`${key(a.grade)}|${key(a.subject)}`);
    if(!p||p.role!=="teacher")throw new Error(`دبیر با کد ملی ${a.nid} پیدا نشد.`);
    if(!cl)throw new Error(`کلاس تخصیص ${a.grade} / ${a.classTitle} پیدا نشد.`);
    if(!sub)throw new Error(`درس ${a.subject} برای پایه ${a.grade} پیدا نشد.`);
    teacherRows.push({teacher_id:p.id,class_id:cl.id,subject_id:sub.id});
  });
  if(teacherRows.length){
    const {error}=await state.sb.from("teacher_assignments").upsert(teacherRows,{onConflict:"teacher_id,class_id,subject_id",ignoreDuplicates:true});
    if(error)throw error;
  }
  state.refsLoadedAt=0;
  state.pageCache.clear();
  await refreshRefs(true);
  onProgress("پایان؛ همه اطلاعات ثبت شد.");
}

function persianDateParts(date){
  const parts=new Intl.DateTimeFormat("en-US-u-ca-persian",{year:"numeric",month:"numeric",day:"numeric",timeZone:"Asia/Tehran"}).formatToParts(date);
  const get=t=>Number(parts.find(p=>p.type===t)?.value);
  return {year:get("year"),month:get("month"),day:get("day")};
}
function firstPersianMonthDay(date){
  const d=new Date(date); d.setHours(12,0,0,0);
  let guard=35;
  while(persianDateParts(d).day!==1&&guard-->0)d.setDate(d.getDate()-1);
  return d;
}
function mountJalaliPicker(containerId,hiddenId,initialDate=new Date(),dateOnly=false,hasInitialSelection=true){
  const root=document.getElementById(containerId), hidden=document.getElementById(hiddenId);
  if(!root||!hidden)return;
  let selected=new Date(initialDate), anchor=new Date(initialDate), time="23:59",hasSelection=!dateOnly||hasInitialSelection;
  selected.setHours(12,0,0,0);anchor.setHours(12,0,0,0);
  const sync=()=>{
    const [h,m]=toEnDigits(time).split(":").map(Number);
    const d=new Date(selected);d.setHours(Number.isFinite(h)?h:23,Number.isFinite(m)?m:59,0,0);
    hidden.value=dateOnly?(hasSelection?selected.toISOString().slice(0,10):""):d.toISOString();
    const out=root.querySelector(".jalali-selected");
    if(out)out.textContent=dateOnly?(hasSelection?new Intl.DateTimeFormat("fa-IR-u-ca-persian",{dateStyle:"full",timeZone:"Asia/Tehran"}).format(selected):"تاریخی انتخاب نشده است"):`${new Intl.DateTimeFormat("fa-IR-u-ca-persian",{dateStyle:"full",timeZone:"Asia/Tehran"}).format(d)} — ساعت ${toFaDigits(String(d.getHours()).padStart(2,"0")+":"+String(d.getMinutes()).padStart(2,"0"))}`;
  };
  const render=()=>{
    const first=firstPersianMonthDay(anchor), p=persianDateParts(first);
    const offset=(first.getDay()+1)%7;
    const days=[];let d=new Date(first);
    while(persianDateParts(d).month===p.month){
      days.push(new Date(d));d.setDate(d.getDate()+1);
    }
    root.innerHTML=`<div class="jalali-head"><button type="button" class="icon-btn prev-month">‹</button><strong>${new Intl.DateTimeFormat("fa-IR-u-ca-persian",{month:"long",year:"numeric"}).format(first)}</strong><button type="button" class="icon-btn next-month">›</button></div>
      <div class="week-row">${["ش","ی","د","س","چ","پ","ج"].map(x=>`<span>${x}</span>`).join("")}</div>
      <div class="days-grid">${Array(offset).fill('<span></span>').join("")}${days.map(day=>{const pp=persianDateParts(day),active=hasSelection&&day.toDateString()===selected.toDateString();return `<button type="button" data-ts="${day.getTime()}" class="${active?"selected":""}">${pp.day}</button>`}).join("")}</div>
      ${dateOnly?'<div class="jalali-selected"></div>':`<div class="jalali-time"><label><span>ساعت</span><input class="jalali-time-input" inputmode="numeric" value="${time}"></label><div class="jalali-selected"></div></div>`}`;
    root.querySelector(".prev-month").onclick=()=>{const x=firstPersianMonthDay(anchor);x.setDate(x.getDate()-1);anchor=x;render()};
    root.querySelector(".next-month").onclick=()=>{const x=new Date(days[days.length-1]);x.setDate(x.getDate()+1);anchor=x;render()};
    root.querySelectorAll(".days-grid button").forEach(b=>b.onclick=()=>{selected=new Date(Number(b.dataset.ts));anchor=new Date(selected);hasSelection=true;render();sync()});
    if(!dateOnly)root.querySelector(".jalali-time-input").oninput=e=>{time=e.target.value;sync()};
    sync();
  };
  render();
}

async function renderTeachers(){
  setPage("معلمان دروس","معلم ثبت‌شده برای هر درس");
  const myClasses=state.classStudents.filter(x=>x.student_id===state.profile.id).map(x=>x.class_id);
  const asg=state.assignments.filter(a=>myClasses.includes(a.class_id));
  const rows=asg.map(a=>`<tr><td>${esc(className(a.class_id))}</td><td>${esc(subjectName(a.subject_id))}</td><td>${esc(userName(a.teacher_id))}</td></tr>`);
  $("#content").innerHTML=`<div class="card">${table(["کلاس","درس","معلم"],rows)}</div>`;
}

async function renderObjections(){
  setPage(state.profile.role==="teacher"?"اعتراضات دانش‌آموزان":"اعتراضات من","پیگیری و رسیدگی به اعتراض نمره");
  let q=state.sb.from("objections").select("*").order("created_at",{ascending:false});
  if(state.profile.role==="student")q=q.eq("student_id",state.profile.id);
  const {data,error}=await q;if(error)throw error;
  const scores={};
  const scoreIds=[...new Set((data||[]).map(o=>o.score_id).filter(Boolean))];
  if(scoreIds.length){
    const {data:scoreRows,error:scoreError}=await state.sb.from("scores").select("*").in("id",scoreIds);
    if(scoreError)throw scoreError;
    (scoreRows||[]).forEach(s=>scores[s.id]=s);
  }
  const visible=(data||[]).filter(o=>{if(state.profile.role!=="teacher")return true;const s=scores[o.score_id];return s&&state.assignments.some(a=>a.teacher_id===state.profile.id&&a.class_id===s.class_id&&a.subject_id===s.subject_id);});
  const rows=visible.map(o=>{const s=scores[o.score_id]||{};const statusClass=o.status==="pending"?"warn":o.status==="rejected"?"danger":"";
    const actions=state.profile.role==="teacher"&&o.status==="pending"?`<div class="actions"><button class="btn btn-primary approve-obj" data-id="${o.id}">تأیید</button><button class="btn btn-ghost danger reject-obj" data-id="${o.id}">رد</button></div>`:"";
    return `<tr><td>${esc(subjectName(s.subject_id))}</td><td>${state.profile.role==="teacher"?esc(userName(o.student_id)):"-"}</td><td>${faComponent[o.component]}</td><td>${esc(o.reason)}</td><td><span class="badge ${statusClass}">${faStatus[o.status]}</span></td><td>${esc(o.teacher_response||"-")}</td><td>${actions}</td></tr>`;});
  $("#content").innerHTML=`<div class="card">${table(["درس","دانش‌آموز","بخش","علت","وضعیت","پاسخ معلم","عملیات"],rows)}</div>`;
  document.querySelectorAll(".approve-obj").forEach(b=>b.onclick=()=>resolveObjection(b.dataset.id,true,scores[visible.find(x=>x.id===b.dataset.id).score_id]));
  document.querySelectorAll(".reject-obj").forEach(b=>b.onclick=()=>resolveObjection(b.dataset.id,false));
}
function resolveObjection(id,approve,score=null){
  if(approve){
    const o=undefined;
    modal("تأیید اعتراض و اصلاح نمره",`<div class="alert alert-info">پس از تأیید باید نمره اصلاح‌شده را ثبت کنید. اگر بخش مربوطه قفل باشد، ابتدا مدیر باید آن را بازگشایی کند.</div><br>
    <label><span>نمره جدید</span><input id="newScore" type="text" inputmode="decimal" min="0" max="20" step=".25"></label><label style="margin-top:12px"><span>توضیح (اختیاری)</span><textarea id="teacherResp"></textarea></label>`,async()=>{
      const {data:obj}=await state.sb.from("objections").select("*").eq("id",id).single();
      const newValue=num($("#newScore").value); if(newValue===null)throw new Error("نمره جدید الزامی است.");
      const current=score|| (await state.sb.from("scores").select("*").eq("id",obj.score_id).single()).data;
      const cont=obj.component==="continuous"?newValue:current.continuous_score, fin=obj.component==="final"?newValue:current.final_score;
      const {error:se}=await state.sb.rpc("save_score",{p_student:current.student_id,p_class:current.class_id,p_subject:current.subject_id,p_period:current.period,p_continuous:cont,p_final:fin});if(se)throw se;
      const {error}=await state.sb.from("objections").update({status:"approved",teacher_response:$("#teacherResp").value.trim()||"اعتراض تأیید و نمره اصلاح شد.",resolved_by:state.profile.id,resolved_at:new Date().toISOString()}).eq("id",id);if(error)throw error;
      toast("اعتراض تأیید و نمره اصلاح شد.");renderObjections();
    },"تأیید و ثبت نمره");
  }else{
    modal("رد اعتراض",`<label><span>علت رد اعتراض</span><textarea id="rejectReason" required></textarea></label>`,async()=>{
      const reason=$("#rejectReason").value.trim();if(!reason)throw new Error("علت رد کردن الزامی است.");
      const {error}=await state.sb.from("objections").update({status:"rejected",teacher_response:reason,resolved_by:state.profile.id,resolved_at:new Date().toISOString()}).eq("id",id);if(error)throw error;
      toast("اعتراض رد شد.");renderObjections();
    },"ثبت رد اعتراض");
  }
}
window.SystemCore={glyph,state,cfg,$,esc,toast,errText,modal,table,setPage,setLoading,faRole,faStatus,faDateTime,
  toEnDigits,toFaDigits,className,subjectName,userName,byId,ensureSheetJS,invokeFunction,
  refreshRefs,navigate,enterApp,showOnlyView,logout,renderDashboard,renderSettings,studentObjectionModal,mountJalaliPicker,init};
})();
