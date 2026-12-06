let QUESTIONS = [];
let deck = [];
const ROUNDS = 7;
const MAX_SONGS = 2;
const SECONDS = 25;        // time limit per question
const METRES_PER_POINT = 10;
const PX_PER_METRE = 0.6;  // how fast depth markers move past
const ZONES = [[0,"ENTRANCE"],[200,"TUNNELS"],[1000,"DEEP CAVE"],[4000,"CHIP MINE"],[6000,"DORITO CORE"]];
const ROCK = [[0,[92,66,52]],[200,[70,49,44]],[1000,[48,33,42]],[2500,[34,22,36]],[4000,[40,18,16]],[6000,[58,28,4]]];
const MAX_DORITOS = 60;    // how many are on screen at the very bottom

const COUNTDOWN = 3;       // seconds to read the question before the clock starts
// real depths, shown as you sink past them
const FACTS = [[150, "the sunlight is gone"],[330,"Cave of doritos"],[1000,"something smells cheesy"],
  [2200,"deepest known cave"],[4000,"deepest mines reach here"],[6000,"Dorito country"]];

// the six tiers. Which character stands for each tier is chosen on the menu (see CHARACTERS in characters.js)
const TIER_KEYS = ["bocchi","ryo","kita","kikuri","nijika"];
const TIERS = {
  bocchi:{note:"common",     pts:10,  escort:0, def:"hitori-gotoh-kessoku-band"},
  ryo:   {note:"uncommon",   pts:35,  escort:3, def:"ryo-yamada-kessoku-band"},
  kita:  {note:"rare",       pts:60,  escort:4, def:"kita-ikuyo-kessoku-band"},
  kikuri:{note:"deep cut",   pts:85,  escort:5, def:"kikuri-hiroi-sick-hack"},
  clever:{note:"clever",     pts:15,  escort:6, def:"nijika-ijichi-kessoku-band"},
  nijika:{note:"doritillion",pts:100, escort:7, def:"nijika-ijichi-kessoku-band"}
};
const DORITO = "krills/nijika-ijichi-kessoku-band.png";  // the chips in the cave and on the menu, whoever you pick

// ----- character selection: saved in the browser -----
const CAST_KEY = "doritillion.cast";
const charOf = id => PICKABLE.find(c => c.id === id);
const esc = s => String(s).replace(/[&<>"]/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]));
const defaultCast = () => ({
  mode:"best",                       // "best": the best tier so far this run, "constant": always the same character
  constant:TIERS.bocchi.def,
  tiers:Object.fromEntries(TIER_KEYS.map(k => [k, TIERS[k].def]))
});
function loadCast(){
  const cast = defaultCast();
  try{
    const saved = JSON.parse(localStorage.getItem(CAST_KEY) || "{}");
    if(saved.mode === "constant") cast.mode = "constant";
    if(charOf(saved.constant)) cast.constant = saved.constant;
    for(const k of TIER_KEYS) if(charOf(saved.tiers?.[k])) cast.tiers[k] = saved.tiers[k];
  }catch{}
  return cast;
}
let cast = loadCast();
function saveCast(){
  try{ localStorage.setItem(CAST_KEY, JSON.stringify(cast)); }catch{}
}
const CLEVER_COLOUR = "#7fe0c3";
// copies the chosen characters into the tiers (label, name, band, picture, hair colour)
function applyTiers(){
  for(const k of TIER_KEYS){
    const c = charOf(cast.tiers[k]);
    Object.assign(TIERS[k], {char:c, label:c.short, name:c.name, band:c.band, img:"krills/" + c.id + ".png", colour:c.colour});
  }
  // clever is the hidden tier: it dresses up as whoever you picked for nijika, and only gives itself
  // away (in its own colour) once it has been fished back up
  Object.assign(TIERS.clever, TIERS.nijika, {note:"clever", pts:TIERS.clever.pts, escort:TIERS.clever.escort, label:"Clever", colour:CLEVER_COLOUR});
}
applyTiers();

const $ = id => document.getElementById(id);
let i, total, log;
let warned = 0;
let depth = 0, frame = 0, scoreFrame = 0, ticker = 0, counter = 0, deadline = 0;
let best = null;           // the best tier hit so far this run
let phase = "menu";        // menu, count, answer, dive, result, surface, end
let skip = null;           // finishes the current animation early
let tierLines = [];        // where each tier would land during a dive

const metres = m => Math.round(m).toLocaleString("en-US") + "m";
const calm = matchMedia("(prefers-reduced-motion: reduce)");

function rockColour(m){
  let n = ROCK.findIndex(w => w[0] > m);
  if(n < 0) return `rgb(${ROCK.at(-1)[1]})`;
  const [d0,c0] = ROCK[n-1], [d1,c1] = ROCK[n];
  const k = (m-d0)/(d1-d0);
  return `rgb(${c0.map((c,j) => Math.round(c + (c1[j]-c)*k))})`;
}

// moves the "camera" to a depth: rock, scenery, depth ruler and readouts
function setDepth(m){
  depth = m;
  document.documentElement.style.setProperty("--rock", rockColour(m));
  $("depth").textContent = metres(m);
  $("zone").textContent = ZONES.filter(z => m >= z[0]).at(-1)[1];
  // the character starts at the top of the stage and works its way down all game
  const stage = $("stage"), diver = $("diver");
  const deepest = (deck.length || ROUNDS) * TIERS.nijika.pts * METRES_PER_POINT;
  const room = Math.max(0, stage.clientHeight - diver.offsetHeight - 20);
  const y = 10 + Math.min(1, m/deepest) * room;
  diver.style.top = y + "px";
  const visible = stage.clientHeight > 0;
  // screen position of the character, so depth marks line up with it
  const mid = visible ? stage.getBoundingClientRect().top + y + diver.offsetHeight/2 : innerHeight*0.62;
  const at = d => mid + (d-m)*PX_PER_METRE;
  $("sky").style.transform = `translateY(${at(0) - 36 - innerHeight}px)`;
  scrollCave(m, at(0));
  const span = innerHeight/PX_PER_METRE;
  let html = "";
  for(let d = Math.max(0, Math.floor((m-span)/100)*100); d <= m+span; d += 100)
    html += `<div class="mark" style="top:${at(d)}px">${metres(d)}</div>`;
  for(const [d,text] of FACTS)
    if(Math.abs(d-m) < span) html += `<div class="fact" style="top:${at(d)}px">${text}</div>`;
  for(const line of tierLines)
    html += `<div class="tier${m >= line.depth - 1 ? " passed" : ""}" style="top:${at(line.depth)}px;--tier:${line.colour}">${line.text}</div>`;
  if(visible) html += `<div class="you" style="top:${mid}px">YOU</div>`;
  $("marks").innerHTML = html;
}

let line = null;           // the fishing line, while a clever answer is being reeled in

// stops every running timer and animation
function halt(){
  line?.remove();
  line = null;
  clearInterval(ticker);
  clearInterval(counter);
  Sound.hush();
  cancelAnimationFrame(frame);
  cancelAnimationFrame(scoreFrame);
  skip = null;
  tierLines = [];
  $("alarm").className = "";
  $("play").classList.remove("low");
}

// runs draw(0..1) over ms; skip() jumps to the end
function animate(ms, draw, done){
  if(calm.matches) ms = 0;
  const began = performance.now();
  const end = () => { cancelAnimationFrame(frame); skip = null; draw(1); done(); };
  const step = now => {
    const k = ms ? Math.min(1, Math.max(0, now-began)/ms) : 1;
    if(k === 1) return end();
    draw(k);
    frame = requestAnimationFrame(step);
  };
  skip = end;
  frame = requestAnimationFrame(step);
}
const ease = k => k < .5 ? 4*k*k*k : 1 - Math.pow(-2*k+2, 3)/2;

function drawDots(){
  $("dots").innerHTML = deck.map((q,n) => {
    const t = log[n]?.t;
    const state = n < log.length ? "done" : n === i ? "now" : "";
    return `<i class="${state}"${t ? ` style="background:${t.colour}"` : ""}></i>`;
  }).join("");
}

// the character on screen: the best tier hit so far this run, or the same one all the time
function diverChar(){
  if(cast.mode === "constant") return charOf(cast.constant);
  return TIERS[best || "bocchi"].char;
}
// picture and nameplate (name and band, in the hair colour)
function showDiver(as){
  const c = as || diverChar();
  $("rimg").src = "krills/" + c.id + ".png";
  $("rimg").alt = c.name;
  $("plate").style.setProperty("--hair", c.colour);
  $("pname").textContent = c.name;
  $("pband").textContent = c.band;
}

// puts the chosen characters everywhere that shows a tier: the menu friends and the cave ledges
function applyCast(){
  applyTiers();
  for(const img of document.querySelectorAll(".friend[data-tier]")) img.src = TIERS[img.dataset.tier].img;
  for(const l of ledges) l.div.firstChild.src = TIERS[l.name].img;
  showDiver();
}

// ----- the CHARACTERS box -----
let pickFor = null;   // what the picker is choosing for: {kind:"tier",key} | {kind:"all"} | {kind:"diver"}

function who(c){
  return `<span class="who"><b>${esc(c.name)}</b><small>${esc(c.band)}</small></span>`;
}
function renderCast(){
  $("tierlist").innerHTML = TIER_KEYS.map(k => {
    const t = TIERS[k];
    return `<button class="slot" data-tier="${k}" style="--hair:${t.colour}"><img src="${t.img}" alt="">${who(t.char)}<em>${t.note}<br>${t.pts}pt</em></button>`;
  }).join("");
  for(const b of document.querySelectorAll("#modes button")) b.setAttribute("aria-pressed", String(b.dataset.mode === cast.mode));
  const c = charOf(cast.constant);
  $("diverrow").classList.toggle("hide", cast.mode !== "constant");
  $("diverpick").style.setProperty("--hair", c.colour);
  $("diverpick").innerHTML = `<img src="krills/${c.id}.png" alt="">${who(c)}`;
  $("modenote").textContent = cast.mode === "best"
    ? "you start as the first tier's character and change to the best tier you hit"
    : "you are the same character all game";
}
function showCast(view){
  $("castmain").classList.toggle("hide", view !== "main");
  $("castpick").classList.toggle("hide", view !== "pick");
  $("castbox").scrollTop = 0;
}
function openPick(target, title){
  pickFor = target;
  $("picktitle").textContent = title;
  const now = target.kind === "tier" ? cast.tiers[target.key] : target.kind === "diver" ? cast.constant : null;
  const bands = [...new Set(PICKABLE.map(c => c.band))];
  $("pickgrid").innerHTML = bands.map(b =>
    `<h3>${esc(b)}</h3><div class="grid">` + PICKABLE.filter(c => c.band === b).map(c =>
      `<button class="char${c.id === now ? " now" : ""}" data-id="${esc(c.id)}" style="--hair:${c.colour}"><img src="krills/${esc(c.id)}.png" alt=""><span>${esc(c.name)}</span></button>`
    ).join("") + `</div>`).join("");
  showCast("pick");
  Sound.play("open");
}
function choose(id){
  if(pickFor.kind === "tier") cast.tiers[pickFor.key] = id;
  else if(pickFor.kind === "all") for(const k of TIER_KEYS) cast.tiers[k] = id;
  else cast.constant = id;
  saveCast();
  applyCast();
  renderCast();
  showCast("main");
  Sound.play("tap");
}

function start(){
  halt();
  Sound.play("perform");
  FX.wipe();
  i = 0; total = 0; log = [];
  $("score").textContent = "0pt";
  best = null;
  showDiver();
  deck = [...QUESTIONS];
  for(let n = deck.length-1; n > 0; n--){
    const r = Math.floor(Math.random()*(n+1));
    [deck[n], deck[r]] = [deck[r], deck[n]];
  }
  let songs = 0;
  deck = deck.filter(q => q.type !== "song" || ++songs <= MAX_SONGS).slice(0, ROUNDS);
  for(const id of ["menu","end","surfacing"]) $(id).classList.add("hide");
  for(const id of ["hud","play","marks"]) $(id).classList.remove("hide");
  setDepth(0);
  show();
}

// the question appears first, with a short countdown before the clock starts
function show(){
  halt();
  phase = "count";
  $("prog").textContent = `QUESTION ${i+1} OF ${deck.length}`;
  // the words of the question drop in one after another
  $("q").replaceChildren(...deck[i].q.split(" ").flatMap((w,n) => {
    const span = document.createElement("span");
    span.textContent = w;
    span.style.setProperty("--n", n);
    return n ? [" ", span] : [span];
  }));
  Sound.play("appear", null, i ? 0 : .6);
  for(const id of ["res","next","tag"]) $(id).classList.add("hide");
  for(const id of ["inwrap","count"]) $(id).classList.remove("hide");
  $("play").className = "counting";
  $("stage").className = "stage";
  $("in").value = "";
  clearHint();
  drawDots();
  $("secs").textContent = SECONDS + "s";
  $("bar").style.transform = "scaleX(1)";
  setDepth(depth);
  let left = COUNTDOWN;
  const say = () => {
    $("count").textContent = `tuning up - clock starts in ${left}`;
    FX.bump($("count"), 1.12);
  };
  say();
  counter = setInterval(() => {
    if(--left > 0){ say(); Sound.play("count", left); }
    else begin();
  }, 1000);
  skip = begin;
}

function begin(){
  clearInterval(counter);
  skip = null;
  phase = "answer";
  $("play").className = "answering";
  $("count").classList.add("hide");
  $("in").focus({preventScroll:true});
  deadline = performance.now() + SECONDS*1000;
  warned = 6;
  Sound.play("go");
  const stage = $("stage").getBoundingClientRect();
  FX.word("GO!", innerWidth/2, stage.top + stage.height*.72, "#ffd166");
  ticker = setInterval(tick, 100);
  tick();
}

function tick(){
  const left = Math.max(0, deadline - performance.now())/1000;
  $("secs").textContent = Math.ceil(left) + "s";
  const second = Math.ceil(left);
  if(second > 0 && second < warned){ warned = second; Sound.play("warn", second); }
  $("bar").style.transform = `scaleX(${left/SECONDS})`;
  $("play").classList.toggle("low", left <= 7);
  $("alarm").className = left <= 5 ? "on" : "";
  if(left === 0) timeUp();
}

function clearHint(){
  $("hint").classList.add("hide");
  $("nope").classList.add("hide");
  $("inwrap").classList.remove("bad");
}

function shake(message){
  const wrap = $("inwrap");
  wrap.classList.remove("bad");
  void wrap.offsetWidth;  // restarts the animation on repeated wrong guesses
  wrap.classList.add("bad");
  const guess = $("in").value.trim();
  $("nope").textContent = message || (guess ? `"${guess}" is not on the list, try again` : "type an answer first");
  $("nope").classList.remove("hide");
  Sound.play("wrong");
  FX.quake($("play"), 5);
}

// what a typed guess stands for: an exact answer (hit), a shortened or mistyped one (fix),
// or nothing / too many things (neither)
function lookup(item, guess){
  if(!norm(guess)) return {};
  const hit = find(item, guess);
  if(hit) return {hit};
  // "exact" questions (keys, intervals) are too short to guess a correction for
  const starts = item.exact ? [] : partial(item, guess);
  if(starts.length > 1) return {many:true};
  const fix = starts[0] || (!item.exact && suggest(item, guess)?.entry) || null;
  return fix ? {fix} : {};
}

// only valid answers count: shortened or mistyped ones are offered as a correction,
// anything else shakes
function submit(){
  if(phase !== "answer") return;
  const item = deck[i], guess = $("in").value.trim();
  // a late submit (e.g. after the tab was in the background) still counts as time up
  if(performance.now() >= deadline){ timeUp(); return; }
  if(!norm(guess)){ clearHint(); shake(); return; }
  const {hit, fix, many} = lookup(item, guess);
  if(hit){ answer(hit); return; }
  clearHint();
  if(many){ shake(`"${guess}" fits more than one answer, type more`); return; }
  if(!fix){ shake(); return; }
  const full = fix.a[0];
  $("in").value = full;
  $("old").textContent = guess;
  $("new").textContent = full;
  $("hint").classList.remove("hide");
  Sound.play("fix");
  FX.bump($("in"), 1.05);
}

// the clock ran out: whatever is typed gets played if it matches (or autocorrects to) an answer,
// otherwise it is a miss
function timeUp(){
  if(phase !== "answer") return;
  const {hit, fix} = lookup(deck[i], $("in").value.trim());
  const entry = hit || fix || null;
  answer(entry, !!entry);
}

// crumbs flying off the character
function puff(count){
  if(calm.matches) return;
  const box = $("diver").getBoundingClientRect();
  for(let n = 0; n < count; n++){
    const b = document.createElement("div"), size = 3 + Math.random()*7;
    b.className = "puff";
    b.style.cssText = `left:${box.left + box.width/2 + (Math.random()-.5)*70}px;top:${box.top + box.height/2 + (Math.random()-.5)*30}px;width:${size}px;height:${size}px;--dx:${(Math.random()-.5)*60}px;animation-delay:${Math.random()*.2}s`;
    b.onanimationend = () => b.remove();
    $("cave").append(b);
  }
}

function countUp(el, from, to, ms, write){
  const began = performance.now();
  let shown = from;
  const step = now => {
    const k = calm.matches ? 1 : Math.min(1, Math.max(0, now-began)/ms);
    const value = Math.round(from + (to-from)*k);
    if(value !== shown){ shown = value; Sound.play("coin"); }
    el.textContent = write(value);
    if(k < 1) scoreFrame = requestAnimationFrame(step);
  };
  step(began);
}

// hit is the matched answer, or null when the timer ran out (the only way to miss)
function answer(hit, auto = false){
  // nicknames and other spellings are shown as the main name
  const guess = hit ? hit.a[0] : "(no answer)";
  halt();
  clearHint();
  phase = "dive";
  const t = hit ? TIERS[hit.tier] : null;
  // a clever answer plays out exactly like a nijika one until the hook shows up
  const fake = hit?.tier === "clever";
  const tier = fake ? "nijika" : hit?.tier;
  const look = t ? TIERS[tier] : null;
  const pts = t ? t.pts : 0;
  const sink = pts*METRES_PER_POINT;
  const before = total;
  total += pts;
  log.push({guess, t, depth: total*METRES_PER_POINT});
  $("inwrap").classList.add("hide");
  $("in").blur();
  $("play").className = "diving";

  const reveal = () => {
    phase = "result";
    tierLines = [];
    setDepth(depth);
    $("tag").classList.add("hide");
    $("play").className = "result";
    $("stage").classList.remove("diving");
    if(fake){
      line?.remove();
      line = null;
      cancelAnimationFrame(scoreFrame);
      $("stage").classList.remove("best", "hooked");
      showDiver();
      card({title:"FISHED OUT!", band:"CLEVER ANSWER", quote:`"${guess}"`, sub:"clever, but no doritillion" + (auto ? " - auto-played" : ""), colour:t.colour});
      $("rgain").textContent = gain(pts);
    }else{
      card(t ? {title:t.name, band:t.band, quote:`"${guess}"`, sub:t.note + (auto ? " - auto-played" : ""), colour:t.colour, best:tier === "nijika"}
             : {title:"TIME'S UP", quote:"nothing landed", sub:"you stay put", colour:"var(--warn)", miss:true});
      countUp($("rgain"), 0, pts, 500, gain);
    }
    $("score").textContent = total + "pt";
    drawDots();
    celebrate(hit, t);
    $("next").textContent = (i >= deck.length-1) ? "CLIMB OUT" : "NEXT";
    $("next").classList.remove("hide");
    $("next").focus({preventScroll:true});
  };

  if(!t){ reveal(); return; }  // you stay where you are
  if(!fake && (!best || t.pts > TIERS[best].pts)) best = hit.tier;
  showDiver(fake && cast.mode === "best" ? look.char : undefined);
  const from = before*METRES_PER_POINT;
  const deep = look.pts*METRES_PER_POINT;
  tierLines = TIER_KEYS.map(k => TIERS[k]).filter(x => x.pts <= look.pts)
    .map(x => ({depth: from + x.pts*METRES_PER_POINT, colour: x.colour, text: `${x.label.toUpperCase()} ${x.pts}`}));
  // the answer falls with the character, joined by more friends for rarer tiers
  const tag = $("tag");
  tag.innerHTML = `<span></span>` + Array.from({length:look.escort}, (_,n) =>
    `<img src="${look.img}" alt="" style="--x:${(n%2 ? 1 : -1)*(70 + (n>>1)*28)}px;--y:${-30 - (n%3)*8}px;animation-delay:-${n*.23}s">`).join("");
  tag.firstChild.textContent = guess;
  tag.style.setProperty("--tier", look.colour);
  tag.classList.remove("hide");
  $("stage").className = "stage diving";
  let puffs = 0, passed = 0;
  const secs = calm.matches ? 0 : (1300 + look.pts*20)/1000;
  Sound.play("strum");
  if(secs) Sound.play("dive", secs);
  FX.burst(...FX.centre($("diver")), {count:10, colours:[look.colour,"#fff"], spread:80});
  animate(1300 + look.pts*20, k => {
    setDepth(from + deep*ease(k));
    $("diver").style.transform = `translateX(${Math.sin(k*Math.PI*4)*28*(1-k)}px)`;
    // the tag trails just under the character, or sits above it when there is no room
    const diver = $("diver"), under = diver.offsetTop + diver.offsetHeight + 6;
    const fits = under + tag.offsetHeight <= $("stage").clientHeight;
    tag.style.top = (fits ? under : diver.offsetTop - tag.offsetHeight - 10) + "px";
    if(k*14 > puffs){ puffs++; puff(3); }
    if(k < .9) FX.streak();
    // cheer for every tier line on the way down
    while(k < 1 && passed < tierLines.length && depth >= tierLines[passed].depth - 1){
      const line = tierLines[passed];
      Sound.play("pass", passed++);
      FX.ring($("diver"), line.colour);
      // low on the screen, clear of the character and the question
      const stage = $("stage").getBoundingClientRect();
      FX.word(line.text.split(" ")[0] + "!", innerWidth/2, stage.bottom - 6, line.colour);
    }
  }, () => {
    $("diver").style.transform = "";
    $("stage").classList.toggle("best", tier === "nijika");
    puff(14);
    fake ? fishOut() : reveal();
  });

  // it looks like the doritillion... then something bites, and reels you back up to what it is worth
  function fishOut(){
    $("stage").classList.remove("diving");
    $("play").className = "result";
    card({title:look.name, band:look.band, quote:`"${guess}"`, sub:look.note, colour:look.colour, best:true});
    countUp($("rgain"), 0, look.pts, 500, gain);
    celebrate({tier:"nijika"}, look);
    const diver = $("diver");
    // where the hook catches: the top of the character's head
    const grip = () => { const r = diver.getBoundingClientRect(); return [r.left + r.width/2, r.top + 8]; };
    animate(1600, () => {}, () => {
      line = FX.hook();
      animate(650, k => { const [x, y] = grip(); line.to(x + (1-k)*40*Math.sin(k*9), y*ease(k)); }, () => {
        Sound.hush();
        Sound.play("bite");
        $("stage").classList.remove("best");
        $("stage").classList.add("hooked");
        FX.word("HOOKED!", ...grip(), CLEVER_COLOUR);
        FX.quake($("app"), 9);
        cancelAnimationFrame(scoreFrame);
        animate(500, () => line.to(...grip()), () => {
          if(!calm.matches) Sound.play("reel", 1.4);
          const bottom = from + deep;
          animate(1500, k => {
            // a heave, a slip, then all the way up to the 15 point mark
            const pull = k < .4 ? .55*ease(k/.4) : k < .55 ? .55 - .08*ease((k-.4)/.15) : .47 + .53*ease((k-.55)/.45);
            setDepth(bottom + (from + sink - bottom)*pull);
            diver.style.transform = `translateX(${Math.sin(k*40)*7*(1-k)}px)`;
            line.to(...grip());
            const under = diver.offsetTop + diver.offsetHeight + 6;
            $("tag").style.top = (under + $("tag").offsetHeight <= $("stage").clientHeight ? under : diver.offsetTop - $("tag").offsetHeight - 10) + "px";
            $("rgain").textContent = gain(Math.round(look.pts + (pts - look.pts)*pull));
            if(Math.random() < .5) FX.streak();
          }, () => { diver.style.transform = ""; reveal(); });
        });
      });
    });
  }
}

// writes the result card that takes the question's place
function card({title, band, quote, sub, colour, best, miss}){
  const res = $("res");
  res.className = "res hide";
  void res.offsetWidth;        // lets the card animate in again when it is rewritten
  res.className = "res" + (miss ? " miss" : "") + (best ? " best" : "");
  res.style.setProperty("--tier", colour);
  $("rpts").textContent = title.toUpperCase();
  $("rpts").style.setProperty("--len", title.length);
  $("rband").textContent = (band || "").toUpperCase();
  $("rband").classList.toggle("hide", !band);
  $("rquote").textContent = quote;
  $("rsub").textContent = sub;
}
const gain = v => `+${v} PTS - down ${metres(v*METRES_PER_POINT)}`;

// the landing: more noise and more confetti for rarer answers
function celebrate(hit, t){
  if(!t){
    Sound.play("miss");
    FX.flash("#ff4d5e");
    FX.quake($("app"), 10);
    return;
  }
  const rank = hit.tier === "clever" ? 1 : TIER_KEYS.indexOf(hit.tier);
  Sound.hush();
  Sound.play("land");
  Sound.play(hit.tier, null, .08);
  const at = FX.centre($("diver"));
  FX.flash(t.colour);
  FX.ring($("diver"), t.colour);
  FX.ring($("diver"), "#fff", 130);
  FX.burst(...at, {count:18 + rank*12, colours:[t.colour,"#fff","#ffd166"], spread:110 + rank*35});
  FX.burst(...at, {count:3 + rank*2, img:t.img, spread:120 + rank*30});
  FX.fly(`+${t.pts}`, $("diver"), $("score"), t.colour);
  setTimeout(() => FX.bump($("score"), 1.6), 750);
  if(rank >= 2) FX.quake($("app"), rank*3);
  const top = hit.tier === "nijika";
  if(rank >= 3) FX.rain(top ? 50 : 30, top ? {img:TIERS.nijika.img} : {colours:[t.colour,"#fff"]});
}

function next(){
  if(phase !== "result") return;
  Sound.play("next");
  if(i >= deck.length-1){ surface(); return; }
  i++; show();
}

// climb back out before showing the results
function surface(){
  halt();
  phase = "surface";
  $("play").classList.add("hide");
  $("hud").classList.add("hide");
  $("surfacing").classList.remove("hide");
  const from = depth;
  if(!calm.matches) Sound.play("climb");
  animate(1800, k => { setDepth(from*(1-ease(k))); if(Math.random() < .08) puffAnywhere(); }, finish);
}

function puffAnywhere(){
  const b = document.createElement("div");
  b.className = "puff";
  b.style.cssText = `left:${Math.random()*innerWidth}px;top:${Math.random()*innerHeight}px;width:8px;height:8px;--dx:0px`;
  b.onanimationend = () => b.remove();
  $("cave").append(b);
}

function finish(){
  phase = "end";
  $("surfacing").classList.add("hide");
  $("end").classList.remove("hide");
  $("marks").classList.add("hide");  // keep the recap easy to read
  countUp($("total"), 0, total*METRES_PER_POINT, 1200, metres);
  $("totalpts").textContent = total + "pt";
  // dive log: the rarer the answer, the deeper it hangs
  $("chart").innerHTML = log.map((l,n) =>
    `<div style="--deep:${(l.t?l.t.pts:0)/100};--wait:${.3+n*.12}s">${l.t?`<i style="background:${l.t.colour}"></i><img src="${l.t.img}" alt="">`:`<b>-</b>`}</div>`).join("");
  $("recap").innerHTML = log.map((l,n) =>
    `<div class="row" style="--wait:${.3+n*.12}s">${l.t?`<img src="${l.t.img}" alt="${l.t.name}">`:`<i>-</i>`}<span></span><b>+${l.t?l.t.pts:0}<br>${metres(l.depth)}</b></div>`).join("");
  [...$("recap").querySelectorAll("span")].forEach((s,n)=> {
    s.textContent = log[n].guess;
    const t = log[n].t;
    if(!t) return;
    const who = document.createElement("small");
    who.textContent = t.name + " - " + t.band;
    who.style.color = t.colour;
    s.append(who);
  });
  Sound.hush();
  log.forEach((l,n) => Sound.play("row", n, .3 + n*.12));
  Sound.play("finale", null, .5 + log.length*.12);
  FX.wipe();
  if(total) FX.rain(30 + Math.min(40, total/10), total >= 400 ? {img:TIERS.nijika.img} : {});
  $("again").focus({preventScroll:true});
}

function menu(){
  halt();
  phase = "menu";
  for(const id of ["hud","play","end","surfacing","marks"]) $(id).classList.add("hide");
  $("menu").classList.remove("hide");
  setDepth(0);
  $("start").focus({preventScroll:true});
}

// scenery positions are random but fixed for the whole visit
let doritos = [], ledges = [];

function makeCave(){
  const decor = $("decor");
  decor.innerHTML = "";
  // Doritos crowd the walls first, then spread towards the middle
  doritos = Array.from({length:MAX_DORITOS}, (_,n) => {
    const img = document.createElement("img");
    img.src = DORITO;
    img.alt = "";
    img.className = "dorito";
    const edge = Math.random()*(n < 30 ? .18 : .45);
    const x = n%2 ? edge : 1-edge;
    const size = 34 + Math.random()*46;
    img.style.cssText = `width:${size}px;height:${size}px;rotate:${Math.random()*70-35}deg`;
    decor.append(img);
    return {img, x, size, y:Math.random(), speed:.35 + size/160};
  });
  // the others sit on ledges, alternating sides
  ledges = ["bocchi","ryo","kita","kikuri"].map((name,n) => {
    const div = document.createElement("div");
    div.className = "ledge " + (n%2 ? "right" : "left");
    div.innerHTML = `<img src="${TIERS[name].img}" alt="">`;
    decor.append(div);
    return {div, name, depth:350 + n*600};
  });
}

function scrollCave(m, ground){
  $("wallL").style.backgroundPositionY = $("wallR").style.backgroundPositionY = `${-m*.4}px`;
  // nothing from underground may show up in the sky
  $("decor").style.clipPath = $("wallL").style.clipPath = $("wallR").style.clipPath =
    `inset(${Math.max(0, ground)}px 0 0 0)`;
  const count = Math.floor(Math.min(1, m/(ROUNDS*1000*.85))*MAX_DORITOS);
  const height = innerHeight + 100;
  doritos.forEach((d,n) => {
    d.img.classList.toggle("found", n < count);
    const y = ((d.y*height - m*d.speed) % height + height) % height - 80;
    d.img.style.transform = `translate(${d.x*(innerWidth - d.size)}px, ${y}px)`;
  });
  // each ledge comes round again every 2400 m
  for(const l of ledges){
    const offset = ((l.depth - m) % 2400 + 3600) % 2400 - 1200;
    l.div.style.transform = `translateY(${innerHeight*.62 + offset*PX_PER_METRE*1.2}px)`;
  }
}

function makeDust(){
  $("dust").innerHTML = Array.from({length:16}, () => {
    const size = 2 + Math.random()*4, secs = 7 + Math.random()*11;
    return `<div class="speck" style="left:${Math.random()*100}%;width:${size}px;height:${size}px;animation-duration:${secs}s;animation-delay:-${Math.random()*secs}s"></div>`;
  }).join("");
}

function fail(message){
  $("error").textContent = message;
}

$("go").onclick = submit;
// keeps the mobile keyboard open when STRUM is tapped
$("go").addEventListener("pointerdown", e => e.preventDefault());
$("in").addEventListener("input", clearHint);
$("start").onclick = start;
$("party").onclick = () => { location.href = "party.html"; };
$("info").onclick = () => $("about").showModal();
$("about").addEventListener("close", () => Sound.play("close"));
// tapping outside the box closes it too
$("about").addEventListener("click", e => { if(e.target === $("about")) $("about").close(); });
$("tomenu").onclick = () => { menu(); FX.wipe(); };

// ----- character selection wiring -----
$("cast").onclick = () => { Sound.play("open"); renderCast(); showCast("main"); $("castbox").showModal(); };
$("castbox").addEventListener("close", () => Sound.play("close"));
$("castbox").addEventListener("click", e => { if(e.target === $("castbox")) $("castbox").close(); });
$("tierlist").addEventListener("click", e => {
  const slot = e.target.closest(".slot");
  if(slot) openPick({kind:"tier", key:slot.dataset.tier}, `${TIERS[slot.dataset.tier].note.toUpperCase()} - ${TIERS[slot.dataset.tier].pts}pt`);
});
$("allsame").onclick = () => openPick({kind:"all"}, "ALL TIERS");
$("castreset").onclick = () => { cast = defaultCast(); saveCast(); applyCast(); renderCast(); Sound.play("fix"); };
$("modes").addEventListener("click", e => {
  const b = e.target.closest("button");
  if(!b) return;
  cast.mode = b.dataset.mode;
  saveCast(); applyCast(); renderCast(); Sound.play("tap");
});
$("diverpick").onclick = () => openPick({kind:"diver"}, "YOUR CHARACTER");
$("pickgrid").addEventListener("click", e => {
  const b = e.target.closest(".char");
  if(b) choose(b.dataset.id);
});
$("pickback").onclick = () => { showCast("main"); Sound.play("close"); };

// ----- sound and sparkle for everything you can touch -----
function showMute(){
  for(const b of document.querySelectorAll(".mute")) b.setAttribute("aria-pressed", String(!Sound.muted));
}
for(const b of document.querySelectorAll(".mute")){
  b.addEventListener("pointerdown", e => e.preventDefault());  // keeps the keyboard open
  b.onclick = () => { Sound.toggle(); showMute(); Sound.play("tap"); };
}
showMute();
document.addEventListener("click", e => {
  const button = e.target.closest("button");
  if(button){
    // PERFORM, STRUM, NEXT and NEXT TRACK have their own sounds
    if(["tomenu","info","party"].includes(button.id)) Sound.play(button.id === "info" ? "open" : "tap");
    if(e.clientX || e.clientY) FX.burst(e.clientX, e.clientY, {count:10, colours:["#ffd166","#fff","#ff5cab"], spread:55});
    return;
  }
  // everything else answers back too
  const toy = e.target.closest(".friend,.chip,.diver,h1");
  if(toy){
    Sound.play(toy.matches(".chip") ? "crunch" : "squeak");
    FX.bump(toy, 1.35);
    FX.burst(...FX.centre(toy), {count:12, colours:["#fff","#ffd166"], spread:70,
      img:toy.matches(".chip") ? DORITO : null});
    return;
  }
  if(!skip && e.target.closest(".box,.mid,.card,.res,.top,.row,.chart,.big,.count,.hint,.nope")){
    Sound.play("soft");
    FX.bump(e.target.closest(".box,.mid,.card,.res,.top,.row,.chart,.big,.count,.hint,.nope"), 1.04);
  }
}, true);
$("in").addEventListener("focus", () => { if(phase === "answer") Sound.play("focus"); });
$("in").addEventListener("input", e => Sound.play(e.inputType?.startsWith("delete") ? "erase" : "type"));
$("next").onclick = next;
$("again").onclick = start;
// preventDefault stops the same Enter press from also clicking the NEXT button
$("in").addEventListener("keydown", e => {
  if(e.key==="Enter" && !e.isComposing){
    e.preventDefault();
    if(!e.repeat) submit();  // holding Enter must not confirm a correction by itself
  }
});
$("in").addEventListener("input", () => { if(phase === "answer") puff(2); });
// tap or press Enter to skip the countdown or an animation
$("app").addEventListener("click", e => { if(!e.target.closest("button,input")) skip?.(); });
document.addEventListener("keydown", e => {
  if(e.key==="Enter" && !e.repeat && !e.defaultPrevented && skip){ e.preventDefault(); skip(); }
});
function fit(){
  const view = window.visualViewport;
  const root = document.documentElement.style;
  root.setProperty("--height", (view ? view.height : innerHeight) + "px");
  root.setProperty("--top", (view ? view.offsetTop : 0) + "px");
  setDepth(depth);
}
addEventListener("resize", fit);
window.visualViewport?.addEventListener("resize", fit);
window.visualViewport?.addEventListener("scroll", fit);
// re-place the character whenever the cave area changes size (e.g. a longer question)
new ResizeObserver(() => setDepth(depth)).observe($("stage"));
makeCave();
makeDust();
applyCast();
fit();
menu();

// reads the question database (edit it with qdb.py) into the shape the game uses
async function loadQuestions(){
  const [SQL, file] = await Promise.all([
    initSqlJs({locateFile: name => "vendor/" + name}),
    fetch("questions.db", {cache:"no-cache"}).then(r => { if(!r.ok) throw new Error(r.status); return r.arrayBuffer(); })
  ]);
  const db = new SQL.Database(new Uint8Array(file));
  const rows = sql => db.exec(sql)[0]?.values || [];
  const questions = new Map(rows("SELECT id, text, type, exact FROM questions ORDER BY id")
    .map(([id,q,type,exact]) => [id, {q, type, exact:!!exact, answers:[]}]));
  const answers = new Map();
  for(const [id,qid,tier,name] of rows("SELECT a.id, a.question_id, a.tier, n.name FROM answers a JOIN names n ON n.answer_id = a.id ORDER BY a.id, n.position")){
    if(!answers.has(id)){
      answers.set(id, {a:[], tier});
      questions.get(qid).answers.push(answers.get(id));
    }
    answers.get(id).a.push(name);
  }
  db.close();
  return [...questions.values()].filter(q => q.answers.length);
}

loadQuestions()
  .then(list => {
    QUESTIONS = list;
    if(QUESTIONS.length === 0){
      fail("No questions yet. Add them with qdb.py.");
    }else{
      $("start").disabled = false;
      $("start").focus({preventScroll:true});
    }
  })
  .catch(() => fail("Could not load questions.db. Run a local server (see README)."));
