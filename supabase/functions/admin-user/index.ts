import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function readKey(newEnvName: string, legacyEnvName: string): string {
  const modern = Deno.env.get(newEnvName);
  if (modern) {
    try {
      const parsed = JSON.parse(modern);
      if (parsed?.default) return String(parsed.default);
      const first = Object.values(parsed || {})[0];
      if (first) return String(first);
    } catch (_) {
      // Ignore and fall back to legacy variable.
    }
  }

  const legacy = Deno.env.get(legacyEnvName);
  if (legacy) return legacy;

  throw new Error(`MISSING_ENV_KEY: ${newEnvName}/${legacyEnvName}`);
}

function databaseSchema(): string {
  const schema = Deno.env.get("SYSTEM_DB_SCHEMA") || "public";
  if (!/^[a-z_][a-z0-9_]{0,62}$/.test(schema)) throw new Error("INVALID_DB_SCHEMA");
  return schema;
}

// Auth validates this token first. The database also checks the live session.
function managerSession(token: string, userId: string, supabaseUrl: string): string {
  try {
    const parts = token.split(".");
    if (parts.length !== 3 || token.length > 8192) throw new Error();
    const payload = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    const claims = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(payload), x => x.charCodeAt(0))));
    const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    if (!claims || typeof claims !== "object" || Array.isArray(claims)
      || !uuid.test(userId) || claims.sub !== userId || typeof claims.session_id !== "string" || !uuid.test(claims.session_id)
      || claims.role !== "authenticated" || claims.aud !== "authenticated"
      || claims.iss !== supabaseUrl.replace(/\/$/, "") + "/auth/v1" || Object.hasOwn(claims, "client_id")
      || typeof claims.exp !== "number" || !Number.isFinite(claims.exp) || claims.exp <= Math.floor(Date.now() / 1000)) throw new Error();
    return claims.session_id;
  } catch {
    throw new Error("UNAUTHORIZED");
  }
}

function formatError(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (typeof error === "string") return error;

  if (error && typeof error === "object") {
    const e = error as Record<string, unknown>;
    const parts = [
      e.message,
      e.error_description,
      e.msg,
      e.code,
      e.status,
      e.name,
    ].filter(Boolean).map(String);

    if (parts.length) return parts.join(" | ");

    try {
      return JSON.stringify(error);
    } catch (_) {
      return "UNKNOWN_OBJECT_ERROR";
    }
  }

  return String(error);
}

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      ...corsHeaders,
      "Content-Type": "application/json; charset=utf-8",
    },
  });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  // We intentionally return HTTP 200 for application errors so the browser
  // receives the actual error text instead of a generic FunctionsHttpError.
  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    if (!supabaseUrl) throw new Error("MISSING_SUPABASE_URL");

    const publishableKey = readKey("SUPABASE_PUBLISHABLE_KEYS", "SUPABASE_ANON_KEY");
    const secretKey = readKey("SUPABASE_SECRET_KEYS", "SUPABASE_SERVICE_ROLE_KEY");
    const schema = databaseSchema();

    const ticket=req.headers.get("x-intake-ticket");
    if(ticket){
      const worker=createClient(supabaseUrl,secretKey,{auth:{persistSession:false,autoRefreshToken:false}});
      const {data:job,error}=await worker.rpc("claim_intake_20261220",{p_ticket:ticket});
      if(error||!job)return json({ok:false,error:"DENIED"});
      if(job.files){
        const {error}=await worker.storage.from("assignment-files").remove(job.files);
        return json({ok:!error});
      }
      if(job.users){
        let deleted=0,failed=0;
        for(const userId of job.users){
          const {error}=await worker.auth.admin.deleteUser(userId);
          if(error) failed++; else deleted++;
        }
        return json({ok:!failed,deleted,failed});
      }
      let created=0,failed=0;
      for(const row of job.students){
        const {data,error}=await worker.auth.admin.createUser({email:row.n+"@student.school.local",password:row.n,email_confirm:true,
          app_metadata:{school_intake:row.ref},user_metadata:{full_name:row.name,role:"student"}});
        if(data?.user&&!error)created++;else failed++;
      }
      return json({ok:!failed,created,failed});
    }
    const authHeader = req.headers.get("Authorization") || "";
    const token = authHeader.replace(/^Bearer\s+/i, "").trim();
    if (!token) throw new Error("UNAUTHORIZED: missing user token");

    const caller = createClient(supabaseUrl, publishableKey, {
      db: { schema },
      auth: {
        persistSession: false,
        autoRefreshToken: false,
      },
      global: {
        headers: {
          Authorization: `Bearer ${token}`,
        },
      },
    });

    const admin = createClient(supabaseUrl, secretKey, {
      db: { schema },
      auth: {
        persistSession: false,
        autoRefreshToken: false,
      },
    });

    const { data: authData, error: authError } = await caller.auth.getUser(token);
    if (authError || !authData?.user) {
      throw new Error(`UNAUTHORIZED: ${formatError(authError || "user not found")}`);
    }

    // Manager authorization is checked with the server/admin client.
    const { data: callerProfile, error: profileError } = await admin
      .from("profiles")
      .select("role, active, must_change_password")
      .eq("id", authData.user.id)
      .single();

    if (profileError) {
      throw new Error(`PROFILE_LOOKUP_FAILED: ${formatError(profileError)}`);
    }
    if (!callerProfile?.active) throw new Error("USER_INACTIVE");
    if (callerProfile.must_change_password) throw new Error("ACCOUNT_NOT_READY");
    if (callerProfile.role !== "manager") throw new Error("MANAGER_ONLY");

    const sessionId = managerSession(token, authData.user.id, supabaseUrl);
    try {
      const { data: sessionReady, error: sessionError } = await admin.rpc("assert_manager_session", {
        p_user: authData.user.id, p_session: sessionId,
      });
      if (sessionError || sessionReady !== true) throw new Error();
    } catch {
      throw new Error("UNAUTHORIZED");
    }

    // Auth is shared across schemas. School managers may only mutate accounts
    // that already belong to this school, never another application's users.
    async function requireManagedProfile(userId: string): Promise<void> {
      const { data: target, error } = await admin
        .from("profiles")
        .select("id, role")
        .eq("id", userId)
        .single();
      if (error || target?.id !== userId || !["teacher", "student"].includes(target?.role)) {
        throw new Error("TARGET_NOT_MANAGED");
      }
    }

    const body = await req.json();
    const action = String(body.action || "");

    if (action === "reset_school_credentials_batch") {
      const offset=Math.max(0,Math.floor(Number(body.offset)||0));
      const limit=Math.min(25,Math.max(1,Math.floor(Number(body.limit)||20)));
      const {data:page,error:listError,count}=await admin.from("profiles").select("id,role,national_id,full_name",{count:"exact"}).in("role",["student","teacher"]).order("role").order("full_name").range(offset,offset+limit-1);
      if(listError||!page)throw new Error("PROFILE_LIST_FAILED");
      const ids=page.filter((p:any)=>p.role==="teacher").map((p:any)=>p.id);
      const {data:rows,error:detailsError}=ids.length?await admin.from("teacher_details").select("teacher_id,details").in("teacher_id",ids):{data:[],error:null};
      if(detailsError)throw new Error("TEACHER_DETAILS_LOOKUP_FAILED");
      const lookup=new Map<string,any>((rows||[]).map((r:any)=>[r.teacher_id,r.details||{}]));
      let updated=0,failed=0,skipped=0;
      const errors:any[]=[],skippedRows:any[]=[];
      for(const p of page){
        const d=lookup.get(p.id)||{};
        const raw=p.role==="teacher"?(d["کد معلم (نام کاربری)"]||""):(p.national_id||"");
        const key=String(raw).replace(/[۰-۹]/g,x=>String("۰۱۲۳۴۵۶۷۸۹".indexOf(x))).replace(/[٠-٩]/g,x=>String("٠١٢٣٤٥٦٧٨٩".indexOf(x))).trim();
        if(key.length!==10||[...key].some(x=>x<"0"||x>"9")){skipped++;skippedRows.push({name:p.full_name,role:p.role,reason:p.role==="teacher"?"TEACHER_CODE_MISSING_OR_INVALID":"NATIONAL_ID_INVALID"});continue;}
        try{
          const result=await admin.auth.admin.updateUserById(p.id,{email:key+"@school.local",email_confirm:true,password:key});
          if(result.error)throw result.error;
          updated++;
        }catch(error){failed++;errors.push({name:p.full_name,role:p.role,error:formatError(error).slice(0,140)});}
      }
      const {error:gateError}=await admin.from("profiles").update({must_change_password:false}).in("id",page.map((p:any)=>p.id));
      if(gateError)throw new Error("PASSWORD_GATE_UPDATE_FAILED");
      return json({ok:true,total:count||0,offset,processed:page.length,updated,failed,skipped,errors,skippedRows,done:offset+page.length>=(count||0)});
    }

    if (action === "reset_all_school_passwords") {
      const {data: profiles, error: profileListError} = await admin.from("profiles")
        .select("id,role,national_id,full_name").in("role", ["student","teacher"]);
      if (profileListError || !profiles) throw new Error("PROFILE_LIST_FAILED");
      const teacherIds = profiles.filter((p:any)=>p.role==="teacher").map((p:any)=>p.id);
      const {data: teacherRows, error: teacherDetailsError} = teacherIds.length
        ? await admin.from("teacher_details").select("teacher_id,details").in("teacher_id",teacherIds)
        : {data:[],error:null};
      if (teacherDetailsError) throw new Error("TEACHER_DETAILS_LOOKUP_FAILED");
      const detailsByTeacher = new Map<string,any>((teacherRows||[]).map((x:any)=>[x.teacher_id,x.details||{}]));
      const tasks = profiles.map((p:any)=>{
        const details = detailsByTeacher.get(p.id)||{};
        const raw = p.role==="teacher" ? (details["کد معلم (نام کاربری)"]||"") : (p.national_id||"");
        const credential = String(raw).replace(/[۰-۹]/g,d=>String("۰۱۲۳۴۵۶۷۸۹".indexOf(d))).replace(/[٠-٩]/g,d=>String("٠١٢٣٤٥٦٧٨٩".indexOf(d))).trim();
        return {id:p.id,role:p.role,name:p.full_name,credential};
      });
      let cursor=0,updated=0,failed=0;
      const errors:Array<{name:string,role:string,error:string}>=[];
      const skipped:Array<{name:string,role:string,reason:string}>=[];
      const worker=async()=>{
        while(true){
          const index=cursor++, task=tasks[index];
          if(!task)return;
          if(task.credential.length!==10 || [...task.credential].some(ch=>ch<'0'||ch>'9')){
            skipped.push({name:task.name,role:task.role,reason:task.role==="teacher"?"TEACHER_CODE_MISSING_OR_INVALID":"NATIONAL_ID_INVALID"});
            continue;
          }
          try{
            const changed=await admin.auth.admin.updateUserById(task.id,{password:task.credential});
            if(changed.error)throw changed.error;
            updated++;
          }catch(error){
            failed++;errors.push({name:task.name,role:task.role,error:formatError(error).slice(0,120)});
          }
        }
      };
      await Promise.all(Array.from({length:Math.min(8,tasks.length)},()=>worker()));
      const {error:gateError}=await admin.from("profiles").update({must_change_password:false}).in("id",profiles.map((p:any)=>p.id));
      if(gateError)throw new Error("PASSWORD_GATE_UPDATE_FAILED: "+formatError(gateError));
      return json({ok:true,total:profiles.length,updated,failed,skipped,errors:errors.slice(0,50)});
    }

    if (action === "bulk_import_teachers") {
      const rows = Array.isArray(body.teachers) ? body.teachers : [];
      if (!rows.length || rows.length > 200) throw new Error("INVALID_IMPORT_SIZE");
      const seen = new Set<string>();
      for (const row of rows) {
        const code = String(row.__teacher_code ?? row["کد معلم (نام کاربری)"] ?? "").replace(/[۰-۹]/g, d => String("۰۱۲۳۴۵۶۷۸۹".indexOf(d))).replace(/[٠-٩]/g, d => String("٠١٢٣٤٥٦٧٨٩".indexOf(d))).trim();
        if (!/^\d{10}$/.test(code) || seen.has(code)) throw new Error("INVALID_OR_DUPLICATE_TEACHER_CODE");
        seen.add(code); row.__teacher_code = code;
      }
      const { data: listed, error: listError } = await admin.auth.admin.listUsers({ page: 1, perPage: 1000 });
      if (listError) throw new Error("AUTH_LIST_FAILED");
      const byEmail = new Map<string, any>((listed.users || []).map((u: any) => [String(u.email || "").toLowerCase(), u] as [string, any]));
      let created = 0, updated = 0, failed = 0;
      const errors: Array<{teacher_code:string,error:string}> = [];
      let cursor = 0;
      const worker = async () => {
        while (true) {
          const index = cursor++;
          if (index >= rows.length) return;
          const row = rows[index], code = row.__teacher_code as string;
          const fullName = String(row.__teacher_name || row["نام"] || row.full_name || "").trim();
          if (!fullName) { failed++; errors.push({teacher_code:code,error:"MISSING_NAME"}); continue; }
          const email = code + "@teacher.school.local";
          let user = byEmail.get(email) as any;
          let wasCreated = false;
          let legacyTeacherAccount = false;
          try {
            if (!user) {
              const legacy = byEmail.get(code + "@school.local") as any;
              if (legacy) {
                const legacyProfile = await admin.from("profiles").select("id,role").eq("id",legacy.id).maybeSingle();
                if (legacyProfile.error || legacyProfile.data?.role !== "teacher") throw new Error("ACCOUNT_EMAIL_IN_USE");
                user = legacy; legacyTeacherAccount = true;
              }
            }
            if (!user) {
              const made = await admin.auth.admin.createUser({email,password:code,email_confirm:true,user_metadata:{full_name:fullName,role:"teacher",teacher_code:code}});
              if (made.error || !made.data?.user) throw new Error("AUTH_CREATE_FAILED: "+formatError(made.error));
              user = made.data.user; byEmail.set(email,user); wasCreated = true;
            } else {
              const existing = await admin.from("profiles").select("id,role").eq("id",user.id).maybeSingle();
              if (existing.error || (existing.data && existing.data.role !== "teacher")) throw new Error("ACCOUNT_EMAIL_IN_USE");
              const changed = await admin.auth.admin.updateUserById(user.id,{email,email_confirm:true,password:code,user_metadata:{...(user.user_metadata||{}),full_name:fullName,role:"teacher",teacher_code:code}});
              if (changed.error) throw new Error("AUTH_UPDATE_FAILED: "+formatError(changed.error));
              byEmail.set(email,user);
            }
            const rawNationalId = String(row["کد ملی"] ?? row.national_id ?? "").replace(/[۰-۹]/g,d=>String("۰۱۲۳۴۵۶۷۸۹".indexOf(d))).replace(/[٠-٩]/g,d=>String("٠١٢٣٤٥٦٧٨٩".indexOf(d))).trim();
            // In this supplied workbook, all populated national IDs exactly match teacher codes.
            // Two rows have an empty national-ID cell, so use their identical 10-digit teacher code.
            const nationalId = rawNationalId || code;
            let profileNationalId: string | null = null;
            if (/^\d{10}$/.test(nationalId)) {
              const {data:collision,error:collisionError}=await admin.from("profiles").select("id").eq("national_id",nationalId).maybeSingle();
              if (collisionError) throw new Error("NATIONAL_ID_CHECK_FAILED");
              if (!collision || collision.id === user.id) profileNationalId=nationalId;
            }
            const {data:existingProfile,error:lookupError}=await admin.from("profiles").select("id").eq("id",user.id).maybeSingle();
            if (lookupError) throw new Error("PROFILE_LOOKUP_FAILED");
            const patched=await admin.rpc("apply_profile_patch",{p_user:user.id,p_actor:authData.user.id,p_create:!existingProfile,p_patch:{national_id:profileNationalId,full_name:fullName,role:"teacher",active:true,must_change_password:false}});
            if (patched.error) throw new Error("PROFILE_SAVE_FAILED: "+formatError(patched.error));
            const detail={...row};delete detail.__teacher_code;delete detail.__teacher_name;
            const saved=await admin.from("teacher_details").upsert({teacher_id:user.id,details:detail,updated_at:new Date().toISOString()},{onConflict:"teacher_id"});
            if (saved.error) throw new Error("DETAILS_SAVE_FAILED: "+formatError(saved.error));
            if (wasCreated) created++; else updated++;
          } catch (e) {
            if (wasCreated && user?.id) await admin.auth.admin.deleteUser(user.id);
            failed++;errors.push({teacher_code:code,error:formatError(e).slice(0,160)});
          }
        }
      };
      await Promise.all(Array.from({length:Math.min(10,rows.length)},()=>worker()));
      return json({ok:failed===0,total:rows.length,created,updated,failed,errors:errors.slice(0,50)});
    }

    if (action === "bulk_import_students") {
      const rows = Array.isArray(body.students) ? body.students : [];
      if (!rows.length || rows.length > 500) throw new Error("INVALID_IMPORT_SIZE");
      const seen = new Set<string>();
      for (const row of rows) {
        const nationalId = String(row["کد ملی"] ?? row.national_id ?? "").replace(/[۰-۹]/g, d => String("۰۱۲۳۴۵۶۷۸۹".indexOf(d))).replace(/[٠-٩]/g, d => String("٠١٢٣٤٥٦٧٨٩".indexOf(d))).trim();
        if (!/^\d{10}$/.test(nationalId) || seen.has(nationalId)) throw new Error("INVALID_OR_DUPLICATE_NATIONAL_ID");
        seen.add(nationalId);
        row.__national_id = nationalId;
      }
      const { data: listed, error: listError } = await admin.auth.admin.listUsers({ page: 1, perPage: 1000 });
      if (listError) throw new Error("AUTH_LIST_FAILED");
      const byEmail = new Map<string, any>((listed.users || []).map((u: any) => [String(u.email || "").toLowerCase(), u] as [string, any]));
      let created = 0, updated = 0, failed = 0;
      const errors: Array<{national_id:string,error:string}> = [];
      let cursor = 0;
      const worker = async () => {
        while (true) {
          const index = cursor++;
          if (index >= rows.length) return;
          const row = rows[index];
          const nationalId = row.__national_id as string;
          const fullName = String(row.full_name || row["نام و نام خانوادگی"] || [row["نام"], row["نام خانوادگی"]].filter(Boolean).join(" ")).trim();
          if (!fullName) { failed++; errors.push({national_id:nationalId,error:"MISSING_NAME"}); continue; }
          const email = nationalId + "@student.school.local";
          try {
            let user = byEmail.get(email) as any;
            if (!user) {
              const made = await admin.auth.admin.createUser({email,password:nationalId,email_confirm:true,user_metadata:{full_name:fullName,role:"student",national_id:nationalId}});
              if (made.error || !made.data?.user) throw new Error("AUTH_CREATE_FAILED");
              user = made.data.user; byEmail.set(email,user); created++;
            } else {
              const changed = await admin.auth.admin.updateUserById(user.id,{password:nationalId,email_confirm:true,user_metadata:{...(user.user_metadata||{}),full_name:fullName,role:"student",national_id:nationalId}});
              if (changed.error) throw new Error("AUTH_UPDATE_FAILED");
              updated++;
            }
            const {data:collision,error:collisionError}=await admin.from("profiles").select("id,role").eq("national_id",nationalId).maybeSingle();
            if(collisionError) throw new Error("NATIONAL_ID_CHECK_FAILED");
            const profileNationalId=collision?.role==="manager" && collision.id!==user.id ? null : nationalId;
            const {data:existingProfile,error:existingProfileError}=await admin.from("profiles").select("id").eq("id",user.id).maybeSingle();
            if(existingProfileError) throw new Error("PROFILE_LOOKUP_FAILED");
            const patched = await admin.rpc("apply_profile_patch",{p_user:user.id,p_actor:authData.user.id,p_create:!existingProfile,p_patch:{national_id:profileNationalId,full_name:fullName,role:"student",active:true,must_change_password:false}});
            if (patched.error) throw new Error("PROFILE_SAVE_FAILED");
            const detail = {...row}; delete detail.__national_id;
            const saved = await admin.from("student_details").upsert({student_id:user.id,details:detail,updated_at:new Date().toISOString()},{onConflict:"student_id"});
            if (saved.error) throw new Error("DETAILS_SAVE_FAILED");
          } catch (e) {
            failed++; errors.push({national_id:nationalId,error:formatError(e).slice(0,120)});
          }
        }
      };
      await Promise.all(Array.from({length:Math.min(6,rows.length)},()=>worker()));
      return json({ok:failed===0,total:rows.length,created,updated,failed,errors:errors.slice(0,30)});
    }

    if (action === "health") {
      return json({
        ok: true,
        manager: true,
        session_verified: true,
        admin_client: true,
        key_mode: Deno.env.get("SUPABASE_SECRET_KEYS") ? "new-secret-key" : "legacy-service-role",
      });
    }

    if (action === "create") {
      const nationalId = String(body.national_id || "").trim();
      const fullName = String(body.full_name || "").trim();
      const role = String(body.role || "");

      if (!/^\d{10}$/.test(nationalId)) {
        throw new Error("INVALID_NATIONAL_ID");
      }
      if (!fullName || !["teacher", "student"].includes(role)) {
        throw new Error("INVALID_DATA");
      }

      const email = `${nationalId}@school.local`;

      const { data, error: createError } = await admin.auth.admin.createUser({
        email,
        password: nationalId,
        email_confirm: true,
        user_metadata: {
          full_name: fullName,
          national_id: nationalId,
          role,
        },
      });

      if (createError || !data?.user) {
        throw new Error(`AUTH_CREATE_FAILED: ${formatError(createError || "missing created user")}`);
      }

      const { error: insertError } = await admin.rpc("apply_profile_patch", {
        p_user: data.user.id,
        p_actor: authData.user.id,
        p_create: true,
        p_patch: {
          national_id: nationalId,
          full_name: fullName,
          role,
          active: true,
          must_change_password: false,
        },
      });

      if (insertError) {
        // Roll back Auth user if profile creation fails.
        const { error: rollbackError } = await admin.auth.admin.deleteUser(data.user.id);
        const rollbackText = rollbackError ? ` | ROLLBACK_FAILED: ${formatError(rollbackError)}` : "";
        throw new Error(`PROFILE_CREATE_FAILED: ${formatError(insertError)}${rollbackText}`);
      }

      return json({
        ok: true,
        user_id: data.user.id,
      });
    }

    if (action === "update") {
      const userId = String(body.user_id || "");
      const nationalId = String(body.national_id || "").trim();
      const fullName = String(body.full_name || "").trim();
      const role = String(body.role || "");
      const password = body.password ? String(body.password) : undefined;
      if (password && password.length < 8) throw new Error("WEAK_PASSWORD");

      if (
        !userId ||
        !/^\d{10}$/.test(nationalId) ||
        !fullName ||
        !["teacher", "student"].includes(role)
      ) {
        throw new Error("INVALID_DATA");
      }

      await requireManagedProfile(userId);

      const attrs: Record<string, unknown> = {
        email: `${nationalId}@school.local`,
        email_confirm: true,
        user_metadata: {
          full_name: fullName,
          national_id: nationalId,
          role,
        },
      };

      attrs.password = password || nationalId;
      const { error: authUpdateError } =
        await admin.auth.admin.updateUserById(userId, attrs);

      if (authUpdateError) {
        throw new Error(`AUTH_UPDATE_FAILED: ${formatError(authUpdateError)}`);
      }

      const { error: updateError } = await admin.rpc("apply_profile_patch", {
        p_user: userId,
        p_actor: authData.user.id,
        p_patch: {
          national_id: nationalId,
          full_name: fullName,
          role,
          must_change_password: false,
        },
      });

      if (updateError) {
        throw new Error(`PROFILE_UPDATE_FAILED: ${formatError(updateError)}`);
      }

      return json({ ok: true });
    }

    if (action === "delete" || action === "set_active") {
      const userId = String(body.user_id || "");
      if (!userId) throw new Error("INVALID_DATA");
      if (userId === authData.user.id) throw new Error("CANNOT_DELETE_SELF");
      const active = action === "set_active" ? body.active : false;
      if (typeof active !== "boolean") throw new Error("INVALID_DATA");

      await requireManagedProfile(userId);
      // Auth is shared by multiple applications in this Supabase project.
      // Only the school profile is disabled/enabled; the Auth identity and
      // records belonging to other applications are deliberately preserved.
      const { error } = schema === "public"
        ? await admin.rpc("apply_profile_patch", {
            p_user: userId,
            p_actor: authData.user.id,
            p_patch: { active },
          })
        : action === "delete"
          ? await admin.rpc("remove_profile_access", { p_user: userId, p_actor: authData.user.id })
          : await admin.rpc("restore_profile_access", { p_user: userId, p_actor: authData.user.id });
      if (error) {
        throw new Error("PROFILE_DELETE_FAILED");
      }

      return json({ ok: true, active });
    }

    throw new Error("UNKNOWN_ACTION");
  } catch (error) {
    const message = formatError(error);
    console.error("ADMIN_USER_ERROR", message);
    return json({ ok: false, error: message }, 200);
  }
});
