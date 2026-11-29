let QUESTIONS = [];

const TIERS = {
  bocchi:{label:"Bocchi", note:"common",    pts:1,  img:"krills/bocchi.png"},
  ryo:   {label:"Ryo",    note:"schooler",  pts:2,  img:"krills/ryo.png"},
  kita:  {label:"Kita",   note:"rare",      pts:4,  img:"krills/kita.png"},
  kikuri:{label:"Kikuri", note:"deep cut",  pts:7,  img:"krills/kikuri.png"},
  nijika:{label:"Nijika", note:"krillion",  pts:10, img:"krills/nijika.png"}
};
const MISS = {label:"Miss", pts:0};

const $ = id => document.getElementById(id);
const norm = s => String(s).toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g,"").replace(/[^a-z0-9]+/g," ").trim();

$("legend").innerHTML = Object.values(TIERS).map(t =>
  `<div><img src="${t.img}" alt="">${t.label}<br>${t.pts}pt</div>`).join("");

let i, total, log;

function start(){
  i = 0; total = 0; log = [];
  $("end").classList.add("hide");
  $("play").classList.remove("hide");
  show();
}

function show(){
  const item = QUESTIONS[i];
  $("prog").textContent = `${i+1}/${Math.min(6,QUESTIONS.length)}`;
  $("score").textContent = total + "pt";
  $("q").textContent = item.q;
  $("res").classList.add("hide");
  $("inwrap").classList.remove("hide");
  $("in").value = ""; $("in").disabled = false; $("go").disabled = false;
  $("in").focus();
}

function find(item, guess){
  const g = norm(guess);
  if(!g) return null;
  return item.answers.find(x => x.a.some(n => norm(n) === g)) || null;
}

function submit(){
  const guess = $("in").value;
  if(!norm(guess)) return;
  const hit = find(QUESTIONS[i], guess);
  const t = hit ? TIERS[hit.tier] : null;
  const pts = t ? t.pts : 0;
  total += pts;
  log.push({guess: guess.trim(), t});
  $("inwrap").classList.add("hide");
  $("res").classList.remove("hide");
  if(t){
    $("rimg").src = t.img;
    $("rpts").textContent = `${t.label.toUpperCase()} +${pts}`;
    $("rsub").textContent = `${t.note} · ${guess.trim()}`;
  }else{
    $("rimg").removeAttribute("src");
    $("rpts").textContent = "MISS +0";
    $("rsub").textContent = guess.trim();
  }
  $("rimg").classList.toggle("hide", !t);
  $("score").textContent = total + "pt";
  $("next").textContent = (i >= Math.min(6,QUESTIONS.length)-1) ? "FINISH" : "NEXT";
  $("next").focus();
}

function next(){
  if(i >= Math.min(6,QUESTIONS.length)-1){ finish(); return; }
  i++; show();
}

function finish(){
  $("play").classList.add("hide");
  $("end").classList.remove("hide");
  $("total").textContent = total + "pt";
  $("recap").innerHTML = log.map((l,n) =>
    `<div class="row">${l.t?`<img src="${l.t.img}" alt="">`:`<div style="width:36px;flex:none">-</div>`}<span></span><b>${l.t?l.t.pts:0}</b></div>`).join("");
  [...$("recap").querySelectorAll("span")].forEach((s,n)=> s.textContent = log[n].guess);
}

$("go").onclick = submit;
$("next").onclick = next;
$("again").onclick = start;
$("in").addEventListener("keydown", e => { if(e.key==="Enter") submit(); });
document.addEventListener("keydown", e => { if(e.key==="Enter" && !$("res").classList.contains("hide")) next(); });

fetch("questions.json")
  .then(r => { if(!r.ok) throw new Error(r.status); return r.json(); })
  .then(d => {
    QUESTIONS = d.questions || [];
    if(QUESTIONS.length === 0){
      $("q").textContent = "No questions yet. Add them to questions.json.";
      $("inwrap").classList.add("hide");
      $("prog").textContent = "0/6";
    }else start();
  })
  .catch(() => {
    $("q").textContent = "Could not load questions.json. Run a local server (see README).";
    $("inwrap").classList.add("hide");
  });
