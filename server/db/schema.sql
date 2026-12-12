-- =====================================================================
--  Вахтовые лагеря рудника Джеруй · схема PostgreSQL (16+)
--  Идемпотентная инициализация (не удаляет существующие данные).
--  Для полного сброса используется явный флаг --reset в seed.js.
-- =====================================================================
SET client_min_messages = warning;

CREATE SCHEMA IF NOT EXISTS camp;
SET search_path = camp, public;

-- ---------- настройки ----------
CREATE TABLE IF NOT EXISTS app_setting (
  key   text PRIMARY KEY,
  value text NOT NULL
);
COMMENT ON TABLE app_setting IS 'reference_date — рабочая дата; fixed_time — фиксированное время для демо/тестов; настройки окна уборки и счётчики';

-- ---------- номерной фонд ----------
CREATE TABLE IF NOT EXISTS camp (
  code     char(1) PRIMARY KEY CHECK (code IN ('П', 'Л')),
  name     text NOT NULL,
  altitude text NOT NULL
);

CREATE TABLE IF NOT EXISTS building (
  code          text PRIMARY KEY,
  camp_code     char(1) NOT NULL REFERENCES camp(code),
  info          text NOT NULL DEFAULT '',
  is_guest_only boolean NOT NULL DEFAULT false,
  created_at    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS room (
  id            text PRIMARY KEY,                       -- П2-214
  building_code text NOT NULL REFERENCES building(code),
  floor         smallint NOT NULL CHECK (floor BETWEEN 1 AND 30),
  women         boolean NOT NULL DEFAULT false,         -- женский этаж
  status        text NOT NULL DEFAULT 'ok' CHECK (status IN ('ok', 'clean', 'rep')),
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS room_building_code_idx ON room(building_code);

CREATE TABLE IF NOT EXISTS employee (
  tab        text PRIMARY KEY CHECK (tab ~ '^\d{1,8}$'),
  full_name  text NOT NULL,
  sex        char(1) NOT NULL CHECK (sex IN ('М', 'Ж')),
  dept       text NOT NULL DEFAULT '',
  pos        text NOT NULL DEFAULT '',
  cat        text NOT NULL DEFAULT 'Рабочий',
  camp_code  char(1) NOT NULL REFERENCES camp(code),
  shift      char(1) NOT NULL CHECK (shift IN ('Д', 'Н')),
  grp        text NOT NULL DEFAULT '',
  mate_tab   text REFERENCES employee(tab) DEFERRABLE INITIALLY DEFERRED,
  is_new     boolean NOT NULL DEFAULT false,            -- добавлен из списка вахты
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (mate_tab IS NULL OR mate_tab <> tab)
);
CREATE INDEX IF NOT EXISTS employee_full_name_idx ON employee(full_name);

-- кровать и два сменщика, которые её делят
CREATE TABLE IF NOT EXISTS bed (
  id       text PRIMARY KEY,                            -- П2-214-1
  room_id  text NOT NULL REFERENCES room(id) ON DELETE RESTRICT,
  holder_a text REFERENCES employee(tab) DEFERRABLE INITIALLY DEFERRED,
  holder_b text REFERENCES employee(tab) DEFERRABLE INITIALLY DEFERRED,
  CHECK (holder_a IS NULL OR holder_b IS NULL OR holder_a <> holder_b)
);
CREATE INDEX IF NOT EXISTS bed_room_id_idx ON bed(room_id);

CREATE TABLE IF NOT EXISTS guest (
  id        text PRIMARY KEY,                           -- Г-003
  full_name text NOT NULL,
  sex       char(1) NOT NULL CHECK (sex IN ('М', 'Ж')),
  org       text NOT NULL DEFAULT '',
  purpose   text NOT NULL DEFAULT '',
  date_in   date NOT NULL,
  date_out  date NOT NULL CHECK (date_out > date_in),
  status    text NOT NULL DEFAULT 'booked' CHECK (status IN ('booked', 'in', 'out'))
);

-- ---------- проживание сейчас ----------
CREATE TABLE IF NOT EXISTS stay (
  bed_id       text PRIMARY KEY REFERENCES bed(id),     -- одна кровать — один человек
  kind         char(1) NOT NULL CHECK (kind IN ('E', 'G')),
  employee_tab text UNIQUE REFERENCES employee(tab) DEFERRABLE INITIALLY DEFERRED,
  guest_id     text UNIQUE REFERENCES guest(id),
  full_name    text NOT NULL,
  check_in     date NOT NULL,
  check_out    date NOT NULL,
  CHECK ((kind = 'E') = (employee_tab IS NOT NULL) AND (kind = 'G') = (guest_id IS NOT NULL)),
  CHECK (check_out > check_in)
);

CREATE TABLE IF NOT EXISTS stay_history (
  id        bigserial PRIMARY KEY,
  room_id   text NOT NULL REFERENCES room(id),
  person_id text NOT NULL,
  full_name text NOT NULL,
  date_in   date,
  date_out  date,
  seq       int NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS stay_history_room_id_idx ON stay_history(room_id);

/* Жёсткие правила расселения на уровне базы. Если движок или ручная
   правка нарушат правило, транзакция откатится целиком. */
CREATE OR REPLACE FUNCTION trg_stay_check() RETURNS trigger AS $$
DECLARE
  r room;
  b building;
  e employee;
  g guest;
  other_shift char(1);
  has_women_floor boolean;
BEGIN
  SELECT room.* INTO r FROM bed JOIN room ON room.id = bed.room_id WHERE bed.id = NEW.bed_id;
  SELECT * INTO b FROM building WHERE code = r.building_code;

  IF r.status = 'rep' THEN
    RAISE EXCEPTION 'Комната % на ремонте, заселение невозможно', r.id;
  END IF;

  IF NEW.kind = 'E' THEN
    SELECT * INTO e FROM employee WHERE tab = NEW.employee_tab;

    IF e.sex = 'Ж' THEN
      SELECT EXISTS (
        SELECT 1 FROM room rm JOIN building bg ON bg.code = rm.building_code
         WHERE bg.camp_code = e.camp_code AND rm.women
      ) INTO has_women_floor;
      IF NOT has_women_floor THEN
        RAISE EXCEPTION 'В лагере % нет женского этажа для сотрудницы % (женский этаж есть только в П3)', e.camp_code, e.tab;
      END IF;
    END IF;

    IF e.camp_code <> b.camp_code THEN
      RAISE EXCEPTION 'Сотрудник % работает в другом лагере', e.tab;
    END IF;
    IF e.sex = 'Ж' AND NOT r.women THEN
      RAISE EXCEPTION 'Женщины живут на женском этаже: %', r.id;
    END IF;
    IF e.sex = 'М' AND r.women THEN
      RAISE EXCEPTION 'Комната % на женском этаже', r.id;
    END IF;

    -- Проверка конфликта смен по текущим жильцам
    SELECT em.shift INTO other_shift
      FROM stay s
      JOIN bed bd ON bd.id = s.bed_id
      JOIN employee em ON em.tab = s.employee_tab
     WHERE bd.room_id = r.id
       AND s.bed_id <> NEW.bed_id
       AND em.shift <> e.shift
     LIMIT 1;
    IF other_shift IS NOT NULL THEN
      RAISE EXCEPTION 'В комнате % живёт другая смена', r.id;
    END IF;

    -- Проверка конфликта смен по закреплённым сменщикам в комнате
    SELECT em.shift INTO other_shift
      FROM bed bd
      JOIN employee em ON em.tab IN (bd.holder_a, bd.holder_b)
     WHERE bd.room_id = r.id
       AND em.tab <> e.tab
       AND em.shift <> e.shift
     LIMIT 1;
    IF other_shift IS NOT NULL THEN
      RAISE EXCEPTION 'В комнате % закреплена другая смена', r.id;
    END IF;
  ELSE
    SELECT * INTO g FROM guest WHERE id = NEW.guest_id;
    IF NOT (b.is_guest_only OR r.women) THEN
      RAISE EXCEPTION 'Гости живут в гостевом корпусе или на женском этаже: %', r.id;
    END IF;
    IF g.sex = 'Ж' AND NOT r.women THEN
      RAISE EXCEPTION 'Женщины живут на женском этаже: %', r.id;
    END IF;
    IF g.sex = 'М' AND r.women THEN
      RAISE EXCEPTION 'Комната % на женском этаже', r.id;
    END IF;
  END IF;

  RETURN NEW;
END $$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS stay_check ON stay;
CREATE TRIGGER stay_check
  BEFORE INSERT OR UPDATE OF bed_id, employee_tab, guest_id ON stay
  FOR EACH ROW EXECUTE FUNCTION trg_stay_check();

/* Кровать нельзя удалить, пока на ней кто-то живёт или она закреплена */
CREATE OR REPLACE FUNCTION trg_bed_delete() RETURNS trigger AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM stay WHERE bed_id = OLD.id) THEN
    RAISE EXCEPTION 'Кровать % занята', OLD.id;
  END IF;
  IF OLD.holder_a IS NOT NULL OR OLD.holder_b IS NOT NULL THEN
    RAISE EXCEPTION 'Кровать % закреплена за сменщиком', OLD.id;
  END IF;
  RETURN OLD;
END $$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS bed_delete ON bed;
CREATE TRIGGER bed_delete
  BEFORE DELETE ON bed
  FOR EACH ROW EXECUTE FUNCTION trg_bed_delete();

CREATE OR REPLACE VIEW room_capacity AS
  SELECT r.id AS room_id, count(b.id)::int AS places, count(s.bed_id)::int AS busy
    FROM room r
    LEFT JOIN bed b ON b.room_id = r.id
    LEFT JOIN stay s ON s.bed_id = b.id
   GROUP BY r.id;

-- ---------- пересменки ----------
CREATE TABLE IF NOT EXISTS shift_list (
  list_date   date PRIMARY KEY,
  src         text NOT NULL,
  arr         jsonb NOT NULL DEFAULT '[]',
  dep         jsonb NOT NULL DEFAULT '[]',
  bad_rows    int NOT NULL DEFAULT 0,
  uploaded_by text NOT NULL DEFAULT 'Отдел кадров',
  uploaded_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS shift_applied (
  list_date  date PRIMARY KEY,
  applied_at text NOT NULL,
  dep        int NOT NULL,
  arr        int NOT NULL,
  none       int NOT NULL,
  src        text NOT NULL
);

CREATE TABLE IF NOT EXISTS settlement_unassigned (
  id        bigserial PRIMARY KEY,
  tab       text NOT NULL,
  full_name text NOT NULL,
  list_date date,
  reason    text NOT NULL,
  payload   jsonb NOT NULL,
  seq       int NOT NULL DEFAULT 0
);

-- ---------- инвентарь ----------
CREATE TABLE IF NOT EXISTS inventory_item (
  room_id text NOT NULL REFERENCES room(id),
  idx     int NOT NULL,
  name    text NOT NULL,
  qty     int NOT NULL CHECK (qty >= 0),
  status  text NOT NULL CHECK (status IN ('ok', 'broken', 'repair')),
  log     jsonb NOT NULL DEFAULT '[]',
  PRIMARY KEY (room_id, idx)
);

-- ---------- заявки ----------
CREATE TABLE IF NOT EXISTS master (
  id         text PRIMARY KEY,
  full_name  text NOT NULL,
  spec       text NOT NULL,
  categories text[] NOT NULL,
  seq        int NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS ticket (
  id            text PRIMARY KEY,
  no            int NOT NULL UNIQUE,
  room_id       text NOT NULL REFERENCES room(id),
  bed_id        text NOT NULL DEFAULT '',
  author_id     text NOT NULL,                          -- таб. №, номер брони или kom
  author_name   text NOT NULL,
  category      text NOT NULL CHECK (category IN ('Сантехника','Электрика','Отопление','Мебель','Двери и окна','ТВ и связь','Уборка','Другое')),
  body          text NOT NULL CHECK (length(body) BETWEEN 1 AND 2000),
  is_urgent     boolean NOT NULL DEFAULT false,
  ai_classified boolean NOT NULL DEFAULT true,
  status        text NOT NULL CHECK (status IN ('new', 'work', 'done', 'rej')),
  master_id     text REFERENCES master(id),
  created_at    timestamp NOT NULL,
  updated_at    timestamp NOT NULL
);
CREATE INDEX IF NOT EXISTS ticket_room_id_idx ON ticket(room_id);
CREATE INDEX IF NOT EXISTS ticket_status_idx ON ticket(status);

CREATE TABLE IF NOT EXISTS ticket_event (
  id        bigserial PRIMARY KEY,
  ticket_id text NOT NULL REFERENCES ticket(id) ON DELETE CASCADE,
  seq       int NOT NULL,
  at        timestamp NOT NULL,
  body      text NOT NULL,
  who       text NOT NULL
);
CREATE INDEX IF NOT EXISTS ticket_event_ticket_id_idx ON ticket_event(ticket_id);

CREATE TABLE IF NOT EXISTS ticket_photo (
  id        bigserial PRIMARY KEY,
  ticket_id text NOT NULL REFERENCES ticket(id) ON DELETE CASCADE,
  seq       int NOT NULL,
  mime      text NOT NULL,
  data      bytea NOT NULL CHECK (octet_length(data) <= 3000000)
);

-- ---------- спорт ----------
CREATE TABLE IF NOT EXISTS sport_object (
  id         text PRIMARY KEY,                          -- П:Фитнес-зал
  name       text NOT NULL,
  camp_code  char(1) NOT NULL REFERENCES camp(code),
  capacity   int NOT NULL CHECK (capacity > 0),
  instructor text NOT NULL
);

CREATE TABLE IF NOT EXISTS sport_schedule (
  id         serial PRIMARY KEY,
  weekday    text NOT NULL CHECK (weekday IN ('Пн','Вт','Ср','Чт','Пт','Сб','Вс')),
  start_time text NOT NULL,
  end_time   text NOT NULL,
  object_id  text NOT NULL REFERENCES sport_object(id),
  type       text NOT NULL
);

CREATE TABLE IF NOT EXISTS sport_registration (
  session_key text NOT NULL,                            -- 2026-12-10|П:Фитнес-зал|17:00
  person_id   text NOT NULL,
  full_name   text NOT NULL,
  seq         int NOT NULL,
  PRIMARY KEY (session_key, person_id)
);
CREATE TABLE IF NOT EXISTS sport_attendance (
  session_key text NOT NULL,
  person_id   text NOT NULL,
  PRIMARY KEY (session_key, person_id)
);
CREATE TABLE IF NOT EXISTS sport_waitlist (
  session_key text NOT NULL,
  person_id   text NOT NULL,
  full_name   text NOT NULL,
  seq         int NOT NULL,
  PRIMARY KEY (session_key, person_id)
);

CREATE TABLE IF NOT EXISTS field_booking (
  id          text PRIMARY KEY,
  field_id    text NOT NULL,
  book_date   date NOT NULL,
  start_time  text NOT NULL,
  end_time    text NOT NULL,
  people      int NOT NULL CHECK (people BETWEEN 1 AND 40),
  comment     text NOT NULL DEFAULT '',
  author_id   text NOT NULL,
  author_name text NOT NULL,
  created_at  text NOT NULL
);

-- ---------- журнал и уведомления ----------
CREATE TABLE IF NOT EXISTS activity_log (
  id   bigint PRIMARY KEY,
  at   text NOT NULL,
  who  text NOT NULL,
  body text NOT NULL
);

CREATE TABLE IF NOT EXISTS notification (
  id        bigint PRIMARY KEY,
  recipient text NOT NULL,                              -- kom, ruk, tab:1360, g:Г-003, mas:m1
  body      text NOT NULL,
  link      text NOT NULL DEFAULT '',
  at        text NOT NULL,
  is_read   boolean NOT NULL DEFAULT false
);
CREATE INDEX IF NOT EXISTS notification_unread_recipient_idx ON notification(recipient) WHERE NOT is_read;

-- ---------- документы сотрудника ----------
CREATE TABLE IF NOT EXISTS employee_document (
  id         serial PRIMARY KEY,
  tab        text NOT NULL REFERENCES employee(tab),
  kind       text NOT NULL CHECK (kind IN ('passport', 'insurance', 'contract', 'medical', 'safety', 'permit')),
  number     text NOT NULL DEFAULT '',
  issuer     text NOT NULL DEFAULT '',
  issued     date,
  expires    date,
  note       text NOT NULL DEFAULT '',
  file_name  text,
  file_mime  text,
  file_data  bytea CHECK (file_data IS NULL OR octet_length(file_data) <= 6000000),
  updated_by text NOT NULL DEFAULT '',
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (expires IS NULL OR issued IS NULL OR expires >= issued)
);
CREATE INDEX IF NOT EXISTS employee_document_tab_idx ON employee_document(tab);
CREATE INDEX IF NOT EXISTS employee_document_expires_idx ON employee_document(expires);

-- ---------- пользователи, сессии, аудит ----------
CREATE TABLE IF NOT EXISTS app_user (
  id            serial PRIMARY KEY,
  login         text NOT NULL UNIQUE,                   -- для вахтовика — таб. №, для гостя — номер брони
  role          text NOT NULL CHECK (role IN ('kom', 'ruk', 'vah', 'gst', 'ins', 'mas')),
  person_id     text NOT NULL,                          -- таб. №, бронь, id мастера, ФИО инструктора
  display_name  text NOT NULL,
  pass_hash     text NOT NULL,
  is_active     boolean NOT NULL DEFAULT true,
  must_change   boolean NOT NULL DEFAULT false,
  failed_count  int NOT NULL DEFAULT 0,
  locked_until  timestamptz,
  last_login    timestamptz,
  created_at    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS user_session (
  token_hash text PRIMARY KEY,
  user_id    int NOT NULL REFERENCES app_user(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  ip         text NOT NULL DEFAULT '',
  user_agent text NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS user_session_user_id_idx ON user_session(user_id);

CREATE TABLE IF NOT EXISTS audit_log (
  id           bigserial PRIMARY KEY,
  at           timestamptz NOT NULL DEFAULT now(),
  user_id      int,
  login        text NOT NULL DEFAULT '',
  role         text NOT NULL DEFAULT '',
  display_name text NOT NULL DEFAULT '',
  action       text NOT NULL,
  target       text NOT NULL DEFAULT '',
  details      jsonb NOT NULL DEFAULT '{}',
  result       text NOT NULL DEFAULT 'ok' CHECK (result IN ('ok', 'denied', 'error')),
  source       text NOT NULL DEFAULT 'ui' CHECK (source IN ('ui', 'ai', 'system')),
  ip           text NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS audit_log_at_idx ON audit_log(at DESC);
CREATE INDEX IF NOT EXISTS audit_log_user_id_idx ON audit_log(user_id);
CREATE INDEX IF NOT EXISTS audit_log_action_idx ON audit_log(action);

/* Аудит только дописывается: изменить или удалить запись нельзя */
CREATE OR REPLACE FUNCTION trg_audit_readonly() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'Журнал аудита нельзя изменять';
END $$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS audit_readonly ON audit_log;
CREATE TRIGGER audit_readonly
  BEFORE UPDATE OR DELETE ON audit_log
  FOR EACH ROW EXECUTE FUNCTION trg_audit_readonly();

CREATE TABLE IF NOT EXISTS ai_message (
  id      bigserial PRIMARY KEY,
  user_id int NOT NULL REFERENCES app_user(id) ON DELETE CASCADE,
  at      timestamptz NOT NULL DEFAULT now(),
  role    text NOT NULL CHECK (role IN ('user', 'assistant')),
  body    jsonb NOT NULL
);
CREATE INDEX IF NOT EXISTS ai_message_user_id_idx ON ai_message(user_id, id);
