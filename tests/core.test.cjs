/* =====================================================================
 * core.test.cjs — 해석 규칙·항로·항차 계산 회귀 테스트
 * 실행: node --test tests/     (Node.js 18 이상, 추가 패키지 설치 불필요)
 * 앱이 실제로 쓰는 js 파일을 그대로 불러와 검사한다.
 * ===================================================================== */
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const W = path.join(__dirname, '../android/app/src/main/assets/www/js/');
// 앱과 같은 순서로 모듈을 올린다 (브라우저의 <script> 순서와 동일)
['util.js', 'data/ports.js', 'data/land.js', 'data/seagraph.js', 'data/demo.js', 'route.js', 'parsers.js', 'bridge.js', 'store.js', 'engine.js', 'brief.js']
  .forEach((f) => require(W + f));
const { Util: U, Route: R, Parsers: P, Store: S, Engine: E, Brief: BR } = globalThis.FST;
const demo = (m) => globalThis.FST_DEMO.find((d) => d.match.includes(m)).data;
const NOW = Date.UTC(2026, 10, 11, 9, 30);              // 2026-11-11 18:30 KST 로 고정
const NOW_W = Date.UTC(2026, 10, 11, 11, 14);           // Wingo 캡처 시점 (11:00 UTC 수신 + 14분)

test('Wingo 선박 페이지(2026-11-16 개편, 로그인): live 데이터로 정밀 좌표·항적·속력을 읽는다', () => {
  const NOW_L = Date.UTC(2026, 10, 16, 10, 45);
  const d = P.parseWingo(demo('wingo-marine.com/ship/v-440213000'), NOW_L);
  assert.equal(d.ok, true);
  assert.equal(d.name, 'SUNRISE SAMBU');
  assert.equal(d.imo, '9288007');
  assert.equal(d.mmsi, '440213000');
  assert.ok(Math.abs(d.lat - 37.948887) < 1e-6 && Math.abs(d.lon - 122.92149) < 1e-6);
  assert.equal(d.sog, 12);
  assert.equal(d.cog, 136);
  assert.equal(d.heading, 136);                          // live.heading 이 null 이면 지도 회전값
  assert.equal(d.posTs, Date.parse('2026-11-16T10:09:49.019Z'));
  assert.equal(d.track.length, 20);
  assert.equal(d.destText, 'Ulsan, South Korea');
  assert.equal(d.draught, 4.8);
  assert.equal(d.nearText, '65 km NE of Longyan Pt, China');
  assert.equal(R.matchPort(d.destText).id, 'ulsan');
});

test('Wingo 비로그인(위치 가림): login 오류 + 보이는 값(목적지·흘수)은 돌려준다', () => {
  const d = P.parseWingo(demo('wingo-marine.com/ship/v-999999999'), Date.UTC(2026, 10, 16, 10, 45));
  assert.equal(d.ok, false);
  assert.equal(d.error, 'login');
  assert.equal(d.partial.destText, 'Ulsan, South Korea');
  assert.equal(d.partial.draught, 4.8);
  // 속도 제한 응답
  const rl = P.parseWingo({ title: 'x', text: 'Voyage', map: '{"kind":"vessel","gated":true}', live: { status: 429, body: '' } }, Date.now());
  assert.equal(rl.error, 'ratelimit');
});

test('Wingo 검색: MMSI·IMO·선명으로 일치 선박을 고른다', () => {
  const r = P.parseWingoSearch(globalThis.FST_DEMO.filter((d) => d.match.includes('seo/search'))[1].data); // 두 번째 항목이 일반 검색(SAMBU)
  assert.equal(r.ok, true);
  assert.equal(r.list.length, 3);
  assert.equal(P.pickWingoMatch(r.list, { mmsi: '441312000', name: 'X' }).name, 'PACIFIC SAMBU');
  assert.equal(P.pickWingoMatch(r.list, { imo: '9288007', name: 'X' }).mmsi, '440213000');
  assert.equal(P.pickWingoMatch(r.list, { name: 'pacific sambu' }).imo, '9268306');
  assert.equal(P.pickWingoMatch(r.list, { name: 'NOPE' }), null);
});

test('Wingo: 정지 선박(MI LAN)과 보안 확인 화면 처리', () => {
  const d = P.parseWingo(demo('wingo-marine.com/ship/v-413378950'), NOW_W);
  assert.equal(d.ok, true);
  assert.equal(d.sog, 0.6);
  assert.equal(d.destText, 'PANJIN');
  assert.equal(d.live, false);                           // "Last seen" = 수신 끊김
  assert.ok(R.matchPort(d.destText).id === 'panjin');
  assert.equal(P.parseWingo({ title: 'Just a moment...', text: '', map: null }, NOW).error, 'challenge');
  assert.equal(P.parseWingo({ title: 'x', text: 'no coords here', map: null }, NOW).error, 'nopos');
});

test('VesselFinder 상세: 제원·항차 값을 읽고, 1도 단위 좌표는 개략값으로 표시한다', () => {
  const d = P.parseVesselFinder(demo('9288007'), NOW);
  assert.equal(d.ok, true);
  assert.equal(d.name, 'SUNRISE SAMBU');
  assert.equal(d.imo, '9288007');
  assert.equal(d.mmsi, '440213000');
  assert.equal(d.callsign, 'DSNR6');
  assert.equal(d.cog, 24.8);
  assert.equal(d.sog, 6.2);
  assert.equal(d.draught, 6.4);
  assert.equal(d.destText, 'Yeosu, Korea');
  assert.equal(d.etaTs, Date.UTC(2026, 10, 11, 22, 0));
  assert.equal(d.lastPortText, 'An Ping, Taiwan');
  assert.equal(d.atdTs, Date.UTC(2026, 10, 7, 1, 26));
  assert.equal(d.dwt, 3613);
  assert.equal(d.coarse, true);                          // 25 / 120 → 정밀 좌표 아님
  assert.equal(d.posTs, NOW - 4 * 864e5);
  assert.match(d.satNote, /12 min ago/);
});

test('VesselFinder: 보안 확인 화면과 낯선 화면은 실패로 돌려준다', () => {
  assert.equal(P.parseVesselFinder({ title: 'Just a moment...', text: '' }, NOW).error, 'challenge');
  assert.equal(P.parseVesselFinder({ title: 'x', text: 'hello' }, NOW).error, 'layout');
});

test('VesselFinder 검색: 주소의 숫자 길이로 IMO·MMSI 를 구분한다', () => {
  const r = P.parseVfSearch(demo('vessels?name='));
  assert.equal(r.list.length, 3);
  assert.equal(r.list[0].imo, '9288007');
  assert.equal(r.list[2].mmsi, '211263840');
  assert.equal(r.list[2].imo, '');
});

test('여수 도선예보: 선명 또는 호출부호로 행을 찾고 POB 를 한국 시간으로 해석한다', () => {
  const r = P.parseYsPilot(demo('yspilot'), { name: 'yc cosmos', callsign: '' });
  assert.equal(r.rows.length, 1);
  assert.equal(r.rows[0].from, 'WA-W');
  assert.equal(r.rows[0].to, 'GSP-7');
  assert.equal(r.rows[0].kind, 'B');
  assert.equal(r.rows[0].agent, '조영');
  assert.equal(r.rows[0].ts, Date.UTC(2026, 10, 12, 10, 30)); // 11/12 19:30 KST
  const byCs = P.parseYsPilot(demo('yspilot'), { name: 'OTHER', callsign: 'DSRJ2' });
  assert.equal(byCs.rows.length, 1);
  assert.equal(P.parseYsPilot(demo('yspilot'), { name: 'NO SUCH SHIP' }).rows.length, 0);
});

test('범용 해석: 여러 좌표 표기를 읽는다', () => {
  const a = P.parseGeneric('Position 33.0287° N / 126.6602° E\nSpeed 11.1 kn\nCourse 73°\nETA: 2026-11-12 06:00\nDestination: KR YOS');
  assert.ok(Math.abs(a.lat - 33.0287) < 1e-6 && Math.abs(a.lon - 126.6602) < 1e-6);
  assert.equal(a.sog, 11.1); assert.equal(a.cog, 73); assert.equal(a.destText, 'KR YOS');
  const b = P.parseGeneric("33°01'43\"N 126°39'36\"E");
  assert.ok(Math.abs(b.lat - 33.0286) < 1e-3 && Math.abs(b.lon - 126.66) < 1e-3);
  const c = P.parseGeneric('위도 33.0287\n경도 126.6602\n속력 9.5 노트');
  assert.equal(c.ok, true); assert.equal(c.sog, 9.5);
  const d = P.parseGeneric('33-01.72N 126-39.61E');
  assert.ok(Math.abs(d.lat - 33.0287) < 1e-3);
  assert.equal(P.parseGeneric('no numbers here').ok, false);
  assert.equal(P.parseGeneric('Lat 91.5 Lon 200.25').ok, false); // 범위 밖 값은 버린다
});

test('항만 찾기: AIS 목적지 표기 변형', () => {
  assert.equal(R.matchPort('Yeosu, Korea').id, 'yeosu');
  assert.equal(R.matchPort('KR YOS').id, 'yeosu');
  assert.equal(R.matchPort('CN SHA>KR USN').id, 'ulsan');
  assert.equal(R.matchPort('Gwangyang Anch., Korea').id, 'yeosu');
  assert.equal(R.matchPort('An Ping, Taiwan').id, 'anping');
  assert.equal(R.matchPort('FOR ORDER'), null);
});

test('항로: 외해 구간이 육지를 지나지 않는다', () => {
  const cases = [[[22.99, 120.15], 'yeosu'], [[37.008, 126.415], 'yeosu'], [[35.5, 129.385], 'yeosu'],
    [[30.7, 121.35], 'panjin'], [[1.26, 103.75], 'ulsan'], [[34.8428, 127.675], 'chiba'], [[22.61, 120.27], 'tianjin']];
  for (const [pos, pid] of cases) {
    const from = R.nearPort(pos, 14), to = R.portById(pid);
    const pts = R.toPort(pos, to);
    assert.ok(pts.length >= 3, pid);
    // 출발·도착 항만의 진입 구간(항내)은 빼고 외해 구간만 검사한다
    const g0 = from ? from.approach[0] : pos, g1 = to.approach[0];
    const i0 = pts.findIndex((q) => q[0] === g0[0] && q[1] === g0[1]);
    const i1 = pts.findIndex((q) => q[0] === g1[0] && q[1] === g1[1]);
    assert.ok(i1 > 0, '도착 진입점이 경로에 있어야 함: ' + pid);
    // 통항 회랑(간몬해협 등) 경유점은 여유 폭 검사 면제 구간이므로 건너뛴다
    const corrPts = new Set();
    (globalThis.FST_SEAGRAPH.corridors || []).forEach((c) => c[3].forEach((q) => corrPts.add(q[0] + ',' + q[1])));
    const inCorr = (q) => corrPts.has(q[0] + ',' + q[1]);
    for (let i = Math.max(1, i0 + 1); i <= i1; i++) {
      if (inCorr(pts[i - 1]) || inCorr(pts[i])) continue;
      assert.ok(R.seaClear(pts[i - 1], pts[i], 8), `육지 관통: ${pid} 구간 ${i} ${pts[i - 1]} → ${pts[i]}`);
    }
  }
});

test('간몬해협 회랑: 스오나다·세토 서부 항로가 규슈를 돌지 않는다', () => {
  // GOLDEN HANA 사례: 스오나다(도쿠야마 남쪽)에서 울산으로 — 간몬해협(시모노세키) 통과가 정상
  const cases = [
    [[33.746, 131.731], 'ulsan', 120, 220],   // 스오나다 → 울산
    [[35.5, 129.385], 'tokuyama', 130, 230],  // 울산 → 도쿠야마 (실제 약 170해리)
    [[34.8428, 127.675], 'tokuyama', 200, 330] // 여수 → 도쿠야마
  ];
  for (const [pos, pid, lo, hi] of cases) {
    const pts = R.toPort(pos, R.portById(pid));
    const nm = U.pathNm(pts);
    assert.ok(nm > lo && nm < hi, pid + ' 거리 ' + nm);                       // 규슈 남쪽 우회(400해리+)가 아님
    assert.ok(pts.some((q) => Math.abs(q[0] - 33.955) < 0.02 && Math.abs(q[1] - 130.945) < 0.02),
      pid + ' 경로가 간몬교 최협부를 지나야 함');
    assert.ok(Math.min.apply(null, pts.map((q) => q[0])) > 33.0, pid + ' 가 규슈 남쪽으로 내려감'); // 분고수도 우회 아님
  }
});

test('항로: 거리 수준이 상식적이다', () => {
  const nm = (pos, pid) => U.pathNm(R.toPort(pos, R.portById(pid)));
  const a = nm([22.99, 120.15], 'yeosu'); assert.ok(a > 780 && a < 950, '안핑→여수 ' + a);
  const b = nm([37.008, 126.415], 'yeosu'); assert.ok(b > 300 && b < 400, '대산→여수 ' + b);
  const c = nm([35.5, 129.385], 'yeosu'); assert.ok(c > 120 && c < 175, '울산→여수 ' + c);
});

test('항차 계산: 실측과 추정을 구분하고 ETA 우선순위를 지킨다', () => {
  S.load();
  const v = S.newVessel({ name: 'TEST SHIP', imo: '1234567' });
  v.destPortId = 'yeosu'; v.originPortId = 'anping'; v.originUser = true; // 사용자가 고른 출항지
  v.fixes.push({ t: NOW - 2 * 36e5, lat: 33.0287, lon: 126.6602, sog: 10, cog: 73, src: 'manual' });
  const vw = E.view(v, NOW);
  assert.equal(vw.fresh, 'ok');
  assert.ok(vw.dr && vw.cur.est === true);               // 2시간 지난 실측 → 현재 위치는 추정
  assert.ok(Math.abs(vw.dr.advNm - 20) < 0.01);          // 10노트 × 2시간
  assert.ok(vw.remainNm > 100 && vw.remainNm < 135);
  assert.equal(vw.eta.kind, 'calc');
  assert.ok(Math.abs(vw.eta.ts - (NOW + vw.remainNm / 10 * 36e5)) < 1000);
  assert.ok(vw.progress > 0.8 && vw.progress < 0.95);
  // 도선예보가 생기면 그것이 대표 ETA
  v.pilotRows = [{ ts: NOW + 20 * 36e5, kind: 'B', spec: '예보', from: 'WA-W', to: 'GSP-7', pob: '14:30', date: '20261112' }];
  assert.equal(E.view(v, NOW).eta.kind, 'pilot');
  // 목적지가 여수·광양이 아니면 남아 있던 도선 일정은 무시
  v.destPortId = 'ulsan';
  const vu = E.view(v, NOW);
  assert.notEqual(vu.eta && vu.eta.kind, 'pilot');
  assert.equal(vu.pilotRows.length, 0);
  assert.equal(vu.pilotNext, null);
  v.destPortId = 'yeosu';
  // 도선 예보표(3일)에 닿기엔 너무 먼 배(1000해리 초과)는 도선 일정을 쓰지 않음
  const far = S.newVessel({ name: 'FAR SHIP', imo: '7654321' });
  far.destPortId = 'yeosu'; far.originPortId = 'anping'; far.originUser = true;
  far.fixes.push({ t: NOW - 36e5, lat: 10.0, lon: 110.0, sog: 12, cog: 40, src: 'manual' });
  far.pilotRows = v.pilotRows.slice();
  const vf = E.view(far, NOW);
  assert.ok(vf.remainNm > E.PILOT_MAX_NM);
  assert.notEqual(vf.eta && vf.eta.kind, 'pilot');
  assert.equal(vf.pilotRows.length, 0);
  // 레이캔 초과 경고
  v.laycanEnd = '2026-11-11';
  assert.equal(E.view(v, NOW).laycan.level, 'late');
});

test('항차 계산: 실측이 없으면 위치를 지어내지 않는다', () => {
  const v = S.newVessel({ name: 'NO DATA' });
  const vw = E.view(v, NOW);
  assert.equal(vw.cur, null);
  assert.equal(vw.state, 'unknown');
  assert.equal(vw.eta, null);
  assert.equal(vw.future.length, 0);
  const txt = BR.briefing(vw).map((m) => m.text).join(' ');
  assert.match(txt, /확인된 위치가 없/);
});

test('브리핑: 질문 의도를 구분해 답한다', () => {
  const v = S.newVessel({ name: 'TEST SHIP', imo: '1234567' });
  v.destPortId = 'yeosu';
  v.fixes.push({ t: NOW - 30 * 6e4, lat: 33.0287, lon: 126.6602, sog: 4.2, cog: 73, src: 'manual' });
  const vw = E.view(v, NOW);
  assert.match(BR.answer('언제 도착해?', vw).text, /ETA|도착/);
  assert.match(BR.answer('왜 이렇게 느려', vw).text, /노트/);
  assert.match(BR.answer('지금 어디야', vw).text, /°N/);
  assert.match(BR.answer('ㅁㄴㅇㄹ', vw).text, /위치|ETA|속력/);  // 모르는 질문에는 물어볼 수 있는 것을 안내
});

// Date.now 를 고정해 실행 (수신 경과 시간에 따라 갈리는 판단을 날짜와 무관하게 검사하려고)
async function withNow(ts, fn) {
  const real = Date.now;
  Date.now = () => ts;
  try { return await fn(); } finally { Date.now = real; }
}
const NOW_D = Date.UTC(2026, 11, 5, 10, 30);            // 2026-12-05 19:30 KST

test('GOLDEN HANA 사례: 항적의 정박 지점으로 출항지를 잡고, 실측점은 우회 없이 잇는다 (Wingo API 항적)', async () => {
  const NOW_G = Date.UTC(2026, 10, 11, 11, 43);
  const trk = [[33.27757, 131.65543], [33.27769, 131.65561], [33.27825, 131.65584], [33.2793, 131.65515], [33.2679, 131.68169],
    [33.26767, 131.68163], [33.43892, 131.83287], [33.55421, 131.84966], [33.7464, 131.73123]];
  const end = Date.UTC(2026, 10, 11, 10, 14);
  const api = [
    { match: 'wingo-marine.com/api/public/v1/vessels/441428000/track', data: { status: 200, data: trk.map((q, i) => ({
      lat: q[0], lon: q[1], sog: 8, cog: 20, ts: new Date(end - (trk.length - i) * 2 * 36e5).toISOString() })) } },
    { match: 'wingo-marine.com/api/public/v1/vessels/441428000', data: { status: 200, data: {
      mmsi: 441428000, imo: 9473664, name: 'GOLDEN HANA', callsign: 'DSPR5', category: 'tanker', lat: 33.746395, lon: 131.73123, sog: 11.1, cog: 332,
      heading: 334, navStatus: 0, destination: 'KR USN', eta: null, positionTs: new Date(end).toISOString(), positionAccuracyM: 20, unverified: false,
      dimA: 70, dimB: 19, dimC: 7, dimD: 8, draught: 4.5 } } }];
  const saved = globalThis.FST_DEMO;
  const B = globalThis.FST.Bridge, demoWas = B.demo;
  globalThis.FST_DEMO = api;
  B.demo = true;
  try {
    await withNow(NOW_G, async () => {
      S.load();
      S.get().settings.wingoKey = 'TESTKEY';
      const v = S.newVessel({ name: 'GOLDEN HANA', imo: '9473664' });
      v.mmsi = '441428000';
      v.voyage = { lastPortText: 'Ulsan, Korea', atdTs: Date.UTC(2026, 10, 7, 23, 24) }; // VF 의 오래된 직전 항만 기록
      await E.refreshVessel(v);
      const vw = E.view(v, NOW_G);
      assert.equal(vw.origin.id, 'oita');                    // 항적상 정박 지점 = 오이타
      assert.equal(vw.originInfo.kind, 'track');
      assert.equal(vw.fix.timeAssumed, undefined);           // 최신 실측은 수신 시각이 확실한 값
      assert.equal(vw.fix.t, end);
      assert.equal(vw.fix.src, 'wingo');
      for (const q of vw.pastTrack) assert.ok(q[0] < 33.76 && q[1] > 131.6, '실측 항적이 엉뚱한 곳으로 튐: ' + q); // 스오나다 노드로 꺾이지 않음
      assert.ok(U.pathNm(vw.pastEst) < 5);                   // 울산발 274해리 추정선이 사라짐
      assert.ok(vw.progress > 0.15 && vw.progress < 0.4);
      S.get().settings.wingoKey = '';
    });
  } finally { globalThis.FST_DEMO = saved; B.demo = demoWas; }
});

test('Shiptrail 선박 응답: 위치·직전 출항항·항적을 읽고, 수신이 끊긴 배도 마지막 값을 돌려준다', () => {
  const g = P.parseShiptrailShip(demo('shiptrail.io/agents?fst=ship-441428000'), NOW_D);
  assert.equal(g.ok, true);
  assert.ok(Math.abs(g.lat - 22.537483) < 1e-6 && Math.abs(g.lon - 120.302277) < 1e-6);
  assert.equal(g.posTs, Date.parse('2026-12-05T10:18:52.000Z'));
  assert.equal(g.sog, 2.2);
  assert.equal(g.cog, 138.7);
  assert.equal(g.destText, 'OPEN SEA');
  assert.equal(g.fromText, 'Kaohsiung, Taiwan');
  assert.equal(g.fromTs, Date.parse('2026-12-05T07:12:39.000Z'));
  assert.equal(g.draught, 4.5);
  assert.equal(g.onMap, true);
  assert.equal(g.track.length, 6);
  assert.ok(g.track.every((q, i, a) => i === 0 || a[i - 1].t < q.t));            // 시간순
  const s = P.parseShiptrailShip(demo('shiptrail.io/agents?fst=ship-440213000'), NOW_D);
  assert.equal(s.ok, true);
  assert.equal(s.onMap, false);                                                   // 수신권 밖: 오래된 기록
  assert.equal(s.posTs, Date.parse('2026-11-19T05:03:00.000Z'));
  assert.equal(s.destText, 'Ulsan, South Korea');
  assert.equal(s.etaPassed, true);
  assert.equal(s.fromText, '');
  assert.equal(s.track.length, 0);
  assert.equal(P.parseShiptrailShip({ title: 'Just a moment...' }, NOW_D).error, 'challenge');
  assert.equal(P.parseShiptrailShip({ title: 'x', ship: null }, NOW_D).error, 'notfound');
  assert.equal(P.parseShiptrailShip({ title: 'x', ship: { mmsi: 1 } }, NOW_D).error, 'nopos');
  assert.equal(P.parseShiptrailShip({ title: 'x', error: 'fetch' }, NOW_D).error, 'fetch');
});

test('Shiptrail 검색: 정확히 일치한 것이 앞, 요트는 sailing 으로 분류', () => {
  const r = P.parseShiptrailSearch(demo('shiptrail.io/agents?fst=find-'));
  assert.equal(r.ok, true);
  assert.deepEqual(r.list.map((x) => x.name), ['GOLDEN HANA', 'GOLDEN HOPE', 'GOLDEN SKY HANA']);
  assert.equal(r.list[0].category, 'tanker');
  assert.equal(r.list[0].imo, '9473664');
  assert.equal(r.list[1].category, 'sailing');
  assert.equal(r.list[2].nearMatch, true);
  assert.equal(P.parseShiptrailSearch({ title: 'x', found: {} }).error, 'layout');
});

test('Wingo API 응답 해석: 위치·시각·목적지·제원을 읽고, 위치가 없거나 값이 이상하면 지어내지 않는다', () => {
  const d = P.parseWingoApiVessel(globalThis.FST_DEMO.find((x) => x.match === 'wingo-marine.com/api/public/v1/vessels/440213000').data.data, NOW_D);
  assert.equal(d.ok, true);
  assert.equal(d.lat, 31.95); assert.equal(d.lon, 124.0);
  assert.equal(d.sog, 11.2); assert.equal(d.cog, 75);
  assert.equal(d.posTs, Date.parse('2026-12-05T09:47:54.000Z'));
  assert.equal(d.destText, 'KR GWY');
  assert.equal(d.etaTs, Date.parse('2026-12-08T03:00:00.000Z'));
  assert.equal(d.draught, 4.2);
  assert.equal(d.loa, 92); assert.equal(d.beam, 14);
  assert.equal(d.accuracyM, 30);
  assert.equal(d.mmsi, '440213000'); assert.equal(d.imo, '9288007');
  assert.equal(P.parseWingoApiVessel({ lat: null, lon: null }, NOW_D).error, 'nopos');
  assert.equal(P.parseWingoApiVessel({ lat: 95, lon: 10 }, NOW_D).error, 'nopos');
  assert.equal(P.parseWingoApiVessel('x', NOW_D).error, 'badjson');
  const odd = P.parseWingoApiVessel({ lat: 10, lon: 20, cog: 511, heading: 511, draught: 0, positionTs: '2027-01-01T00:00:00Z' }, NOW_D);
  assert.equal(odd.cog, null); assert.equal(odd.heading, null); assert.equal(odd.draught, null);
  assert.equal(odd.posTs, NOW_D);                                                  // 미래 시각은 지금으로 제한
  const tr = P.parseWingoApiTrack([{ lat: 1, lon: 2, ts: '2026-12-05T02:00:00Z' }, { lat: 1, lon: 2, ts: 'bad' }, { lat: 'x', lon: 2, ts: '2026-12-05T01:00:00Z' }, { lat: 3, lon: 4, sog: 5, cog: 6, ts: '2026-12-05T01:00:00Z' }]);
  assert.equal(tr.length, 2);
  assert.equal(tr[0].lat, 3);                                                      // 시간순 정렬, 잘못된 점 제외
  assert.deepEqual(P.parseWingoApiTrack(null), []);
});

test('갱신: 수신 시각이 가장 최신인 소스가 위치와 항차 값을 차지한다 (Wingo 최신 · Shiptrail 오래됨 · VesselFinder 4일 전)', async () => {
  const B = globalThis.FST.Bridge, demoWas = B.demo;
  B.demo = true;
  try {
    await withNow(NOW_D, async () => {
      S.load();
      const st = S.get().settings;
      st.wingoKey = 'TESTKEY'; st.wingoUsed = 0;
      const v = S.newVessel({ name: 'SUNRISE SAMBU', imo: '9288007' });
      v.mmsi = '440213000';
      await E.refreshVessel(v);
      const vw = E.view(v, NOW_D);
      assert.equal(vw.fix.src, 'wingo');                                          // 가장 최신 실측
      assert.equal(vw.fix.t, Date.parse('2026-12-05T09:47:54.000Z'));
      assert.equal(v.voyage.destText, 'KR GWY');                                  // 오래된 Shiptrail(울산)·VF(여수) 값이 덮지 않는다
      assert.equal(v.voyage.etaTs, Date.parse('2026-12-08T03:00:00.000Z'));
      assert.equal(v.voyage.draught, 4.2);
      assert.equal(st.wingoUsed, 6);                                              // 상세 1 + 항적 5 (Shiptrail 항적이 없는 배만)
      assert.ok(v.fixes.some((f) => f.src === 'shiptrail'));                      // 오래된 Shiptrail 실측은 기록으로만 남는다
      assert.equal(v.src.shiptrail.ok, true);
      assert.equal(v.src.wingo.ok, true);
      assert.equal(vw.fresh, 'fresh');
      assert.equal(vw.pastGap, true);                                             // 16일 전 기록은 이번 항적 선에서 제외
      assert.ok(vw.pastTrack.length >= 2 && vw.pastTrack.every((q) => q[0] < 32.1));
      // 같은 날 두 번째 갱신: 항적은 24시간 안에 이미 받았으니 상세 1크레딧만
      await E.refreshVessel(v);
      assert.equal(st.wingoUsed, 7);
      st.wingoKey = ''; st.wingoUsed = 0;
    });
  } finally { B.demo = demoWas; }
});

test('갱신: 목적지가 여수·광양이 아니면 저장돼 있던 도선 일정을 지운다', async () => {
  const B = globalThis.FST.Bridge, demoWas = B.demo;
  B.demo = true;
  try {
    await withNow(NOW_D, async () => {
      S.load();
      const v = S.newVessel({ name: 'SUNRISE SAMBU', imo: '9288007' });
      v.mmsi = '440213000';
      v.destPortId = 'ulsan';                                                     // 사용자가 울산으로 지정
      v.pilotRows = [{ ts: NOW_D + 20 * 36e5, kind: 'B', spec: '예보', pob: '14:30', date: '20261206' }];
      await E.refreshVessel(v);
      assert.equal(v.pilotRows.length, 0);
      assert.notEqual(E.view(v, NOW_D).eta && E.view(v, NOW_D).eta.kind, 'pilot');
    });
  } finally { B.demo = demoWas; }
});

test('갱신: Wingo 키가 없거나 크레딧 소진·키 오류여도 무료 소스로 계속하고, 크레딧을 쓰지 않는다', async () => {
  const B = globalThis.FST.Bridge, demoWas = B.demo;
  B.demo = true;
  try {
    await withNow(NOW_D, async () => {
      S.load();
      const st = S.get().settings;
      st.wingoUsed = 0;
      const run = async (mmsi, key) => {
        st.wingoKey = key;
        const v = S.newVessel({ name: 'T' + mmsi });
        v.mmsi = mmsi;
        await E.refreshVessel(v);
        return v;
      };
      assert.equal((await run('441428000', '')).src.wingo.error, 'nokey');
      const gh = await run('441428000', '');
      assert.equal(gh.src.shiptrail.ok, true);                                    // 키가 없어도 Shiptrail 로 위치가 잡힌다
      assert.equal(E.view(gh, NOW_D).fix.src, 'shiptrail');
      assert.equal(E.originInfo(gh).kind, 'st');                                  // 출항지는 Shiptrail 출항 기록 (가오슝, 실제 시각)
      assert.equal(E.originInfo(gh).port.id, 'kaohsiung');
      assert.equal(E.originInfo(gh).ts, Date.parse('2026-12-05T07:12:39.000Z'));
      assert.equal((await run('999999999', 'TESTKEY')).src.wingo.error, 'credits');
      assert.equal((await run('888888888', 'BADKEY')).src.wingo.error, 'badkey');
      assert.equal(st.wingoUsed, 0);
      assert.match(globalThis.FST.Bridge.errorText('credits'), /크레딧/);
      st.wingoKey = '';
    });
  } finally { B.demo = demoWas; }
});

test('출항지: Shiptrail 출항 기록은 VF 출항 시각이 더 최근이거나 수신이 오래됐으면 쓰지 않는다', () => {
  const v = S.newVessel({ name: 'ORIGIN TEST' });
  v.fixes.push({ t: NOW_D - 36e5, lat: 22.5, lon: 120.3, sog: 5, cog: 100, src: 'shiptrail' });
  v.voyage = { stFrom: { text: 'Kaohsiung, Taiwan', ts: NOW_D - 4 * 36e5 }, stPosTs: NOW_D - 36e5 };
  assert.equal(E.originInfo(v).kind, 'st');
  assert.equal(E.originInfo(v).port.id, 'kaohsiung');
  v.voyage.lastPortText = 'Zhangjiagang, China'; v.voyage.atdTs = NOW_D - 2 * 36e5;   // VF 출항이 더 최근 → 다른 항차
  assert.equal(E.originInfo(v).kind, 'vf');
  v.voyage.lastPortText = ''; v.voyage.atdTs = null;
  v.voyage.stPosTs = NOW_D - 30 * 36e5;                                                // 다른 소스 실측이 더 최신(Shiptrail 은 30시간 전 수신)
  assert.notEqual(E.originInfo(v) && E.originInfo(v).kind, 'st');
});

test('선명 검색: Shiptrail 에서 결과가 나오면 거기서 멈추고, 못 찾으면 Wingo 공개 검색으로 넘어간다', async () => {
  const B = globalThis.FST.Bridge, demoWas = B.demo, saved = globalThis.FST_DEMO;
  B.demo = true;
  try {
    const r = await E.searchByName('GOLDEN');
    assert.equal(r.ok, true);
    assert.equal(r.src, 'shiptrail');
    assert.equal(r.list[0].name, 'GOLDEN HANA');
    globalThis.FST_DEMO = saved.filter((d) => d.match.includes('seo/search'));             // Shiptrail 응답이 없는 상황
    const r2 = await E.searchByName('SAMBU');
    assert.equal(r2.ok, true);
    assert.equal(r2.src, 'wingo');
    assert.ok(r2.list.length >= 1);
  } finally { globalThis.FST_DEMO = saved; B.demo = demoWas; }
});

test('백업 내보내기에는 API 키가 들어가지 않고, 가져와도 지금 넣어 둔 키가 유지된다', () => {
  globalThis.localStorage = { _: {}, getItem(k) { return this._[k] || null; }, setItem(k, v) { this._[k] = v; } };
  S.load();
  const st = S.get().settings;
  st.wingoKey = 'SECRET-KEY-123'; st.wingoUsed = 7;
  const txt = S.exportJson();
  assert.ok(!txt.includes('SECRET-KEY-123'));
  S.importJson(txt);
  assert.equal(S.get().settings.wingoKey, 'SECRET-KEY-123');
  assert.equal(S.get().settings.wingoUsed, 7);
  S.get().settings.wingoKey = '';
});

test('VF 직전 항만이 목적지와 같고 배가 멀리 있으면 출항지를 의심 처리한다', () => {
  const v = S.newVessel({ name: 'ROUND TRIP' });
  v.destPortId = 'ulsan';
  v.voyage = { lastPortText: 'Ulsan, Korea', atdTs: NOW - 3 * 864e5 };
  v.fixes.push({ t: NOW - 36e5, lat: 34.5, lon: 128.5, sog: 11, cog: 60, src: 'manual' });
  const vw = E.view(v, NOW);
  assert.equal(vw.originDoubt, true);
  assert.equal(vw.origin, null);
  assert.equal(vw.pastEst.length, 0);
});

test('이전 버전의 고정 출항지는 지우지 않고 예비값으로 남긴다 (갱신 전 표시용)', () => {
  globalThis.localStorage = { _: {}, getItem(k) { return this._[k] || null; }, setItem(k, v) { this._[k] = v; } };
  const old = { vessels: [{ id: 'v-1', name: 'OLD', fixes: [], src: {}, voyage: {}, originPortId: 'anping', destPortId: 'yeosu' }], selectedId: 'v-1', settings: {} };
  globalThis.localStorage.setItem('fst_state_v1', JSON.stringify(old));
  S.load();
  const v = S.vessel('v-1');
  assert.equal(v.originPortId, '');                      // 고정은 풀림
  assert.equal(v.originHint, 'anping');                  // 예비값으로 보존
  const vw = E.view(v, NOW);
  assert.equal(vw.origin.id, 'anping');
  assert.equal(vw.originInfo.kind, 'hint');
  v.voyage.lastPortText = 'Kaohsiung, Taiwan';           // 갱신으로 VF 직전 항만이 들어오면 그쪽이 우선
  assert.equal(E.view(v, NOW).origin.id, 'kaohsiung');
  S.reset();                                              // 초기 선대도 출항지 예비값을 가진다
  assert.equal(E.view(S.vessel('v-9288007'), NOW).origin.id, 'anping');
});

test('시각 유틸: 한국 시간 변환', () => {
  assert.equal(U.fmtKst(Date.UTC(2026, 10, 11, 21, 0)), '11/12(목) 06:00');
  assert.equal(U.kstYmd(Date.UTC(2026, 10, 11, 16, 0), 0), '20261112');
  assert.equal(U.kstToTs(2026, 11, 12, 19, 30), Date.UTC(2026, 10, 12, 10, 30));
});


test('목적지: 사용자 지정이 없으면 도선예보에 올라온 배는 여수·광양, 그 외는 AIS 목적지를 따른다', () => {
  S.load();
  const v = S.newVessel({ name: 'AUTO SHIP', imo: '1111111' });
  v.voyage = { destText: 'KR PTK', posTs: NOW };
  assert.equal(E.destPort(v, NOW).id, 'pyeongtaek');                              // AIS 목적지(평택)
  v.pilotRows = [{ ts: NOW + 20 * 36e5, kind: 'B', spec: '예보', pob: '14:30', date: '20261112' }];
  assert.equal(E.destPort(v, NOW).id, 'yeosu');                                   // 도선사회가 배정한 일정이 있으면 여수·광양
  v.destPortId = 'ulsan';
  assert.equal(E.destPort(v, NOW).id, 'ulsan');                                   // 사용자가 지정하면 그것이 우선
  assert.equal(E.destConflict(v).ais.id, 'pyeongtaek');                           // 지정(울산)과 AIS(평택)가 다르면 경고 대상
  S.get().vessels.push(v);
  assert.ok(E.resetDestAuto() >= 1);
  assert.equal(v.destPortId, '');
});

test('기본 선박 목록은 목적지를 지정하지 않고 AIS 를 따른다', () => {
  globalThis.localStorage = { _: {}, getItem(k) { return this._[k] || null; }, setItem(k, v) { this._[k] = v; } };
  S.load();
  S.get().vessels.forEach((x) => assert.equal(x.destPortId, '', x.name));
});

test('낡은 AIS ETA: 출항 이전이거나 3일 넘게 지난 값은 쓰지 않고 목적지·ETA 를 다른 소스 값으로 대체', () => {
  const NOWX = Date.UTC(2026, 11, 6, 9, 0);
  const v = S.newVessel({ name: 'STALE SHIP', imo: '2222222' });
  v.voyage = { destText: 'KR GWY', etaTs: Date.UTC(2026, 8, 27, 5, 0), etaKind: 'ETA', posTs: NOWX - 36e5, atdTs: Date.UTC(2026, 11, 1, 6, 20) };
  v.fixes.push({ t: NOWX - 36e5, lat: 30.489, lon: 121.76, sog: 10.6, cog: 84, src: 'wingo' });
  const vw = E.view(v, NOWX);
  assert.equal(vw.etaAis, null);                                                  // 9/27 은 대표 ETA 에 쓰지 않음
  assert.equal(vw.etaAisStale, Date.UTC(2026, 8, 27, 5, 0));                      // 화면에는 '낡은 값'으로만 알림
  assert.ok(E.etaStale({ atdTs: Date.UTC(2026, 11, 1) }, Date.UTC(2026, 11, 0, 12), NOWX));   // 출항 이전
  assert.ok(!E.etaStale({}, NOWX + 2 * 864e5, NOWX));                              // 앞으로의 ETA 는 정상
  assert.ok(!E.etaStale({}, NOWX - 864e5, NOWX));                                  // 하루 지난 ETA 는 아직 '지연'으로 표시
});

test('항해정보 합치기: 위치가 더 최신인 소스의 목적지·ETA 가 낡았으면 다른 소스의 유효한 값을 쓴다', async () => {
  await withNow(Date.UTC(2026, 11, 6, 9, 20), async () => {
    const v = S.newVessel({ name: 'SUNRISE SAMBU', imo: '9288007' });
    // Wingo: 위치는 가장 최신이지만 항해정보(KR GWY, 9/27)는 선원이 갱신하지 않은 값
    E._applyVoyage(v, { posTs: Date.UTC(2026, 11, 6, 9, 8), destText: 'KR GWY', etaTs: Date.UTC(2026, 8, 27, 5, 0), draught: 4.2, sog: 10.6, cog: 84 });
    assert.equal(v.voyage.destText || '', '');                                       // 낡은 목적지·ETA 는 함께 버린다
    assert.equal(v.voyage.etaTs || null, null);
    assert.equal(v.voyage.staleEtaTs, Date.UTC(2026, 8, 27, 5, 0));
    assert.equal(v.voyage.sog, 10.6);                                                // 속력 등은 그대로 반영
    // VesselFinder: 위치는 오래됐지만 항해정보는 유효
    E._applyVoyage(v, { posTs: Date.UTC(2026, 11, 1, 6, 20), destText: 'Pyeongtaek, Korea', etaTs: Date.UTC(2026, 11, 8, 8, 0), draught: 6.0 });
    assert.equal(v.voyage.destText, 'Pyeongtaek, Korea');
    assert.equal(v.voyage.etaTs, Date.UTC(2026, 11, 8, 8, 0));
    assert.equal(v.voyage.staleEtaTs, null);
    assert.equal(E.destPort(v, Date.now()).id, 'pyeongtaek');
  });
});

test('목적지 코드: 선원이 비표준으로 적는 KR YSU 도 여수·광양으로 읽는다', () => {
  ['KR YSU', 'KRYSU', 'YSU', 'KR YOS', 'CN DLC > KR YSU'].forEach((s) => assert.equal(R.matchPort(s).id, 'yeosu', s));
});

test('WOO GUM 사례: 출항 기록이 낡았으면 옛 출항지에서 선을 긋지 않고, 목적지까지 항로·잔여 거리는 나온다', () => {
  const now = Date.UTC(2026, 11, 27, 19, 4);
  const mk = (atd) => {
    const v = S.newVessel({ name: 'TEST TANKER', imo: '1234567' });
    v.fixes.push({ t: now - 26 * 6e4, lat: 38.25, lon: 120.9, sog: 10, cog: 110, src: 'wingo' });
    v.voyage = { destText: 'KR YSU', lastPortText: 'Incheon, Korea', atdTs: atd };
    return E.view(v, now);
  };
  const old = mk(Date.UTC(2026, 11, 19, 20, 15));         // 8일 전 출항 → 평균 1.5노트
  assert.equal(old.dest.id, 'yeosu');
  assert.ok(old.originStale && old.originStale.kn < 3);
  assert.equal(old.origin, null);
  assert.equal(old.pastEst.length, 0);
  assert.equal(old.progress, null);
  assert.ok(old.remainNm > 400 && old.remainNm < 650, String(old.remainNm));
  assert.equal(old.eta.kind, 'calc');
  const ok = mk(now - 30 * 36e5);                         // 정상 항차는 그대로
  assert.equal(ok.originStale, null);
  assert.equal(ok.origin.id, 'incheon');
});

test('실측 사이 선: 육지를 가로지르지 않고 바다로 돌아가며, 같은 강 안은 물길을 따른다', () => {
  // 산둥 반도 북쪽 → 남쪽 (직선은 반도를 관통)
  const p = R.trackPath([37.9, 120.8], [36.0, 121.0]);
  assert.ok(p.length > 2 && R.landNm(p) < 1.5, '육지 ' + R.landNm(p));
  // 한반도 서쪽 → 동쪽
  const k = R.trackPath([36.6, 125.8], [36.2, 129.8]);
  assert.ok(R.landNm(k) < 1.5, '육지 ' + R.landNm(k));
  // 바다만 지나면 그대로 직선
  assert.equal(R.trackPath([35.0, 124.0], [35.5, 124.2]).length, 2);
  // 롄윈강 → 난징: 거리만 가깝다고 내륙으로 직진하지 않는다
  const n = R.toPort([34.75, 119.45], R.portById('nanjing'));
  assert.ok(n.some((q) => q[1] > 122), '장강 하구를 거쳐야 함');
  // 난징 → 장자강: 바다로 나가지 않고 강을 따라간다
  assert.ok(R.toPort([32.15, 118.85], R.portById('zhangjiagang')).every((q) => q[1] < 121));
});

test('WOO GUM 실제 값(2026-12-28): VF 는 인천(12/19)에 멈춰 있어도 Maritime Optima 의 톈진 출항을 쓴다', () => {
  const now = Date.UTC(2026, 11, 27, 21, 5);
  const v = S.newVessel({ name: 'WOO GUM', imo: '9299226' }); v.mmsi = '440637000';
  assert.equal(P.moUrl(v), 'https://maritimeoptima.com/public/vessels/pages/imo:9299226/mmsi:440637000/WOO_GUM.html');
  const page = 'WOOGUM\nIMO 9299226\nIt left Tianjin Xingang on 27th Dec 01:34 UTC. Last AIS update received 27 Dec 2026, 20:55 UTC.\nCurrent voyage\nDeparted\n\nTianjin Xingang, cn\n\n27 Dec 2026, 01:34 UTC\nDestination\nYeosu, kr\nLast AIS update\n27 Dec 2026, 20:55 UTC\nStatus\nUnder way using engine';
  const d = P.parseMaritimeOptima({ title: 'WOOGUM', text: page }, v, now);
  assert.equal(d.fromText, 'Tianjin Xingang, cn');
  assert.equal(d.fromTs, Date.UTC(2026, 11, 27, 1, 34));
  assert.equal(d.posTs, Date.UTC(2026, 11, 27, 20, 55));
  // 블록 배치가 달라도 문장에서 읽는다 / 입항 중이면 출항 기록 없음 / 다른 배 화면은 거부
  assert.equal(P.parseMaritimeOptima({ text: 'IMO 9299226 Current voyage It left Yeosu on 26th Dec 01:44 UTC.' }, v, now).fromTs, Date.UTC(2026, 11, 26, 1, 44));
  assert.equal(P.parseMaritimeOptima({ text: 'IMO 9299226\nX is in Ulsan.\nLast AIS update\n27 Dec 2026, 21:00 UTC\nArrived 25th Dec 18:28 UTC, still in port' }, v, now).fromText, '');
  assert.equal(P.parseMaritimeOptima({ text: 'IMO 1111111 Current voyage' }, v, now).ok, false);
  v.voyage = { destText: 'KR YSU', lastPortText: 'Incheon Anch., Korea', atdTs: Date.UTC(2026, 11, 19, 20, 15), moFrom: { text: d.fromText, ts: d.fromTs } };
  v.fixes.push({ t: Date.UTC(2026, 11, 19, 20, 21), lat: 37.377, lon: 126.538, sog: 9.7, cog: 216, src: 'vf' });
  v.fixes.push({ t: Date.UTC(2026, 11, 27, 18, 38), lat: 38.25, lon: 120.9, sog: 10, cog: 110, src: 'wingo' });
  const vw = E.view(v, now);
  assert.equal(vw.origin.id, 'tianjin'); assert.equal(vw.originInfo.kind, 'mo'); assert.equal(vw.originStale, null);
  assert.equal(vw.dest.id, 'yeosu');
  assert.ok(vw.progress > 0.15 && vw.progress < 0.45, String(vw.progress));
  assert.ok(vw.pastEst.concat(vw.pastTrack).every((q) => q[1] < 121.5), '인천 쪽으로 선이 가면 안 됨');
  // 다른 소스가 더 최근 출항을 잡으면 그쪽을 쓴다
  v.voyage.atdTs = Date.UTC(2026, 11, 28, 20, 0); v.voyage.lastPortText = 'Dalian, China';
  assert.equal(E.view(v, now).origin.id, 'dalian');
});
