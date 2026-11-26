// Temporary M4-05 chain test: open -> votes -> close -> publish
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const ROOT = 'D:/AIWORK/employee-manager';
const OUT = path.join(ROOT, '_work/m4-05-chain');
fs.mkdirSync(OUT, { recursive: true });
for (const f of fs.readdirSync(OUT)) if (/^step-\d+\.json$/.test(f)) fs.unlinkSync(path.join(OUT, f));

const BASE = 'http://127.0.0.1:3200/api/v1';
const CODE = 'EL-2026-0001';

const envText = fs.readFileSync(path.join(ROOT, 'apps/api/.env'), 'utf8');
const mm = /DATABASE_URL="mysql:\/\/([^:]+):([^@]+)@([^:]+):(\d+)\/([^"]+)"/.exec(envText);
if (!mm) throw new Error('DATABASE_URL not parsed');
const dbUser = mm[1];
const dbPass = mm[2];
const dbName = mm[5];

const seedText = fs.readFileSync(path.join(ROOT, 'apps/api/prisma/seed.ts'), 'utf8');
function seedPwd(user) {
  const re = new RegExp("username:\\s*'" + user + "',\\s*password:\\s*'([^']+)'");
  const hit = re.exec(seedText);
  if (!hit) throw new Error('seed password not found for ' + user);
  return hit[1];
}

function sql(query) {
  return execFileSync(
    'docker',
    ['exec', '-e', 'MYSQL_PWD=' + dbPass, 'em-mysql', 'mysql', '-u', dbUser, '-N', '-B', '--default-character-set=utf8mb4', dbName, '-e', query],
    { encoding: 'utf8' },
  ).trim();
}

const electionId = sql(`select id from sel_election where code='${CODE}'`).split(/\r?\n/)[0].trim();
console.log('electionId=' + electionId);

async function api(method, p, token, body) {
  const headers = {};
  if (token) headers.authorization = `Bearer ${token}`;
  let payload;
  if (body !== undefined) {
    headers['content-type'] = 'application/json';
    payload = JSON.stringify(body);
  } else if (method !== 'GET') {
    headers['content-type'] = 'application/json';
    payload = '{}';
  }
  const res = await fetch(BASE + p, { method, headers, body: payload });
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {}
  return { status: res.status, text, json };
}

const steps = [];
function record(name, res, detail, expect) {
  const biz = res.json && typeof res.json.code === 'number' ? res.json.code : null;
  let pass;
  if (expect === 'OK') {
    pass = res.status >= 200 && res.status < 300 && (biz === 0 || biz === null);
  } else {
    pass = biz === expect || res.status === expect;
  }
  const step = { step: steps.length + 1, name, http: res.status, biz, pass, expect: String(expect), detail };
  steps.push(step);
  fs.writeFileSync(path.join(OUT, `step-${String(step.step).padStart(2, '0')}.json`), res.text, 'utf8');
  console.log(`${String(step.step).padStart(2, '0')} ${pass ? 'PASS' : 'FAIL'} http=${res.status} biz=${biz} expect=${expect} ${name}`);
  return res;
}

async function login(username) {
  const r = await api('POST', '/auth/login', null, { username, password: seedPwd(username) });
  if (!(r.status >= 200 && r.status < 300)) throw new Error(`login failed ${username} http=${r.status} ${r.text.slice(0, 300)}`);
  const d = r.json.data;
  const employeeId = d.user && (d.user.employeeId ?? d.user.empId);
  console.log(`login ok: ${username} employeeId=${employeeId}`);
  return { token: d.accessToken, employeeId, username };
}

const admin = await login('admin');
const worker = await login('worker01');
const leader = await login('leader01');
const hr = await login('hr01');

// 1 precheck
let r = await api('GET', `/elections/${electionId}/scoring`, admin.token);
record('GET /scoring (admin precheck)', r, `status=${r.json.data.status} eligible=${r.json.data.eligibleCount} voters=${r.json.data.voterCount} voted=${r.json.data.votedCount}`, 'OK');

// 2 open
r = await api('POST', `/elections/${electionId}/open`, admin.token);
record('POST /open (admin)', r, `status=${r.json.data.status} voteStartAt=${r.json.data.voteStartAt} voteEndAt=${r.json.data.voteEndAt}`, 'OK');

// 3 open again
r = await api('POST', `/elections/${electionId}/open`, admin.token);
record('POST /open again (expect ELECT_STATUS_INVALID)', r, `http=${r.status} msg=${r.json?.message ?? ''}`, 5003);

// 4 worker board
r = await api('GET', `/elections/${electionId}/vote-board`, worker.token);
const cands = r.json.data.candidates;
const candOf = {};
for (const c of cands) candOf[c.employeeNo] = c;
fs.writeFileSync(path.join(OUT, 'candidates-worker01-view.json'), JSON.stringify(cands, null, 2), 'utf8');
record('GET /vote-board (worker01)', r, `candidateCount=${r.json.data.candidateCount} votingOpen=${r.json.data.votingOpen} participationRate=${r.json.data.participationRate} candidates=${cands.map((c) => c.employeeNo + '/' + c.name).join(',')}`, 'OK');

// 5 self vote
const selfId = worker.employeeId || (candOf['NV0001'] && candOf['NV0001'].employeeId);
r = await api('POST', `/elections/${electionId}/votes`, worker.token, { candidateEmployeeId: selfId, choice: 'APPROVE' });
record('POST /votes worker01 -> self (expect ELECT_VOTE_SELF)', r, `http=${r.status} msg=${r.json?.message ?? ''}`, 5011);

// 6 votes
const t10 = candOf['NV0010'].employeeId;
const t11 = candOf['NV0011'].employeeId;
r = await api('POST', `/elections/${electionId}/votes`, worker.token, { candidateEmployeeId: t10, choice: 'APPROVE', comment: 'm4-05 chain test' });
record('POST /votes worker01 -> NV0010 APPROVE', r, `myVotedCount=${r.json.data.myVotedCount} choice=${r.json.data.choice}`, 'OK');

r = await api('POST', `/elections/${electionId}/votes`, worker.token, { candidateEmployeeId: t11, choice: 'APPROVE' });
record('POST /votes worker01 -> NV0011 APPROVE', r, `myVotedCount=${r.json.data.myVotedCount}`, 'OK');

r = await api('POST', `/elections/${electionId}/votes`, leader.token, { candidateEmployeeId: t10, choice: 'REJECT', comment: 'chain test reject' });
record('POST /votes leader01 -> NV0010 REJECT', r, `myVotedCount=${r.json.data.myVotedCount}`, 'OK');

r = await api('POST', `/elections/${electionId}/votes`, hr.token, { candidateEmployeeId: t10, choice: 'APPROVE' });
record('POST /votes hr01 -> NV0010 APPROVE', r, `myVotedCount=${r.json.data.myVotedCount}`, 'OK');

// 10 change vote (upsert)
r = await api('POST', `/elections/${electionId}/votes`, worker.token, { candidateEmployeeId: t11, choice: 'ABSTAIN' });
record('POST /votes worker01 -> NV0011 ABSTAIN (update)', r, `myVotedCount=${r.json.data.myVotedCount} choice=${r.json.data.choice}`, 'OK');

// 11 board after votes
r = await api('GET', `/elections/${electionId}/vote-board`, worker.token);
record('GET /vote-board after votes (worker01)', r, `participationRate=${r.json.data.participationRate} myVotedCount=${r.json.data.myVotedCount} votingOpen=${r.json.data.votingOpen} myChoices=${r.json.data.candidates.filter((c) => c.myChoice).map((c) => c.employeeNo + '=' + c.myChoice).join(',')}`, 'OK');

// 12 result before close
r = await api('GET', `/elections/${electionId}/result`, admin.token);
record('GET /result before close (expect ELECT_RESULT_NOT_CLOSED)', r, `http=${r.status} msg=${r.json?.message ?? ''}`, 5013);

// 13 close
r = await api('POST', `/elections/${electionId}/close`, admin.token);
const d13 = r.json.data;
const rows13 = d13.rows || [];
record('POST /close (admin)', r, `status=${d13.status} rows=${rows13.length} voterCount=${d13.voterCount} votedCount=${d13.votedCount} voteCount=${d13.voteCount} elected=${rows13.filter((x) => x.elected).map((x) => x.employeeNo + '(' + x.finalScore + ')').join(',')} skipped=${rows13.filter((x) => x.termLimitSkipped).map((x) => x.employeeNo).join(',')}`, 'OK');

// 14 close again
r = await api('POST', `/elections/${electionId}/close`, admin.token);
record('POST /close again (expect ELECT_STATUS_INVALID)', r, `http=${r.status} msg=${r.json?.message ?? ''}`, 5003);

// 15 publish
r = await api('POST', `/elections/${electionId}/publish`, admin.token, { publishDays: 5 });
const d15 = r.json.data;
const terms15 = d15.terms || [];
record('POST /publish (admin publishDays=5)', r, `status=${d15.status} publishStartAt=${d15.publishStartAt} publishEndAt=${d15.publishEndAt} terms=${terms15.length} ${terms15.map((t) => t.employeeNo + ':term' + t.termNo + ':' + t.startDate + '~' + t.endDate).join(' | ')}`, 'OK');

// 16 result after publish
r = await api('GET', `/elections/${electionId}/result`, admin.token);
record('GET /result after publish (admin)', r, `status=${r.json.data.status} publishing=${r.json.data.publishing} rows=${r.json.data.rows.length} terms=${r.json.data.terms.length}`, 'OK');

// 17 terms
r = await api('GET', '/elections/terms?page=1&pageSize=20', admin.token);
record('GET /elections/terms (admin)', r, `total=${r.json.data.total} rows=${(r.json.data.rows || []).map((t) => t.employeeNo + ':term' + t.termNo + ':' + t.startDate + '~' + t.endDate + ':' + t.status).join(' | ')}`, 'OK');

// 18 board after close
r = await api('GET', `/elections/${electionId}/vote-board`, worker.token);
record('GET /vote-board after close (worker01)', r, `votingOpen=${r.json.data.votingOpen} status=${r.json.data.status} myVotedCount=${r.json.data.myVotedCount}`, 'OK');

// 19 vote after close
r = await api('POST', `/elections/${electionId}/votes`, worker.token, { candidateEmployeeId: t10, choice: 'APPROVE' });
record('POST /votes after close (expect ELECT_VOTE_WINDOW_CLOSED)', r, `http=${r.status} msg=${r.json?.message ?? ''}`, 5010);

// 20 objections
r = await api('GET', `/elections/${electionId}/objections`, admin.token);
record('GET /objections (admin)', r, `total=${r.json.data.total}`, 'OK');

// 21 csv export
const csvRes = await fetch(BASE + `/elections/${electionId}/result/export`, { headers: { authorization: `Bearer ${admin.token}` } });
const buf = Buffer.from(await csvRes.arrayBuffer());
fs.writeFileSync(path.join(OUT, 'result-export.csv'), buf);
const bom = buf.length >= 3 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf;
const csvText = buf.toString('utf8');
const csvLines = csvText.split(/\r?\n/).filter((l) => l.length > 0);
steps.push({
  step: steps.length + 1,
  name: 'GET /result/export (admin)',
  http: csvRes.status,
  biz: 0,
  pass: csvRes.status === 200 && bom,
  expect: 'OK+bom',
  detail: `bytes=${buf.length} bom=${bom} lines=${csvLines.length} header=${csvLines[0]}`,
});
console.log(`${String(steps.length).padStart(2, '0')} ${steps[steps.length - 1].pass ? 'PASS' : 'FAIL'} http=${csvRes.status} export bytes=${buf.length} bom=${bom} lines=${csvLines.length}`);

fs.writeFileSync(path.join(OUT, 'chain-result.json'), JSON.stringify({ electionId, ranAt: new Date().toISOString(), steps }, null, 2), 'utf8');
const fails = steps.filter((s) => !s.pass);
console.log(`\n=== ${steps.length} steps, ${steps.length - fails.length} PASS, ${fails.length} FAIL ===`);
for (const f of fails) console.log('FAIL: ' + f.name + ' http=' + f.http + ' biz=' + f.biz);
