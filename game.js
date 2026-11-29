let QUESTIONS = [];
let deck = [];
const ROUNDS = 7;
const MAX_SONGS = 2;
const SECONDS = 25;        // time limit per question
const METRES_PER_POINT = 10;
const PX_PER_METRE = 0.6;  // how fast depth markers move past
const ZONES = [[0,"SUNLIGHT"],[200,"TWILIGHT"],[1000,"MIDNIGHT"],[4000,"ABYSS"],[6000,"HADAL"]];
const WATER = [[0,[18,100,143]],[200,[14,80,122]],[1000,[10,48,88]],[2500,[7,31,62]],[4000,[4,16,36]],[6000,[1,4,12]]];

const TIERS = {
  bocchi:{label:"Bocchi", note:"common",    pts:10,  img:"krills/bocchi.png"},
  ryo:   {label:"Ryo",    note:"schooler",  pts:35,  img:"krills/ryo.png"},
  kita:  {label:"Kita",   note:"rare",      pts:60,  img:"krills/kita.png"},
  kikuri:{label:"Kikuri", note:"deep cut",  pts:85,  img:"krills/kikuri.png"},
  nijika:{label:"Nijika", note:"krillion",  pts:100, img:"krills/nijika.png"}
};

const $ = id => document.getElementById(id);
// strips accents and punctuation but keeps Japanese text (including dakuten)
const norm = s => String(s).toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f'’]/g,"").normalize("NFKC").replace(/[^\p{L}\p{M}\p{N}]+/gu," ").trim();

let i, total, log;
let depth = 0, frame = 0, ticker = 0, deadline = 0, skipDive = null;

const metres = m => Math.round(m).toLocaleString("en-US") + "m";
const calm = matchMedia("(prefers-reduced-motion: reduce)");

function waterColour(m){
  let n = WATER.findIndex(w => w[0] > m);
  if(n < 0) return `rgb(${WATER.at(-1)[1]})`;
  const [d0,c0] = WATER[n-1], [d1,c1] = WATER[n];
  const k = (m-d0)/(d1-d0);
  return `rgb(${c0.map((c,j) => Math.round(c + (c1[j]-c)*k))})`;
}

// moves the "camera" to a depth: water colour, markers and readouts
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
  // depth markers line up with the krill, so it sits exactly at its depth
  const mid = stage.getBoundingClientRect().top + y + diver.offsetHeight/2, span = innerHeight/PX_PER_METRE;
  let html = "";
  for(let d = Math.max(0, Math.floor((m-span)/100)*100); d <= m+span; d += 100)
    html += `<div class="mark" style="top:${mid + (d-m)*PX_PER_METRE}px">${metres(d)}</div>`;
  $("marks").innerHTML = html;
}

function start(){
  i = 0; total = 0; log = [];
  cancelAnimationFrame(frame);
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
  $("end").classList.add("hide");
  $("marks").classList.remove("hide");
  $("play").classList.remove("hide");
  setDepth(0);
  show();
}

function show(){
  const item = deck[i];
  $("prog").textContent = `${i+1}/${deck.length}`;
  $("q").textContent = item.q;
  $("res").classList.add("hide");
  $("inwrap").classList.remove("hide");
  $("stage").className = "stage";
  $("in").value = "";
  $("in").focus();
  deadline = performance.now() + SECONDS*1000;
  clearInterval(ticker);
  ticker = setInterval(tick, 100);
  tick();
}

function tick(){
  const left = Math.max(0, deadline - performance.now())/1000;
  $("secs").textContent = Math.ceil(left) + "s";
  $("bar").style.transform = `scaleX(${left/SECONDS})`;
  $("play").classList.toggle("low", left <= 7);
  if(left === 0) answer(true);
}

function find(item, guess){
  // ignore spacing so "Fuwafuwa Time" matches "Fuwa Fuwa Time"
  const key = s => norm(s).replace(/ /g,"");
  const g = key(guess);
  if(!g) return null;
  return item.answers.find(x => x.a.some(n => key(n) === g)) || null;
}

function submit(){
  if(norm($("in").value)) answer(false);
}

function answer(timedOut){
  clearInterval(ticker);
  const guess = $("in").value.trim();
  // a late submit (e.g. after the tab was in the background) still counts as time up
  if(performance.now() >= deadline) timedOut = true;
  const hit = timedOut ? null : find(deck[i], guess);
  const t = hit ? TIERS[hit.tier] : null;
  const pts = t ? t.pts : 0;
  const sink = pts*METRES_PER_POINT;
  total += pts;
  log.push({guess: guess || "(no answer)", t, depth: total*METRES_PER_POINT});
  $("inwrap").classList.add("hide");
  $("in").blur();

  const reveal = () => {
    $("stage").classList.remove("diving");
    $("res").classList.remove("hide");
    $("res").className = "res" + (t ? "" : " miss") + (hit?.tier === "nijika" ? " best" : "");
    $("rpts").textContent = t ? `${t.label.toUpperCase()} +${pts}` : timedOut ? "TIME'S UP +0" : "MISS +0";
    $("rsub").textContent = t ? `${t.note} · ${guess}` : guess;
    $("score").textContent = total + "pt";
    $("next").textContent = (i >= deck.length-1) ? "FINISH" : "NEXT";
    $("next").focus({preventScroll:true});
  };

  if(!t){ reveal(); return; }  // the krill stays where it is
  $("rimg").src = t.img;
  $("rimg").alt = t.label + " krill";
  dive(depth, depth + sink, 800 + pts*20, hit.tier === "nijika", reveal);
}

// the krill swims on from where it stopped while the ocean scrolls past
function dive(from, to, ms, best, done){
  const stage = $("stage"), diver = $("diver");
  stage.className = "stage diving";
  if(calm.matches) ms = 0;
  const began = performance.now();
  const finishDive = () => {
    cancelAnimationFrame(frame);
    skipDive = null;
    setDepth(to);
    diver.style.transform = "";
    stage.classList.toggle("best", best);
    done();
  };
  skipDive = finishDive;
  const step = now => {
    const k = ms ? Math.min(1, Math.max(0, now-began)/ms) : 1;
    if(k === 1) return finishDive();
    const ease = k < .5 ? 4*k*k*k : 1 - Math.pow(-2*k+2, 3)/2;
    setDepth(from + (to-from)*ease);
    diver.style.transform = `translateX(${Math.sin(k*Math.PI*4)*20*(1-k)}px)`;
    frame = requestAnimationFrame(step);
  };
  frame = requestAnimationFrame(step);
}

function next(){
  if(i >= deck.length-1){ finish(); return; }
  i++; show();
}

function finish(){
  $("play").classList.add("hide");
  $("end").classList.remove("hide");
  $("marks").classList.add("hide");  // keep the recap easy to read
  $("total").textContent = metres(total*METRES_PER_POINT);
  $("totalpts").textContent = total + "pt";
  $("recap").innerHTML = log.map(l =>
    `<div class="row">${l.t?`<img src="${l.t.img}" alt="${l.t.label}">`:`<i>-</i>`}<span></span><b>+${l.t?l.t.pts:0}<br>${metres(l.depth)}</b></div>`).join("");
  [...$("recap").querySelectorAll("span")].forEach((s,n)=> s.textContent = log[n].guess);
  scrollTo(0,0);
}

function makeBubbles(){
  $("bubbles").innerHTML = Array.from({length:18}, () => {
    const size = 4 + Math.random()*8, secs = 6 + Math.random()*10;
    return `<div class="bubble" style="left:${Math.random()*100}%;width:${size}px;height:${size}px;animation-duration:${secs}s;animation-delay:-${Math.random()*secs}s"></div>`;
  }).join("");
}

function fail(message){
  $("q").textContent = message;
  $("inwrap").classList.add("hide");
  $("timer").classList.add("hide");
}

$("go").onclick = submit;
$("next").onclick = next;
$("again").onclick = start;
// preventDefault stops the same Enter press from also clicking the NEXT button
$("in").addEventListener("keydown", e => {
  if(e.key==="Enter" && !e.isComposing){ e.preventDefault(); submit(); }
});
// tap the water or press Enter to skip the dive animation
$("stage").addEventListener("click", () => skipDive?.());
document.addEventListener("keydown", e => {
  if(e.key==="Enter" && !e.repeat && !e.defaultPrevented && skipDive){ e.preventDefault(); skipDive(); }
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
fit();

fetch("questions.json")
  .then(r => { if(!r.ok) throw new Error(r.status); return r.json(); })
  .then(d => {
    QUESTIONS = d.questions || [];
    if(QUESTIONS.length === 0){
      fail("No questions yet. Add them to questions.json.");
      $("prog").textContent = `0/${ROUNDS}`;
    }else start();
  })
  .catch(() => fail("Could not load questions.json. Run a local server (see README)."));
