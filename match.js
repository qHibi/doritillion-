// Answer correction: finds the answer a mistyped guess most likely meant.

// strips accents and punctuation but keeps Japanese text (including dakuten)
const norm = s => String(s).replace(/[#♯]/g," sharp ").replace(/♭/g," flat ").toLowerCase().normalize("NFKD").replace(/[̀-ͯ'’]/g,"").normalize("NFKC").replace(/[^\p{L}\p{M}\p{N}]+/gu," ").trim();
// ignore spacing so "Fuwafuwa Time" matches "Fuwa Fuwa Time"
const key = s => norm(s).replace(/ /g,"");

// treats common spelling variants as the same: "&"/"and", a leading "the", romaji long vowels
const loose = s => norm(String(s).replace(/&/g," and "))
  .replace(/^the /,"").replace(/ /g,"")
  .replace(/ou|oo|wo/g,"o").replace(/uu/g,"u");
const sortedWords = s => norm(s).split(" ").sort().join(" ");

// typos between two strings; swapping two neighbouring letters counts as one
function distance(a, b){
  let before = [], prev = Array.from({length:b.length+1}, (_,j) => j);
  for(let i = 1; i <= a.length; i++){
    const row = [i];
    for(let j = 1; j <= b.length; j++){
      row[j] = Math.min(prev[j]+1, row[j-1]+1, prev[j-1] + (a[i-1] === b[j-1] ? 0 : 1));
      if(i > 1 && j > 1 && a[i-1] === b[j-2] && a[i-2] === b[j-1]) row[j] = Math.min(row[j], before[j-2]+1);
    }
    before = prev; prev = row;
  }
  return prev[b.length];
}

// longer answers forgive more typos; very short ones none
function allowed(g, t){
  const length = Math.min(g.length, t.length);
  if(/[^a-z0-9]/.test(g + t)) return length < 5 ? 0 : 1;  // Japanese: one character matters more
  if(length < 4) return 0;
  if(length < 6) return g[0] === t[0] ? 1 : 0;
  if(length < 8) return 1;
  return length < 14 ? 2 : 3;
}

// lower is closer, Infinity means not a match
function closeness(guess, alias){
  // numbers are never "corrected": a sequel is a different answer
  const digits = s => (norm(s).match(/\d+/g) || []).join();
  if(digits(guess) !== digits(alias)) return Infinity;
  const g = loose(guess), t = loose(alias);
  if(!g || !t) return Infinity;
  if(g === t) return 0;
  if(sortedWords(guess) === sortedWords(alias)) return 0.5;
  // compare both as typed and with variants folded, and keep the better one
  const scores = [[g,t],[key(guess),key(alias)]]
    .map(([a,b]) => { const d = distance(a,b); return d <= allowed(a,b) ? d : Infinity; });
  return Math.min(...scores) + 1;
}

function find(item, guess){
  const g = key(guess);
  if(!g) return null;
  return item.answers.find(x => x.a.some(n => key(n) === g)) || null;
}

// words too vague to stand for a longer answer
const VAGUE = new Set(["the","and","for","name","new","girls","band","song","anime","love","girl"]);

// answers that begin with exactly these whole words, e.g. "toei" for "Toei Animation"
function partial(item, guess){
  const g = norm(guess).replace(/^the /,"");
  const short = /[^a-z0-9 ]/.test(g) ? 2 : 3;
  if(g.length < short || VAGUE.has(g)) return [];
  const digits = s => (s.match(/\d+/g) || []).join();
  return item.answers.filter(x => x.a.some(alias => {
    const t = norm(alias).replace(/^the /,"");
    return t.startsWith(g + " ") && digits(t) === digits(g);
  }));
}

// the single closest answer, or null when nothing is close or two answers tie
function suggest(item, guess){
  let best = null, score = Infinity, tied = false;
  for(const entry of item.answers){
    for(const alias of entry.a){
      const s = closeness(guess, alias);
      if(s < score){ best = {entry, alias}; score = s; tied = false; }
      else if(s === score && best && best.entry !== entry) tied = true;
    }
  }
  return tied ? null : best;
}
