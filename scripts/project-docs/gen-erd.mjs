// Generates the ERD (ticket 2.06) for draw.io. Run: node scripts/project-docs/gen-erd.mjs project-docs/12-erd.drawio
import { writeFileSync } from 'node:fs'

const out = process.argv[2]
const TEAM = 'Team: Peter Paul Poloan — Front End, Back End, Q/A, UI/UX Designer, Documentator (one-member group)'
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

const C = {
  people: 'fillColor=#dae8fc;strokeColor=#6c8ebf;',
  policy: 'fillColor=#e1d5e7;strokeColor=#9673a6;',
  entry: 'fillColor=#ffe6cc;strokeColor=#d79b00;',
  processed: 'fillColor=#fff2cc;strokeColor=#d6b656;',
  chain: 'fillColor=#d5e8d4;strokeColor=#82b366;',
  state: 'fillColor=#f8cecc;strokeColor=#b85450;',
}

const cells = []
let n = 2
const ids = {}
const height = (attrs) => 30 + attrs.length * 18 + 8

function table(name, color, x, y, attrs, note = '') {
  const id = `t-${name}`
  ids[name] = id
  const rows = attrs.map(([key, attr]) => `<b>${key ? esc(key) : '&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;'}</b> ${esc(attr)}`).join('<br>')
  const html = `<div style="text-align:center"><b>${esc(name)}</b>${note ? ` <i>${esc(note)}</i>` : ''}</div><hr size="1">${rows}`
  cells.push(`<mxCell id="${id}" value="${esc(html)}" style="rounded=0;whiteSpace=wrap;html=1;align=left;verticalAlign=top;spacingLeft=6;spacingTop=2;fontSize=11;${color}" vertex="1" parent="1"><mxGeometry x="${x}" y="${y}" width="260" height="${height(attrs)}" as="geometry"/></mxCell>`)
}

// Crow's-foot ends: one = ERmandOne, zero-or-one = ERzeroToOne, zero-or-many = ERzeroToMany, one-or-many = ERoneToMany
const END = { one: 'ERmandOne', opt: 'ERzeroToOne', many: 'ERzeroToMany', some: 'ERoneToMany' }
function rel(a, b, aEnd, bEnd, label) {
  cells.push(`<mxCell id="r-${n++}" value="${esc(label)}" style="edgeStyle=entityRelationEdgeStyle;html=1;rounded=0;fontSize=10;labelBackgroundColor=#ffffff;startArrow=${END[aEnd]};startFill=0;startSize=10;endArrow=${END[bEnd]};endFill=0;endSize=10;" edge="1" parent="1" source="${ids[a]}" target="${ids[b]}"><mxGeometry relative="1" as="geometry"/></mxCell>`)
}

cells.push(`<mxCell id="title" value="${esc(`<b style="font-size:20px">Echo Legacy — Entity Relationship Diagram</b><br>SQLite storage design (ticket 2.06). PK = primary key, FK = foreign key, UQ = unique. Blue people · purple policy · orange originals · yellow processed · green hash chain · red death trigger.<br><span style="font-size:10px">${TEAM}</span>`)}" style="text;html=1;whiteSpace=wrap;align=left;verticalAlign=top;fontSize=12;" vertex="1" parent="1"><mxGeometry x="40" y="10" width="1500" height="70" as="geometry"/></mxCell>`)

// column 1: people
table('owner', C.people, 40, 110, [['PK', 'owner_id : TEXT'], ['', 'name : TEXT'], ['', 'created_at : TEXT']])
table('person', C.people, 40, 290, [['PK', 'person_id : TEXT'], ['FK', 'owner_id → owner'], ['', 'display_name : TEXT'], ['', 'relation : TEXT'], ['', 'is_trustee : 0 | 1']], '(Beneficiary)')
table('legacy_state', C.state, 40, 520, [['PK FK', 'owner_id → owner'], ['', 'release_after_months : 1–24'], ['', 'last_active_at : TEXT'], ['', 'trigger_fired_at : TEXT | NULL'], ['FK', 'frozen_policy_id → policy | NULL']], '(death trigger)')

// column 2: policy
table('policy', C.policy, 440, 110, [['PK', 'policy_id : INTEGER'], ['FK UQ', 'owner_id → owner'], ['UQ', 'version : INTEGER'], ['', 'source_text : TEXT'], ['', 'default_writing_mode'], ['', 'saved_at : TEXT']])
table('protocol', C.policy, 440, 310, [['PK', 'protocol_id : INTEGER'], ['FK UQ', 'policy_id → policy'], ['FK UQ', 'person_id → person']])
table('access_grant', C.policy, 440, 450, [['PK', 'grant_id : INTEGER'], ['FK', 'protocol_id → protocol'], ['', 'effect : allow | deny'], ['', 'level : existence | summary | full'], ['', 'selector_kind : mentions | tag | letter'], ['', 'selector_value : TEXT']], '(Grant)')
table('release_rule', C.policy, 440, 650, [['PK', 'release_id : INTEGER'], ['FK', 'policy_id → policy'], ['', 'letter_title : TEXT'], ['FK', 'person_id → person'], ['', 'release_date : TEXT']])
table('custody_rule', C.policy, 440, 820, [['PK FK', 'policy_id → policy'], ['FK', 'person_id → person'], ['', 'unavailable_days : INTEGER']])

// column 3: originals
table('entry', C.entry, 860, 110, [['PK', 'entry_id : TEXT'], ['FK', 'owner_id → owner'], ['', 'kind : diary | letter'], ['', 'entry_date : TEXT'], ['', 'original_text : TEXT'], ['', 'created_at : TEXT']], '(never changed)')
table('entry_tag', C.entry, 860, 320, [['PK FK', 'entry_id → entry'], ['PK', 'tag : TEXT'], ['UQ', 'position : INTEGER']])
table('letter', C.entry, 860, 460, [['PK FK', 'entry_id → entry'], ['', 'title : TEXT'], ['FK', 'recipient_id → person'], ['', 'release_date : TEXT']], '(LetterOfWishes)')
table('chain_link', C.chain, 860, 620, [['PK FK', 'owner_id → owner'], ['PK', 'link_index : INTEGER'], ['FK UQ', 'entry_id → entry'], ['', 'prev_hash : 64 hex'], ['UQ', 'hash : 64 hex']], '(ChainLink)')
table('chain_head', C.chain, 860, 800, [['PK FK', 'owner_id → owner'], ['', 'length : INTEGER'], ['', 'head_hash : 64 hex']])

// column 4: processed
table('processed_version', C.processed, 1280, 110, [['PK', 'version_id : INTEGER'], ['FK', 'entry_id → entry'], ['', 'writing_mode'], ['', 'normalized_text : TEXT'], ['', 'corrected_text : TEXT'], ['', 'accepted : 0 | 1'], ['', 'created_at : TEXT']], '(processed copy)')
table('extracted_term', C.processed, 1280, 340, [['PK FK', 'version_id → processed_version'], ['PK', 'kind : name | topic'], ['PK', 'term : TEXT']])

rel('owner', 'person', 'one', 'many', 'registers')
rel('owner', 'policy', 'one', 'many', 'saves versions of')
rel('owner', 'entry', 'one', 'many', 'writes')
rel('owner', 'legacy_state', 'one', 'opt', 'has')
rel('policy', 'protocol', 'one', 'many', 'contains')
rel('person', 'protocol', 'one', 'many', 'is given')
rel('protocol', 'access_grant', 'one', 'many', 'holds')
rel('policy', 'release_rule', 'one', 'many', '')
rel('policy', 'custody_rule', 'one', 'opt', '')
rel('person', 'release_rule', 'one', 'many', '')
rel('policy', 'legacy_state', 'opt', 'many', 'frozen as')
rel('entry', 'entry_tag', 'one', 'many', 'tagged')
rel('entry', 'letter', 'one', 'opt', 'is a')
rel('person', 'letter', 'one', 'many', 'receives')
rel('entry', 'chain_link', 'one', 'opt', 'chained as')
rel('owner', 'chain_head', 'one', 'opt', '')
rel('entry', 'processed_version', 'one', 'many', 'processed into')
rel('processed_version', 'extracted_term', 'one', 'many', 'yields')
rel('person', 'custody_rule', 'one', 'many', '')

const xml = `<mxfile host="app.diagrams.net" agent="Echo Legacy engine docs"><diagram name="ERD" id="erd"><mxGraphModel dx="1600" dy="900" grid="1" gridSize="10" guides="1" tooltips="1" connect="1" arrows="1" fold="1" page="1" pageScale="1" pageWidth="1600" pageHeight="960" math="0" shadow="0"><root><mxCell id="0"/><mxCell id="1" parent="0"/>${cells.join('')}</root></mxGraphModel></diagram></mxfile>\n`
writeFileSync(out, xml)
console.log('ok')
