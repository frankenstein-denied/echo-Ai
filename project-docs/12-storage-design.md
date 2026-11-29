# 12 — Storage design and Entity Relationship Diagram

**Project:** Echo — a personal AI diary with a Legacy policy · CS 413 Programming Languages, final project
**Ticket:** 2.06 (owner: Documentator lead, Back End)
**Team:** Peter Paul Poloan — Front End, Back End, Q/A, UI/UX Designer, Documentator (one-member group)
**Decided:** 2026-11-29

**Files:**

| File | What it is |
|---|---|
| [`12-erd.drawio`](12-erd.drawio) | The ERD, for draw.io |
| [`12-storage-schema.sql`](12-storage-schema.sql) | The same design as SQL |
| [`tests/engine/storage-schema.test.ts`](../tests/engine/storage-schema.test.ts) | Checks that the database behaves as written here |

> **This is the design.** The engine does not write to the database yet: its vault still holds entries in memory. The storage code comes with a later ticket.

## 1. Decision: SQLite

Echo's Legacy engine stores everything in **SQLite**, using the module built into Node (`node:sqlite`). The data is one local file.

| Option | For | Against | Result |
|---|---|---|---|
| **SQLite** (`node:sqlite`) | Real primary and foreign keys that match the ERD one to one; the database itself can refuse updates and deletes; nothing to install | Node still marks its SQLite module as maturing and prints a warning | **Chosen** |
| Plain files (append-only lines + JSON) | Very simple, easy to read | Keys and relationships exist only on paper; nothing stops an edit except the hash check | Rejected |
| Firestore (Echo's live database) | Already part of Echo | Not relational, so an ERD fits poorly; would tie the school project to the live app | Rejected |

## 2. ERD

The draw.io version is [`12-erd.drawio`](12-erd.drawio). The diagram below shows the same entities and relationships and displays directly on GitHub.

```mermaid
erDiagram
    owner ||--o{ person : registers
    owner ||--o{ policy : "saves versions of"
    owner ||--o{ entry : writes
    owner ||--o| legacy_state : has
    owner ||--o| chain_head : has
    policy ||--o{ protocol : contains
    person ||--o{ protocol : "is given"
    protocol ||--o{ access_grant : holds
    policy ||--o{ release_rule : has
    person ||--o{ release_rule : receives
    policy ||--o| custody_rule : has
    person ||--o{ custody_rule : "takes custody"
    policy |o--o{ legacy_state : "frozen as"
    entry ||--o{ entry_tag : tagged
    entry ||--o| letter : "is a"
    person ||--o{ letter : receives
    entry ||--o| chain_link : "chained as"
    entry ||--o{ processed_version : "processed into"
    processed_version ||--o{ extracted_term : yields

    owner { TEXT owner_id PK
            TEXT name
            TEXT created_at }
    person { TEXT person_id PK
             TEXT owner_id FK
             TEXT display_name
             TEXT relation
             INTEGER is_trustee }
    policy { INTEGER policy_id PK
             TEXT owner_id FK
             INTEGER version
             TEXT source_text
             TEXT default_writing_mode
             TEXT saved_at }
    protocol { INTEGER protocol_id PK
               INTEGER policy_id FK
               TEXT person_id FK }
    access_grant { INTEGER grant_id PK
                   INTEGER protocol_id FK
                   TEXT effect
                   TEXT level
                   TEXT selector_kind
                   TEXT selector_value }
    release_rule { INTEGER release_id PK
                   INTEGER policy_id FK
                   TEXT letter_title
                   TEXT person_id FK
                   TEXT release_date }
    custody_rule { INTEGER policy_id PK
                   TEXT person_id FK
                   INTEGER unavailable_days }
    entry { TEXT entry_id PK
            TEXT owner_id FK
            TEXT kind
            TEXT entry_date
            TEXT original_text
            TEXT created_at }
    entry_tag { TEXT entry_id PK
                TEXT tag PK
                INTEGER position }
    letter { TEXT entry_id PK
             TEXT title
             TEXT recipient_id FK
             TEXT release_date }
    processed_version { INTEGER version_id PK
                        TEXT entry_id FK
                        TEXT writing_mode
                        TEXT normalized_text
                        TEXT corrected_text
                        INTEGER accepted
                        TEXT created_at }
    extracted_term { INTEGER version_id PK
                     TEXT kind PK
                     TEXT term PK }
    chain_link { TEXT owner_id PK
                 INTEGER link_index PK
                 TEXT entry_id FK
                 TEXT prev_hash
                 TEXT hash }
    chain_head { TEXT owner_id PK
                 INTEGER length
                 TEXT head_hash }
    legacy_state { TEXT owner_id PK
                   INTEGER release_after_months
                   TEXT last_active_at
                   TEXT trigger_fired_at
                   INTEGER frozen_policy_id FK }
```

## 3. Entities

| Entity | What it holds | Primary key | Foreign keys |
|---|---|---|---|
| `owner` | The person whose diary it is | `owner_id` | — |
| `person` | A registered person (askers, trustee) | `person_id` | `owner_id` |
| `policy` | Each saved version of the policy text, and its default writing mode | `policy_id` (unique `owner_id` + `version`) | `owner_id` |
| `protocol` | What one person may see in one policy version | `protocol_id` (unique `policy_id` + `person_id`) | `policy_id`, `person_id` |
| `access_grant` | One allow or deny: level and selector | `grant_id` | `protocol_id` |
| `release_rule` | "release letter … to … when date >= …" | `release_id` | `policy_id`, `person_id` |
| `custody_rule` | "transfer custody to … if trustee unavailable for … days" | `policy_id` | `policy_id`, `person_id` |
| `entry` | The **original** entry, exactly as written | `entry_id` | `owner_id` |
| `entry_tag` | Its tags, in order | `entry_id` + `tag` | `entry_id` |
| `letter` | A Letter of Wishes' title, recipient and release date | `entry_id` | `entry_id`, `recipient_id` → person |
| `processed_version` | A **processed copy**: normalized and corrected text, writing mode, accepted or not | `version_id` | `entry_id` |
| `extracted_term` | Names and topics found in a processed copy | `version_id` + `kind` + `term` | `version_id` |
| `chain_link` | The hash chain: position, previous hash, hash | `owner_id` + `link_index` | `owner_id`, `entry_id` (unique) |
| `chain_head` | Chain length and last hash | `owner_id` | `owner_id` |
| `legacy_state` | The death trigger: months, last activity, when it fired, which policy is frozen | `owner_id` | `owner_id`, `frozen_policy_id` → policy |

## 4. How the design meets the requirements

### The original and processed versions are separate
- `entry.original_text` is what the owner wrote. It is written once.
- Everything the pipeline or a writing mode produces goes into `processed_version`. One entry can have several processed copies; none of them touches the original.

### Originals can't change
- Database triggers refuse `UPDATE` and `DELETE` on `entry`, `entry_tag`, `letter` and `chain_link`.
- Tags and letter details are part of what is hashed, so none can be added after the entry is chained.

### The hash chain is stored
- `chain_link` keeps each link's position, previous hash and hash. The hashed record is rebuilt from `entry`, `entry_tag` (in `position` order) and `letter`, then checked with the engine's `verifyChain`.
- `chain_head` records the length and the last hash. This closes a known gap: from the links alone, removing the **last** entry can't be detected.
- The triggers stop mistakes inside the application. Someone who edits the database file directly can drop them, and **that** is what the hash chain catches.

### The death trigger state is stored
- `legacy_state` holds the months setting and the last activity.
- When the trigger fires, `trigger_fired_at` is set together with `frozen_policy_id`. A rule requires both or neither.
- After that, triggers refuse new policy versions, protocols and grants, and the fired state can't be undone.

### The access rules are supported
The rules read facts that come straight from these tables:

| Prolog fact | Comes from |
|---|---|
| `person(P)` | `person` |
| `protocol(P)` | `protocol` of the policy in force |
| `entry(E, date, Kind)` | `entry` |
| `tag(E, T)` | `entry_tag` |
| `mentions(E, P)` | Worked out from `entry.original_text` when facts are built (`factsFor`), so it can't drift from the original |
| `letter(E, Title, Recipient, date)` | `letter` |
| `grant/3`, `deny/3` | `access_grant` joined to `protocol` |

The **policy in force** is `legacy_state.frozen_policy_id` after the trigger, and the highest `version` before it.

## 5. Consistency with the class diagram

| Class ([`03-uml/class-diagram.drawio`](03-uml/class-diagram.drawio)) | Stored as | Notes |
|---|---|---|
| `Owner` | `owner` | `#policyFrozen` = `legacy_state.trigger_fired_at` is set |
| `Beneficiary` | `person` | `#id` = `person_id`, `#displayName` = `display_name`; `#sealed` follows the death trigger |
| `Protocol` | `protocol` | `#holder` = `person_id`; one per person per policy version, matching "Beneficiary holds 0..1 Protocol" |
| `Grant` | `access_grant` | `#level`, `#effect`, `#selector` (split into kind and value) |
| `Entry`, `DiaryEntry` | `entry` + `entry_tag` | `kind` = `diary` |
| `LetterOfWishes` | `entry` (`kind` = `letter`) + `letter` | Inheritance stored as one base table plus one table for the extra fields |
| `Vault` | `entry` + `chain_link` + `chain_head` | Vault is behaviour, not a table |
| `ChainLink` | `chain_link` | `record` is rebuilt from the entry tables |
| `Pipeline` results | `processed_version`, `extracted_term` | `normalized`, `corrected`, `names`, `topics`; the diff is recomputed, not stored |
| `WritingMode` (planned) | `processed_version.writing_mode`, `policy.default_writing_mode` | |

Classes that only **do** things (Lexer, Parser, Interpreter, PrologSession, Messages, exceptions) have nothing to store.

`policy`, `release_rule`, `custody_rule`, `legacy_state` and `chain_head` have no class yet. They hold what the parser, interpreter and death-trigger tickets will produce.

## 6. Privacy

The database file holds diary text. It stays on the local machine, is never committed (add it to `.gitignore` when the storage code arrives), and the project uses fictional data only.

## 7. Back End review

| Member | Role | Reviewed the ERD | Date |
|---|---|---|---|
| Peter Paul Poloan | Back End | ☐ | |
