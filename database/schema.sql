CREATE SEQUENCE IF NOT EXISTS papo_number_seq START 10000001;
CREATE TABLE IF NOT EXISTS users(
  id SERIAL PRIMARY KEY,
  papo_number BIGINT UNIQUE NOT NULL DEFAULT nextval('papo_number_seq'),
  name TEXT NOT NULL, username TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL, recovery_hash TEXT NOT NULL,
  bio TEXT DEFAULT 'Olá! Estou no PAPO.', created_at TIMESTAMPTZ DEFAULT now());
CREATE OR REPLACE FUNCTION lock_papo() RETURNS trigger AS $$
BEGIN IF NEW.papo_number<>OLD.papo_number THEN RAISE EXCEPTION 'papo_number é permanente'; END IF; RETURN NEW; END $$ LANGUAGE plpgsql;
DROP TRIGGER IF EXISTS users_lock_papo ON users;
CREATE TRIGGER users_lock_papo BEFORE UPDATE ON users FOR EACH ROW EXECUTE FUNCTION lock_papo();
CREATE TABLE IF NOT EXISTS sessions(
  token_hash TEXT PRIMARY KEY, user_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  device TEXT, created_at TIMESTAMPTZ DEFAULT now());
CREATE TABLE IF NOT EXISTS contacts(
  owner_id INT REFERENCES users(id) ON DELETE CASCADE,
  contact_id INT REFERENCES users(id) ON DELETE CASCADE,
  PRIMARY KEY(owner_id,contact_id));
CREATE TABLE IF NOT EXISTS messages(
  id BIGSERIAL PRIMARY KEY,
  sender_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  recipient_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  body TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'sent' CHECK(status IN('sent','delivered','read')),
  created_at TIMESTAMPTZ DEFAULT now());
CREATE INDEX IF NOT EXISTS idx_msg_pair ON messages(sender_id,recipient_id,id DESC);
CREATE INDEX IF NOT EXISTS idx_msg_rcpt ON messages(recipient_id,status);
CREATE TABLE IF NOT EXISTS calls(
  id BIGSERIAL PRIMARY KEY,
  caller_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  callee_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK(kind IN('voice','video')),
  status TEXT NOT NULL DEFAULT 'ringing' CHECK(status IN('ringing','active','ended','missed','rejected','busy','unavailable')),
  created_at TIMESTAMPTZ DEFAULT now(), answered_at TIMESTAMPTZ, ended_at TIMESTAMPTZ);
CREATE INDEX IF NOT EXISTS idx_calls_caller ON calls(caller_id,id DESC);
CREATE INDEX IF NOT EXISTS idx_calls_callee ON calls(callee_id,id DESC);
