-- Let teachers choose which file formats each assignment accepts.
-- Existing assignments default to "all" to preserve current student workflows.
BEGIN;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='60s';

ALTER TABLE public.assignments
  ADD COLUMN IF NOT EXISTS allowed_file_types text[] NOT NULL
  DEFAULT ARRAY['all']::text[];

ALTER TABLE public.assignments
  DROP CONSTRAINT IF EXISTS assignments_allowed_file_types_valid;
ALTER TABLE public.assignments
  ADD CONSTRAINT assignments_allowed_file_types_valid CHECK (
    cardinality(allowed_file_types) BETWEEN 1 AND 7
    AND allowed_file_types <@ ARRAY['pdf','word','excel','powerpoint','image','video','all']::text[]
    AND (
      ('all'=ANY(allowed_file_types) AND cardinality(allowed_file_types)=1)
      OR NOT ('all'=ANY(allowed_file_types))
    )
  );

COMMENT ON COLUMN public.assignments.allowed_file_types IS
  'Teacher-selected submission formats: pdf, word, excel, powerpoint, image, video; all is exclusive.';

CREATE OR REPLACE FUNCTION public.enforce_assignment_upload_format()
RETURNS trigger
LANGUAGE plpgsql
-- All relation/function references below are schema-qualified. Keep only pg_catalog
-- trusted and put pg_temp last, preventing caller-controlled object shadowing.
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $assignment_upload$
DECLARE
  v_user uuid;
  v_assignment uuid;
  v_allowed text[];
  v_ext text;
  v_mime text;
  v_category text;
  v_mime_ok boolean := true;
BEGIN
  IF NEW.bucket_id <> 'assignment-files' THEN RETURN NEW; END IF;

  BEGIN
    v_user := split_part(NEW.name,'/',1)::uuid;
    v_assignment := split_part(NEW.name,'/',2)::uuid;
  EXCEPTION WHEN invalid_text_representation THEN
    RAISE EXCEPTION 'INVALID_ASSIGNMENT_FILE_PATH' USING ERRCODE='42501';
  END;

  IF v_user IS DISTINCT FROM auth.uid() THEN
    RAISE EXCEPTION 'INVALID_ASSIGNMENT_FILE_OWNER' USING ERRCODE='42501';
  END IF;

  SELECT a.allowed_file_types INTO v_allowed
  FROM public.assignments a
  WHERE a.id=v_assignment
    AND public.student_can_access_assignment(a.id)
    AND (a.due_at >= now() OR EXISTS (
      SELECT 1 FROM public.assignment_submissions s
      WHERE s.assignment_id=a.id AND s.student_id=auth.uid()
        AND s.status='needs_revision'
    ));

  IF NOT FOUND THEN
    RAISE EXCEPTION 'ASSIGNMENT_UPLOAD_NOT_ALLOWED' USING ERRCODE='42501';
  END IF;

  IF 'all'=ANY(v_allowed) THEN RETURN NEW; END IF;

  v_ext := lower(regexp_replace(split_part(NEW.name,'.',-1),'[^a-zA-Z0-9]','','g'));
  v_mime := lower(coalesce(NEW.metadata->>'mimetype',''));

  v_category := CASE
    WHEN v_ext='pdf' THEN 'pdf'
    WHEN v_ext IN ('doc','docx','odt','rtf') THEN 'word'
    WHEN v_ext IN ('xls','xlsx','ods','csv') THEN 'excel'
    WHEN v_ext IN ('ppt','pptx','odp') THEN 'powerpoint'
    WHEN v_ext IN ('jpg','jpeg','png','gif','webp','bmp','tif','tiff','heic','heif','svg','avif') THEN 'image'
    WHEN v_ext IN ('mp4','mov','m4v','webm','avi','mkv','mpeg','mpg','3gp') THEN 'video'
    ELSE NULL
  END;

  IF v_category IS NULL OR NOT (v_category=ANY(v_allowed)) THEN
    RAISE EXCEPTION 'ASSIGNMENT_FILE_TYPE_NOT_ALLOWED' USING ERRCODE='42501';
  END IF;

  IF v_mime<>'' THEN
    v_mime_ok := CASE v_category
      WHEN 'pdf' THEN v_mime='application/pdf'
      WHEN 'word' THEN v_mime IN ('application/msword','application/vnd.openxmlformats-officedocument.wordprocessingml.document','application/vnd.oasis.opendocument.text','application/rtf','text/rtf','application/octet-stream')
      WHEN 'excel' THEN v_mime IN ('application/vnd.ms-excel','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet','application/vnd.oasis.opendocument.spreadsheet','text/csv','application/csv','application/octet-stream')
      WHEN 'powerpoint' THEN v_mime IN ('application/vnd.ms-powerpoint','application/vnd.openxmlformats-officedocument.presentationml.presentation','application/vnd.oasis.opendocument.presentation','application/octet-stream')
      WHEN 'image' THEN v_mime LIKE 'image/%'
      WHEN 'video' THEN v_mime LIKE 'video/%'
      ELSE false
    END;
  END IF;

  IF NOT v_mime_ok THEN
    RAISE EXCEPTION 'ASSIGNMENT_FILE_MIME_NOT_ALLOWED' USING ERRCODE='42501';
  END IF;

  RETURN NEW;
END
$assignment_upload$;

DROP TRIGGER IF EXISTS assignment_upload_format_guard ON storage.objects;
CREATE TRIGGER assignment_upload_format_guard
BEFORE INSERT ON storage.objects
FOR EACH ROW EXECUTE FUNCTION public.enforce_assignment_upload_format();

REVOKE ALL ON FUNCTION public.enforce_assignment_upload_format() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.enforce_assignment_upload_format() TO service_role;

NOTIFY pgrst,'reload schema';
COMMIT;
