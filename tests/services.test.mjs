import test from 'node:test';
import assert from 'node:assert/strict';
import { generateDraft, research } from '../lib/services.js';

const state = () => ({
  customers: [{ id: 'fixture', name: '가상 고객', phone: '010-0000-0000', notes: '개인 메모', contact_permission: true, marketing_consent: false }],
  consultations: [
    { customer_id: 'fixture', date: '2026-01-15', summary: '계약', next_action: '전화' },
    { customer_id: 'fixture', date: '2026-02-15', summary: '견적 문의', next_action: '비공개 업무 메모' },
  ],
  settings: { ai_consent: true },
});
const request = { customer_id: 'fixture', purpose: 'service', consent: true };
const env = { OPENAI_API_KEY: 'test-key' };
const noNetwork = () => { throw new Error('unexpected network request'); };
test('AI sends only approved categorical facts and personalizes the result locally', async () => {
  let calls = 0;
  const fetcher = async (url, opts) => {
    ++calls;
    assert.equal(url, 'https://api.openai.com/v1/responses');
    const payload = JSON.parse(opts.body);
    assert.equal(payload.store, false);
    assert.deepEqual(JSON.parse(payload.input), { purpose: 'service', category: 'quotation', has_consultation: true });
    assert.doesNotMatch(opts.body, /fixture|가상 고객|010-0000|개인 메모|비공개 업무 메모|2026-/);
    return Response.json({ status: 'completed', output: [{ type: 'message', role: 'assistant', content: [{ type: 'output_text', text: '견적에 대해 궁금하신 점을 알려주세요.' }] }] });
  };
  const draft = await generateDraft(state(), request, env, fetcher);
  assert.equal(calls, 1);
  assert.equal(draft.mode, 'ai');
  assert.match(draft.body, /^가상 고객님/);
  assert.match(draft.reason, /2026-02-15/);
});
test('no API key, disabled workspace consent, or absent request consent uses a local template', async () => {
  const off = state();
  off.settings.ai_consent = false;
  for (const [s, r, config] of [[off, request, env], [state(), request, {}], [state(), { ...request, consent: 'true' }, env]]) {
    const draft = await generateDraft(s, r, config, noNetwork);
    assert.equal(draft.mode, 'template');
    assert.match(draft.body, /견적/);
  }
});
test('no contact or marketing opt-in blocks creation before network access', async () => {
  const s = state();
  await assert.rejects(generateDraft(s, { ...request, purpose: 'marketing' }, env, noNetwork), /광고성/);
  s.customers[0].marketing_consent = true;
  const draft = await generateDraft(s, { ...request, purpose: 'marketing' }, {}, noNetwork);
  assert.match(draft.body, /^\(광고\)/);
  assert.match(draft.body, /무료 수신거부/);
  s.customers[0].contact_permission = false;
  await assert.rejects(generateDraft(s, request, env, noNetwork), /연락/);
  await assert.rejects(generateDraft(s, { ...request, customer_id: 'missing' }, env, noNetwork), /고객/);
});
test('missing history does not invent a previous consultation', async () => {
  const s = state(); s.consultations = [];
  const draft = await generateDraft(s, request, {}, noNetwork);
  assert.doesNotMatch(draft.body, /지난|견적|계약/);
});
test('provider errors and unusable completions are never saved as successful AI drafts', async () => {
  for (const stub of [
    () => new Response('secret provider metadata', { status: 429 }),
    () => Response.json({ status: 'incomplete', output: [] }),
    () => Response.json({ status: 'completed', output: [{ type: 'message', role:'assistant', content: [{ type:'output_text', text:'99% 할인' }] }] }),
  ]) {
    await assert.rejects(generateDraft(state(), request, env, stub), err => /AI 초안/.test(err.message) && !err.message.includes('secret'));
  }
});

const today = new Date().toUTCString();
const fixtureFeed = (rows) => new Response('<rss><channel>' + rows.map(([title, url, date = today]) =>
  '<item><title><![CDATA[' + title + ']]></title><link>' + url + '</link><pubDate>' + date + '</pubDate></item>').join('') + '</channel></rss>');
test('research filters locally, deduplicates sources and rejects unsafe links and stale dates', async () => {
  const settings = { industry: '건설', topics: ['창업'] };
  const calls = [];
  const result = await research(settings, async (url) => {
    calls.push(url);
    return fixtureFeed([
      ['창업 &amp; 성장', 'https://www.yna.co.kr/view/AKR00001?tracking=1'],
      ['건설 악성 링크', 'https://www.yna.co.kr.evil.example/view/AKR002'],
      ['건설 오래된 기사', 'https://www.yna.co.kr/view/AKR00003', '2020-01-01'],
      ['금융 뉴스', 'https://www.yna.co.kr/view/AKR00004'],
    ]);
  });
  assert.deepEqual(calls, ['https://www.yna.co.kr/rss/economy.xml', 'https://www.yna.co.kr/rss/industry.xml', 'https://www.newsis.com/RSS/economy.xml', 'https://www.newsis.com/RSS/industry.xml']);
  assert.equal(result.status, 'ok');
  assert.deepEqual(result.items, [{ title: '창업 & 성장', url: 'https://www.yna.co.kr/view/AKR00001', source: '연합뉴스', date: new Date(today).toISOString() }]);
});
test('research distinguishes a temporarily unavailable source from valid zero matches', async () => {
  const settings = { industry: '뷰티', topics: [] };
  assert.equal((await research(settings, () => new Response('<html>denied</html>'))).status, 'unavailable');
  assert.equal((await research(settings, () => fixtureFeed([]))).status, 'empty');
  const partial = await research(settings, url => url.includes('economy') ? fixtureFeed([]) : new Response('', { status: 502 }));
  assert.equal(partial.status, 'partial');
  assert.deepEqual(partial.items, []);
});

test('news falls back to current headlines when no interest matches', async () => {
  const result = await research({ industry: '보험' }, () => fixtureFeed([
    ['경제 소식', 'https://www.newsis.com/view/NISX123'],
  ]));
  assert.equal(result.status, 'fallback');
  assert.equal(result.items[0].source, '뉴시스');
});

test('insurance follow-ups use the latest customer topic and recorded completion only', async () => {
  const s = state();
  const latest = s.consultations.at(-1);
  latest.summary = '자동차보험 보장 문의';
  latest.next_action = '비교 자료 준비 완료';
  assert.match((await generateDraft(s, request, env, noNetwork)).body, /자동차보험 안내 자료가 준비/);
  latest.next_action = '비교 자료 준비 완료 후 연락 예정';
  const pending = (await generateDraft(s, request, env, noNetwork)).body;
  assert.match(pending, /자동차보험 상담 건/);
  assert.doesNotMatch(pending, /준비되어|확인해서/);
});
