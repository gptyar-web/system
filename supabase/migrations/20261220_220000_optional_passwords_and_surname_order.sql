-- Optional password changes and surname-first ordering for school rosters.
alter table public.profiles
  alter column must_change_password set default false;

update public.profiles
set must_change_password = false
where role in ('student','teacher');

CREATE OR REPLACE FUNCTION public.get_app_bootstrap()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$ begin perform public.require_account_ready();
return jsonb_build_object(
'profiles',(select coalesce(jsonb_agg(jsonb_build_object('id',p.id,'full_name',p.full_name,'first_name',p.first_name,'last_name',p.last_name,'role',p.role,'active',p.active,
'national_id',case when public.can_read_student(p.id) or p.id=auth.uid() or public.is_manager() then p.national_id else null end) order by coalesce(p.last_name,p.full_name),coalesce(p.first_name,'')),'[]')
from public.profiles p where p.id=auth.uid() or public.is_manager() or (p.role='student' and public.can_read_student(p.id))
or (p.role='student' and public.current_role()='student' and public.students_share_class(p.id))
or p.role in ('teacher','manager')
or exists(select 1 from public.extracurricular_enrollments en join public.extracurricular_classes ec on ec.id=en.class_id where en.student_id=p.id and ec.teacher_id=auth.uid())
or exists(select 1 from public.appointments ap join public.appointment_slots sl on sl.id=ap.slot_id where ap.requester_id=p.id and sl.staff_id=auth.uid())),
'grades',(select coalesce(jsonb_agg(g order by g.sort_order),'[]') from public.grade_levels g where public.is_manager() or exists(select 1 from public.classes c where c.grade_id=g.id and public.can_read_class(c.id))),
'classes',(select coalesce(jsonb_agg(c order by c.title),'[]') from public.classes c where public.can_read_class(c.id)),
'subjects',(select coalesce(jsonb_agg(s order by s.title),'[]') from public.subjects s where public.is_manager() or exists(select 1 from public.classes c where c.grade_id=s.grade_id and public.can_read_class(c.id))),
'assignments',(select coalesce(jsonb_agg(t),'[]') from public.teacher_assignments t where public.is_manager() or t.teacher_id=auth.uid() or public.student_in_class(t.class_id)),
'classStudents',(select coalesce(jsonb_agg(cs),'[]') from public.class_students cs where public.is_manager() or cs.student_id=auth.uid() or public.can_manage_class(cs.class_id) or public.is_class_representative(cs.class_id)),
'representatives',(select coalesce(jsonb_agg(cr),'[]') from public.class_representatives cr where public.can_read_class(cr.class_id)));
end $function$;
