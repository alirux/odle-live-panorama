const {test}=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const fs=require('node:fs');
const path=require('node:path');
const M=require('../assets/photo-life-model.js');
const S=require('../assets/photo-seasons.js');
function renderer(search='') {
  const scope=vm.createContext({window:{PhotoLifeModel:M,PhotoSeasons:S},Image:class{},location:{search},URLSearchParams});
  vm.runInContext(fs.readFileSync(path.join(__dirname,'../assets/photo-visitors.js'),'utf8'),scope);
  const r=scope.window.photoVisitors;
  r.assets=Object.fromEntries(['nebbia','keepers','deer','helicopter','paraglider'].map(id=>[id,{width:1,height:1}]));
  const drawn=[];r.sprite=(_ctx,id)=>{drawn.push(id);return true;};
  const ctx=new Proxy({}, {get:()=>()=>{}});
  const life={w:1672,h:941,hotspots:[],shadow(){}};
  const rect={x:0,y:0,scale:1};
  const scene={clipSky(){},isSky(){return true;}};
  return {r,drawn,ctx,life,rect,scene};
}
test('aircraft fly separately, leave gaps and stay absent at night',()=>{
  const {r,drawn,ctx,life,rect,scene}=renderer();
  const options={language:'it',animationTime:0};
  r.flights(life,ctx,scene,rect,{sunAltitude:30},options);
  assert.deepEqual(drawn,[]);
  for (let seconds=0;seconds<600;seconds++) {
    drawn.length=0;
    r.flights(life,ctx,scene,rect,{sunAltitude:30},{...options,animationTime:seconds*1000});
    assert.ok(drawn.length<=1);
  }
  drawn.length=0;
  r.flights(life,ctx,scene,rect,{sunAltitude:30},{...options,animationTime:50000});
  assert.deepEqual(drawn,['helicopter']);
  drawn.length=0;
  r.flights(life,ctx,scene,rect,{sunAltitude:30},{...options,animationTime:200000});
  assert.deepEqual(drawn,['paraglider']);
  drawn.length=0;
  r.flights(life,ctx,scene,rect,{sunAltitude:-8},{...options,animationTime:50000});
  assert.deepEqual(drawn,[]);
});
test('woodland pair appears near sunrise and sunset; keepers follow opening hours',()=>{
  const {r,drawn,ctx,life,rect}=renderer();
  const options={language:'it',hour:12,sunriseHour:7,sunsetHour:19};
  r.ground(life,ctx,rect,{sunAltitude:30},options,M.hutSchedule(12,7,19));
  assert.deepEqual(drawn,['keepers','nebbia']);
  drawn.length=0;
  r.ground(life,ctx,rect,{sunAltitude:6},{...options,hour:18.5},M.hutSchedule(18.5,7,19));
  assert.deepEqual(drawn,['keepers','nebbia','deer']);
  drawn.length=0;
  r.ground(life,ctx,rect,{sunAltitude:-20},{...options,hour:23},M.hutSchedule(23,7,19));
  assert.deepEqual(drawn,[]);
});

test('flight preview starts mid-flight and continues along the route',()=>{
  const {r,ctx,life,rect,scene}=renderer('?flightPreview=helicopter');
  const positions=[];
  r.sprite=(_ctx,id,x)=>{positions.push({id,x});return true;};
  r.flights(life,ctx,scene,rect,{sunAltitude:30},{language:'it',animationTime:0});
  r.flights(life,ctx,scene,rect,{sunAltitude:30},{language:'it',animationTime:10000});
  assert.equal(positions.length,2);
  assert.equal(positions[0].id,'helicopter');
  assert.ok(positions[1].x>positions[0].x);
});

test('winter keepers replace summer clothing and retain their accessible target',()=>{
  const {r,drawn,ctx,life,rect}=renderer();
  r.assets['keepers-winter']={width:1,height:1};
  r.ground(life,ctx,rect,{sunAltitude:30},{language:'it',hour:12,sunriseHour:7,sunsetHour:19,season:{clothing:1}},M.hutSchedule(12,7,19));
  assert.deepEqual(drawn,['keepers-winter','nebbia']);
  assert.ok(life.hotspots.some(p=>p.id==='keepers'));
});


test('snowfall suppresses both aircraft and their hotspots until the weather clears',()=>{
  for (const aircraft of ['helicopter','paraglider']) for (const reducedMotion of [false,true]) {
    const {r,drawn,ctx,life,rect,scene}=renderer('?flightPreview='+aircraft);
    const options={language:'it',animationTime:0,season:S.at({year:2026,month:12,day:15}),reducedMotion};
    r.flights(life,ctx,scene,rect,{sunAltitude:30},{...options,simMs:60000});
    assert.deepEqual(drawn,[]);
    assert.equal(life.hotspots.length,0);
    r.flights(life,ctx,scene,rect,{sunAltitude:30},{...options,simMs:500000});
    assert.deepEqual(drawn,[aircraft]);
    assert.ok(life.hotspots.some(p=>p.id===aircraft));
  }
});

test('keepers and dog shelter during snowfall and return when it stops',()=>{
  for (const reducedMotion of [false,true]) {
    const {r,drawn,ctx,life,rect}=renderer();
    r.assets['keepers-winter']={width:1,height:1};
    const options={language:'it',hour:12,sunriseHour:7,sunsetHour:19,
      season:S.at({year:2026,month:12,day:15}),reducedMotion};
    const schedule=M.hutSchedule(12,7,19);
    r.ground(life,ctx,rect,{sunAltitude:30},{...options,simMs:60000},schedule);
    assert.deepEqual(drawn,[]);
    assert.equal(life.hotspots.length,0);
    r.ground(life,ctx,rect,{sunAltitude:30},{...options,simMs:500000},schedule);
    assert.deepEqual(drawn,['keepers-winter','nebbia']);
    assert.ok(life.hotspots.some(p=>p.id==='keepers'));
    assert.ok(life.hotspots.some(p=>p.id==='nebbia'));
  }
});

test('sled follows winter coverage and stays outside during snowfall and at night',()=>{
  const {r,ctx,life,rect}=renderer();
  r.assets.sled={image:{width:100,height:200},left:0,top:0,width:100,height:200};
  life.assets={};
  let tints=0,draws=0;
  life.tinted=()=>{tints++;return {width:100,height:200};};
  const canvas={save(){},restore(){},globalAlpha:1,drawImage(){draws++;}};
  r.drawSled(life,canvas,{sunAltitude:30},{amount:0,snow:0});
  assert.equal(draws,0);
  for(const altitude of [30,-20])r.drawSled(life,canvas,{sunAltitude:altitude},{amount:1,snow:1});
  assert.equal(draws,2);
  assert.equal(tints,2);
  let sledDuringSnow=false;
  r.drawSled=()=>{sledDuringSnow=true;};
  r.ground(life,ctx,rect,{sunAltitude:30},{language:'it',hour:12,sunriseHour:7,sunsetHour:19,
    season:S.at({year:2026,month:12,day:15}),simMs:60000},M.hutSchedule(12,7,19));
  assert.ok(sledDuringSnow);
});

test('the keepers tooltip joins Albert and Benedikta with a Tyrolean heart',()=>{
  const {r,ctx,life,rect}=renderer();
  r.ground(life,ctx,rect,{sunAltitude:30},{language:'it',hour:12,sunriseHour:7,sunsetHour:19,
    season:S.at({year:2026,month:7,day:15}),simMs:60000},M.hutSchedule(12,7,19));
  const keepers=life.hotspots.find(p=>p.id==='keepers');
  assert.equal(keepers.name,'Albert e Benedikta');
  assert.deepEqual(JSON.parse(JSON.stringify(keepers.title)),['Albert',{badge:'tyrolean-heart'},'Benedikta']);
  assert.equal(life.hotspots.find(p=>p.id==='nebbia').title,undefined);
});

test('Anna changes activity with the season and sits below Nebbia between the cows',()=>{
  const {r,ctx,life,rect}=renderer();
  life.assets={};life.tinted=()=>({});
  for(const name of ['anna-summer','anna-winter'])r.assets[name]={image:{},width:100,height:95};
  const sprites=[];r.sprite=(_ctx,name,x,y,width,alpha)=>sprites.push({name,x,y,width,alpha});
  const options={language:'it',simMs:500000};
  for(const [clothing,expected] of [[0,'anna-summer'],[1,'anna-winter']]){
    sprites.length=0;life.hotspots=[];
    r.drawAnna(life,ctx,rect,{sunAltitude:30},{...options,season:{clothing,amount:clothing,snow:clothing}},{shuttersOpen:true});
    assert.deepEqual(sprites.map(p=>p.name),[expected]);
    assert.ok(sprites[0].y>683);
    assert.ok(sprites[0].x>1164 && sprites[0].x<1296);
    assert.ok(sprites[0].width>=30);
    assert.equal(life.hotspots[0].name,'Anna');
    assert.equal(life.hotspots[0].id,'anna');
    assert.equal(life.hotspots[0].rows.length,0);
  }
  sprites.length=0;life.hotspots=[];
  r.drawAnna(life,ctx,rect,{sunAltitude:30},{...options,season:{clothing:.5}},{shuttersOpen:true});
  assert.deepEqual(sprites.map(p=>p.alpha),[.5,.5]);
  assert.equal(life.hotspots.length,1);
});

test('Anna is absent at night and during snowfall, including with reduced motion',()=>{
  const {r,ctx,life,rect,drawn}=renderer();
  life.assets={};life.tinted=()=>({});
  r.assets['anna-winter']={image:{},width:100,height:95};
  const options={language:'it',season:S.at({year:2026,month:12,day:15})};
  for(const reducedMotion of [false,true]){
    r.drawAnna(life,ctx,rect,{sunAltitude:30},{...options,reducedMotion,simMs:60000},{shuttersOpen:true});
    r.drawAnna(life,ctx,rect,{sunAltitude:-20},{...options,reducedMotion,simMs:500000},{shuttersOpen:true});
    r.drawAnna(life,ctx,rect,{sunAltitude:30},{...options,reducedMotion,simMs:500000},{shuttersOpen:false});
  }
  assert.deepEqual(drawn,[]);
  assert.equal(life.hotspots.length,0);
});

test('Anna keeps her accessible name with a photographic edelweiss in her title',()=>{
  const {r,ctx,life,rect}=renderer();
  life.assets={};life.tinted=()=>({});
  for(const name of ['anna-summer','anna-winter'])r.assets[name]={image:{},width:100,height:95};
  for(const clothing of [0,1]){
    life.hotspots=[];
    r.drawAnna(life,ctx,rect,{sunAltitude:30},{simMs:500000,season:{clothing,amount:clothing,snow:clothing}},{shuttersOpen:true});
    assert.equal(life.hotspots[0].name,'Anna');
    assert.deepEqual(JSON.parse(JSON.stringify(life.hotspots[0].title)),['Anna',{badge:'edelweiss'}]);
  }
});

function santaRenderer(search='') {
  const requests = [];
  const scope = vm.createContext({
    window: { PhotoLifeModel: M, PhotoSeasons: S },
    Image: class { set src(v) { requests.push(v); } },
    location: { search },
    URLSearchParams
  });
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../assets/photo-visitors.js'), 'utf8'), scope);
  const r = scope.window.photoVisitors;
  r.assets.santa = { image: { width: 768, height: 1540 }, width: 768, height: 308 };
  const draws = [];
  const ctx = new Proxy({}, {
    get(_target, prop) {
      if (prop === 'drawImage') return (...args) => draws.push(args);
      if (prop === 'createRadialGradient') return () => ({ addColorStop() {} });
      return () => {};
    }
  });
  const life = {
    w: 1672, h: 941, hotspots: [], assets: {}, shadow() {},
    tinted(_name) { return { width: 768, height: 1540 }; }
  };
  const rect = { x: 0, y: 0, scale: 1 };
  const scene = { clipSky() {}, isSky() { return true; } };
  return { r, draws, requests, ctx, life, rect, scene };
}

test('Santa sleigh is lazy-loaded only on Christmas Eve night or in preview', () => {
  const { r, requests, ctx, life, rect, scene } = santaRenderer();
  delete r.assets.santa;
  const night = (month, day, hour) => ({ language: 'it', animationTime: 50000, simMs: 500000,
    season: S.at({ year: 2026, month, day, hour }), hour, sunriseHour: 8, sunsetHour: 16.5 });
  r.flights(life, ctx, scene, rect, { sunAltitude: -20 }, night(7, 15, 22));
  r.flights(life, ctx, scene, rect, { sunAltitude: -20 }, night(12, 15, 22));
  r.flights(life, ctx, scene, rect, { sunAltitude: 10 }, night(12, 24, 12));
  assert.ok(!requests.includes('assets/photo/santa-sleigh.webp'));
  r.flights(life, ctx, scene, rect, { sunAltitude: -20 }, night(12, 24, 22));
  assert.ok(requests.includes('assets/photo/santa-sleigh.webp'));
});

test('Santa flies from sunset on Christmas Eve until the gifts appear at sunrise, never in snowfall or accelerated time', () => {
  const at = (month, day, hour, extra = {}) => ({ language: 'it', simMs: 500000,
    season: S.at({ year: month === 1 ? 2027 : 2026, month, day, hour }), hour, sunriseHour: 8, sunsetHour: 16.5, ...extra });
  // A page opened with these conditions: the clock origin, then a frame at ms.
  const fresh = (options, ms) => {
    const { r, draws, ctx, life, rect, scene } = santaRenderer();
    r.flights(life, ctx, scene, rect, { sunAltitude: -20 }, { ...options, animationTime: 0 });
    draws.length = 0; life.hotspots.length = 0;
    r.flights(life, ctx, scene, rect, { sunAltitude: -20 }, { ...options, animationTime: ms });
    return { count: draws.length, hotspots: life.hotspots, r };
  };
  const { r, draws, ctx, life, rect, scene } = santaRenderer();
  const fly = (options, ms) => { draws.length = 0; life.hotspots.length = 0;
    r.flights(life, ctx, scene, rect, { sunAltitude: -20 }, { ...options, animationTime: ms }); return draws.length; };
  // Clock origin, then the quiet gap before the crossing (20 s into each 120 s cycle).
  assert.equal(fly(at(12, 24, 22), 0), 0);
  assert.ok(fly(at(12, 24, 22), 40000) >= 1);
  assert.equal(life.hotspots[0].id, 'santa');
  assert.equal(life.hotspots[0].name, 'Babbo Natale');
  assert.equal(fly(at(12, 24, 22), 100000), 0);
  // Every two minutes.
  assert.ok(fly(at(12, 24, 22), 160000) >= 1);
  // From sunset on the 24th (16:30 here) until sunrise on the 25th (08:00).
  assert.equal(fresh(at(12, 24, 16.4), 40000).count, 0);
  assert.ok(fresh(at(12, 24, 16.6), 40000).count >= 1);
  assert.ok(fresh(at(12, 25, 7.9), 40000).count >= 1);
  assert.equal(fresh(at(12, 25, 8.1), 40000).count, 0);
  // Never on other nights.
  for (const [m, d] of [[12, 7], [12, 15], [12, 23], [12, 25], [12, 26], [1, 1]]) {
    assert.equal(fresh(at(m, d, 22), 40000).count, 0, `${m}/${d}`);
  }
  // Snowfall and accelerated time keep him away.
  assert.equal(fresh(at(12, 24, 22, { simMs: 60000 }), 40000).count, 0);
  const eve = at(12, 24, 22);
  assert.equal(fresh({ ...eve, season: { ...eve.season, accelerated: true } }, 40000).count, 0);
  // The sound button follows the same window.
  assert.equal(r.isSantaSeason(at(12, 24, 12)), false);
  assert.equal(r.isSantaSeason(at(12, 24, 17)), true);
  assert.equal(r.isSantaSeason(at(12, 25, 4)), true);
  assert.equal(r.isSantaSeason(at(12, 25, 10)), false);
  assert.equal(r.isSantaSeason(at(12, 15, 22)), false);
});

test('Santa never pops up mid-sky: a pass is decided as it starts and finished once begun', () => {
  const at = (hour, extra = {}) => ({ language: 'it', simMs: 500000,
    season: S.at({ year: 2026, month: hour < 12 ? 12 : 12, day: hour < 12 ? 25 : 24, hour }), hour,
    sunriseHour: 8, sunsetHour: 16.5, ...extra });
  // Frames every half second, with the conditions given for each moment.
  const run = (conditions, until) => {
    const { r, draws, ctx, life, rect, scene } = santaRenderer();
    const seen = [];
    for (let ms = 0; ms <= until; ms += 500) {
      draws.length = 0; life.hotspots.length = 0;
      r.flights(life, ctx, scene, rect, { sunAltitude: -20 }, { ...conditions(ms), animationTime: ms });
      seen.push({ ms, drawn: draws.length > 0, card: life.hotspots.some(h => h.id === 'santa') });
    }
    const drawnAt = ms => seen.find(f => f.ms === ms).drawn;
    return { seen, drawnAt };
  };
  // Sunset falls during a pass: he waits for the next one, which starts at the left.
  const sunset = run(ms => at(ms < 30000 ? 16.4 : 16.6), 160000);
  assert.ok(sunset.seen.filter(f => f.ms <= 75000).every(f => !f.drawn));
  assert.equal(sunset.drawnAt(141000), true);
  // A snowfall ends during a pass: the same.
  const thaw = run(ms => at(22, { simMs: ms < 30000 ? 60000 : 500000 }), 160000);
  assert.ok(thaw.seen.filter(f => f.ms <= 75000).every(f => !f.drawn));
  assert.equal(thaw.drawnAt(141000), true);
  // Back from sped-up time during a pass: the same.
  const sped = run(ms => { const o = at(22); return ms >= 25000 && ms < 35000 ? { ...o, season: { ...o.season, accelerated: true } } : o; }, 160000);
  assert.ok(sped.seen.filter(f => f.ms >= 35000 && f.ms <= 75000).every(f => !f.drawn));
  assert.equal(sped.drawnAt(141000), true);
  // Snow that begins during a pass fades him out: still drawn but too faint
  // for his card, then gone; the clear pass before was flown normally.
  const flurry = run(ms => at(22, { simMs: ms < 40000 ? 500000 : ms < 45000 ? 5875 : 60000 }), 50000);
  assert.equal(flurry.drawnAt(35000), true);
  const fading = flurry.seen.find(f => f.ms === 42000);
  assert.equal(fading.drawn, true);
  assert.equal(fading.card, false);
  assert.equal(flurry.drawnAt(48000), false);
  // Sunrise during a pass: he finishes it instead of vanishing.
  const dawn = run(ms => ms < 40000 ? at(7.9) : at(8.1), 60000);
  assert.equal(dawn.drawnAt(55000), true);
  // And the next pass after sunrise does not start.
  const after = run(ms => ms < 40000 ? at(7.9) : at(8.1), 160000);
  assert.equal(after.drawnAt(141000), false);
});

test('Santa tooltip invites a click and drops the timetable, and his course stays almost level', () => {
  const { r, ctx, life, rect, scene } = santaRenderer('?flightPreview=santa');
  const base = { simMs: 500000, season: S.at({ year: 2026, month: 12, day: 24, hour: 22 }), hour: 22, sunriseHour: 8, sunsetHour: 16.5 };
  r.flights(life, ctx, scene, rect, { sunAltitude: -20 }, { ...base, language: 'it', animationTime: 0 });
  assert.deepEqual(JSON.parse(JSON.stringify(life.hotspots[0].rows)),
    [['Renne', '4'], ['Cliccalo', 'Suona la campanella'], ['Suoni', 'Attivali per sentirlo']]);
  r.audio.muted = false;
  life.hotspots.length = 0;
  r.flights(life, ctx, scene, rect, { sunAltitude: -20 }, { ...base, language: 'en', animationTime: 0 });
  assert.deepEqual(JSON.parse(JSON.stringify(life.hotspots[0].rows)), [['Reindeer', '4'], ['Click him', 'He rings his bell']]);
  // Over the whole crossing the height changes by well under the old 80-odd units.
  const ys = [];
  for (let ms = -23000; ms <= 32000; ms += 500) {
    life.hotspots.length = 0;
    r.flights(life, ctx, scene, rect, { sunAltitude: -20 }, { ...base, language: 'it', animationTime: ms });
    if (life.hotspots[0]) ys.push(life.hotspots[0].y);
  }
  assert.ok(ys.length > 50);
  assert.ok(Math.max(...ys) - Math.min(...ys) < 45, `height range ${Math.max(...ys) - Math.min(...ys)}`);
});

test('flights stay absent during static macOS wallpaper captures', () => {
  const scope = vm.createContext({
    window: { PhotoLifeModel: M, PhotoSeasons: S, odleWallpaperDrawn: 0 },
    Image: class {},
    location: { search: '?flightPreview=santa' },
    URLSearchParams
  });
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../assets/photo-visitors.js'), 'utf8'), scope);
  const r = scope.window.photoVisitors;
  r.assets.santa = { image: { width: 768, height: 1540 }, width: 768, height: 308 };
  const draws = [];
  const ctx = new Proxy({}, { get: (_t, p) => p === 'drawImage' ? (...a) => draws.push(a) : () => {} });
  const life = { w: 1672, h: 941, hotspots: [], assets: {}, shadow() {}, tinted: () => ({ width: 768, height: 1540 }) };
  r.flights(life, ctx, { clipSky() {}, isSky: () => true }, { x: 0, y: 0, scale: 1 }, { sunAltitude: -20 },
    { language: 'it', simMs: 500000, season: S.at({ year: 2026, month: 12, day: 24, hour: 22 }), hour: 22, sunriseHour: 8, animationTime: 0 });
  assert.equal(draws.length, 0);
});

test('Santa animates reindeer gallop and periodic bell ringing, and freezes under reduced motion', () => {
  const { r, draws, ctx, life, rect, scene } = santaRenderer('?flightPreview=santa');
  const base = { language: 'it', simMs: 500000, season: S.at({ year: 2026, month: 12, day: 15, hour: 21 }), hour: 21, sunriseHour: 8 };
  const gallopRows = new Set();
  const bellXs = new Set();
  let quietBellFrames = 0;
  for (let ms = 0; ms < 7000; ms += 100) {
    draws.length = 0;
    r.flights(life, ctx, scene, rect, { sunAltitude: -20 }, { ...base, animationTime: ms });
    assert.ok(draws.length === 1 || draws.length === 2);
    if (draws.length === 1) {
      quietBellFrames++;
      gallopRows.add(Math.round(draws[0][2] / 308));
    } else {
      // First draw is row 4 (bell pose), second draw is galloping reindeer half
      assert.equal(Math.round(draws[0][2] / 308), 4);
      bellXs.add(draws[0][1]);
      gallopRows.add(Math.round(draws[1][2] / 308));
    }
  }
  assert.deepEqual([...gallopRows].sort(), [0, 1, 2, 3]);
  assert.equal(bellXs.size, 2);
  assert.ok(quietBellFrames > 0);
  // Reduced motion holds static gallop frame 2 with bell lowered
  draws.length = 0;
  r.flights(life, ctx, scene, rect, { sunAltitude: -20 }, { ...base, reducedMotion: true, animationTime: 500 });
  assert.equal(draws.length, 1);
  assert.equal(Math.round(draws[0][2] / 308), 2);
});

test('flightPreview=santa starts mid-flight and progresses left to right even outside December', () => {
  const { r, ctx, life, rect, scene } = santaRenderer('?flightPreview=santa');
  const summer = S.at({ year: 2026, month: 7, day: 15, hour: 12 });
  r.flights(life, ctx, scene, rect, { sunAltitude: 30 }, { language: 'it', simMs: 500000, season: summer, animationTime: 0 });
  const x0 = life.hotspots[0].x;
  life.hotspots.length = 0;
  r.flights(life, ctx, scene, rect, { sunAltitude: 30 }, { language: 'it', simMs: 500000, season: summer, animationTime: 5000 });
  const x1 = life.hotspots[0].x;
  assert.ok(x1 > x0);
});

test('Santa starts muted by default, plays bells & Ho-Ho-Ho when unmuted on interactive pages, and stays silent in screen saver', () => {
  const { r, ctx, life, rect, scene } = santaRenderer();
  const night = S.at({ year: 2026, month: 12, day: 24, hour: 22 });
  const base = { language: 'it', simMs: 500000, season: night, hour: 22, sunriseHour: 8, sunsetHour: 16.5 };
  const rings = [], laughs = [], pans = [];
  r.audio.preload = () => {};
  r.audio.setPan = pan => pans.push(pan);
  r.audio.playBells = (pan, intensity, offset) => { rings.push({ pan, intensity, offset }); return true; };
  r.audio.playHoHoHo = (pan, intensity) => { laughs.push({ pan, intensity }); return true; };

  assert.equal(r.audio.isMuted(), true);
  // Silent by default even on interactive pages until user unmutes.
  life.tooltip = {};
  r.flights(life, ctx, scene, rect, { sunAltitude: -20 }, { ...base, animationTime: 0 });
  for (let s = 20; s <= 75; s++) {
    r.flights(life, ctx, scene, rect, { sunAltitude: -20 }, { ...base, animationTime: s * 1000 });
  }
  assert.equal(rings.length, 0);
  assert.equal(laughs.length, 0);

  // Silent without life.tooltip (e.g. macOS screen saver) even if unmuted.
  r.audio.setMuted(false);
  delete life.tooltip;
  for (let s = 140; s <= 195; s++) {
    r.flights(life, ctx, scene, rect, { sunAltitude: -20 }, { ...base, animationTime: s * 1000 });
  }
  assert.equal(rings.length, 0);
  assert.equal(laughs.length, 0);

  // On the interactive site when unmuted, sleigh bells trigger once per 7s burst and Ho-Ho-Ho twice per pass.
  life.tooltip = {};
  for (let ms = 260000; ms <= 315000; ms += 50) {
    r.flights(life, ctx, scene, rect, { sunAltitude: -20 }, { ...base, animationTime: ms });
  }
  assert.ok(rings.length >= 6 && rings.length <= 9, `expected ~8 sleigh-bell bursts in 55s, got ${rings.length}`);
  assert.equal(laughs.length, 2);
  assert.ok(laughs[1].pan > laughs[0].pan, 'voice pans left to right with sleigh');
  assert.ok(rings[rings.length - 1].pan > rings[0].pan, 'bells pan left to right with sleigh');
  assert.ok(pans[pans.length - 1] > pans[0], 'live stereo pan updates left to right');

  // Reduced motion suppresses sound effects.
  rings.length = 0; laughs.length = 0;
  for (let ms = 380000; ms <= 435000; ms += 100) {
    r.flights(life, ctx, scene, rect, { sunAltitude: -20 }, { ...base, reducedMotion: true, animationTime: ms });
  }
  assert.equal(rings.length, 0);
  assert.equal(laughs.length, 0);
});

test('clicking Santa always rings his bell on screen and, with sounds on, plays at once without waiting for the resume', async () => {
  const { r, draws, ctx, life, rect, scene } = santaRenderer('?flightPreview=santa');
  const base = { language: 'it', simMs: 500000, season: S.at({ year: 2026, month: 12, day: 24, hour: 22 }), hour: 22, sunriseHour: 8, sunsetHour: 16.5 };
  // A moment with the bell lowered (outside the 7 s ringing bursts).
  const quiet = 4000;
  r.flights(life, ctx, scene, rect, { sunAltitude: -20 }, { ...base, animationTime: quiet });
  assert.equal(draws.length, 1);
  // Muted: no sound, but the click still makes him ring the bell.
  const calls = [];
  r.audio.playBells = (...a) => { calls.push(['bells', a[5]]); return true; };
  r.audio.playHoHoHo = (...a) => { calls.push(['ho', a[3]]); return true; };
  assert.equal(r.greetSanta(), true);
  draws.length = 0;
  r.flights(life, ctx, scene, rect, { sunAltitude: -20 }, { ...base, animationTime: quiet + 100 });
  assert.equal(draws.length, 2, 'bell pose drawn');
  assert.equal(Math.round(draws[0][2] / 308), 4);
  assert.equal(calls.length, 0);
  // The greeting lasts a couple of seconds.
  draws.length = 0;
  r.flights(life, ctx, scene, rect, { sunAltitude: -20 }, { ...base, animationTime: quiet + 2600 });
  assert.equal(draws.length, 1);
  // Sounds on, clips decoded, context still resuming: both sounds are scheduled immediately.
  r.audio.muted = false;
  r.audio.unlock = () => Promise.resolve(false);
  r.audio.clips.bells.buffer = {};
  r.audio.clips.ho.buffer = {};
  r.greetSanta();
  assert.deepEqual(calls, [['bells', true], ['ho', true]]);
  // Clips not decoded yet: they play as soon as decoding ends.
  calls.length = 0;
  r.audio.clips.bells.buffer = null;
  r.audio.clips.ho.buffer = null;
  r.audio.loadClip = () => Promise.resolve({});
  r.greetSanta();
  assert.equal(calls.length, 0);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(calls.length, 2);
});

test('playClip schedules on a resuming context only when asked to play at once, and setPan is smooth', () => {
  const { r } = santaRenderer();
  r.audio.muted = false;
  const started = [];
  const node = () => ({ connect() {}, gain: {}, pan: {} });
  r.audio.ctx = { state: 'suspended', currentTime: 1.5,
    createBufferSource: () => ({ ...node(), start: (...a) => started.push(a) }),
    createGain: node, createStereoPanner: node };
  r.audio.master = node();
  r.audio.clips.bells.buffer = { duration: 2 };
  assert.equal(r.audio.playClip('bells', 0, .5), false);
  assert.equal(r.audio.playClip('bells', 0, .5, 0, null, true), true);
  assert.equal(started.length, 1);
  // Smooth pan uses setTargetAtTime when available
  const smoothCalls = [];
  r.audio.activePanners.clear();
  r.audio.activePanners.add({ pan: { setTargetAtTime: (...args) => smoothCalls.push(args) } });
  r.audio.setPan(.35);
  assert.equal(smoothCalls.length, 1);
  assert.equal(smoothCalls[0][0], .35);
  assert.equal(smoothCalls[0][1], 1.5);
});

test('sound toggle: audible only once unblocked, muting stops clips, turning on plays a short jingle at once', async () => {
  const { r } = santaRenderer();
  const a = r.audio;
  // Turned on but no audio context yet (blocked until a gesture): not audible.
  a.muted = false;
  assert.equal(a.isAudible(), false);
  const stopped = [];
  const node = () => ({ connect() {}, gain: { value: 1, cancelScheduledValues() {} }, pan: {} });
  a.ctx = { state: 'running', currentTime: 2,
    createBufferSource: () => ({ ...node(), start() {}, stop() { stopped.push(1); } }),
    createGain: node, createStereoPanner: node, suspend: () => Promise.resolve(), resume: () => Promise.resolve() };
  a.master = node();
  assert.equal(a.isAudible(), true);
  // A laugh is playing when the user mutes: it is stopped, not paused.
  a.clips.ho.buffer = { duration: 2 };
  assert.equal(a.playClip('ho', 0, .5), true);
  a.setMuted(true);
  assert.equal(stopped.length, 1);
  assert.equal(a.activeSources.size, 0);
  assert.equal(a.master.gain.value, 0);
  assert.equal(a.isAudible(), false);
  // Turning the sounds on plays a short bell jingle right away.
  const jingles = [];
  a.playBells = (...args) => { jingles.push(args); return true; };
  a.clips.bells.buffer = { duration: 2 };
  a.setMuted(false);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(jingles.length, 1);
  assert.equal(jingles[0][5], true, 'scheduled at once');
  assert.equal(a.master.gain.value, 1);
});

test('Santa is never clipped to the sky and keeps his card over the mountains', () => {
  const { r, ctx, life, rect } = santaRenderer('?flightPreview=santa');
  let clipped = 0;
  const scene = { clipSky() { clipped++; }, isSky() { return false; } };
  r.flights(life, ctx, scene, rect, { sunAltitude: -20 }, { language: 'it', simMs: 500000,
    season: S.at({ year: 2026, month: 12, day: 24, hour: 22 }), hour: 22, sunriseHour: 8, sunsetHour: 16.5, animationTime: 0 });
  assert.equal(clipped, 0);
  assert.equal(life.hotspots[0].id, 'santa');
});
