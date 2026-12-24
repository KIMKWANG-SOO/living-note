// Threads 텍스트 게시 스크립트 (Meta Threads API)
// 사용법:
//   node post-threads.mjs --check                 # 토큰·계정 확인만 (게시 안 함)
//   node post-threads.mjs --publish --file <경로>  # UTF-8 텍스트 파일 본문 게시 (권장)
//   node post-threads.mjs --publish --text "..."   # 텍스트 게시
//   node post-threads.mjs --check --file <경로>    # 게시 없이 읽힌 본문만 확인
// 주의: Windows PowerShell 5.1에서는 --text 본문에 큰따옴표(")가 있으면 인자가 잘린다.
//       본문은 --file 로 넘길 것. (2026-11-11 잘린 채 게시된 사고)
// 전제: E:\living-note\.env 에 THREADS_ACCESS_TOKEN 저장되어 있을 것
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const ROOT = 'E:/living-note';
const HOST = 'graph.threads.net';
const API_VERSION = 'v1.0';

const env = {};
for (const line of readFileSync(join(ROOT, '.env'), 'utf8').split(/\r?\n/)) {
	const i = line.indexOf('=');
	if (i > 0) env[line.slice(0, i).trim()] = line.slice(i + 1).trim();
}
const TOKEN = env.THREADS_ACCESS_TOKEN;
if (!TOKEN) {
	console.error('오류: .env에 THREADS_ACCESS_TOKEN이 없습니다. 아직 Threads 연동 전입니다.');
	process.exit(1);
}

const args = process.argv.slice(2);
const getArg = (name) => {
	const i = args.indexOf(name);
	return i >= 0 ? args[i + 1] : undefined;
};

// 본문 결정: --file(UTF-8 파일, 앞뒤 공백 trim) 또는 --text. 네트워크 호출 전에 검증한다.
function resolveText() {
	const hasFile = args.includes('--file');
	const hasText = args.includes('--text');
	if (hasFile && hasText) {
		console.error('오류: --file 과 --text 는 함께 쓸 수 없습니다. 하나만 지정하세요.');
		process.exit(1);
	}
	if (hasFile) {
		const file = getArg('--file');
		if (!file || file.startsWith('--')) {
			console.error('오류: --file <경로> 필요');
			process.exit(1);
		}
		let raw;
		try {
			raw = readFileSync(resolve(file), 'utf8');
		} catch (e) {
			console.error(`오류: 본문 파일을 읽을 수 없습니다: ${resolve(file)} (${e.code ?? e.message})`);
			process.exit(1);
		}
		const body = raw.replace(/^\u{FEFF}/u, '').replace(/\r\n/g, '\n').trim();
		if (!body) {
			console.error(`오류: 본문 파일이 비어 있습니다: ${resolve(file)}`);
			process.exit(1);
		}
		return body;
	}
	return hasText ? getArg('--text') : undefined;
}
const text = resolveText();

async function api(path, params = {}, method = 'GET') {
	const url = new URL(`https://${HOST}/${API_VERSION}/${path}`);
	const body = new URLSearchParams({ ...params, access_token: TOKEN });
	let res;
	if (method === 'GET') {
		for (const [k, v] of body) url.searchParams.set(k, v);
		res = await fetch(url);
	} else {
		res = await fetch(url, { method: 'POST', body });
	}
	const json = await res.json();
	if (json.error) throw new Error(`${path}: ${json.error.message} (code ${json.error.code})`);
	return json;
}

async function waitFinished(containerId) {
	for (let i = 0; i < 20; i++) {
		const st = await api(containerId, { fields: 'status,error_message' });
		if (st.status === 'FINISHED') return;
		if (st.status === 'ERROR') throw new Error(`컨테이너 처리 실패: ${st.error_message ?? containerId}`);
		await new Promise((r) => setTimeout(r, 1500));
	}
	throw new Error(`컨테이너 처리 시간 초과: ${containerId}`);
}

const me = await api('me', { fields: 'id,username' });
console.log(`계정 확인: @${me.username} (id=${me.id})`);

if (args.includes('--check')) {
	console.log('토큰 정상 — 게시 준비 완료.');
	if (text) {
		console.log(`읽힌 본문 (${text.length}자, 게시하지 않음):`);
		console.log(text);
	}
	process.exit(0);
}

if (!args.includes('--publish')) {
	console.log('아무 작업도 지정되지 않았습니다. --check 또는 --publish --file <경로> (또는 --text "...")');
	process.exit(0);
}

if (!text) {
	console.error('오류: --file <경로> 또는 --text "게시할 내용" 필요 (500자 이내 권장)');
	process.exit(1);
}

const container = await api(`${me.id}/threads`, { media_type: 'TEXT', text }, 'POST');
await waitFinished(container.id);
const published = await api(`${me.id}/threads_publish`, { creation_id: container.id }, 'POST');
console.log(`게시 완료! media_id=${published.id}`);

// 게시 직후 검증: 실제 올라간 본문이 보낸 본문과 같은 길이인지 확인한다.
// 이미 게시된 뒤이므로 조회가 실패해도 종료 코드는 0으로 둔다(재실행하면 중복 게시된다).
try {
	const posted = await api(published.id, { fields: 'text,permalink' });
	const postedText = posted.text ?? '';
	if (posted.permalink) console.log(`permalink: ${posted.permalink}`);
	if (postedText.length !== text.length) {
		console.warn(
			`경고: 게시된 본문 길이(${postedText.length}자)가 보낸 본문 길이(${text.length}자)와 다릅니다. 본문이 잘렸을 수 있으니 permalink 에서 확인하세요.`,
		);
		console.warn(`게시된 본문 끝부분: …${postedText.slice(-30)}`);
	} else {
		console.log(`본문 검증 통과: ${postedText.length}자 그대로 게시됨.`);
	}
} catch (e) {
	console.warn(`경고: 게시는 완료됐지만 본문 검증 조회에 실패했습니다 (${e.message}). 다시 게시하지 말고 계정에서 직접 확인하세요.`);
}
