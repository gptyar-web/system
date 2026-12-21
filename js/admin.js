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
const btn=document.getElementById('importStudentExcel');btn.disabled=true;
const total=rows.length,chunkSize=40;let done=0,created=0,updated=0,failed=0,errors=[];
const overlay=document.createElement('div');overlay.id='studentImportProgress';overlay.style.cssText='position:fixed;inset:0;z-index:99999;background:rgba(4,24,23,.72);display:grid;place-items:center;padding:20px;direction:rtl';
overlay.innerHTML=`<section style="width:min(480px,100%);background:var(--card,#fff);color:var(--text,#123);border-radius:20px;padding:26px;box-shadow:0 20px 70px #0005"><h2 style="margin:0 0 8px">ثبت دانش‌آموزان</h2><p id="studentProgressLabel">در حال آماده‌سازی…</p><div style="height:16px;background:#dce8e5;border-radius:20px;overflow:hidden"><div id="studentProgressBar" style="height:100%;width:0%;background:linear-gradient(90deg,#0b776d,#36b89c);border-radius:20px;transition:width .25s"></div></div><div style="display:flex;justify-content:space-between;margin-top:12px;font-weight:700"><span id="studentProgressCount">۰ از ${total}</span><span id="studentProgressPercent">۰٪</span></div><p id="studentProgressHint" style="font-size:13px;opacity:.75;margin-bottom:0">لطفاً صفحه را نبندید.</p></section>`;
document.body.appendChild(overlay);
const fa=n=>new Intl.NumberFormat('fa-IR').format(n);
const paint=()=>{const pct=Math.floor(done/total*100);overlay.querySelector('#studentProgressBar').style.width=pct+'%';overlay.querySelector('#studentProgressCount').textContent=fa(done)+' از '+fa(total);overlay.querySelector('#studentProgressPercent').textContent=fa(pct)+'٪';overlay.querySelector('#studentProgressLabel').textContent='در حال ثبت اطلاعات دانش‌آموزان…';};
try{
const batches=[];for(let start=0;start<total;start+=chunkSize)batches.push(rows.slice(start,start+chunkSize));
let nextBatch=0;
const uploadWorker=async()=>{while(nextBatch<batches.length){
const batch=batches[nextBatch++];
const {data,error}=await s.sb.functions.invoke('admin-user',{body:{action:'bulk_import_students',students:batch}});
if(error)throw error;
if(!data)throw new Error('پاسخ سرور خالی است.');
created+=Number(data.created||0);updated+=Number(data.updated||0);failed+=Number(data.failed||0);errors.push(...(data.errors||[]));
done+=batch.length;paint();
}};
await Promise.all(Array.from({length:Math.min(2,batches.length)},()=>uploadWorker()));
overlay.querySelector('#studentProgressLabel').textContent=failed?'ثبت با خطا به پایان رسید.':'ثبت همه دانش‌آموزان با موفقیت انجام شد.';
overlay.querySelector('#studentProgressHint').textContent='عملیات پایان یافت؛ پنجره تا چند لحظه دیگر بسته می‌شود.';
status(`عملیات پایان یافت؛ ${created} حساب جدید، ${updated} حساب به‌روزشده، ${failed} خطا از ${total} ردیف.`);
document.getElementById('studentExcelPreview').innerHTML=c.table(['کد ملی','خطا'],errors.map(x=>`<tr><td>${e(x.national_id)}</td><td>${e(x.error)}</td></tr>`),'همه ردیف‌ها با موفقیت ثبت شدند.');
}catch(err){
overlay.querySelector('#studentProgressLabel').textContent='عملیات متوقف شد؛ ثبت‌شده‌ها حفظ شده‌اند.';
overlay.querySelector('#studentProgressHint').textContent='تا این مرحله '+fa(done)+' ردیف پردازش شده است. '+(err.message||'خطای ارتباط با سرور');
status('ثبت تا '+done+' از '+total+' ردیف پیش رفت. برای ادامه، گزارش خطا را بررسی کنید.');
throw err;
}finally{btn.disabled=false;setTimeout(()=>overlay.remove(),failed?7000:3500);}
});
};
V.routes.settings=async()=>{
if(!V.manager())throw new Error('ACCESS_DENIED');await c.renderSettings();const settings=await V.query(s.sb.from('school_settings').select('*').eq('id',true).single());
$('#content').insertAdjacentHTML('beforeend',`<div class="card"><h3>تنظیمات آموزشی</h3><form id="schoolSettings"><div class="form-grid">${V.field('settingSchoolName','نام مدرسه','text',settings.school_name==='سامانه مدرسه'?c.cfg.SCHOOL_NAME:settings.school_name)}${V.field('settingPass','حد نصاب قبولی','number',settings.passing_score)}${V.field('settingAbsence','آستانه غیبت زیاد','number',settings.absence_alert_threshold)}</div>${V.toolbar(V.button('saveSchoolSettings','ذخیره تنظیمات'))}</form></div>
<div class="card score-global-locks"><div class="panel-head"><div><h3>کنترل سراسری ثبت نمرات</h3><p class="muted">با بستن هر بخش، ثبت و ویرایش آن برای همه دبیران و تمام کلاس‌ها متوقف می‌شود. مدیر همچنان امکان اصلاح نمرات را دارد.</p></div></div>
<div class="settings-grid">
<div class="card setting-card"><div><span class="setting-icon">ت</span><div><h3>نمرات تکوینی</h3><p class="muted" id="continuousLockStatus">${settings.continuous_scores_open?'ثبت نمره تکوینی باز است':'ثبت نمره تکوینی بسته است'}</p></div></div><label class="switch"><input id="continuousScoresOpen" type="checkbox" ${settings.continuous_scores_open?'checked':''}><span></span></label></div>
<div class="card setting-card"><div><span class="setting-icon">پ</span><div><h3>نمرات پایانی</h3><p class="muted" id="finalLockStatus">${settings.final_scores_open?'ثبت نمره پایانی باز است':'ثبت نمره پایانی بسته است'}</p></div></div><label class="switch"><input id="finalScoresOpen" type="checkbox" ${settings.final_scores_open?'checked':''}><span></span></label></div>
</div></div>`);
$('#content').insertAdjacentHTML('beforeend', '<div class="card"><h3>هماهنگ‌سازی رمز ورود دانش‌آموزان و دبیران</h3><p class="muted">رمز دانش‌آموزان به کد ملی ثبت‌شده و رمز دبیران به کد معلم تبدیل می‌شود. تغییر رمز اجباری نیست و حساب مدیر تغییر نمی‌کند.</p><div class="v7-toolbar"><button class="btn btn-primary" id="resetInitialPasswords" type="button">تنظیم رمزها بر اساس کد ملی / کد معلم</button><span id="passwordResetStatus" class="muted" aria-live="polite"></span></div></div>');
$('#schoolSettings').onsubmit=event=>event.preventDefault();
V.bind('#saveSchoolSettings',async()=>{if(!$('#schoolSettings').reportValidity())return;await V.query(s.sb.from('school_settings').update({school_name:$('#settingSchoolName').value.trim(),passing_score:V.number('settingPass'),absence_alert_threshold:V.number('settingAbsence'),updated_by:s.profile.id,updated_at:new Date().toISOString()}).eq('id',true));c.toast('تنظیمات ذخیره شد.');});
const updateGlobalScoreLock=async(field,input,statusId,label)=>{const value=input.checked;try{await V.query(s.sb.from('school_settings').update({[field]:value,updated_by:s.profile.id,updated_at:new Date().toISOString()}).eq('id',true));$('#'+statusId).textContent=value?'ثبت '+label+' باز است':'ثبت '+label+' بسته است';c.toast(value?'ثبت '+label+' برای همه کلاس‌ها باز شد.':'ثبت '+label+' برای همه کلاس‌ها بسته شد.');}catch(error){input.checked=!value;throw error;}};
$('#continuousScoresOpen').onchange=()=>updateGlobalScoreLock('continuous_scores_open',$('#continuousScoresOpen'),'continuousLockStatus','نمره تکوینی').catch(error=>c.toast(c.errText(error),true));
$('#finalScoresOpen').onchange=()=>updateGlobalScoreLock('final_scores_open',$('#finalScoresOpen'),'finalLockStatus','نمره پایانی').catch(error=>c.toast(c.errText(error),true));
V.bind('#resetInitialPasswords',async btn=>{
if(!confirm('نام کاربری و رمز عبور همه دانش‌آموزان و دبیران بر اساس کد ملی / کد معلم تنظیم شود؟ حساب مدیر تغییر نمی‌کند.'))return;
btn.disabled=true;
const fa=n=>new Intl.NumberFormat('fa-IR').format(n||0);
const body='<div class="card"><h3>هماهنگ‌سازی نام کاربری و رمز عبور</h3><p id="credentialProgressText">در حال آماده‌سازی فهرست حساب‌ها…</p><div style="height:14px;background:var(--surface-soft);border-radius:20px;overflow:hidden"><div id="credentialProgressBar" style="height:100%;width:0%;background:var(--brand);transition:width .2s"></div></div><div class="grid-3" style="margin-top:16px"><div><b id="credentialDone">۰</b><small>ثبت‌شده</small></div><div><b id="credentialTotal">۰</b><small>تعداد کل</small></div><div><b id="credentialPercent">۰٪</b><small>درصد پیشرفت</small></div></div><p id="credentialResult" class="muted">لطفاً تا پایان عملیات، این پنجره را نبندید.</p></div>';
c.modal('ثبت نام کاربری و رمز عبور',body,async()=>{},'بستن');
const submit=$('#modalSubmit');submit.style.display='none';
const close=$('#modal [data-close],#modal .modal-close');
if(close)close.disabled=true;
let offset=0,total=0,processed=0,updated=0,failed=0,skipped=0,errors=[],skippedRows=[];
try{
while(true){
const result=await c.invokeFunction('admin-user',{action:'reset_school_credentials_batch',offset,limit:20});
total=result.total||total;processed+=result.processed||0;updated+=result.updated||0;failed+=result.failed||0;skipped+=result.skipped||0;
errors.push(...(result.errors||[]));skippedRows.push(...(result.skippedRows||[]));
const percent=total?Math.min(100,Math.round(processed/total*100)):100;
$('#credentialDone').textContent=fa(processed);
$('#credentialTotal').textContent=fa(total);
$('#credentialPercent').textContent=fa(percent)+'٪';
$('#credentialProgressBar').style.width=percent+'%';
$('#credentialProgressText').textContent='در حال ثبت اطلاعات حساب‌ها… '+fa(percent)+'٪';
$('#credentialResult').textContent='موفق: '+fa(updated)+' | خطا: '+fa(failed)+' | نیازمند بررسی: '+fa(skipped);
offset+=result.processed||0;
if(result.done||!result.processed)break;
}
$('#credentialProgressText').textContent='عملیات به پایان رسید.';
$('#credentialResult').textContent='ثبت موفق: '+fa(updated)+' از '+fa(total)+' | خطا: '+fa(failed)+' | ردشده: '+fa(skipped);
submit.style.display='';
submit.disabled=false;submit.textContent='بستن';
if(close)close.disabled=false;
c.toast('نام کاربری و رمز عبور '+fa(updated)+' حساب با موفقیت تنظیم شد.');
if(failed||skipped){
const rows=[...skippedRows.map(x=>'<tr><td>'+e(x.name)+'</td><td>'+e(x.role==='teacher'?'دبیر':'دانش‌آموز')+'</td><td>'+e(x.reason)+'</td></tr>'),...errors.map(x=>'<tr><td>'+e(x.name)+'</td><td>'+e(x.role==='teacher'?'دبیر':'دانش‌آموز')+'</td><td>'+e(x.error)+'</td></tr>')];
$('#credentialResult').insertAdjacentHTML('afterend',c.table(['نام','نقش','نتیجه'],rows));
}
}catch(error){
$('#credentialProgressText').textContent='عملیات متوقف شد؛ '+fa(processed)+' حساب بررسی شد.';
$('#credentialResult').textContent=c.errText(error);
submit.style.display='';submit.disabled=false;submit.textContent='بستن';
if(close)close.disabled=false;
throw error;
}finally{btn.disabled=false;}
});
};
V.routes.audit=async()=>{
if(!V.manager())throw new Error('ACCESS_DENIED');let page=0;
V.page('گزارش تغییرات','تاریخچه تغییرات ثبت‌شده توسط سرور',`<div class="card">${V.field('auditTable','نام جدول برای فیلتر','text','',false)}${V.toolbar(V.button('loadAudit','نمایش'))}<div id="auditRows"></div></div>`);
async function draw(){let q=s.sb.from('audit_logs').select('*',{count:'exact'}).order('created_at',{ascending:false}).range(page*50,page*50+49);if(V.value('auditTable'))q=q.eq('table_name',V.value('auditTable'));const {data,error,count}=await q;if(error)throw error;
$('#auditRows').innerHTML=c.table(['تاریخ','کاربر','عملیات','جدول','جزئیات'],data.map(r=>`<tr><td>${V.datetime(r.created_at)}</td><td>${e(r.user_id?c.userName(r.user_id):'عملیات سرور')}</td><td>${e({INSERT:'ایجاد',UPDATE:'ویرایش',DELETE:'حذف'}[r.action]||r.action)}</td><td>${e(r.table_name)}</td><td><details><summary>قبل و بعد</summary><pre dir="ltr">${e(JSON.stringify({before:r.old_data,after:r.new_data},null,2))}</pre></details></td></tr>`))+V.pager(page,count||0);
$('#prevPage').disabled=page===0;$('#nextPage').disabled=(page+1)*50>=(count||0);V.bind('#prevPage',async()=>{page--;await draw();});V.bind('#nextPage',async()=>{page++;await draw();});}
V.bind('#loadAudit',async()=>{page=0;await draw();});await draw();};
})();
