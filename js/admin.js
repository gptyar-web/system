(() => {
'use strict';
const c=window.SystemCore,V=window.SchoolV7,{state:s,$,esc:e}=c;
V.routes.excel=async()=>{
if(!V.manager())throw new Error('ACCESS_DENIED');
V.page('ورود گروهی دانش‌آموزان','ثبت اطلاعات دانش‌آموزان از فایل Excel؛ همه ستون‌های فایل نگهداری می‌شوند.',`
<div class="card">
<h3>بارگذاری فهرست دانش‌آموزان</h3>
<p class="muted">فایل Excel با پسوند xlsx یا xls را انتخاب کنید. شیت اول خوانده می‌شود و ستون «کد ملی» باید در فایل وجود داشته باشد.</p>
<div class="form-grid"><label><span>فایل Excel</span><input id="studentExcelFile" type="file" accept=".xlsx,.xls" required></label></div>
<div class="v7-toolbar"><button class="btn btn-primary" id="previewStudentExcel" type="button">بررسی فایل</button><button class="btn btn-ghost" id="importStudentExcel" type="button" disabled>ثبت دانش‌آموزان</button></div>
<div id="studentExcelStatus" class="muted" aria-live="polite"></div><div id="studentExcelPreview"></div>
</div>`);
let rows=[];
const status=(m)=>document.getElementById('studentExcelStatus').textContent=m;
V.bind('#previewStudentExcel',async()=>{
const file=document.getElementById('studentExcelFile').files[0];if(!file)throw new Error('ابتدا فایل را انتخاب کنید.');
if(file.size>12*1024*1024)throw new Error('حجم فایل باید کمتر از ۱۲ مگابایت باشد.');
if(!window.XLSX){
const sources=['https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js','https://unpkg.com/xlsx@0.18.5/dist/xlsx.full.min.js','https://cdn.sheetjs.com/xlsx-0.20.3/package/dist/xlsx.full.min.js'];
let loaded=false;
for(const url of sources){try{await new Promise((resolve,reject)=>{const s=document.createElement('script');s.src=url;s.onload=resolve;s.onerror=()=>{s.remove();reject(new Error('CDN_UNAVAILABLE'));};document.head.appendChild(s);});if(window.XLSX){loaded=true;break;}}catch(_){}}
if(!loaded)throw new Error('کتابخانه خواندن اکسل از شبکه بارگذاری نشد؛ دسترسی اینترنت به CDN محدود است.');
}
const data=await file.arrayBuffer(),wb=window.XLSX.read(data,{type:'array'}),ws=wb.Sheets[wb.SheetNames[0]];
rows=XLSX.utils.sheet_to_json(ws,{defval:'',raw:false});
if(!rows.length)throw new Error('فایل خالی است.');
const key=Object.keys(rows[0]).find(k=>String(k).replace(/\u200c/g,' ').trim()==='کد ملی');
if(!key)throw new Error('ستون «کد ملی» در فایل پیدا نشد.');
const ids=rows.map(r=>String(r[key]||'').replace(/[۰-۹]/g,d=>'۰۱۲۳۴۵۶۷۸۹'.indexOf(d)).replace(/[٠-٩]/g,d=>'٠١٢٣٤٥٦٧٨٩'.indexOf(d)).trim());
const invalid=ids.filter(x=>!/^\d{10}$/.test(x)).length,duplicates=ids.length-new Set(ids).size;
if(invalid||duplicates)throw new Error(`فایل ${invalid} کد ملی نامعتبر و ${duplicates} کد ملی تکراری دارد.`);
document.getElementById('importStudentExcel').disabled=false;
status(`فایل معتبر است: ${rows.length} ردیف و ${Object.keys(rows[0]).length} ستون.`);
document.getElementById('studentExcelPreview').innerHTML=V.badge('ready')+' پیش‌نمایش: '+c.table(['ردیف','نام','کد ملی','تعداد ستون'],rows.slice(0,8).map((r,n)=>{const id=Object.keys(r).find(k=>k.trim()==='کد ملی');return `<tr><td>${n+1}</td><td>${e([r['نام'],r['نام خانوادگی']].filter(Boolean).join(' '))}</td><td>${e(r[id])}</td><td>${Object.keys(r).length}</td></tr>`;}));
});
V.bind('#importStudentExcel',async()=>{
if(!rows.length)throw new Error('ابتدا فایل را بررسی کنید.');
if(!confirm(`ثبت یا به‌روزرسانی ${rows.length} دانش‌آموز انجام شود؟ حساب مدیر و دبیران حفظ می‌شوند.`))return;
const btn=document.getElementById('importStudentExcel');btn.disabled=true;status('در حال ثبت اطلاعات امن در سرور…');
const {data,error}=await s.sb.functions.invoke('admin-user',{body:{action:'bulk_import_students',students:rows}});
if(error)throw error;if(!data?.ok)throw new Error(data?.error||'ثبت گروهی کامل نشد.');
status(`عملیات پایان یافت؛ ${data.created} حساب جدید، ${data.updated} حساب به‌روزشده، ${data.failed} خطا از ${data.total} ردیف.`);
document.getElementById('studentExcelPreview').innerHTML=c.table(['کد ملی','خطا'],(data.errors||[]).map(x=>`<tr><td>${e(x.national_id)}</td><td>${e(x.error)}</td></tr>`),'همه ردیف‌ها با موفقیت ثبت شدند.');
});
};
V.routes.settings=async()=>{
if(!V.manager())throw new Error('ACCESS_DENIED');await c.renderSettings();const settings=await V.query(s.sb.from('school_settings').select('*').eq('id',true).single());
$('#content').insertAdjacentHTML('beforeend',`<div class="card"><h3>تنظیمات آموزشی</h3><form id="schoolSettings"><div class="form-grid">${V.field('settingSchoolName','نام مدرسه','text',settings.school_name==='سامانه مدرسه'?c.cfg.SCHOOL_NAME:settings.school_name)}${V.field('settingPass','حد نصاب قبولی','number',settings.passing_score)}${V.field('settingAbsence','آستانه غیبت زیاد','number',settings.absence_alert_threshold)}</div>${V.toolbar(V.button('saveSchoolSettings','ذخیره تنظیمات'))}</form></div>`);
$('#schoolSettings').onsubmit=event=>event.preventDefault();V.bind('#saveSchoolSettings',async()=>{if(!$('#schoolSettings').reportValidity())return;await V.query(s.sb.from('school_settings').update({school_name:$('#settingSchoolName').value.trim(),passing_score:V.number('settingPass'),absence_alert_threshold:V.number('settingAbsence'),updated_by:s.profile.id,updated_at:new Date().toISOString()}).eq('id',true));c.toast('تنظیمات ذخیره شد.');});};
V.routes.audit=async()=>{
if(!V.manager())throw new Error('ACCESS_DENIED');let page=0;
V.page('گزارش تغییرات','تاریخچه تغییرات ثبت‌شده توسط سرور',`<div class="card">${V.field('auditTable','نام جدول برای فیلتر','text','',false)}${V.toolbar(V.button('loadAudit','نمایش'))}<div id="auditRows"></div></div>`);
async function draw(){let q=s.sb.from('audit_logs').select('*',{count:'exact'}).order('created_at',{ascending:false}).range(page*50,page*50+49);if(V.value('auditTable'))q=q.eq('table_name',V.value('auditTable'));const {data,error,count}=await q;if(error)throw error;
$('#auditRows').innerHTML=c.table(['تاریخ','کاربر','عملیات','جدول','جزئیات'],data.map(r=>`<tr><td>${V.datetime(r.created_at)}</td><td>${e(r.user_id?c.userName(r.user_id):'عملیات سرور')}</td><td>${e({INSERT:'ایجاد',UPDATE:'ویرایش',DELETE:'حذف'}[r.action]||r.action)}</td><td>${e(r.table_name)}</td><td><details><summary>قبل و بعد</summary><pre dir="ltr">${e(JSON.stringify({before:r.old_data,after:r.new_data},null,2))}</pre></details></td></tr>`))+V.pager(page,count||0);
$('#prevPage').disabled=page===0;$('#nextPage').disabled=(page+1)*50>=(count||0);V.bind('#prevPage',async()=>{page--;await draw();});V.bind('#nextPage',async()=>{page++;await draw();});}
V.bind('#loadAudit',async()=>{page=0;await draw();});await draw();};
})();
