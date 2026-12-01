-- phase: expand
-- ═══════════════════════════════════════════════════════════════════════════
-- Row 222 (دفتر هزینه) و ۲۲۵ (تاریخچهٔ پیامک): fee_items / fee_assignments /
-- fee_payments / sms_log.
--
-- server/policy.js gained those four collections (see server/school-fees.js and
-- server/sms.js). The direct path keeps the list of syncable collections equal
-- to policy.collectionAllowed() (direct-sync-108 SY-05), so the allow-list
-- function is re-created with the four new names. No table, policy or
-- capability changes: their rows are ordinary records (manager of the tenant,
-- or a capability row like any other collection).
-- ═══════════════════════════════════════════════════════════════════════════

CREATE OR REPLACE FUNCTION payesh_direct.collection_known(p_collection text) RETURNS boolean
LANGUAGE sql IMMUTABLE SET search_path = pg_catalog, pg_temp AS $$
  SELECT p_collection = ANY (ARRAY[
    'schools', 'school_years', 'users', 'classes', 'subjects', 'lookups', 'schedule',
    'bell_schedules', 'substitutions', 'attendance', 'grades', 'announcements', 'leaves',
    'parent_links', 'internships', 'staff_attendance', 'staff_posts', 'counselor_refs',
    'counselor_notes', 'discipline', 'homework', 'exams', 'calendar', 'app_settings',
    'import_issues', 'conflicts', 'visitors', 'contributions', 'trustees', 'parent_msgs',
    'fee_items', 'fee_assignments', 'fee_payments', 'sms_log'])
$$;
