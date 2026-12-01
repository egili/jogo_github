const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const script = fs.readFileSync(`${__dirname}/index.html`, 'utf8').split('<script>')[1].split('</script>')[0];

function game(saved = {}) {
  const timers = [];
  const storage = { oj2000: JSON.stringify(saved) };
  const canvas = { width: 1280, height: 720, getContext: () => ({ scale() {} }), getBoundingClientRect: () => ({left:0,top:0,width:320,height:180}), addEventListener() {} };
  const context = vm.createContext({
    document: { getElementById: id => id === 'c' ? canvas : { addEventListener() {}, setAttribute() {} } },
    localStorage: {
      getItem: key => storage[key] ?? null,
      setItem: (key, value) => { storage[key] = value; }
    },
    performance: { now: () => 0 },
    requestAnimationFrame() {},
    addEventListener() {},
    setTimeout: fn => timers.push(fn)
  });
  vm.runInContext(script, context);
  return {
    run: source => vm.runInContext(source, context),
    timers,
    saved: () => JSON.parse(storage.oj2000)
  };
}

test('tickets collected during a run become spins after death', () => {
  const g = game();
  g.run('start(); tickets.push({x:ply.x+6+speed,y:ply.y+8}); update()');
  assert.equal(g.run('spins'), 1);
  assert.equal(g.run('tickets.length'), 0);
  g.run('die()');
  g.timers.forEach(fn => fn());
  assert.equal(g.run('state'), 'wheel');
  g.run('spinWheel(); spinWheel()');
  assert.equal(g.run('spins'), 0);
  assert.equal(g.run('wheelFrames'), 100);
});

test('every wheel outcome is awarded once and persisted', () => {
  for (let i = 0; i < 8; i++) {
    const g = game();
    g.run(`state='wheel'; spins=1; Math.random=()=>(${i}+.5)/8; spinWheel()`);
    g.run('for(let i=0;i<100;i++) update()');
    const saved = g.saved();
    assert.equal(g.run('wheelIndex'), i);
    assert.equal(saved.stars, i === 1 ? 10 : i === 3 ? 25 : 0);
    assert.equal(saved.inv.shield, i === 4 ? 1 : 0);
    assert.equal(saved.inv.magnet, i === 5 ? 1 : 0);
    assert.equal(saved.inv.double, i === 6 ? 1 : 0);
    g.run('update(); spinWheel()');
    assert.deepEqual(g.saved(), saved);
  }
});

test('a run without tickets skips the wheel and difficulty persists', () => {
  const g = game({ difficulty: 'facil' });
  assert.equal(g.run('save.difficulty'), 'facil');
  g.run('changeDifficulty(); start(); die()');
  g.timers.forEach(fn => fn());
  assert.equal(g.run('state'), 'over');
  assert.equal(g.saved().difficulty, 'normal');
});

test('loading does not consume shop items before starting a run', () => {
  const g = game({ inv: { shield: 1, magnet: 1, double: 1 } });
  assert.equal(g.run('save.inv.shield'), 1);
  g.run('start()');
  assert.deepEqual(g.saved().inv, { shield: 0, magnet: 0, double: 0 });
});

test('missions award stars once and reset for a new run', () => {
  const g = game();
  g.run('start(); dist=600; stars=20; checkMissions(); checkMissions()');
  assert.equal(g.saved().stars, 25);
  assert.equal(g.run('completedMissions.filter(Boolean).length'), 2);
  g.run('dist=1500; checkMissions()');
  assert.equal(g.saved().stars, 50);
  g.run('die()');
  assert.equal(g.saved().stars, 70);
  g.timers.forEach(fn => fn());
  g.run('start()');
  assert.equal(g.run('completedMissions.filter(Boolean).length'), 0);
});

test('pause freezes movement, effects and bonus timers until resumed', () => {
  const g = game();
  g.run('start(); ply.magnet=300; hold=true; togglePause()');
  const before = g.run('JSON.stringify({dist, t, magnet:ply.magnet, hold})');
  g.run('for(let i=0;i<100;i++) update()');
  assert.equal(g.run('JSON.stringify({dist, t, magnet:ply.magnet, hold})'), before);
  assert.equal(g.run('hold'), false);
  g.run('press({clientX:110,clientY:120,cancelable:false})');
  assert.equal(g.run('state'), 'paused');
  g.run('togglePause(); update()');
  assert.equal(g.run('state'), 'play');
  assert.equal(g.run('ply.magnet'), 299);
  assert.ok(g.run('dist') > 0);
});

test('mute setting is saved and restored', () => {
  const g = game();
  g.run('toggleSound()');
  assert.equal(g.saved().muted, true);
  const reloaded = game(g.saved());
  assert.equal(reloaded.run('save.muted'), true);
  reloaded.run('toggleSound()');
  assert.equal(reloaded.saved().muted, false);
});

test('achievement badges unlock and persist without repeating', () => {
  const g = game();
  g.run('start(); collect(); dist=600; checkMissions()');
  assert.deepEqual(g.saved().badges, { firstStar: true, explorer: true });
  g.run('stars=20; dist=1500; checkMissions(); checkMissions()');
  assert.deepEqual(g.saved().badges, { firstStar: true, explorer: true, merged: true });
  const reloaded = game(g.saved());
  assert.equal(reloaded.run('Object.keys(save.badges).length'), 3);
  reloaded.run('openBadges(); press({clientX:160,clientY:149,cancelable:false})');
  assert.equal(reloaded.run('state'), 'menu');
});

test('branch and pull request pins are purchased, switched and unequipped', () => {
  const g = game({ stars: 100 });
  g.run('openShop(); press({clientX:100,clientY:120,cancelable:false})');
  assert.equal(g.saved().pin, 'branch');
  assert.equal(g.saved().stars, 60);
  g.run('press({clientX:100,clientY:130,cancelable:false})');
  assert.equal(g.saved().pin, 'pull');
  assert.equal(g.saved().stars, 15);
  g.run('buy(6); buy(6)');
  assert.equal(g.saved().pin, 'none');
  assert.equal(g.saved().stars, 15);
  assert.equal(game(g.saved()).run('save.owned.pull'), 1);
});
