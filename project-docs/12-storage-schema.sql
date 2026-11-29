-- Echo Legacy engine — storage schema for SQLite (ticket 2.06). Design, not yet wired into the engine.
-- Team: Peter Paul Poloan — Front End, Back End, Q/A, UI/UX Designer, Documentator (one-member group)
-- Explained in project-docs/12-storage-design.md. ERD: project-docs/12-erd.drawio.

PRAGMA foreign_keys = ON;

-- ---------- People ----------
CREATE TABLE owner (
  owner_id    TEXT PRIMARY KEY,
  name        TEXT NOT NULL,
  created_at  TEXT NOT NULL
);

CREATE TABLE person (                                   -- a registered person (Beneficiary)
  person_id    TEXT PRIMARY KEY,                        -- the policy name, e.g. 'maria'
  owner_id     TEXT NOT NULL REFERENCES owner,
  display_name TEXT NOT NULL,
  relation     TEXT,
  is_trustee   INTEGER NOT NULL DEFAULT 0 CHECK (is_trustee IN (0, 1))
);

-- ---------- Policy, protocols, grants ----------
CREATE TABLE policy (                                   -- every saved version of the owner's policy text
  policy_id            INTEGER PRIMARY KEY,
  owner_id             TEXT NOT NULL REFERENCES owner,
  version              INTEGER NOT NULL CHECK (version >= 1),
  source_text          TEXT NOT NULL,
  default_writing_mode TEXT NOT NULL DEFAULT 'verbatim' CHECK (default_writing_mode IN ('verbatim', 'light_fix', 'review')),
  saved_at             TEXT NOT NULL,
  UNIQUE (owner_id, version)
);

CREATE TABLE protocol (                                 -- what one person may see, in one policy version
  protocol_id INTEGER PRIMARY KEY,
  policy_id   INTEGER NOT NULL REFERENCES policy,
  person_id   TEXT NOT NULL REFERENCES person,
  UNIQUE (policy_id, person_id)
);

CREATE TABLE access_grant (                             -- one allow or deny ("grant" is reserved in SQL)
  grant_id       INTEGER PRIMARY KEY,
  protocol_id    INTEGER NOT NULL REFERENCES protocol,
  effect         TEXT NOT NULL CHECK (effect IN ('allow', 'deny')),
  level          TEXT NOT NULL CHECK (level IN ('existence', 'summary', 'full')),
  selector_kind  TEXT NOT NULL CHECK (selector_kind IN ('mentions', 'tag', 'letter')),
  selector_value TEXT NOT NULL
);

CREATE TABLE release_rule (                             -- release letter "<title>" to <person> when date >= <date>
  release_id   INTEGER PRIMARY KEY,
  policy_id    INTEGER NOT NULL REFERENCES policy,
  letter_title TEXT NOT NULL,
  person_id    TEXT NOT NULL REFERENCES person,
  release_date TEXT NOT NULL
);

CREATE TABLE custody_rule (                             -- transfer custody to <person> if trustee unavailable
  policy_id        INTEGER PRIMARY KEY REFERENCES policy,
  person_id        TEXT NOT NULL REFERENCES person,
  unavailable_days INTEGER NOT NULL CHECK (unavailable_days > 0)
);

-- ---------- Original entries (never changed) ----------
CREATE TABLE entry (
  entry_id      TEXT PRIMARY KEY,
  owner_id      TEXT NOT NULL REFERENCES owner,
  kind          TEXT NOT NULL CHECK (kind IN ('diary', 'letter')),
  entry_date    TEXT NOT NULL,
  original_text TEXT NOT NULL,
  created_at    TEXT NOT NULL
);

CREATE TABLE entry_tag (
  entry_id TEXT NOT NULL REFERENCES entry,
  position INTEGER NOT NULL,                            -- keeps tag order, so the hash can be rebuilt exactly
  tag      TEXT NOT NULL,
  PRIMARY KEY (entry_id, tag),
  UNIQUE (entry_id, position)
);

CREATE TABLE letter (                                   -- the extra fields of a Letter of Wishes
  entry_id      TEXT PRIMARY KEY REFERENCES entry,
  title         TEXT NOT NULL,
  recipient_id  TEXT NOT NULL REFERENCES person,
  release_date  TEXT NOT NULL
);

-- ---------- Processed versions (kept apart from the original) ----------
CREATE TABLE processed_version (
  version_id      INTEGER PRIMARY KEY,
  entry_id        TEXT NOT NULL REFERENCES entry,
  writing_mode    TEXT NOT NULL CHECK (writing_mode IN ('verbatim', 'light_fix', 'review')),
  normalized_text TEXT NOT NULL,
  corrected_text  TEXT NOT NULL,
  accepted        INTEGER NOT NULL DEFAULT 1 CHECK (accepted IN (0, 1)),
  created_at      TEXT NOT NULL
);

CREATE TABLE extracted_term (                           -- names and topics found by the pipeline
  version_id INTEGER NOT NULL REFERENCES processed_version,
  kind       TEXT NOT NULL CHECK (kind IN ('name', 'topic')),
  term       TEXT NOT NULL,
  PRIMARY KEY (version_id, kind, term)
);

-- ---------- Hash chain ----------
CREATE TABLE chain_link (
  owner_id   TEXT NOT NULL REFERENCES owner,
  link_index INTEGER NOT NULL CHECK (link_index >= 0),
  entry_id   TEXT NOT NULL UNIQUE REFERENCES entry,
  prev_hash  TEXT NOT NULL CHECK (length(prev_hash) = 64),
  hash       TEXT NOT NULL UNIQUE CHECK (length(hash) = 64),
  PRIMARY KEY (owner_id, link_index)
);

CREATE TABLE chain_head (                               -- how long the chain is and its last hash
  owner_id  TEXT PRIMARY KEY REFERENCES owner,
  length    INTEGER NOT NULL CHECK (length >= 0),
  head_hash TEXT NOT NULL CHECK (length(head_hash) = 64)
);

-- ---------- Death trigger ----------
CREATE TABLE legacy_state (
  owner_id             TEXT PRIMARY KEY REFERENCES owner,
  release_after_months INTEGER NOT NULL CHECK (release_after_months BETWEEN 1 AND 24),
  last_active_at       TEXT NOT NULL,
  trigger_fired_at     TEXT,                            -- NULL while the owner is alive
  frozen_policy_id     INTEGER REFERENCES policy,       -- the policy in force when the trigger fired
  CHECK ((trigger_fired_at IS NULL) = (frozen_policy_id IS NULL))
);

-- ---------- The database refuses to change what must not change ----------
CREATE TRIGGER entry_no_update BEFORE UPDATE ON entry BEGIN SELECT RAISE(ABORT, 'entries are append-only'); END;
CREATE TRIGGER entry_no_delete BEFORE DELETE ON entry BEGIN SELECT RAISE(ABORT, 'entries are append-only'); END;
CREATE TRIGGER tag_no_update BEFORE UPDATE ON entry_tag BEGIN SELECT RAISE(ABORT, 'entries are append-only'); END;
CREATE TRIGGER tag_no_delete BEFORE DELETE ON entry_tag BEGIN SELECT RAISE(ABORT, 'entries are append-only'); END;
CREATE TRIGGER letter_no_update BEFORE UPDATE ON letter BEGIN SELECT RAISE(ABORT, 'entries are append-only'); END;
CREATE TRIGGER letter_no_delete BEFORE DELETE ON letter BEGIN SELECT RAISE(ABORT, 'entries are append-only'); END;
CREATE TRIGGER chain_no_update BEFORE UPDATE ON chain_link BEGIN SELECT RAISE(ABORT, 'the hash chain is append-only'); END;
CREATE TRIGGER chain_no_delete BEFORE DELETE ON chain_link BEGIN SELECT RAISE(ABORT, 'the hash chain is append-only'); END;

-- Tags and letter details are part of what was hashed, so none can be added once the entry is chained.
CREATE TRIGGER tag_no_late_insert BEFORE INSERT ON entry_tag
  WHEN EXISTS (SELECT 1 FROM chain_link WHERE entry_id = NEW.entry_id)
  BEGIN SELECT RAISE(ABORT, 'entries are append-only'); END;
CREATE TRIGGER letter_no_late_insert BEFORE INSERT ON letter
  WHEN EXISTS (SELECT 1 FROM chain_link WHERE entry_id = NEW.entry_id)
  BEGIN SELECT RAISE(ABORT, 'entries are append-only'); END;

-- After the death trigger the policy is frozen.
CREATE TRIGGER policy_frozen_insert BEFORE INSERT ON policy
  WHEN EXISTS (SELECT 1 FROM legacy_state WHERE owner_id = NEW.owner_id AND trigger_fired_at IS NOT NULL)
  BEGIN SELECT RAISE(ABORT, 'the policy is frozen'); END;
CREATE TRIGGER policy_no_update BEFORE UPDATE ON policy BEGIN SELECT RAISE(ABORT, 'save a new policy version instead'); END;
CREATE TRIGGER policy_no_delete BEFORE DELETE ON policy BEGIN SELECT RAISE(ABORT, 'save a new policy version instead'); END;
CREATE TRIGGER protocol_frozen_insert BEFORE INSERT ON protocol
  WHEN EXISTS (SELECT 1 FROM policy p JOIN legacy_state s USING (owner_id) WHERE p.policy_id = NEW.policy_id AND s.trigger_fired_at IS NOT NULL)
  BEGIN SELECT RAISE(ABORT, 'the policy is frozen'); END;
CREATE TRIGGER protocol_no_update BEFORE UPDATE ON protocol BEGIN SELECT RAISE(ABORT, 'save a new policy version instead'); END;
CREATE TRIGGER protocol_no_delete BEFORE DELETE ON protocol BEGIN SELECT RAISE(ABORT, 'save a new policy version instead'); END;
CREATE TRIGGER grant_frozen_insert BEFORE INSERT ON access_grant
  WHEN EXISTS (SELECT 1 FROM protocol pr JOIN policy p USING (policy_id) JOIN legacy_state s USING (owner_id)
               WHERE pr.protocol_id = NEW.protocol_id AND s.trigger_fired_at IS NOT NULL)
  BEGIN SELECT RAISE(ABORT, 'the policy is frozen'); END;
CREATE TRIGGER grant_no_update BEFORE UPDATE ON access_grant BEGIN SELECT RAISE(ABORT, 'save a new policy version instead'); END;
CREATE TRIGGER grant_no_delete BEFORE DELETE ON access_grant BEGIN SELECT RAISE(ABORT, 'save a new policy version instead'); END;

-- Once fired, the death trigger cannot be undone or moved to another policy.
CREATE TRIGGER trigger_stays_fired BEFORE UPDATE ON legacy_state
  WHEN OLD.trigger_fired_at IS NOT NULL
  BEGIN SELECT RAISE(ABORT, 'the death trigger has fired'); END;
CREATE TRIGGER legacy_state_no_delete BEFORE DELETE ON legacy_state BEGIN SELECT RAISE(ABORT, 'the death trigger state is kept'); END;
