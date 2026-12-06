// reads questions.txt. The format is described in README.txt
const QUESTION_TIERS = ["bocchi","ryo","kita","kikuri","clever","nijika"];

function parseQuestions(text){
  const questions = [];
  let question = null, tier = null, line = 0;
  const fail = why => { throw new Error(`questions.txt line ${line}: ${why}`); };
  const plain = s => s.replace(/\\([\\,\[\]])/g, "$1").trim();
  // where the next unescaped one of these characters is, from `at`
  const find = (s, mark, at = 0) => {
    for(let k = at; k < s.length; k++){
      if(s[k] === "\\") k++;
      else if(s[k] === mark) return k;
    }
    return -1;
  };
  const split = s => {
    const parts = [];
    for(let at = 0;;){
      const comma = find(s, ",", at);
      parts.push(s.slice(at, comma < 0 ? s.length : comma));
      if(comma < 0) return parts.map(plain).filter(Boolean);
      at = comma + 1;
    }
  };
  for(let row of text.replace(/^﻿/, "").split("\n")){
    line++;
    row = row.trim();
    if(!row) continue;
    if(row.startsWith("[")){
      const heading = row.match(/^\[(.+)\]\s*(?:\(([^()]*)\))?$/) || fail("a heading looks like [Name] or [Name] (type)");
      const name = heading[1].trim(), rarity = name.toLowerCase();
      if(heading[2] === undefined && QUESTION_TIERS.includes(rarity)){
        if(!question) fail("a rarity comes after its question");
        tier = rarity;
      }else{
        const words = (heading[2] || "").toLowerCase().split(",").map(w => w.trim()).filter(Boolean);
        const unknown = words.find(w => !["general","song","exact"].includes(w));
        if(unknown) fail(`unknown question type "${unknown}" (general or song, and optionally exact)`);
        question = {q:plain(name), type:words.includes("song") ? "song" : "general", exact:words.includes("exact"), answers:[]};
        questions.push(question);
        tier = null;
      }
      continue;
    }
    if(!tier) fail(question ? `"${row}" needs a rarity heading above it, such as [Bocchi]` : "the file starts with a [Question]");
    const open = find(row, "[");
    let names = [plain(row)];
    if(open >= 0){
      if(find(row, "]", open) !== row.length - 1) fail("aliases go in one pair of brackets at the end of the line");
      names = [plain(row.slice(0, open)), ...split(row.slice(open + 1, -1))];
    }
    if(!names[0]) fail("the answer is missing before the aliases");
    question.answers.push({a:names, tier});
  }
  return questions.filter(q => q.answers.length);
}

if(typeof module !== "undefined") module.exports = {parseQuestions};
