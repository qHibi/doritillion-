// every sound is synthesised here, so there are no audio files to load
const Sound = (() => {
  let ctx = null, out = null, noiseData = null, muted = false;
  let held = new Set();   // long sounds that can be cut short
  const last = {};
  try{ muted = localStorage.getItem("muted") === "1"; }catch{}

  function use(context){
    ctx = context;
    out = ctx.createGain();
    out.gain.value = .9;
    const squash = ctx.createDynamicsCompressor();  // stops stacked notes distorting
    out.connect(squash).connect(ctx.destination);
    noiseData = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const d = noiseData.getChannelData(0);
    for(let n = 0; n < d.length; n++) d[n] = Math.random()*2 - 1;
  }

  // browsers only allow sound after a tap or key press
  function unlock(){
    const Context = window.AudioContext || window.webkitAudioContext;
    if(!ctx && Context) use(new Context());
    if(ctx?.state !== "running") ctx?.resume?.()?.catch(() => {});
  }

  const hz = note => 440 * 2 ** ((note-69)/12);

  function envelope(source, at, dur, volume, long){
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(volume, at + .008);
    g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
    source.connect(g).connect(out);
    source.start(at);
    source.stop(at + dur + .02);
    if(long){ held.add(source); source.onended = () => held.delete(source); }
  }

  // one synth note; "to" slides the pitch
  function tone(at, note, dur, {type="square", vol=.18, to=null, long=false}={}){
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(hz(note), at);
    if(to !== null) o.frequency.exponentialRampToValueAtTime(hz(to), at + dur);
    envelope(o, at, dur, vol, long);
  }

  // filtered noise for whooshes, thuds and crunches
  function noise(at, dur, {from=2000, to=null, vol=.2, type="lowpass", long=false}={}){
    const s = ctx.createBufferSource(), f = ctx.createBiquadFilter();
    s.buffer = noiseData;
    s.loop = true;
    f.type = type;
    f.frequency.setValueAtTime(from, at);
    if(to !== null) f.frequency.exponentialRampToValueAtTime(to, at + dur);
    s.connect(f);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(vol, at + Math.min(.05, dur/3));
    g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
    f.connect(g).connect(out);
    s.start(at);
    s.stop(at + dur + .02);
    if(long){ held.add(s); s.onended = () => held.delete(s); }
  }

  // a plucked guitar string (Karplus-Strong)
  const plucks = new Map();
  function pluck(at, note, vol=.35){
    const rate = ctx.sampleRate, id = rate + ":" + note;
    if(!plucks.has(id)){
      const buf = ctx.createBuffer(1, rate, rate), d = buf.getChannelData(0);
      const period = Math.round(rate / hz(note));
      for(let n = 0; n < d.length; n++)
        d[n] = n < period ? Math.random()*2 - 1 : (d[n-period] + d[n-period+1]) * .498;
      plucks.set(id, buf);
    }
    const s = ctx.createBufferSource();
    s.buffer = plucks.get(id);
    envelope(s, at, .9, vol);
  }
  const chord = (at, notes, gap=.025, vol) => notes.forEach((n,k) => pluck(at + k*gap, n, vol));
  const run = (at, notes, gap, opts) => notes.forEach((n,k) => tone(at + k*gap, n, gap*1.8, opts));

  const SOUNDS = {
    tap:    t => { tone(t, 76, .06, {vol:.29}); tone(t+.03, 83, .06, {vol:.22}); },
    soft:   t => tone(t, 88, .05, {type:"triangle", vol:.31}),
    type:   t => tone(t, 79 + Math.random()*7, .035, {vol:.13}),
    erase:  t => tone(t, 67, .05, {vol:.14, to:60}),
    focus:  t => tone(t, 72, .08, {type:"triangle", vol:.28, to:79}),
    squeak: t => { tone(t, 72, .09, {type:"triangle", vol:.25, to:91}); tone(t+.09, 88, .1, {type:"triangle", vol:.18, to:79}); },
    crunch: t => { for(let k=0; k<4; k++) noise(t + k*.035, .05, {from:3500 + Math.random()*2500, type:"bandpass", vol:.35}); },
    open:   t => run(t, [67,74,79], .05, {type:"triangle", vol:.18}),
    close:  t => run(t, [79,74,67], .05, {type:"triangle", vol:.18}),
    perform:t => { chord(t, [40,47,52,56,59,64], .03); noise(t, .5, {from:300, to:5000, vol:.12}); chord(t+.32, [64,68,71,76], .02, .25); },
    strum:  t => chord(t, [52,59,64,68,71], .016, .3),
    appear: t => { noise(t, .18, {from:600, to:4000, vol:.20}); tone(t+.05, 72, .1, {type:"triangle", vol:.28, to:79}); },
    count:  (t, left) => { tone(t, 69, .12, {vol:.32}); noise(t, .04, {from:5000, type:"highpass", vol:.36}); },
    go:     t => { run(t, [72,76,79,84], .045, {vol:.21}); noise(t, .35, {from:7000, type:"highpass", vol:.18}); },
    warn:   (t, left) => { tone(t, 81 + (5-left), .07, {vol:.36}); tone(t+.13, 76 + (5-left), .07, {vol:.20}); },
    wrong:  t => { tone(t, 46, .14, {type:"sawtooth", vol:.30}); tone(t+.14, 41, .22, {type:"sawtooth", vol:.30}); },
    fix:    t => run(t, [76,83,88], .07, {type:"triangle", vol:.2}),
    dive:   (t, secs) => {
      noise(t, secs, {from:3000, to:150, vol:.22, long:true});
      tone(t, 76, secs, {type:"triangle", vol:.13, to:40, long:true});
    },
    pass:   (t, n) => { tone(t, 72 + n*4, .09, {vol:.22}); tone(t+.07, 79 + n*4, .13, {vol:.22}); },
    land:   t => { tone(t, 45, .22, {type:"sine", vol:.60, to:28}); noise(t, .16, {from:700, to:100, vol:.56}); },
    // rarer tiers get longer, brighter jingles
    bocchi: t => { run(t, [72,76], .1, {vol:.15}); chord(t+.2, [60,64,67]); },
    ryo:    t => { run(t, [72,76,79], .09, {vol:.15}); chord(t+.27, [62,66,69,74]); },
    kita:   t => { run(t, [72,76,79,84], .085, {vol:.15}); chord(t+.34, [64,68,71,76]); },
    kikuri: t => { run(t, [69,73,76,81,85], .08, {vol:.15}); chord(t+.4, [57,64,69,73,76]); noise(t+.4, .6, {from:8000, type:"highpass", vol:.12}); },
    clever: t => { run(t, [72,79,76,83,88], .08, {type:"triangle", vol:.2}); chord(t+.42, [62,66,69,73,78]); },
    nijika: t => {
      run(t, [72,76,79,84,79,84,88,91], .075, {vol:.15});
      chord(t+.6, [48,55,60,64,67,72,76], .02);
      tone(t+.6, 96, .8, {type:"triangle", vol:.12});
      noise(t+.6, .9, {from:9000, type:"highpass", vol:.16});
      SOUNDS.crunch(t+.1);
    },
    bite:   t => { tone(t, 84, .06, {vol:.3}); tone(t+.09, 96, .12, {vol:.3}); noise(t, .12, {from:2000, to:500, vol:.3}); },
    reel:   (t, secs) => { for(let k=0; k<secs/.07; k++) tone(t + k*.07, 52 + k*1.4, .035, {vol:.2, long:true}); },
    miss:   t => { run(t, [64,63,62], .18, {type:"sawtooth", vol:.21}); tone(t+.54, 61, .6, {type:"sawtooth", vol:.21, to:49}); },
    coin:   t => tone(t, 91, .05, {vol:.13}),
    next:   t => { noise(t, .22, {from:4000, to:500, vol:.35}); tone(t, 67, .12, {vol:.25, to:79}); },
    climb:  t => { for(let k=0; k<14; k++) tone(t + k*.11, 55 + k*2.5, .1, {vol:.15, long:true}); noise(t, 1.7, {from:200, to:3500, vol:.15, long:true}); },
    finale: t => { run(t, [72,72,72,76,79], .12, {vol:.15}); chord(t+.62, [48,55,60,64,67,72], .03); noise(t+.62, 1, {from:8000, type:"highpass", vol:.12}); },
    row:    (t, n) => tone(t, 72 + n*2, .09, {type:"triangle", vol:.36})
  };

  // wait: seconds from now
  function play(name, value, wait=0){
    api.onplay?.(name, value, wait);
    if(muted || !ctx || !SOUNDS[name]) return;
    const now = ctx.currentTime;
    // very repetitive sounds are not allowed to pile up
    if((name === "type" || name === "coin") && now - (last[name] ?? -1) < .04 && !wait) return;
    last[name] = now;
    SOUNDS[name](now + wait + .005, value);
  }

  function hush(){
    for(const s of held){ try{ s.stop(); }catch{} }
    held.clear();
  }

  function toggle(){
    muted = !muted;
    try{ localStorage.setItem("muted", muted ? "1" : "0"); }catch{}
    if(muted) hush();
    return muted;
  }

  const api = {play, hush, toggle, unlock, use, names:Object.keys(SOUNDS), onplay:null,
    get muted(){ return muted; }};
  for(const type of ["pointerdown","keydown","touchend"])
    addEventListener(type, unlock, {capture:true, passive:true});
  return api;
})();
