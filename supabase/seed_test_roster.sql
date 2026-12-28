-- Calle Cafe V7.0 — Removable TEST- Dummy Employees & PDF Shift Blueprints
-- Paste into Supabase Dashboard -> SQL Editor -> Run.
-- Safe to re-run (uses ON CONFLICT DO NOTHING).
-- Zero passwords or Auth accounts are attached to TEST- rows.

-- 1. Ensure core branches exist with default 20m geofence coordinates
INSERT INTO public.locations (name, location_type, open_time, close_time, is_24_hours, region_code, cluster_zone, base_rate, out_of_region_per_diem, reg_min_staff, reg_max_staff, peak_min_staff, peak_max_staff, peak_days, latitude, longitude, geofence_radius_m, status)
VALUES
  ('Calle Taft', 'Store', '08:00', '02:00', FALSE, 'NCR', 'MANILA_U_BELT', 80.63, 350, 15, 17, 17, 17, '["Friday","Saturday","Sunday"]'::jsonb, 14.5648, 120.9932, 20, 'Active'),
  ('Calle Dapitan', 'Store', '08:00', '02:00', FALSE, 'NCR', 'MANILA_U_BELT', 80.63, 350, 8, 8, 8, 8, '["Friday","Saturday","Sunday"]'::jsonb, 14.6143, 120.9888, 20, 'Active'),
  ('Calle Tagaytay', '24_7', NULL, NULL, TRUE, 'IVA_CAVITE', 'SOUTH_CAVITE', 65.00, 350, 20, 25, 30, 35, '["Friday","Saturday","Sunday"]'::jsonb, 14.1153, 120.9621, 20, 'Active')
ON CONFLICT (name) DO NOTHING;

-- 2. Seed TEST- dummy employees for Calle Taft (19), Calle Dapitan (9), and Calle Tagaytay (34)
INSERT INTO public.staff (emp_id, name, role, secondary_roles, branch, pay_type, rate, allowance, type, availability, pto_balance, restriction, hire_date, is_setup_complete, is_locked, strikes, hustle_badges, account_status)
VALUES
  -- Calle Taft (19)
  ('TEST-TAFT-01', '[TEST] Taft Manager A', 'Manager', '["Barista","Counter"]'::jsonb, 'Calle Taft', 'Hourly', 115, 0, 'Regular', '{}'::jsonb, 5, 'Tuesday', CURRENT_DATE, FALSE, FALSE, 0, 0, 'Active'),
  ('TEST-TAFT-02', '[TEST] Taft Manager B', 'Manager', '["Dining","Counter"]'::jsonb, 'Calle Taft', 'Hourly', 115, 0, 'Regular', '{}'::jsonb, 5, 'Wednesday', CURRENT_DATE, FALSE, FALSE, 0, 0, 'Active'),
  ('TEST-TAFT-03', '[TEST] Taft Manager C', 'Manager', '["Barista"]'::jsonb, 'Calle Taft', 'Hourly', 115, 0, 'Regular', '{}'::jsonb, 5, 'Thursday', CURRENT_DATE, FALSE, FALSE, 0, 0, 'Active'),
  ('TEST-TAFT-04', '[TEST] Taft Manager D', 'Manager', '["Dining"]'::jsonb, 'Calle Taft', 'Hourly', 115, 0, 'Regular', '{}'::jsonb, 5, 'Monday', CURRENT_DATE, FALSE, FALSE, 0, 0, 'Active'),
  ('TEST-TAFT-05', '[TEST] Taft Barista 1', 'Barista', '["Counter"]'::jsonb, 'Calle Taft', 'Hourly', 80.63, 0, 'Regular', '{}'::jsonb, 5, 'Monday', CURRENT_DATE, FALSE, FALSE, 0, 0, 'Active'),
  ('TEST-TAFT-06', '[TEST] Taft Barista 2', 'Barista', '["Counter"]'::jsonb, 'Calle Taft', 'Hourly', 80.63, 0, 'Regular', '{}'::jsonb, 5, 'Tuesday', CURRENT_DATE, FALSE, FALSE, 0, 0, 'Active'),
  ('TEST-TAFT-07', '[TEST] Taft Barista 3', 'Barista', '["Dining"]'::jsonb, 'Calle Taft', 'Hourly', 80.63, 0, 'Regular', '{}'::jsonb, 5, 'Wednesday', CURRENT_DATE, FALSE, FALSE, 0, 0, 'Active'),
  ('TEST-TAFT-08', '[TEST] Taft Barista 4', 'Barista', '["Counter"]'::jsonb, 'Calle Taft', 'Hourly', 80.63, 0, 'Regular', '{}'::jsonb, 5, 'Thursday', CURRENT_DATE, FALSE, FALSE, 0, 0, 'Active'),
  ('TEST-TAFT-09', '[TEST] Taft Barista 5', 'Barista', '["Dining"]'::jsonb, 'Calle Taft', 'Hourly', 80.63, 0, 'Part-Time', '{"Monday":["12:00-22:00"],"Wednesday":["12:00-22:00"],"Friday":["12:00-02:00"],"Saturday":["08:00-02:00"],"Sunday":["08:00-22:00"]}'::jsonb, 5, 'Sunday', CURRENT_DATE, FALSE, FALSE, 0, 0, 'Active'),
  ('TEST-TAFT-10', '[TEST] Taft Barista 6', 'Barista', '["Counter"]'::jsonb, 'Calle Taft', 'Hourly', 80.63, 0, 'Part-Time', '{"Tuesday":["12:00-22:00"],"Thursday":["12:00-22:00"],"Friday":["12:00-02:00"],"Saturday":["08:00-02:00"],"Sunday":["08:00-02:00"]}'::jsonb, 5, 'Monday', CURRENT_DATE, FALSE, FALSE, 0, 0, 'Active'),
  ('TEST-TAFT-11', '[TEST] Taft Kitchen 1', 'Kitchen', '["Dining"]'::jsonb, 'Calle Taft', 'Hourly', 80.63, 0, 'Regular', '{}'::jsonb, 5, 'Monday', CURRENT_DATE, FALSE, FALSE, 0, 0, 'Active'),
  ('TEST-TAFT-12', '[TEST] Taft Kitchen 2', 'Kitchen', '["Dining"]'::jsonb, 'Calle Taft', 'Hourly', 80.63, 0, 'Regular', '{}'::jsonb, 5, 'Tuesday', CURRENT_DATE, FALSE, FALSE, 0, 0, 'Active'),
  ('TEST-TAFT-13', '[TEST] Taft Kitchen 3', 'Kitchen', '["Barista"]'::jsonb, 'Calle Taft', 'Hourly', 80.63, 0, 'Regular', '{}'::jsonb, 5, 'Wednesday', CURRENT_DATE, FALSE, FALSE, 0, 0, 'Active'),
  ('TEST-TAFT-14', '[TEST] Taft Kitchen 4', 'Kitchen', '["Dining"]'::jsonb, 'Calle Taft', 'Hourly', 80.63, 0, 'Regular', '{}'::jsonb, 5, 'Thursday', CURRENT_DATE, FALSE, FALSE, 0, 0, 'Active'),
  ('TEST-TAFT-15', '[TEST] Taft Kitchen 5', 'Kitchen', '[]'::jsonb, 'Calle Taft', 'Hourly', 80.63, 0, 'Regular', '{}'::jsonb, 5, 'Monday', CURRENT_DATE, FALSE, FALSE, 0, 0, 'Active'),
  ('TEST-TAFT-16', '[TEST] Taft Counter 1', 'Counter', '["Barista","Dining"]'::jsonb, 'Calle Taft', 'Hourly', 80.63, 0, 'Regular', '{}'::jsonb, 5, 'Tuesday', CURRENT_DATE, FALSE, FALSE, 0, 0, 'Active'),
  ('TEST-TAFT-17', '[TEST] Taft Counter 2', 'Counter', '["Dining"]'::jsonb, 'Calle Taft', 'Hourly', 80.63, 0, 'Regular', '{}'::jsonb, 5, 'Wednesday', CURRENT_DATE, FALSE, FALSE, 0, 0, 'Active'),
  ('TEST-TAFT-18', '[TEST] Taft Dining 1', 'Dining', '["Counter"]'::jsonb, 'Calle Taft', 'Hourly', 80.63, 0, 'Regular', '{}'::jsonb, 5, 'Thursday', CURRENT_DATE, FALSE, FALSE, 0, 0, 'Active'),
  ('TEST-TAFT-19', '[TEST] Taft Housekeeper', 'Housekeeper', '["Dining"]'::jsonb, 'Calle Taft', 'Hourly', 80.63, 0, 'Regular', '{}'::jsonb, 5, 'Monday', CURRENT_DATE, FALSE, FALSE, 0, 0, 'Active'),

  -- Calle Dapitan (9)
  ('TEST-DAP-01', '[TEST] Dapitan Manager', 'Manager', '["Barista","Counter"]'::jsonb, 'Calle Dapitan', 'Hourly', 112, 0, 'Regular', '{}'::jsonb, 5, 'Tuesday', CURRENT_DATE, FALSE, FALSE, 0, 0, 'Active'),
  ('TEST-DAP-02', '[TEST] Dapitan Barista 1', 'Barista', '["Counter"]'::jsonb, 'Calle Dapitan', 'Hourly', 80.63, 0, 'Regular', '{}'::jsonb, 5, 'Wednesday', CURRENT_DATE, FALSE, FALSE, 0, 0, 'Active'),
  ('TEST-DAP-03', '[TEST] Dapitan Barista 2', 'Barista', '["Counter"]'::jsonb, 'Calle Dapitan', 'Hourly', 80.63, 0, 'Regular', '{}'::jsonb, 5, 'Thursday', CURRENT_DATE, FALSE, FALSE, 0, 0, 'Active'),
  ('TEST-DAP-04', '[TEST] Dapitan Kitchen 1', 'Kitchen', '["Dining"]'::jsonb, 'Calle Dapitan', 'Hourly', 80.63, 0, 'Regular', '{}'::jsonb, 5, 'Monday', CURRENT_DATE, FALSE, FALSE, 0, 0, 'Active'),
  ('TEST-DAP-05', '[TEST] Dapitan Kitchen 2', 'Kitchen', '["Dining"]'::jsonb, 'Calle Dapitan', 'Hourly', 80.63, 0, 'Regular', '{}'::jsonb, 5, 'Friday', CURRENT_DATE, FALSE, FALSE, 0, 0, 'Active'),
  ('TEST-DAP-06', '[TEST] Dapitan Counter 1', 'Counter', '["Barista"]'::jsonb, 'Calle Dapitan', 'Hourly', 80.63, 0, 'Regular', '{}'::jsonb, 5, 'Tuesday', CURRENT_DATE, FALSE, FALSE, 0, 0, 'Active'),
  ('TEST-DAP-07', '[TEST] Dapitan Counter 2', 'Counter', '["Dining"]'::jsonb, 'Calle Dapitan', 'Hourly', 80.63, 0, 'Regular', '{}'::jsonb, 5, 'Wednesday', CURRENT_DATE, FALSE, FALSE, 0, 0, 'Active'),
  ('TEST-DAP-08', '[TEST] Dapitan Flex 1', 'Dining', '["Barista","Counter","Kitchen"]'::jsonb, 'Calle Dapitan', 'Hourly', 80.63, 0, 'Regular', '{}'::jsonb, 5, 'Thursday', CURRENT_DATE, FALSE, FALSE, 0, 0, 'Active'),
  ('TEST-DAP-09', '[TEST] Dapitan Flex 2', 'Barista', '["Counter"]'::jsonb, 'Calle Dapitan', 'Hourly', 80.63, 0, 'Part-Time', '{"Monday":["12:00-02:00"],"Wednesday":["12:00-02:00"],"Friday":["12:00-02:00"],"Saturday":["08:00-02:00"]}'::jsonb, 5, 'Sunday', CURRENT_DATE, FALSE, FALSE, 0, 0, 'Active'),

  -- Calle Tagaytay (34)
  ('TEST-TAG-01', '[TEST] Tagaytay Mgr 1', 'Manager', '["Floor Manager"]'::jsonb, 'Calle Tagaytay', 'Hourly', 95, 0, 'Regular', '{}'::jsonb, 5, 'Monday', CURRENT_DATE, FALSE, FALSE, 0, 0, 'Active'),
  ('TEST-TAG-02', '[TEST] Tagaytay Mgr 2', 'Manager', '["Floor Manager"]'::jsonb, 'Calle Tagaytay', 'Hourly', 95, 0, 'Regular', '{}'::jsonb, 5, 'Tuesday', CURRENT_DATE, FALSE, FALSE, 0, 0, 'Active'),
  ('TEST-TAG-03', '[TEST] Tagaytay Mgr 3', 'Manager', '["Floor Manager"]'::jsonb, 'Calle Tagaytay', 'Hourly', 95, 0, 'Regular', '{}'::jsonb, 5, 'Wednesday', CURRENT_DATE, FALSE, FALSE, 0, 0, 'Active'),
  ('TEST-TAG-04', '[TEST] Tagaytay Mgr 4', 'Manager', '["Floor Manager"]'::jsonb, 'Calle Tagaytay', 'Hourly', 95, 0, 'Regular', '{}'::jsonb, 5, 'Thursday', CURRENT_DATE, FALSE, FALSE, 0, 0, 'Active'),
  ('TEST-TAG-05', '[TEST] Tagaytay FlrMgr 1', 'Floor Manager', '["Counter"]'::jsonb, 'Calle Tagaytay', 'Hourly', 90, 0, 'Regular', '{}'::jsonb, 5, 'Monday', CURRENT_DATE, FALSE, FALSE, 0, 0, 'Active'),
  ('TEST-TAG-06', '[TEST] Tagaytay FlrMgr 2', 'Floor Manager', '["Dining"]'::jsonb, 'Calle Tagaytay', 'Hourly', 90, 0, 'Regular', '{}'::jsonb, 5, 'Tuesday', CURRENT_DATE, FALSE, FALSE, 0, 0, 'Active'),
  ('TEST-TAG-07', '[TEST] Tagaytay FlrMgr 3', 'Floor Manager', '["Counter"]'::jsonb, 'Calle Tagaytay', 'Hourly', 90, 0, 'Regular', '{}'::jsonb, 5, 'Wednesday', CURRENT_DATE, FALSE, FALSE, 0, 0, 'Active'),
  ('TEST-TAG-08', '[TEST] Tagaytay Barista 1', 'Barista', '["Counter"]'::jsonb, 'Calle Tagaytay', 'Hourly', 65, 0, 'Regular', '{}'::jsonb, 5, 'Monday', CURRENT_DATE, FALSE, FALSE, 0, 0, 'Active'),
  ('TEST-TAG-09', '[TEST] Tagaytay Barista 2', 'Barista', '["Counter"]'::jsonb, 'Calle Tagaytay', 'Hourly', 65, 0, 'Regular', '{}'::jsonb, 5, 'Tuesday', CURRENT_DATE, FALSE, FALSE, 0, 0, 'Active'),
  ('TEST-TAG-10', '[TEST] Tagaytay Barista 3', 'Barista', '["Dining"]'::jsonb, 'Calle Tagaytay', 'Hourly', 65, 0, 'Regular', '{}'::jsonb, 5, 'Wednesday', CURRENT_DATE, FALSE, FALSE, 0, 0, 'Active'),
  ('TEST-TAG-11', '[TEST] Tagaytay Barista 4', 'Barista', '["Counter"]'::jsonb, 'Calle Tagaytay', 'Hourly', 65, 0, 'Regular', '{}'::jsonb, 5, 'Thursday', CURRENT_DATE, FALSE, FALSE, 0, 0, 'Active'),
  ('TEST-TAG-12', '[TEST] Tagaytay Barista 5', 'Barista', '["Dining"]'::jsonb, 'Calle Tagaytay', 'Hourly', 65, 0, 'Regular', '{}'::jsonb, 5, 'Friday', CURRENT_DATE, FALSE, FALSE, 0, 0, 'Active'),
  ('TEST-TAG-13', '[TEST] Tagaytay Barista 6', 'Barista', '["Counter"]'::jsonb, 'Calle Tagaytay', 'Hourly', 65, 0, 'Regular', '{}'::jsonb, 5, 'Tuesday', CURRENT_DATE, FALSE, FALSE, 0, 0, 'Active'),
  ('TEST-TAG-14', '[TEST] Tagaytay Kitchen 1', 'Kitchen', '["Dining"]'::jsonb, 'Calle Tagaytay', 'Hourly', 65, 0, 'Regular', '{}'::jsonb, 5, 'Monday', CURRENT_DATE, FALSE, FALSE, 0, 0, 'Active'),
  ('TEST-TAG-15', '[TEST] Tagaytay Kitchen 2', 'Kitchen', '["Dining"]'::jsonb, 'Calle Tagaytay', 'Hourly', 65, 0, 'Regular', '{}'::jsonb, 5, 'Tuesday', CURRENT_DATE, FALSE, FALSE, 0, 0, 'Active'),
  ('TEST-TAG-16', '[TEST] Tagaytay Kitchen 3', 'Kitchen', '["Dining"]'::jsonb, 'Calle Tagaytay', 'Hourly', 65, 0, 'Regular', '{}'::jsonb, 5, 'Wednesday', CURRENT_DATE, FALSE, FALSE, 0, 0, 'Active'),
  ('TEST-TAG-17', '[TEST] Tagaytay Kitchen 4', 'Kitchen', '["Dining"]'::jsonb, 'Calle Tagaytay', 'Hourly', 65, 0, 'Regular', '{}'::jsonb, 5, 'Thursday', CURRENT_DATE, FALSE, FALSE, 0, 0, 'Active'),
  ('TEST-TAG-18', '[TEST] Tagaytay Kitchen 5', 'Kitchen', '["Dining"]'::jsonb, 'Calle Tagaytay', 'Hourly', 65, 0, 'Regular', '{}'::jsonb, 5, 'Wednesday', CURRENT_DATE, FALSE, FALSE, 0, 0, 'Active'),
  ('TEST-TAG-19', '[TEST] Tagaytay Kitchen 6', 'Kitchen', '["Dining"]'::jsonb, 'Calle Tagaytay', 'Hourly', 65, 0, 'Regular', '{}'::jsonb, 5, 'Monday', CURRENT_DATE, FALSE, FALSE, 0, 0, 'Active'),
  ('TEST-TAG-20', '[TEST] Tagaytay Counter 1', 'Counter', '["Dining"]'::jsonb, 'Calle Tagaytay', 'Hourly', 65, 0, 'Regular', '{}'::jsonb, 5, 'Monday', CURRENT_DATE, FALSE, FALSE, 0, 0, 'Active'),
  ('TEST-TAG-21', '[TEST] Tagaytay Counter 2', 'Counter', '["Dining"]'::jsonb, 'Calle Tagaytay', 'Hourly', 65, 0, 'Regular', '{}'::jsonb, 5, 'Tuesday', CURRENT_DATE, FALSE, FALSE, 0, 0, 'Active'),
  ('TEST-TAG-22', '[TEST] Tagaytay Counter 3', 'Counter', '["Barista"]'::jsonb, 'Calle Tagaytay', 'Hourly', 65, 0, 'Regular', '{}'::jsonb, 5, 'Wednesday', CURRENT_DATE, FALSE, FALSE, 0, 0, 'Active'),
  ('TEST-TAG-23', '[TEST] Tagaytay Counter 4', 'Counter', '["Barista"]'::jsonb, 'Calle Tagaytay', 'Hourly', 65, 0, 'Regular', '{}'::jsonb, 5, 'Thursday', CURRENT_DATE, FALSE, FALSE, 0, 0, 'Active'),
  ('TEST-TAG-24', '[TEST] Tagaytay Dining 1', 'Dining', '["Counter"]'::jsonb, 'Calle Tagaytay', 'Hourly', 65, 0, 'Regular', '{}'::jsonb, 5, 'Monday', CURRENT_DATE, FALSE, FALSE, 0, 0, 'Active'),
  ('TEST-TAG-25', '[TEST] Tagaytay Dining 2', 'Dining', '["Counter"]'::jsonb, 'Calle Tagaytay', 'Hourly', 65, 0, 'Regular', '{}'::jsonb, 5, 'Tuesday', CURRENT_DATE, FALSE, FALSE, 0, 0, 'Active'),
  ('TEST-TAG-26', '[TEST] Tagaytay Dining 3', 'Dining', '["Counter"]'::jsonb, 'Calle Tagaytay', 'Hourly', 65, 0, 'Regular', '{}'::jsonb, 5, 'Wednesday', CURRENT_DATE, FALSE, FALSE, 0, 0, 'Active'),
  ('TEST-TAG-27', '[TEST] Tagaytay Dining 4', 'Dining', '["Counter"]'::jsonb, 'Calle Tagaytay', 'Hourly', 65, 0, 'Regular', '{}'::jsonb, 5, 'Thursday', CURRENT_DATE, FALSE, FALSE, 0, 0, 'Active'),
  ('TEST-TAG-28', '[TEST] Tagaytay Dining 5', 'Dining', '[]'::jsonb, 'Calle Tagaytay', 'Hourly', 65, 0, 'Regular', '{}'::jsonb, 5, 'Monday', CURRENT_DATE, FALSE, FALSE, 0, 0, 'Active'),
  ('TEST-TAG-29', '[TEST] Tagaytay Dining 6', 'Dining', '[]'::jsonb, 'Calle Tagaytay', 'Hourly', 65, 0, 'Regular', '{}'::jsonb, 5, 'Tuesday', CURRENT_DATE, FALSE, FALSE, 0, 0, 'Active'),
  ('TEST-TAG-30', '[TEST] Tagaytay Dining 7', 'Dining', '[]'::jsonb, 'Calle Tagaytay', 'Hourly', 65, 0, 'Regular', '{}'::jsonb, 5, 'Wednesday', CURRENT_DATE, FALSE, FALSE, 0, 0, 'Active'),
  ('TEST-TAG-31', '[TEST] Tagaytay Maint 1', 'Maintenance', '["Dining"]'::jsonb, 'Calle Tagaytay', 'Hourly', 65, 0, 'Regular', '{}'::jsonb, 5, 'Thursday', CURRENT_DATE, FALSE, FALSE, 0, 0, 'Active'),
  ('TEST-TAG-32', '[TEST] Tagaytay Park 1', 'Parking Attendant', '[]'::jsonb, 'Calle Tagaytay', 'Hourly', 65, 0, 'Regular', '{}'::jsonb, 5, 'Monday', CURRENT_DATE, FALSE, FALSE, 0, 0, 'Active'),
  ('TEST-TAG-33', '[TEST] Tagaytay Park 2', 'Parking Attendant', '[]'::jsonb, 'Calle Tagaytay', 'Hourly', 65, 0, 'Regular', '{}'::jsonb, 5, 'Tuesday', CURRENT_DATE, FALSE, FALSE, 0, 0, 'Active'),
  ('TEST-TAG-34', '[TEST] Tagaytay Park 3', 'Parking Attendant', '[]'::jsonb, 'Calle Tagaytay', 'Hourly', 65, 0, 'Regular', '{}'::jsonb, 5, 'Wednesday', CURRENT_DATE, FALSE, FALSE, 0, 0, 'Active')
ON CONFLICT (emp_id) DO NOTHING;

-- Cleanup anytime when done testing:
-- DELETE FROM public.shifts WHERE emp_id LIKE 'TEST-%';
-- DELETE FROM public.staff WHERE emp_id LIKE 'TEST-%';
