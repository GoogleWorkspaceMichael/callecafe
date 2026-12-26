-- Calle Cafe V7.0 — 10 Official Locations & Branch Shift Blueprints

INSERT INTO locations (name, location_type, open_time, close_time, is_24_hours, region_code, cluster_zone, base_rate, out_of_region_per_diem, reg_min_staff, reg_max_staff, peak_min_staff, peak_max_staff)
VALUES
  ('Calle España',     'Store',      '08:00', '02:00', FALSE, 'NCR',        'MANILA_U_BELT', 80.63, 350, 8,  15, 10, 17),
  ('Calle Taft',       'Store',      '08:00', '02:00', FALSE, 'NCR',        'MANILA_U_BELT', 80.63, 350, 15, 17, 17, 17),
  ('Calle Intramuros', 'Store',      '08:00', '02:00', FALSE, 'NCR',        'MANILA_U_BELT', 80.63, 350, 8,  14, 10, 16),
  ('Calle Dapitan',    'Store',      '08:00', '02:00', FALSE, 'NCR',        'MANILA_U_BELT', 80.63, 350, 6,  8,  8,  8),
  ('Calle SM North',   'Mall',       '10:00', '22:00', FALSE, 'NCR',        'NORTH_MALL',    80.63, 350, 6,  10, 8,  12),
  ('Calle Admin',      'HQ',         '08:00', '17:00', FALSE, 'NCR',        'HQ',            95.00, 350, 4,  8,  4,  8),
  ('Calle Pastry',     'Commissary', '04:00', '20:00', FALSE, 'NCR',        'COMMISSARY',    80.63, 350, 6,  10, 8,  12),
  ('Calle Tagaytay',   '24_7',       NULL,    NULL,    TRUE,  'IVA_CAVITE', 'SOUTH_CAVITE',  65.00, 350, 20, 25, 30, 35),
  ('Calle Montalban',  'Store',      '10:00', '03:00', FALSE, 'IVA_RIZAL',  'EAST_RIZAL',    65.00, 350, 6,  10, 8,  12),
  ('Calle Baguio',     '24_7',       NULL,    NULL,    TRUE,  'CAR_BAGUIO', 'NORTH_LUZON',   58.75, 450, 14, 20, 20, 26)
ON CONFLICT (name) DO NOTHING;

-- CALLE TAFT
INSERT INTO branch_shift_templates (branch, shift_name, start_time, end_time, day_mode, critical_roles, buffer_roles) VALUES
  ('Calle Taft', 'Opening',     '08:00', '17:00', 'REGULAR', '{"Manager":1,"Counter":1,"Barista":1,"Kitchen":1}', '{}'),
  ('Calle Taft', 'Opening',     '08:00', '17:00', 'PEAK',    '{"Manager":1,"Counter":1,"Barista":1,"Kitchen":1}', '{}'),
  ('Calle Taft', 'Mid-Morning', '10:00', '19:00', 'REGULAR', '{"Manager":1,"Kitchen":1,"Barista":1}', '{}'),
  ('Calle Taft', 'Mid-Morning', '10:00', '19:00', 'PEAK',    '{"Manager":1,"Kitchen":1,"Barista":1}', '{}'),
  ('Calle Taft', 'Mid Shift',   '12:00', '21:00', 'PEAK',    '{"Barista":1,"Kitchen":1}', '{}'),
  ('Calle Taft', 'Mid-Closing', '15:00', '00:00', 'REGULAR', '{"Barista":1,"Kitchen":1,"Housekeeper":1}', '{}'),
  ('Calle Taft', 'Mid-Closing', '15:00', '00:00', 'PEAK',    '{"Barista":1,"Kitchen":1,"Housekeeper":1}', '{}'),
  ('Calle Taft', 'Closing',     '17:00', '02:00', 'REGULAR', '{"Manager":1,"Barista":1,"Kitchen":1,"Counter":1}', '{"Dining":1}'),
  ('Calle Taft', 'Closing',     '17:00', '02:00', 'PEAK',    '{"Manager":1,"Barista":1,"Kitchen":1,"Counter":1}', '{"Dining":1}');

-- CALLE TAGAYTAY (24/7, 3-hour staggered)
INSERT INTO branch_shift_templates (branch, shift_name, start_time, end_time, day_mode, critical_roles, buffer_roles) VALUES
  ('Calle Tagaytay', 'Opening',   '06:00', '15:00', 'REGULAR', '{"Manager":1,"Barista":1,"Kitchen":1,"Maintenance":1}', '{"Counter":1}'),
  ('Calle Tagaytay', 'Opening',   '06:00', '15:00', 'PEAK',    '{"Manager":1,"Counter":1,"Barista":1,"Kitchen":1}', '{"Dining":1}'),
  ('Calle Tagaytay', 'Morning',   '09:00', '18:00', 'REGULAR', '{"Floor Manager":1,"Kitchen":1,"Dining":1}', '{"Barista":1}'),
  ('Calle Tagaytay', 'Morning',   '09:00', '18:00', 'PEAK',    '{"Floor Manager":1,"Barista":1,"Kitchen":1}', '{"Dining":1}'),
  ('Calle Tagaytay', 'Midshift',  '12:00', '21:00', 'REGULAR', '{"Counter":1,"Barista":1}', '{"Dining":1}'),
  ('Calle Tagaytay', 'Midshift',  '12:00', '21:00', 'PEAK',    '{"Manager":1,"Counter":1,"Barista":1}', '{"Dining":1}'),
  ('Calle Tagaytay', 'Afternoon', '15:00', '00:00', 'REGULAR', '{"Manager":1,"Kitchen":1}', '{"Dining":1}'),
  ('Calle Tagaytay', 'Afternoon', '15:00', '00:00', 'PEAK',    '{"Manager":1,"Barista":1,"Kitchen":1}', '{"Dining":1}'),
  ('Calle Tagaytay', 'Evening',   '18:00', '03:00', 'REGULAR', '{"Floor Manager":1,"Counter":1,"Barista":1,"Kitchen":1}', '{}'),
  ('Calle Tagaytay', 'Evening',   '18:00', '03:00', 'PEAK',    '{"Floor Manager":1,"Counter":1,"Barista":1,"Kitchen":1}', '{"Dining":1}'),
  ('Calle Tagaytay', 'Night',     '21:00', '06:00', 'REGULAR', '{"Manager":1,"Counter":1,"Barista":1,"Kitchen":1}', '{"Dining":1}'),
  ('Calle Tagaytay', 'Night',     '21:00', '06:00', 'PEAK',    '{"Manager":1,"Counter":1,"Barista":1,"Kitchen":1}', '{"Dining":1}'),
  ('Calle Tagaytay', 'Overnight', '00:00', '09:00', 'REGULAR', '{"Floor Manager":1}', '{}'),
  ('Calle Tagaytay', 'Overnight', '00:00', '09:00', 'PEAK',    '{"Floor Manager":1,"Kitchen":1}', '{"Dining":1}'),
  ('Calle Tagaytay', 'Parking',   '12:00', '21:00', 'PEAK',    '{"Parking Attendant":3}', '{}');

-- CALLE DAPITAN
INSERT INTO branch_shift_templates (branch, shift_name, start_time, end_time, day_mode, critical_roles, buffer_roles) VALUES
  ('Calle Dapitan', 'Opening',     '08:00', '17:00', 'REGULAR', '{"Manager":1,"Barista":1,"Kitchen":1}', '{}'),
  ('Calle Dapitan', 'Mid Shift 1', '12:00', '21:00', 'REGULAR', '{"Counter":1}', '{}'),
  ('Calle Dapitan', 'Mid Shift 2', '15:00', '00:00', 'REGULAR', '{}', '{"Barista":1}'),
  ('Calle Dapitan', 'Closing',     '17:00', '02:00', 'REGULAR', '{"Counter":1,"Barista":1,"Kitchen":1}', '{}'),
  ('Calle Dapitan', 'Opening',     '08:00', '17:00', 'LOW_TRAFFIC', '{"Manager":1,"Barista":1,"Kitchen":1}', '{}'),
  ('Calle Dapitan', 'Closing',     '17:00', '02:00', 'LOW_TRAFFIC', '{"Counter":1,"Barista":1,"Kitchen":1}', '{}');

-- REMAINING 7 LOCATIONS
INSERT INTO branch_shift_templates (branch, shift_name, start_time, end_time, day_mode, critical_roles, buffer_roles) VALUES
  ('Calle España',     'Opening',     '08:00', '17:00', 'REGULAR', '{"Manager":1,"Barista":1,"Kitchen":1}', '{"Counter":1}'),
  ('Calle España',     'Closing',     '17:00', '02:00', 'REGULAR', '{"Manager":1,"Barista":1,"Kitchen":1}', '{"Dining":1}'),
  ('Calle Intramuros', 'Opening',     '08:00', '17:00', 'REGULAR', '{"Manager":1,"Barista":1,"Kitchen":1}', '{}'),
  ('Calle Intramuros', 'Closing',     '17:00', '02:00', 'REGULAR', '{"Counter":1,"Barista":1,"Kitchen":1}', '{}'),
  ('Calle Baguio',     'Opening',     '06:00', '15:00', 'REGULAR', '{"Manager":1,"Barista":1,"Kitchen":1}', '{}'),
  ('Calle Baguio',     'Afternoon',   '15:00', '00:00', 'REGULAR', '{"Floor Manager":1,"Barista":1,"Kitchen":1}', '{}'),
  ('Calle Baguio',     'Night',       '21:00', '06:00', 'REGULAR', '{"Manager":1,"Barista":1,"Kitchen":1}', '{}'),
  ('Calle Montalban',  'Opening',     '10:00', '19:00', 'REGULAR', '{"Manager":1,"Barista":1,"Kitchen":1}', '{}'),
  ('Calle Montalban',  'Mid Shift',   '14:00', '23:00', 'REGULAR', '{"Counter":1,"Barista":1}', '{}'),
  ('Calle Montalban',  'Closing',     '18:00', '03:00', 'REGULAR', '{"Manager":1,"Barista":1,"Kitchen":1}', '{}'),
  ('Calle SM North',   'Opening',     '10:00', '19:00', 'REGULAR', '{"Manager":1,"Barista":1,"Kitchen":1}', '{}'),
  ('Calle SM North',   'Closing',     '13:00', '22:00', 'REGULAR', '{"Counter":1,"Barista":1,"Kitchen":1}', '{}'),
  ('Calle Pastry',     'Early Bake',  '04:00', '13:00', 'REGULAR', '{"Manager":1,"Kitchen":2}', '{}'),
  ('Calle Pastry',     'Late Prep',   '11:00', '20:00', 'REGULAR', '{"Kitchen":2}', '{"Housekeeper":1}'),
  ('Calle Admin',      'HQ Standard', '08:00', '17:00', 'REGULAR', '{"HR":1,"Finance":1}', '{}');
