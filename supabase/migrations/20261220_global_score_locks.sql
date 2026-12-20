-- Manager-wide controls for formative and final grade entry.
alter table public.school_settings
  add column if not exists continuous_scores_open boolean not null default true,
  add column if not exists final_scores_open boolean not null default true;

create or replace function public.save_score(
  p_student uuid,p_class uuid,p_subject uuid,p_period text,
  p_continuous numeric,p_final numeric
) returns public.scores
language plpgsql security definer set search_path=public
as $$
declare
  v public.scores;
  v_continuous_open boolean;
  v_final_open boolean;
begin
  perform public.require_account_ready();
  if not (public.is_manager() or public.teacher_has_access(p_class,p_subject)) then
    raise exception 'ACCESS_DENIED';
  end if;

  select continuous_scores_open,final_scores_open
    into v_continuous_open,v_final_open
  from public.school_settings where id=true;

  select * into v from public.scores
    where student_id=p_student and class_id=p_class and subject_id=p_subject and period=p_period
    for update;

  if not found then
    if not public.is_manager() and p_continuous is not null and not coalesce(v_continuous_open,true) then
      raise exception 'CONTINUOUS_GLOBALLY_LOCKED';
    end if;
    if not public.is_manager() and p_final is not null and not coalesce(v_final_open,true) then
      raise exception 'FINAL_GLOBALLY_LOCKED';
    end if;
    insert into public.scores(student_id,class_id,subject_id,period,continuous_score,final_score,updated_by)
    values(p_student,p_class,p_subject,p_period,p_continuous,p_final,auth.uid())
    returning * into v;
  else
    if not public.is_manager() and not coalesce(v_continuous_open,true) and p_continuous is distinct from v.continuous_score then
      raise exception 'CONTINUOUS_GLOBALLY_LOCKED';
    end if;
    if not public.is_manager() and not coalesce(v_final_open,true) and p_final is distinct from v.final_score then
      raise exception 'FINAL_GLOBALLY_LOCKED';
    end if;
    if v.continuous_locked and p_continuous is distinct from v.continuous_score then raise exception 'CONTINUOUS_LOCKED'; end if;
    if v.final_locked and p_final is distinct from v.final_score then raise exception 'FINAL_LOCKED'; end if;
    update public.scores set continuous_score=p_continuous,final_score=p_final,updated_by=auth.uid(),updated_at=now()
    where id=v.id returning * into v;
  end if;
  return v;
end $$;
