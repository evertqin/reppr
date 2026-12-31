// Run with an isolated Playwright installation on NODE_PATH; never uses the owner's browser profile.
const { chromium } = require('playwright');
const fs = require('node:fs'),
  path = require('node:path'),
  assert = require('node:assert/strict');
(async () => {
  const server = await (
    await import('vite')
  ).preview({ preview: { host: '127.0.0.1', port: 4196, strictPort: true } });
  let browser;
  const dir = path.resolve('work/reppr-tv/web/editor');
  fs.mkdirSync(dir, { recursive: true });
  try {
    browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--disable-gpu'] });
    const url = 'http://127.0.0.1:4196/reppr/';
    async function context(tv) {
      const ctx = await browser.newContext({ viewport: { width: 1920, height: 1080 } }),
        p = await ctx.newPage();
      p.setDefaultTimeout(6000);
      await p.goto(url);
      await p.evaluate(async (tv) => {
        await navigator.serviceWorker.ready;
        localStorage.setItem(
          'reppr:settings:v2',
          JSON.stringify({
            state: { tvMode: tv, beepsEnabled: false, ttsEnabled: false },
            version: 0,
          }),
        );
        localStorage.setItem(
          'reppr:program:v1',
          JSON.stringify({
            state: {
              activeProgramId: 'arm-focus-12w-v1',
              logs: [{ id: 'legacy', dayId: 'day-2', exercises: [] }],
              sessionCursor: 7,
              selectedDayId: null,
            },
            version: 0,
          }),
        );
      }, tv);
      await p.reload();
      return { ctx, p };
    }
    const { p: a } = await context(false),
      { ctx, p: b } = await context(true);
    const requests = [];
    b.on('request', (r) => requests.push(r.url()));
    const btn = (p, name) => p.getByRole('button', { name, exact: true }).first();
    const shot = (p, n) => p.screenshot({ path: path.join(dir, n + '.png') });
    await btn(a, 'Edit program').click();
    await a.getByLabel('Revision name').fill('W test plan');
    await a.getByLabel('Rest seconds').first().fill('180');
    await a.getByLabel('Starting lb').first().fill('35');
    await btn(a, 'Move down').first().click();
    await shot(a, 'editor');
    await btn(a, 'Save new revision').click();
    await btn(a, 'Edit program').click();
    const download = a.waitForEvent('download');
    await btn(a, 'Export template JSON').click();
    const exportFile = path.join(dir, 'roundtrip.json');
    await (await download).saveAs(exportFile);
    await btn(a, 'Copy transfer link').click();
    const link = await a.getByLabel('Transfer link', { exact: true }).inputValue();
    assert(link.startsWith(url + '#/program/import?plan='));
    const expected = JSON.parse(fs.readFileSync(exportFile));
    assert.equal(expected.days[0].exercises[1].startWeightLb, 35);
    await b.goto(url + '#/program/editor');
    await b.waitForFunction(() => document.activeElement.innerText === 'Cancel and return');
    for (let n = 0; n < 45; n++) {
      if (
        await b
          .getByLabel('Sets', { exact: true })
          .first()
          .evaluate((el) => document.activeElement === el)
      )
        break;
      await b.keyboard.press('ArrowDown');
    }
    const sets = b.getByLabel('Sets', { exact: true }).first();
    assert(await sets.evaluate((el) => document.activeElement === el));
    const initial = Number(await sets.inputValue());
    await b.keyboard.press('ArrowRight');
    assert.equal(Number(await sets.inputValue()), initial + 1);
    assert(
      (await b.getByRole('region', { name: 'Day preview' }).innerText()).includes(
        String(initial + 1),
      ),
    );
    await btn(b, 'Cancel and return').click();
    await b.goto(url + '#/program/editor');
    await b.getByLabel('Import program JSON').setInputFiles(exportFile);
    await b.getByRole('heading', { name: 'Import preview' }).waitFor();
    await btn(b, 'Cancel import').click();
    await b.goto(link);
    await b.getByRole('heading', { name: 'Import preview' }).waitFor();
    await b.waitForFunction(() => document.activeElement.innerText === 'Import and activate');
    assert.equal(await b.evaluate(() => localStorage.getItem('reppr:program-editions:v1')), null);
    await b.keyboard.press('Enter');
    await btn(b, 'Start workout').waitFor();
    assert(!b.url().includes('plan='));
    const read = (p, k) => p.evaluate((k) => JSON.parse(localStorage.getItem(k))?.state, k);
    const ed = await read(b, 'reppr:program-editions:v1');
    assert.deepEqual(ed.versions[0], expected);
    await btn(b, 'Mode · Follow along').click();
    await btn(b, 'Start workout').focus();
    await b.keyboard.press('Enter');
    await btn(b, 'Start').waitFor();
    await shot(b, 'player');
    await b.keyboard.press('Enter');
    await b.waitForFunction(() => document.activeElement.innerText?.startsWith('Log '));
    async function remote(target) {
      for (let n = 0; n < 80; n++) {
        if (await target.evaluate((el) => document.activeElement === el)) {
          await b.keyboard.press('Enter');
          return;
        }
        await b.keyboard.press('ArrowDown');
      }
      throw Error('Remote focus did not reach ' + (await target.innerText()));
    }
    await remote(btn(b, 'Skip set'));
    for (let i = 0; i < 100; i++) {
      if (await b.getByRole('heading', { name: 'Workout complete' }).count()) break;
      if (await btn(b, 'Skip rest').count()) {
        await remote(btn(b, 'Skip rest'));
        continue;
      }
      const log = b.getByRole('button', { name: /^Log / }).first();
      await remote(log);
    }
    await b.getByRole('heading', { name: 'Workout complete' }).waitFor();
    await btn(b, 'Home').click();
    await b.reload();
    const state = await read(b, 'reppr:program:v1');
    assert.equal(state.sessionCursor, 7);
    assert.equal(state.logs[0].id, 'legacy');
    assert.equal(state.armLogs.length, 1);
    assert.equal(state.armLogs[0].edition, ed.active);
    assert(state.armLogs[0].exercises.some((e) => e.skippedSetIndexes.length));
    await ctx.setOffline(true);
    await b.reload();
    await btn(b, 'Start workout').waitFor();
    assert((await b.locator('.program-today').innerText()).includes('Day 2'));
    await ctx.setOffline(false);
    await b.goto(url + '#/program/import?plan=invalid');
    await b.getByRole('alert').waitFor();
    assert.deepEqual(await read(b, 'reppr:program-editions:v1'), ed);
    await btn(b, 'Cancel import').click();
    await btn(b, 'Activate 12-Week Arm Focus · r1').click();
    await btn(b, 'Start workout').click();
    await btn(b, 'Start').waitFor();
    await b.getByRole('link', { name: 'Quick Workout' }).click();
    await btn(b, 'Generate plan').click();
    await btn(b, 'Start workout').waitFor();
    assert(requests.every((x) => !x.includes('plan=')));
    fs.writeFileSync(
      path.join(dir, 'remote.md'),
      [
        '# Local W: PASS',
        'Chrome ' + browser.version() + '; two isolated 1920x1080 contexts; headless, no GPU.',
        'Edited order, weight, rest; exported JSON and hash link; previewed and accepted via focused Enter; identical imported definition; duplicate-free single completed session pinned to edition with one skipped set; preserved legacy log and cursor; offline reload to day 2; invalid import untouched; starter and Quick Workout still start. No template in requested network URLs.',
        'Physical Hisense browser not exercised; no publishing.',
      ].join('\n'),
    );
    console.log('PASS: local scenario W');
  } finally {
    await browser?.close();
    await new Promise((r) => server.httpServer.close(r));
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
