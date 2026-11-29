let QUESTIONS = [];
let deck = [];
const ROUNDS = 7;
const MAX_SONGS = 2;
const SECONDS = 25;        // time limit per question
const METRES_PER_POINT = 10;
const PX_PER_METRE = 0.6;  // how fast depth markers move past
const ZONES = [[0,"SUNLIGHT"],[200,"TWILIGHT"],[1000,"MIDNIGHT"],[4000,"ABYSS"],[6000,"HADAL"]];
const WATER = [[0,[18,100,143]],[200,[14,80,122]],[1000,[10,48,88]],[2500,[7,31,62]],[4000,[4,16,36]],[6000,[1,4,12]]];

const COUNTDOWN = 3;       // seconds to read the question before the clock starts
// real depths, shown as you sink past them
const FACTS = [[200,"sunlight fades out"],[332,"deepest scuba dive"],[500,"emperor penguins dive here"],
  [1000,"the midnight zone"],[2000,"sperm whales hunt here"],[3800,"the Titanic wreck"],[6000,"the hadal zone"]];

const TIERS = {
  bocchi:{label:"Bocchi", note:"common",    pts:10,  img:"krills/bocchi.png", colour:"#ff5cab", escort:0},
  ryo:   {label:"Ryo",    note:"schooler",  pts:35,  img:"krills/ryo.png",    colour:"#7d97ff", escort:3},
  kita:  {label:"Kita",   note:"rare",      pts:60,  img:"krills/kita.png",   colour:"#ff6272", escort:4},
  kikuri:{label:"Kikuri", note:"deep cut",  pts:85,  img:"krills/kikuri.png", colour:"#bd80ff", escort:5},
  nijika:{label:"Nijika", note:"krillion",  pts:100, img:"krills/nijika.png", colour:"#ffc14d", escort:7}
};

const $ = id => document.getElementById(id);
let i, total, log;
let depth = 0, frame = 0, scoreFrame = 0, ticker = 0, counter = 0, deadline = 0;
let phase = "menu";        // menu, count, answer, dive, result, surface, end
let skip = null;           // finishes the current animation early
let tierLines = [];        // where each tier would land during a dive

const metres = m => Math.round(m).toLocaleString("en-US") + "m";
const calm = matchMedia("(prefers-reduced-motion: reduce)");

function waterColour(m){
  let n = WATER.findIndex(w => w[0] > m);
  if(n < 0) return `rgb(${WATER.at(-1)[1]})`;
  const [d0,c0] = WATER[n-1], [d1,c1] = WATER[n];
  const k = (m-d0)/(d1-d0);
  return `rgb(${c0.map((c,j) => Math.round(c + (c1[j]-c)*k))})`;
}

// moves the "camera" to a depth: water, scenery, depth ruler and readouts
function setDepth(m){
  depth = m;
  document.documentElement.style.setProperty("--water", waterColour(m));
  $("depth").textContent = metres(m);
  $("zone").textContent = ZONES.filter(z => m >= z[0]).at(-1)[1];
  // the krill starts at the top of the stage and works its way down all game
  const stage = $("stage"), diver = $("diver");
  const deepest = (deck.length || ROUNDS) * TIERS.nijika.pts * METRES_PER_POINT;
  const y = 6 + Math.min(1, m/deepest) * Math.max(0, stage.clientHeight - diver.offsetHeight - 12);
  diver.style.top = y + "px";
  const visible = stage.clientHeight > 0;
  // screen position of the krill, so depth marks line up with it
  const mid = visible ? stage.getBoundingClientRect().top + y + diver.offsetHeight/2 : innerHeight*0.62;
  const at = d => mid + (d-m)*PX_PER_METRE;
  $("sky").style.transform = `translateY(${at(0) - 36 - innerHeight}px)`;
  $("scenery").style.opacity = Math.max(.25, 1 - m/4000);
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

// stops every running timer and animation
function halt(){
  clearInterval(ticker);
  clearInterval(counter);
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

function start(){
  halt();
  i = 0; total = 0; log = [];
  $("score").textContent = "0pt";
  $("rimg").src = TIERS.bocchi.img;
  $("rimg").alt = "";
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
  $("q").textContent = deck[i].q;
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
  const say = () => $("count").textContent = `diving - clock starts in ${left}`;
  say();
  counter = setInterval(() => { if(--left > 0) say(); else begin(); }, 1000);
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
  ticker = setInterval(tick, 100);
  tick();
}

function tick(){
  const left = Math.max(0, deadline - performance.now())/1000;
  $("secs").textContent = Math.ceil(left) + "s";
  $("bar").style.transform = `scaleX(${left/SECONDS})`;
  $("play").classList.toggle("low", left <= 7);
  $("alarm").className = left <= 5 ? "on" : "";
  if(left === 0) answer(null);
}

function clearHint(){
  $("hint").classList.add("hide");
  $("nope").classList.add("hide");
  $("inwrap").classList.remove("bad");
}

function shake(){
  const wrap = $("inwrap");
  wrap.classList.remove("bad");
  void wrap.offsetWidth;  // restarts the animation on repeated wrong guesses
  wrap.classList.add("bad");
  const guess = $("in").value.trim();
  $("nope").textContent = guess ? `"${guess}" is not on the list, try again` : "type an answer first";
  $("nope").classList.remove("hide");
}

// only valid answers dive: typos are offered as a correction, anything else shakes
function submit(){
  if(phase !== "answer") return;
  const item = deck[i], guess = $("in").value.trim();
  // a late submit (e.g. after the tab was in the background) still counts as time up
  if(performance.now() >= deadline){ answer(null); return; }
  if(!norm(guess)){ clearHint(); shake(); return; }
  const hit = find(item, guess);
  if(hit){ answer(hit); return; }
  const fix = suggest(item, guess);
  clearHint();
  if(!fix){ shake(); return; }
  $("in").value = fix.alias;
  $("old").textContent = guess;
  $("new").textContent = fix.alias;
  $("hint").classList.remove("hide");
}

// bubbles drifting up from the krill
function puff(count){
  if(calm.matches) return;
  const box = $("diver").getBoundingClientRect();
  for(let n = 0; n < count; n++){
    const b = document.createElement("div"), size = 3 + Math.random()*7;
    b.className = "puff";
    b.style.cssText = `left:${box.left + box.width/2 + (Math.random()-.5)*70}px;top:${box.top + box.height/2 + (Math.random()-.5)*30}px;width:${size}px;height:${size}px;--dx:${(Math.random()-.5)*60}px;animation-delay:${Math.random()*.2}s`;
    b.onanimationend = () => b.remove();
    $("sea").append(b);
  }
}

function countUp(el, from, to, ms, write){
  const began = performance.now();
  const step = now => {
    const k = calm.matches ? 1 : Math.min(1, Math.max(0, now-began)/ms);
    el.textContent = write(Math.round(from + (to-from)*k));
    if(k < 1) scoreFrame = requestAnimationFrame(step);
  };
  step(began);
}

// hit is the matched answer, or null when the timer ran out (the only way to miss)
function answer(hit){
  const guess = hit ? $("in").value.trim() : "(no answer)";
  halt();
  clearHint();
  phase = "dive";
  const t = hit ? TIERS[hit.tier] : null;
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
    $("res").className = "res" + (t ? "" : " miss") + (hit?.tier === "nijika" ? " best" : "");
    $("res").style.setProperty("--tier", t ? t.colour : "var(--warn)");
    $("ricon").src = t ? t.img : TIERS.bocchi.img;
    $("rpts").textContent = t ? t.label.toUpperCase() : "TIME'S UP";
    $("rquote").textContent = t ? `"${guess}"` : "nothing landed";
    $("rsub").textContent = t ? t.note : "the krill stays put";
    countUp($("rgain"), 0, pts, 500, v => `+${v} PTS - sink ${metres(v*METRES_PER_POINT)}`);
    $("score").textContent = total + "pt";
    if(pts) $("score").animate?.([{transform:"scale(1.5)"},{transform:"scale(1)"}], 400);
    drawDots();
    $("next").textContent = (i >= deck.length-1) ? "SURFACE" : "NEXT";
    $("next").classList.remove("hide");
    $("next").focus({preventScroll:true});
  };

  if(!t){ reveal(); return; }  // the krill stays where it is
  $("rimg").src = t.img;
  $("rimg").alt = t.label + " krill";
  const from = before*METRES_PER_POINT;
  tierLines = Object.values(TIERS).filter(x => x.pts <= pts)
    .map(x => ({depth: from + x.pts*METRES_PER_POINT, colour: x.colour, text: `${x.label.toUpperCase()} ${x.pts}`}));
  // the answer sinks with the krill, joined by more krill for rarer tiers
  const tag = $("tag");
  tag.innerHTML = `<span></span>` + Array.from({length:t.escort}, (_,n) =>
    `<img src="${t.img}" alt="" style="--x:${Math.cos(n/t.escort*6.28)*120}px;--y:${Math.sin(n/t.escort*6.28)*48}px;animation-delay:-${n*.23}s">`).join("");
  tag.firstChild.textContent = guess;
  tag.style.setProperty("--tier", t.colour);
  tag.classList.remove("hide");
  $("stage").className = "stage diving";
  let puffs = 0;
  animate(1300 + pts*20, k => {
    setDepth(from + sink*ease(k));
    $("diver").style.transform = `translateX(${Math.sin(k*Math.PI*4)*28*(1-k)}px)`;
    // the tag trails just under the krill, kept inside the water
    const under = $("diver").offsetTop + $("diver").offsetHeight + 8;
    tag.style.top = Math.min(under, $("stage").clientHeight - tag.offsetHeight) + "px";
    if(k*14 > puffs){ puffs++; puff(3); }
  }, () => {
    $("diver").style.transform = "";
    $("stage").classList.toggle("best", hit.tier === "nijika");
    puff(14);
    reveal();
  });
}

function next(){
  if(phase !== "result") return;
  if(i >= deck.length-1){ surface(); return; }
  i++; show();
}

// swim back up before showing the results
function surface(){
  halt();
  phase = "surface";
  $("play").classList.add("hide");
  $("hud").classList.add("hide");
  $("surfacing").classList.remove("hide");
  const from = depth;
  animate(1800, k => { setDepth(from*(1-ease(k))); if(Math.random() < .08) puffAnywhere(); }, finish);
}

function puffAnywhere(){
  const b = document.createElement("div");
  b.className = "puff";
  b.style.cssText = `left:${Math.random()*innerWidth}px;top:${Math.random()*innerHeight}px;width:8px;height:8px;--dx:0px`;
  b.onanimationend = () => b.remove();
  $("sea").append(b);
}

function finish(){
  phase = "end";
  $("surfacing").classList.add("hide");
  $("end").classList.remove("hide");
  $("marks").classList.add("hide");  // keep the recap easy to read
  countUp($("total"), 0, total*METRES_PER_POINT, 1200, metres);
  $("totalpts").textContent = total + "pt";
  // dive log: the rarer the answer, the deeper its krill hangs
  $("chart").innerHTML = log.map((l,n) =>
    `<div style="--deep:${(l.t?l.t.pts:0)/100};--wait:${.3+n*.12}s">${l.t?`<i style="background:${l.t.colour}"></i><img src="${l.t.img}" alt="">`:`<b>-</b>`}</div>`).join("");
  $("recap").innerHTML = log.map((l,n) =>
    `<div class="row" style="--wait:${.3+n*.12}s">${l.t?`<img src="${l.t.img}" alt="${l.t.label}">`:`<i>-</i>`}<span></span><b>+${l.t?l.t.pts:0}<br>${metres(l.depth)}</b></div>`).join("");
  [...$("recap").querySelectorAll("span")].forEach((s,n)=> s.textContent = log[n].guess);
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

// kelp along both edges and a few fish passing by
function makeScenery(){
  let html = "";
  for(let n = 0; n < 8; n++){
    const left = n < 4 ? n*5 - 3 : 80 + (n-4)*5;
    html += `<div class="kelp" style="left:${left}%;height:${22 + Math.random()*34}%;animation-delay:-${Math.random()*6}s"></div>`;
  }
  for(let n = 0; n < 9; n++){
    const secs = 14 + Math.random()*18;
    html += `<div class="fish${n%2 ? " back" : ""}" style="top:${20 + Math.random()*65}%;animation-duration:${secs}s;animation-delay:-${Math.random()*secs}s"></div>`;
  }
  $("scenery").innerHTML = html;
}

function makeBubbles(){
  $("bubbles").innerHTML = Array.from({length:18}, () => {
    const size = 4 + Math.random()*8, secs = 6 + Math.random()*10;
    return `<div class="bubble" style="left:${Math.random()*100}%;width:${size}px;height:${size}px;animation-duration:${secs}s;animation-delay:-${Math.random()*secs}s"></div>`;
  }).join("");
}

function fail(message){
  $("error").textContent = message;
}

$("go").onclick = submit;
// keeps the mobile keyboard open when DIVE is tapped
$("go").addEventListener("pointerdown", e => e.preventDefault());
$("in").addEventListener("input", clearHint);
$("start").onclick = start;
$("tomenu").onclick = menu;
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
// re-place the krill whenever the water area changes size (e.g. a longer question)
new ResizeObserver(() => setDepth(depth)).observe($("stage"));
makeBubbles();
makeScenery();
fit();
menu();

fetch("questions.json")
  .then(r => { if(!r.ok) throw new Error(r.status); return r.json(); })
  .then(d => {
    QUESTIONS = d.questions || [];
    if(QUESTIONS.length === 0){
      fail("No questions yet. Add them to questions.json.");
    }else{
      $("start").disabled = false;
      $("start").focus({preventScroll:true});
    }
  })
  .catch(() => fail("Could not load questions.json. Run a local server (see README)."));
