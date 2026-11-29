// Echo Legacy engine — checks that the storage design (ticket 2.06) really behaves as documented.
// Team: Peter Paul Poloan — Front End, Back End, Q/A, UI/UX Designer, Documentator (one-member group)
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

// node:sqlite is newer than the bundler's built-in list, so load it through require.
const { DatabaseSync } = createRequire(__filename)('node:sqlite') as typeof import('node:sqlite')

const SCHEMA = readFileSync(path.resolve(__dirname, '../../project-docs/12-storage-schema.sql'), 'utf8')
const HASH_A = 'a'.repeat(64)
const ZERO = '0'.repeat(64)

/** A database with one owner, Maria, a policy, one chained entry and the death trigger not yet fired. */
function seeded() {
  const db = new DatabaseSync(':memory:')
  db.exec(SCHEMA)
  db.exec(`
    INSERT INTO owner VALUES ('ramon', 'Ramon Dela Cruz', '2026-01-01');
    INSERT INTO person VALUES ('maria', 'ramon', 'Maria Dela Cruz', 'daughter', 0);
    INSERT INTO policy VALUES (1, 'ramon', 1, 'protocol maria:', 'light_fix', '2026-01-02');
    INSERT INTO protocol VALUES (1, 1, 'maria');
    INSERT INTO access_grant VALUES (1, 1, 'allow', 'summary', 'tag', 'family');
    INSERT INTO entry VALUES ('e1', 'ramon', 'diary', '2024-06-12', 'i walked with maria', '2024-06-12');
    INSERT INTO entry_tag VALUES ('e1', 0, 'family');
    INSERT INTO chain_link VALUES ('ramon', 0, 'e1', '${ZERO}', '${HASH_A}');
    INSERT INTO chain_head VALUES ('ramon', 1, '${HASH_A}');
    INSERT INTO legacy_state VALUES ('ramon', 12, '2026-01-03', NULL, NULL);
  `)
  return db
}

const fire = (db: ReturnType<typeof seeded>) =>
  db.exec(`UPDATE legacy_state SET trigger_fired_at = '2027-02-01', frozen_policy_id = 1 WHERE owner_id = 'ramon'`)

describe('storage schema', () => {
  it('creates every entity', () => {
    const tables = seeded().prepare(`SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name`).all()
    expect(tables.map((t) => t.name)).toEqual([
      'access_grant', 'chain_head', 'chain_link', 'custody_rule', 'entry', 'entry_tag', 'extracted_term',
      'legacy_state', 'letter', 'owner', 'person', 'policy', 'processed_version', 'protocol', 'release_rule',
    ])
  })

  it('refuses to change or delete an original entry, its tags or its chain link', () => {
    const db = seeded()
    expect(() => db.exec(`UPDATE entry SET original_text = 'x'`)).toThrow('append-only')
    expect(() => db.exec(`DELETE FROM entry`)).toThrow('append-only')
    expect(() => db.exec(`DELETE FROM entry_tag`)).toThrow('append-only')
    expect(() => db.exec(`INSERT INTO entry_tag VALUES ('e1', 1, 'business')`)).toThrow('append-only')
    expect(() => db.exec(`UPDATE chain_link SET hash = '${'b'.repeat(64)}'`)).toThrow('append-only')
    expect(() => db.exec(`DELETE FROM chain_link`)).toThrow('append-only')
  })

  it('keeps the processed version apart from the original', () => {
    const db = seeded()
    db.exec(`INSERT INTO processed_version VALUES (1, 'e1', 'light_fix', 'i walked with maria', 'I walked with maria.', 1, '2024-06-12')`)
    expect(db.prepare(`SELECT original_text FROM entry`).get()?.original_text).toBe('i walked with maria')
    expect(db.prepare(`SELECT corrected_text FROM processed_version`).get()?.corrected_text).toBe('I walked with maria.')
  })

  it('stores the death trigger and freezes the policy once it fires', () => {
    const db = seeded()
    fire(db)
    expect(() => db.exec(`INSERT INTO policy VALUES (2, 'ramon', 2, 'x', 'verbatim', '2027-03-01')`)).toThrow('frozen')
    expect(() => db.exec(`INSERT INTO access_grant VALUES (2, 1, 'allow', 'full', 'tag', 'business')`)).toThrow('frozen')
    expect(() => db.exec(`UPDATE access_grant SET level = 'full'`)).toThrow()
    expect(() => db.exec(`UPDATE legacy_state SET trigger_fired_at = NULL, frozen_policy_id = NULL`)).toThrow('fired')
  })

  it('enforces keys: unknown people, repeated chain positions and a half-fired trigger are refused', () => {
    const db = seeded()
    expect(() => db.exec(`INSERT INTO protocol VALUES (9, 1, 'nobody')`)).toThrow()
    expect(() => db.exec(`INSERT INTO chain_link VALUES ('ramon', 0, 'e1', '${ZERO}', '${'c'.repeat(64)}')`)).toThrow()
    expect(() => db.exec(`UPDATE legacy_state SET trigger_fired_at = '2027-02-01'`)).toThrow()
  })

  it('gives the facts the access rules need', () => {
    const rows = seeded()
      .prepare(`SELECT pr.person_id, g.effect, g.level, g.selector_kind, g.selector_value
                FROM access_grant g JOIN protocol pr USING (protocol_id)`)
      .all()
    expect(rows.map((r) => ({ ...r }))).toEqual([
      { person_id: 'maria', effect: 'allow', level: 'summary', selector_kind: 'tag', selector_value: 'family' },
    ])
  })
})
