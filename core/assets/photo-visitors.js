/* Photographic figures keep fixed ground positions. Flight timings follow
 * the occasional passages in the illustrated panorama. */
(() => {
  const M = window.PhotoLifeModel;
  // ?noAnna=1 leaves the girl out
  const SHOW_ANNA = new URLSearchParams(location.search).get('noAnna') !== '1';
  // Christmas Eve only: a 55 s crossing every 2 minutes, 20 s into each cycle.
  const SANTA_CYCLE = 120, SANTA_START = 20, SANTA_DURATION = 55;
  // Hooves in the sprite (fractions of a cell), where the stardust is kicked up.
  const SANTA_HOOVES = [[.46,.88],[.58,.81],[.61,.87],[.68,.87],[.71,.82],[.73,.87],[.83,.76],[.91,.76]];
  const SANTA_GREET = 2.2;
  const SANTA_ROWS = 5, SANTA_SPLIT = 308 / 768;
  const SANTA_HO_SRC = 'assets/audio/santa-hohoho.m4a';
  const SANTA_BELLS_SRC = 'assets/audio/santa-bells.m4a';
  const SOUND_ENABLED_KEY = 'lirux-scene-sound-enabled';

  class SantaAudio {
    constructor() {
      this.ctx = null;
      this.master = null;
      this.clips = {
        ho: { src: SANTA_HO_SRC, data: null, buffer: null, promise: null, failed: false },
        bells: { src: SANTA_BELLS_SRC, data: null, buffer: null, promise: null, failed: false }
      };
      this.activePanners = new Set();
      this.activeSources = new Set();
      this.lastHoAt = -Infinity;
      this.lastBellsAt = -Infinity;
      this.visibilityBound = false;
      this.gestureBound = false;
      // Muted by default so an ambient panorama never makes unsolicited noise.
      this.muted = true;
      this.listeners = new Set();
      try {
        if (typeof localStorage !== 'undefined') {
          this.muted = localStorage.getItem(SOUND_ENABLED_KEY) !== '1';
        }
      } catch (_) {}
    }
    onChange(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
    notify() { for (const fn of this.listeners) fn(this.muted); }
    isMuted() { return this.muted; }
    // Turned on and actually allowed to play: browsers keep audio blocked
    // until the first click or key press on the page.
    isAudible() { return !this.muted && Boolean(this.ctx) && this.ctx.state === 'running'; }
    bindGestureIfEnabled() {
      if (this.gestureBound || this.muted) return;
      if (typeof window === 'undefined' || typeof window.addEventListener !== 'function') return;
      this.gestureBound = true;
      const gesture = () => {
        if (this.muted) return;
        this.unlock();
        if (this.ctx) { this.loadClip('ho'); this.loadClip('bells'); }
        if (this.ctx && this.ctx.state === 'running') {
          for (const type of ['pointerdown', 'keydown', 'click']) {
            window.removeEventListener(type, gesture);
          }
          this.gestureBound = false;
        }
      };
      for (const type of ['pointerdown', 'keydown', 'click']) {
        window.addEventListener(type, gesture, { passive: true });
      }
    }
    bindVisibility() {
      if (this.visibilityBound) return;
      if (typeof document === 'undefined' || typeof document.addEventListener !== 'function') return;
      this.visibilityBound = true;
      document.addEventListener('visibilitychange', () => {
        if (!this.ctx) return;
        if (document.hidden || this.muted) {
          if (typeof this.ctx.suspend === 'function') this.ctx.suspend().catch(() => {});
        } else if (typeof this.ctx.resume === 'function') {
          this.ctx.resume().catch(() => {});
        }
      });
    }
    setMuted(muted) {
      this.muted = Boolean(muted);
      try {
        if (typeof localStorage !== 'undefined') {
          localStorage.setItem(SOUND_ENABLED_KEY, this.muted ? '0' : '1');
        }
      } catch (_) {}
      if (this.ctx && this.muted) {
        // Stop what is playing rather than pausing it: a paused laugh
        // would finish as soon as the sounds were turned back on.
        for (const src of this.activeSources) { try { src.stop(); } catch (_) {} }
        this.activeSources.clear();
        this.activePanners.clear();
        if (this.master) {
          this.master.gain.cancelScheduledValues(this.ctx.currentTime);
          this.master.gain.value = 0;
        }
        if (typeof this.ctx.suspend === 'function') this.ctx.suspend().catch(() => {});
      } else if (!this.muted) {
        if (this.master) {
          this.master.gain.cancelScheduledValues(this.ctx.currentTime);
          this.master.gain.value = 1;
        }
        // A short jingle confirms the sounds are on, at once.
        this.unlock();
        this.preload();
        this.loadClip('bells').then(() => this.playBells(0, .55, 0, 0, .8, true));
      }
      this.notify();
    }
    toggleMuted() { this.setMuted(!this.muted); return this.muted; }
    ensureContext() {
      if (this.ctx) return this.ctx;
      const Ctor = typeof window !== 'undefined' && (window.AudioContext || window.webkitAudioContext);
      if (!Ctor) return null;
      try {
        const ctx = new Ctor();
        const master = ctx.createGain();
        master.gain.value = this.muted ? 0 : 1;
        master.connect(ctx.destination);
        this.ctx = ctx;
        this.master = master;
        // The toolbar button shows whether sound can really be heard.
        ctx.onstatechange = () => this.notify();
        this.bindVisibility();
        return ctx;
      } catch (_) {
        return null;
      }
    }
    unlock() {
      if (this.muted) return Promise.resolve(false);
      const ctx = this.ensureContext();
      if (!ctx) return Promise.resolve(false);
      if (ctx.state === 'running') return Promise.resolve(true);
      if (ctx.state === 'suspended' && typeof ctx.resume === 'function') {
        try {
          return Promise.resolve(ctx.resume())
            .then(() => !this.muted && ctx.state === 'running')
            .catch(() => false);
        } catch (_) {
          return Promise.resolve(false);
        }
      }
      return Promise.resolve(false);
    }
    ready() {
      return !this.muted && Boolean(this.ctx) && this.ctx.state === 'running' &&
        !(typeof document !== 'undefined' && document.hidden);
    }
    // A click may schedule a sound while the context is still resuming: it
    // starts as soon as the resume completes, a few milliseconds later.
    canSchedule() {
      return !this.muted && Boolean(this.ctx) && this.ctx.state !== 'closed' &&
        !(typeof document !== 'undefined' && document.hidden);
    }
    // Downloading needs no audio context, so it starts before any gesture.
    fetchClip(name) {
      const clip = this.clips[name];
      if (!clip || clip.failed || typeof fetch !== 'function') return Promise.resolve(null);
      clip.data ||= fetch(clip.src)
        .then(r => r.ok ? r.arrayBuffer() : Promise.reject(new Error('HTTP ' + r.status)))
        .catch(() => { clip.failed = true; return null; });
      return clip.data;
    }
    // Decoding works on a suspended context, so it is done as soon as one exists.
    loadClip(name) {
      const clip = this.clips[name];
      if (!clip || this.muted) return Promise.resolve(null);
      if (clip.buffer) return Promise.resolve(clip.buffer);
      if (clip.promise) return clip.promise;
      const ctx = this.ctx;
      if (!ctx || clip.failed) return Promise.resolve(null);
      clip.promise = this.fetchClip(name)
        .then(data => data ? ctx.decodeAudioData(data.slice(0)) : null)
        .then(decoded => { clip.buffer = decoded; clip.promise = null; if (!decoded) clip.failed = true; return decoded; })
        .catch(() => { clip.promise = null; clip.failed = true; return null; });
      return clip.promise;
    }
    preload() {
      if (this.muted) return;
      this.bindGestureIfEnabled();
      this.fetchClip('ho');
      this.fetchClip('bells');
      if (!this.ctx) return;
      this.loadClip('ho');
      this.loadClip('bells');
    }
    setPan(pan) {
      const value = M.clamp(pan, -.8, .8);
      const now = this.ctx ? this.ctx.currentTime : 0;
      for (const node of this.activePanners) {
        if (!node.pan) continue;
        if (typeof node.pan.setTargetAtTime === 'function') node.pan.setTargetAtTime(value, now, .04);
        else node.pan.value = value;
      }
    }
    playClip(name, pan, volume, offset = 0, duration = null, now = false) {
      const clip = this.clips[name];
      if (!clip || !(now ? this.canSchedule() : this.ready())) return false;
      this.loadClip(name);
      const vol = M.clamp(volume, 0, 1);
      if (vol < .04) return false;
      if (clip.buffer) {
        const ctx = this.ctx;
        const src = ctx.createBufferSource();
        src.buffer = clip.buffer;
        const gain = ctx.createGain();
        gain.gain.value = vol;
        const panner = typeof ctx.createStereoPanner === 'function'
          ? ctx.createStereoPanner() : ctx.createGain();
        if (panner.pan) panner.pan.value = M.clamp(pan, -.8, .8);
        src.connect(gain);
        gain.connect(panner);
        panner.connect(this.master);
        this.activePanners.add(panner);
        this.activeSources.add(src);
        src.onended = () => { this.activePanners.delete(panner); this.activeSources.delete(src); };
        const startOffset = M.clamp(offset, 0, Math.max(0, clip.buffer.duration - .25));
        if (duration !== null) src.start(ctx.currentTime, startOffset, duration);
        else src.start(ctx.currentTime, startOffset);
        return true;
      }
      if (clip.failed && !now && typeof Audio === 'function') {
        try {
          const el = new Audio(clip.src);
          el.volume = vol;
          el.play().catch(() => {});
          return true;
        } catch (_) {}
      }
      return false;
    }
    playBells(pan = 0, intensity = 1, offset = 0, minGapMs = 1800, duration = null, now = false) {
      const nowMs = Date.now();
      if (nowMs - this.lastBellsAt < minGapMs) return false;
      if (!this.playClip('bells', pan, .46 * intensity, offset, duration, now)) return false;
      this.lastBellsAt = nowMs;
      return true;
    }
    playHoHoHo(pan = 0, intensity = 1, minGapMs = 12000, now = false) {
      const nowMs = Date.now();
      if (nowMs - this.lastHoAt < minGapMs) return false;
      if (!this.playClip('ho', pan, .56 * intensity, 0, null, now)) return false;
      this.lastHoAt = nowMs;
      return true;
    }
  }

  class PhotoVisitors {
    constructor() {
      this.assets = {};
      this.started = null;
      this.santaRequested = false;
      this.audio = new SantaAudio();
      this.santaSoundState = { passId: null, bellBurst: -1, ho1: false, ho2: false, lastPan: 0 };
      // A click asks for a greeting; the next frame starts it on the scene clock.
      this.santaGreet = { requested: false, start: -Infinity };
      // Each Santa pass is decided when it starts (see drawSanta).
      this.santaPass = null;
      this.santaLast = null;
      for (const name of ['nebbia','deer','keepers','keepers-winter','sled','anna-summer','anna-winter','paraglider','helicopter']) {
        const image = new Image();
        image.onload = () => {
          // Find transparent margins once, so figure sizes refer to their bodies.
          const canvas = document.createElement('canvas');
          canvas.width = image.width; canvas.height = image.height;
          const c = canvas.getContext('2d', {willReadFrequently:true});
          c.drawImage(image,0,0);
          const data = c.getImageData(0,0,image.width,image.height).data;
          let left=image.width, top=image.height, right=0, bottom=0;
          for (let y=0;y<image.height;y++) for (let x=0;x<image.width;x++) {
            if (data[(y*image.width+x)*4+3] > 20) {
              left=Math.min(left,x); right=Math.max(right,x);
              top=Math.min(top,y); bottom=Math.max(bottom,y);
            }
          }
          this.assets[name]={image,left,top,width:right-left+1,height:bottom-top+1};
        };
        image.src=`assets/photo/${name}.webp`;
      }
    }
    sprite(ctx,name,x,y,width,alpha=1,plate=null) {
      const a=this.assets[name]; if (!a || alpha<.01) return false;
      const height=width*a.height/a.width;
      ctx.save(); ctx.globalAlpha*=alpha;
      const source = plate || a.image;
      const sx = source.width / a.image.width, sy = source.height / a.image.height;
      ctx.drawImage(source,a.left*sx,a.top*sy,a.width*sx,a.height*sy,x-width/2,y-height,width,height);
      ctx.restore(); return true;
    }
    target(life,rect,id,name,x,y,radius,rows,title) {
      life.hotspots.push({...M.worldToScreen(rect,x,y),id,name,radius:Math.max(10,radius*rect.scale),rows,title});
    }
    drawSled(life,ctx,state,season) {
      const a = this.assets.sled;
      const amount = season?.snow || 0;
      if (!a || amount <= 0) return;
      life.assets.sled = a.image;
      const plate = life.tinted('sled',state);
      const sx = plate.width / a.image.width, sy = plate.height / a.image.height;
      const width = 19, height = width * a.height / a.width;
      ctx.save(); ctx.globalAlpha *= amount;
      ctx.drawImage(plate,a.left*sx,a.top*sy,a.width*sx,a.height*sy,
        1082-width/2,657-height,width,height);
      ctx.restore();
    }
    drawAnna(life,ctx,rect,state,options,schedule) {
      const daylight = M.smooth(-3,5,state.sunAltitude);
      if (!SHOW_ANNA || !schedule.shuttersOpen || daylight < .01 ||
        window.PhotoSeasons.snowfall(options.season,options.simMs) > .001) return;
      const winter = options.season?.clothing || 0;
      const x = 1242, y = 716, width = 31;
      const variants = [['anna-summer',1-winter],['anna-winter',winter]];
      if (variants.some(([name,weight]) => this.assets[name] && weight > .001)) {
        life.shadow(ctx,x,y-1,width*.4,2,.22*daylight);
      }
      let visible = 0, height = 0;
      for (const [name,weight] of variants) {
        const a = this.assets[name];
        if (!a || weight <= .001) continue;
        life.assets[name] = a.image;
        this.sprite(ctx,name,x,y,width,daylight*weight,life.tinted(name,state));
        visible += weight;
        height += width*a.height/a.width*weight;
      }
      if (visible > 0 && daylight*visible > .35) this.target(life,rect,'anna','Anna',x,y-height/visible/2,16,[],['Anna',{badge:'edelweiss'}]);
    }
    ground(life,ctx,rect,state,options,schedule) {
      this.drawAnna(life,ctx,rect,state,options,schedule);
      this.drawSled(life,ctx,state,options.season);
      const en=options.language==='en';
      const daylight=M.smooth(-3,5,state.sunAltitude);
      const figures=[
        {asset:'keepers',x:1243,y:675,width:36,name:en?'Albert and Benedikta':'Albert e Benedikta',rows:[],title:['Albert',{badge:'tyrolean-heart'},'Benedikta']},
        {asset:'nebbia',x:1249,y:683,width:30,name:'Nebbia',rows:[[en?'Type':'Tipo',en?'Sheepdog':'Cane da pastore']]}
      ];
      const snowing = window.PhotoSeasons.snowfall(options.season, options.simMs) > .001;
      if (schedule.shuttersOpen && !snowing) for (const f of figures) {
        if (!this.assets[f.asset] || daylight<.01) continue;
        life.shadow(ctx,f.x,f.y,f.width*.45,2,.25*daylight);
        if (f.asset === 'keepers' && this.assets['keepers-winter']) {
          const winter = options.season?.clothing || 0;
          if (winter < 1) this.sprite(ctx,'keepers',f.x,f.y,f.width,daylight * (1 - winter));
          if (winter > 0) this.sprite(ctx,'keepers-winter',f.x,f.y,f.width,daylight * winter);
        } else this.sprite(ctx,f.asset,f.x,f.y,f.width,daylight);
        if (daylight>.35) this.target(life,rect,f.asset,f.name,f.x,f.y-f.width*this.assets[f.asset].height/this.assets[f.asset].width/2,f.width*.55,f.rows,f.title);
      }
      // The pair is present only around the local sunrise and sunset.
      const dawn=1-M.smooth(.6,1.5,Math.abs(options.hour-options.sunriseHour));
      const dusk=1-M.smooth(.6,1.5,Math.abs(options.hour-options.sunsetHour));
      const deerAlpha=Math.max(dawn,dusk)*daylight;
      if (this.assets.deer && deerAlpha>.01) {
        life.shadow(ctx,980,710,17,2,.25*deerAlpha);
        this.sprite(ctx,'deer',980,710,36,deerAlpha);
        if (deerAlpha>.35) this.target(life,rect,'deer',en?'Selva and Ghianda':'Selva e Ghianda',980,697,20,
          [[en?'Roe deer and fawn':'Capriola e cerbiatto',en?'At the forest edge':'Sul margine del bosco']]);
      }
    }
    loadSanta() {
      if (this.assets.santa || this.santaRequested) return;
      this.santaRequested = true;
      const image = new Image();
      image.onload = () => {
        this.assets.santa = { image, width: image.width, height: image.height / SANTA_ROWS };
      };
      image.onerror = () => { console.warn('Unable to load landscape asset: assets/photo/santa-sleigh.webp'); };
      image.src = 'assets/photo/santa-sleigh.webp';
    }
    // From sunset on Christmas Eve until sunrise on Christmas Day, when the
    // gifts appear under the tree.
    isSantaSeason(options) {
      const preview = new URLSearchParams(location.search).get('flightPreview') === 'santa';
      if (preview) return true;
      const season = options?.season;
      const hour = options?.hour ?? 0;
      return Boolean(
        (season?.santaEve && hour >= (options.sunsetHour ?? 20)) ||
        (season?.santaLastMorning && hour < (options.sunriseHour ?? 6))
      );
    }
    // A click or tap on Santa: he always rings his bell in a shower of
    // sparks; with the sounds on, the bell and his laugh start at once.
    greetSanta() {
      this.santaGreet.requested = true;
      if (this.audio.isMuted()) return true;
      const pan = this.santaSoundState.lastPan || 0;
      const trigger = () => {
        this.audio.playBells(pan, 1, 0, 1500, 1.4, true);
        this.audio.playHoHoHo(pan, 1, 2500, true);
      };
      this.audio.unlock();
      const { bells, ho } = this.audio.clips;
      if (bells.buffer && ho.buffer) trigger();
      else Promise.all([this.audio.loadClip('bells'), this.audio.loadClip('ho')]).then(trigger);
      return true;
    }
    updateSantaAudio(life, x, t, opacity, elapsed, offset, cycleLength, bellPose, bellBurst, bellWindow, reduced, greeting = false) {
      if (!life.tooltip || reduced || this.audio.isMuted()) return;
      const pan = M.clamp((x / 1672) * 1.5 - .75, -.75, .75);
      const s = this.santaSoundState;
      s.lastPan = pan;
      this.audio.setPan(pan);
      const passId = Math.floor((elapsed + offset) / cycleLength);
      if (s.passId !== passId) {
        s.passId = passId;
        s.ho1 = false;
        s.ho2 = false;
        s.bellBurst = -1;
      }
      this.audio.preload();
      // While greeting, the click has already played its own bell.
      if (bellPose > 0 && !greeting && s.bellBurst !== bellBurst) {
        if (this.audio.playBells(pan, opacity, Math.min(bellWindow, 1.4))) {
          s.bellBurst = bellBurst;
        }
      }
      if (!s.ho1 && t >= .22 && t <= .58 && this.audio.playHoHoHo(pan, opacity)) s.ho1 = true;
      if (!s.ho2 && t >= .68 && t <= .88 && this.audio.playHoHoHo(pan, opacity)) s.ho2 = true;
    }
    drawSanta(life, ctx, scene, rect, state, options, elapsed, snow, preview) {
      const cycleLength = SANTA_CYCLE, start = SANTA_START;
      const offset = preview ? start + SANTA_DURATION * .42 : 0;
      const cycle = (((elapsed + offset) % cycleLength) + cycleLength) % cycleLength;
      const t = (cycle - start) / SANTA_DURATION;
      const passId = Math.floor((elapsed + offset) / cycleLength);
      const season = preview || this.isSantaSeason(options);
      if (season) this.loadSanta();
      // Free to set off: his hours, no snow and the sprite ready.
      const free = season && snow <= .001 && Boolean(this.assets.santa);
      const last = this.santaLast;
      this.santaLast = { passId, t, free };
      if (t < 0 || t > 1) { this.santaGreet.requested = false; return; }
      if (!this.santaPass || this.santaPass.id !== passId) {
        // A pass is decided once, as it starts from the left edge: if Santa is
        // free then he flies it to the end, otherwise he waits for the next
        // one. So sunset, the end of a snowfall or the return from sped-up
        // time never make him pop up in the middle of the sky.
        const atStart = t <= .05 || Boolean(last && last.free && (last.passId < passId || last.t < 0));
        this.santaPass = { id: passId, flying: Boolean(preview) || (free && atStart) };
      }
      // Snow that begins during a pass makes him fade away, not vanish.
      const snowFade = 1 - M.smooth(0, .3, snow);
      if (!this.santaPass.flying || !this.assets.santa || snowFade <= 0) { this.santaGreet.requested = false; return; }
      const reduced = Boolean(options.reducedMotion);
      const animSeconds = (options.animationTime || 0) / 1000;
      if (this.santaGreet.requested) {
        this.santaGreet.requested = false;
        this.santaGreet.start = animSeconds;
      }
      const greetAge = animSeconds - this.santaGreet.start;
      const greeting = greetAge >= 0 && greetAge < SANTA_GREET;
      const gallopPhase = reduced ? .5 : ((animSeconds * 1.55) % 1 + 1) % 1;
      const gallopFrame = reduced ? 2 : Math.floor(gallopPhase * 4) % 4;
      const bellBurst = Math.floor(animSeconds / 7);
      const bellWindow = ((animSeconds % 7) + 7) % 7;
      let bellPose = 0, bellGlint = 0;
      if (greeting && reduced) {
        // Reduced motion: the bell is held up, still, while he answers.
        bellPose = 1; bellGlint = .6;
      } else if (!reduced && (greeting || bellWindow < 2.2)) {
        const swing = (greeting ? greetAge : bellWindow) * 5.2;
        bellPose = (Math.floor(swing) % 2) + 1;
        bellGlint = Math.sin((swing % 1) * Math.PI);
      }
      // An almost level course, low over the peaks: a shallow bow lifts it a
      // little in the middle. Where it crosses the mountains it stays in front.
      const arcY = u => 222 - 10 * u - Math.sin(u * Math.PI) * 34;
      const x = -110 + t * 1892;
      const dy = (arcY(t + .005) - arcY(t - .005)) / .01;
      const pitch = M.clamp(Math.atan2(dy, 1892) * .55, -.15, .15);
      const bob = reduced ? 0 : Math.sin(gallopPhase * Math.PI * 2) * .7;
      const y = arcY(t) + bob;
      const opacity = M.smooth(0, .05, t) * (1 - M.smooth(.95, 1, t)) * snowFade;
      this.updateSantaAudio(life, x, t, opacity, elapsed, offset, cycleLength, bellPose, bellBurst, bellWindow, reduced, greeting);
      const asset = this.assets.santa;
      const width = 132, height = width * asset.height / asset.width;
      const img = asset.image;
      let plate = img;
      if (img && typeof life.tinted === 'function') {
        life.assets ||= {};
        life.assets.santaSleigh = img;
        // Keep the moonlit hue while staying slightly brighter than the night
        // sky behind the sleigh so the reindeer and sleigh remain readable.
        const skyLight = { ...state, sunAltitude: Math.max(-6.5, state.sunAltitude) };
        plate = life.tinted('santaSleigh', skyLight, { mute: .06, nightMute: .10, haze: .03 });
      }
      const dark = .25 + .75 * (1 - M.smooth(-9, 3, state.sunAltitude));
      // Never clipped to the sky: Santa flies in front of the mountains, and
      // sun, moon, stars, planets and clouds are all drawn before him.
      ctx.save();
      ctx.translate(rect.x, rect.y);
      ctx.scale(rect.scale, rect.scale);
      ctx.translate(x, y);
      ctx.rotate(pitch);
      ctx.globalAlpha *= opacity;
      // Subtle stardust motes trailing softly behind the runners at dusk/night.
      if (!reduced && dark > .32) {
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        for (let i = 0; i < 12; i++) {
          const age = ((animSeconds * .75 + i / 12) % 1 + 1) % 1;
          const seed = Math.sin(i * 41.7 + Math.floor(animSeconds * .75 + i / 12) * 13.3);
          const mx = -width * .45 - age * 46;
          const my = height * (.36 + seed * .10) + age * 5;
          const twinkle = .5 + .5 * Math.sin(animSeconds * 9 + i * 2.3);
          const alpha = (1 - age) * (1 - age) * dark * .42 * twinkle;
          if (alpha < .01) continue;
          ctx.fillStyle = `rgba(255,236,188,${alpha.toFixed(3)})`;
          ctx.beginPath();
          ctx.arc(mx, my, .45 + (1 - age) * .7, 0, Math.PI * 2);
          ctx.fill();
        }
        // Stardust kicked up by the hooves: the reindeer run on it rather
        // than hang in the empty sky.
        // A soft band of light along the hooves, then the motes themselves.
        const bandX = -width / 2 + width * .69, bandY = -height / 2 + height * .85, bandR = width * .3;
        ctx.save();
        ctx.translate(bandX, bandY); ctx.scale(1, .16);
        const band = ctx.createRadialGradient(0, 0, 0, 0, 0, bandR);
        band.addColorStop(0, `rgba(255,236,190,${(.26 * dark).toFixed(3)})`);
        band.addColorStop(1, 'rgba(255,236,190,0)');
        ctx.fillStyle = band;
        ctx.fillRect(-bandR, -bandR, bandR * 2, bandR * 2);
        ctx.restore();
        SANTA_HOOVES.forEach(([nx, ny], h) => {
          for (let k = 0; k < 5; k++) {
            const phase = animSeconds * 1.1 + k / 5 + h * .37;
            const age = ((phase % 1) + 1) % 1;
            const seed = Math.sin(h * 12.9 + k * 4.1 + Math.floor(phase) * 7.7);
            const mx = -width / 2 + width * nx - age * 40;
            const my = -height / 2 + height * ny + age * 4 + seed * 1.6;
            const twinkle = .6 + .4 * Math.sin(animSeconds * 11 + h * 1.7 + k * 2.1);
            const alpha = Math.pow(1 - age, 1.5) * dark * .9 * twinkle;
            if (alpha < .01) continue;
            ctx.fillStyle = `rgba(255,240,200,${Math.min(1, alpha).toFixed(3)})`;
            ctx.beginPath();
            ctx.arc(mx, my, .5 + (1 - age) * .9, 0, Math.PI * 2);
            ctx.fill();
          }
        });
        ctx.restore();
      }
      if (plate) {
        const cellW = plate.width, cellH = plate.height / SANTA_ROWS;
        const splitSrc = Math.round(cellW * SANTA_SPLIT);
        const splitDst = width * (splitSrc / cellW);
        const dx = -width / 2, dy0 = -height / 2;
        if (bellPose === 0) {
          ctx.drawImage(plate, 0, gallopFrame * cellH, cellW, cellH, dx, dy0, width, height);
        } else {
          const bx = bellPose === 1 ? 0 : splitSrc;
          ctx.drawImage(plate, bx, 4 * cellH, splitSrc, cellH, dx, dy0, splitDst, height);
          ctx.drawImage(plate, splitSrc, gallopFrame * cellH, cellW - splitSrc, cellH,
            dx + splitDst, dy0, width - splitDst, height);
        }
      }
      // Warm oil-lantern glow hanging from the rear of the sleigh.
      const lx = -width / 2 + width * .022, ly = -height / 2 + height * .645;
      const flicker = reduced ? 1 : 1 + .07 * Math.sin(animSeconds * 7.3) + .04 * Math.sin(animSeconds * 19.1);
      const glow = dark * flicker;
      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      const lr = 13 * (.85 + dark * .35);
      const lantern = ctx.createRadialGradient(lx, ly, 0, lx, ly, lr);
      if (lantern) {
        lantern.addColorStop(0, `rgba(255,222,148,${(.78 * glow).toFixed(3)})`);
        lantern.addColorStop(.32, `rgba(245,164,76,${(.34 * glow).toFixed(3)})`);
        lantern.addColorStop(1, 'rgba(245,154,68,0)');
        ctx.fillStyle = lantern;
        ctx.fillRect(lx - lr, ly - lr, lr * 2, lr * 2);
      }
      ctx.globalCompositeOperation = 'lighter';
      ctx.fillStyle = `rgba(255,244,210,${(.85 * glow).toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(lx, ly, 1.05, 0, Math.PI * 2);
      ctx.fill();
      // Subtle golden chime shimmer when Santa rings the brass bell.
      if (bellPose > 0 && bellGlint > .05) {
        const bx = -width / 2 + width * (bellPose === 1 ? .145 : .270);
        const by = -height / 2 + height * (bellPose === 1 ? .055 : .175);
        const br = 5.5 + bellGlint * 3.5;
        const chime = ctx.createRadialGradient(bx, by, 0, bx, by, br);
        if (chime) {
          chime.addColorStop(0, `rgba(255,238,184,${(.52 * bellGlint).toFixed(3)})`);
          chime.addColorStop(1, 'rgba(255,220,140,0)');
          ctx.fillStyle = chime;
          ctx.fillRect(bx - br, by - br, br * 2, br * 2);
        }
        ctx.strokeStyle = `rgba(255,246,214,${(.68 * bellGlint).toFixed(3)})`;
        ctx.lineWidth = .55;
        const ray = 2.4 + bellGlint * 2.8;
        ctx.beginPath();
        ctx.moveTo(bx - ray, by); ctx.lineTo(bx + ray, by);
        ctx.moveTo(bx, by - ray); ctx.lineTo(bx, by + ray);
        ctx.stroke();
      }
      // Answering a click: a shower of golden sparks bursts from the bell.
      if (greeting && !reduced) {
        const bx = -width / 2 + width * .2, by = -height / 2 + height * .1;
        const burst = greetAge / SANTA_GREET;
        ctx.globalCompositeOperation = 'lighter';
        for (let i = 0; i < 16; i++) {
          const angle = i / 16 * Math.PI * 2 + Math.sin(i * 3.7) * .3;
          const reach = (8 + (i % 4) * 3.5) * Math.sqrt(burst);
          const sx = bx + Math.cos(angle) * reach, sy = by + Math.sin(angle) * reach * .8 + burst * burst * 6;
          const alpha = (1 - burst) * (.55 + .45 * Math.sin(animSeconds * 14 + i));
          if (alpha < .01) continue;
          ctx.fillStyle = `rgba(255,232,170,${alpha.toFixed(3)})`;
          ctx.beginPath();
          ctx.arc(sx, sy, .5 + (1 - burst) * .7, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      ctx.restore();
      ctx.restore();
      if (opacity > .35) {
        const en = options.language === 'en';
        const rows = [
          [en ? 'Reindeer' : 'Renne', '4'],
          [en ? 'Click him' : 'Cliccalo', en ? 'He rings his bell' : 'Suona la campanella']
        ];
        if (this.audio.isMuted()) rows.push([en ? 'Sounds' : 'Suoni', en ? 'Turn them on to hear him' : 'Attivali per sentirlo']);
        this.target(life, rect, 'santa', en ? 'Santa Claus' : 'Babbo Natale', x, y, width * .36, rows);
      }
    }
    flights(life,ctx,scene,rect,state,options) {
      // Static wallpaper captures should never freeze a passing aircraft or sleigh.
      if (typeof window !== 'undefined' && (window.odleWallpaper || typeof window.odleWallpaperDrawn === 'number')) return;
      if (this.started===null) this.started=options.animationTime;
      // They fly at wall-clock pace: with the day sped up they would cross a
      // sky that races past them, so they stay away.
      if (options.season && options.season.accelerated) {
        // Back at normal speed, Santa waits for a fresh pass from the left.
        this.santaLast = null; this.santaPass = null;
        return;
      }
      const elapsed=(options.animationTime-this.started)/1000;
      const preview=new URLSearchParams(location.search).get('flightPreview');
      const snow = window.PhotoSeasons.snowfall(options.season, options.simMs);
      const snowing = snow > .001;
      this.drawSanta(life, ctx, scene, rect, state, options, elapsed, snow, preview === 'santa');
      if (preview==='santa' || state.sunAltitude<5) return;
      const offset=preview==='helicopter'?25+65*.46:preview==='paraglider'?150+130*.46:0;
      const cycle=(((elapsed+offset)%300)+300)%300;
      const en=options.language==='en';
      const flights=[
        {id:'helicopter',start:25,duration:65,width:29,name:en?'Rescue helicopter':'Elicottero di soccorso'},
        {id:'paraglider',start:150,duration:130,width:32,name:en?'Paraglider':'Parapendio'}
      ];
      for (const f of flights) {
        if (snowing) continue;
        const t=(cycle-f.start)/f.duration;
        if (t<0 || t>1 || !this.assets[f.id]) continue;
        const x=f.id==='helicopter'?-80+t*1832:1280-t*800;
        const y=f.id==='helicopter'?140+Math.sin(t*Math.PI)*40:120+Math.sin(t*5)*25;
        const opacity=M.smooth(0,.06,t)*(1-M.smooth(.94,1,t));
        ctx.save(); scene.clipSky(ctx,life.w,life.h);
        ctx.translate(rect.x,rect.y); ctx.scale(rect.scale,rect.scale);
        this.sprite(ctx,f.id,x,y,f.width,opacity);
        ctx.restore();
        const a=this.assets[f.id];
        const centreY=y-f.width*a.height/a.width/2;
        const p=M.worldToScreen(rect,x,centreY);
        if (opacity>.35 && scene.isSky(p.x,p.y,life.w,life.h))
          this.target(life,rect,f.id,f.name,x,centreY,f.width/2,
            []);
      }
    }
  }
  window.photoVisitors=new PhotoVisitors();
})();
