// Multiplayer screens: home, lobby and the match. The server (Doritillion-Server) decides everything;
// this page only draws what it is told and sends what you type.
const $ = id => document.getElementById(id);
const TIER_COLOURS = {bocchi:"#ff5cab", ryo:"#7d97ff", kita:"#ff6272", kikuri:"#bd80ff", clever:"#7fe0c3", nijika:"#ffc14d"};
const DORITO = "krills/nijika-ijichi-kessoku-band.png";
// the tiers as in single player; their characters follow what you chose under CHARACTERS on the menu
const TIERS = {
  bocchi:{note:"common",      def:"hitori-gotoh-kessoku-band"},
  ryo:   {note:"uncommon",    def:"ryo-yamada-kessoku-band"},
  kita:  {note:"rare",        def:"kita-ikuyo-kessoku-band"},
  kikuri:{note:"deep cut",    def:"kikuri-hiroi-sick-hack"},
  clever:{note:"clever",      def:"nijika-ijichi-kessoku-band"},
  nijika:{note:"doritillion", def:"nijika-ijichi-kessoku-band"}
};
function soloCast(){
  try{ return JSON.parse(localStorage.getItem("doritillion.cast")) || {}; }catch{ return {}; }
}
function tierChar(tier){
  if(tier === "clever") tier = "nijika";     // the hidden tier dresses up as your nijika
  const id = soloCast().tiers?.[tier];
  return PICKABLE.find(c => c.id === id) || charOf(TIERS[tier].def);
}
const FACE_KEY = "doritillion.party.face", NAME_KEY = "doritillion.party.name", SEAT_KEY = "doritillion.party.seat";
const LOCAL_WAIT = 2500;     // how long the server on this computer gets to answer at first
const LOCAL_RETRY_WAIT = 8000;   // longer on retries: browsers hold back new attempts after failures
const REMOTE_WAIT = 75000;   // longest a single online attempt is left hanging
const SLOW_AFTER = 4000;     // an online server this slow to answer is probably waking up
const WAKE_LIMIT = 90000;    // a sleeping Render service takes about a minute; past this, call it unavailable

const charOf = id => PICKABLE.find(c => c.id === id) || PICKABLE[0];
const el = (tag, props={}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const store = {
  get(area, key){ try{ return window[area].getItem(key); }catch{ return null; } },
  set(area, key, value){ try{ value === null ? window[area].removeItem(key) : window[area].setItem(key, value); }catch{} }
};
function savedSeat(){
  try{ return JSON.parse(store.get("sessionStorage", SEAT_KEY)); }catch{ return null; }
}

let socket = null, server = "", me = null, room = null, limits = {}, watching = false;
const SEEN_KEY = "doritillion.facetip";
const SEAT_GRACE = 45000;    // how long the server keeps the seat of a player who dropped mid-game
let droppedAt = 0;
let endsAt = 0, warned = 0, burstTimer = 0, bubble = null;
const seats = new Map();   // player id -> element
// until you pick one here, you look like your single player character
const solo = soloCast();
let face = charOf(store.get("localStorage", FACE_KEY) || (solo.mode === "constant" ? solo.constant : solo.tiers?.bocchi)).id;

const send = message => { if(socket?.readyState === 1) socket.send(JSON.stringify(message)); };

function toast(text){
  document.querySelector(".toast")?.remove();
  const box = el("div", {className:"toast"}, el("span", {textContent:text}));
  box.setAttribute("role", "alert");
  document.body.append(box);
  setTimeout(() => box.remove(), 3500);
}

// ----- finding the server -----
// accepts the address however it was pasted (https://name.onrender.com/, wss://name.onrender.com, with
// or without /ws) and gives the WebSocket address the server listens on
function socketAddress(text){
  try{
    let given = String(text).trim();
    if(!given.includes("://")) given = "wss://" + given;
    const url = new URL(given);
    if(!/^(https?|wss?):$/.test(url.protocol)) return null;
    return `${/^(https|wss):$/.test(url.protocol) ? "wss" : "ws"}://${url.host}/ws`;
  }catch{ return null; }
}
const SERVERS = ACTIVITY.on ? [`${location.protocol === "https:" ? "wss" : "ws"}://${location.host}${ACTIVITY.proxy}/ws`] : typeof PARTY_SERVERS === "undefined" ? [] : [...new Set(PARTY_SERVERS.map(socketAddress).filter(Boolean))];
const isLocal = url => ["localhost", "127.0.0.1"].includes(new URL(url).hostname);
// the online server's address is never put on screen
const placeName = url => isLocal(url) ? "this computer" : "the online server";

function light(state, detail){
  const names = {pinging:"PINGING", starting:"STARTING UP", online:"ONLINE", unavailable:"UNAVAILABLE"};
  $("net").dataset.state = state;
  if($("netstate").textContent !== names[state]) $("netstate").textContent = names[state];
  $("status").textContent = detail;
  $("retry").classList.toggle("hide", state !== "unavailable" || !SERVERS.length);
}
let wakingSince = 0;     // when the online server was first tried without success
let retryTimer = 0, connecting = false, rounds = 0;

// opens one address; resolves with a socket that has said hello, or null
function attempt(url, patience){
  return new Promise(done => {
    let ws;
    try{ ws = new WebSocket(url); }catch{ return done(null); }
    const give = result => {
      clearTimeout(timer);
      ws.onmessage = ws.onerror = ws.onclose = null;
      if(!result) ws.close();
      done(result);
    };
    const timer = setTimeout(() => give(null), patience || REMOTE_WAIT);
    ws.onerror = ws.onclose = () => give(null);
    ws.onmessage = e => give({ws, first:e.data});
  });
}

// an online attempt, with the light counting the seconds while a sleeping server wakes
async function reach(url){
  wakingSince ||= performance.now();
  const show = () => {
    const waited = performance.now() - wakingSince;
    if(waited >= WAKE_LIMIT) light("unavailable", `no answer from ${placeName(url)}, still trying`);
    else if(waited >= SLOW_AFTER) light("starting", `waking ${placeName(url)}, ${Math.round(waited/1000)}s (about a minute)`);
    else light("pinging", "looking for " + placeName(url));
  };
  show();
  const counter = setInterval(show, 1000);
  // an ordinary web request is what wakes a sleeping service; its reply is not needed
  if(!ACTIVITY.on) fetch(url.replace(/^ws/, "http").replace(/ws$/, "health"), {mode:"no-cors", cache:"no-store"}).catch(() => {});
  const found = await attempt(url);
  clearInterval(counter);
  if(!found) show();
  return found;
}

async function connect(){
  if(connecting) return;
  connecting = true;
  clearTimeout(retryTimer);
  ready(false);
  if(!SERVERS.length){
    light("unavailable", "no usable server address, check party-config.js");
    return;                      // connecting stays true: there is nothing to retry
  }
  const seat = savedSeat();
  // mid-game, wait for that server alone while it may still be holding the seat
  const holding = seat && room && performance.now() - droppedAt < SEAT_GRACE;
  const order = holding ? [seat.server]
    : seat && SERVERS.includes(seat.server) ? [seat.server, ...SERVERS.filter(u => u !== seat.server)] : SERVERS;
  let triedOnline = false;
  for(const url of order){
    let found;
    if(isLocal(url)){
      if(!wakingSince) light("pinging", "looking on this computer...");   // quiet while retrying online
      found = await attempt(url, rounds ? LOCAL_RETRY_WAIT : LOCAL_WAIT);
    }
    else{
      triedOnline = true;
      found = await reach(url);
    }
    if(found){ connecting = false; rounds = 0; adopt(url, found); return; }
  }
  rounds++;
  if(room) toast("Can't reach the server, still trying...");
  connecting = false;
  const asleep = triedOnline && performance.now() - wakingSince < WAKE_LIMIT;
  if(!triedOnline) light("unavailable", "no server on this computer, still trying");
  else if(!asleep) light("unavailable", `no answer from ${placeName(order.find(u => !isLocal(u)))}, still trying`);
  retryTimer = setTimeout(connect, holding || asleep ? 3000 : 10000);
}

function adopt(url, {ws, first}){
  // whatever socket came before steps aside quietly: its late messages must not act on this page
  if(socket && socket !== ws){ socket.onmessage = socket.onclose = null; try{ socket.close(); }catch{} }
  socket = ws;
  server = url;
  wakingSince = 0;
  heardPulse = false;
  lastHeard = performance.now();
  ws.onmessage = e => receive(e.data);
  ws.onclose = () => lost(ws);
  light("online", isLocal(url) ? "server on this computer" : "online server");
  ready(true);
  receive(first);
  if(account.token) send({t:"auth", token:account.token});       // before resume/join: the server waits for it
  const seat = savedSeat();
  if(seat?.server === url) send({t:"resume", id:seat.id, token:seat.token});
  else{
    if(room) goHome();
    if(ACTIVITY.on) activityEnter();
  }
}
// the connection went away: find the server again, then take the seat back (the server sends the whole state)
function lost(ws){
  if(ws !== socket) return;
  if(server && room) toast("Connection lost, reconnecting...");
  droppedAt = performance.now();
  light("pinging", "connection lost, reconnecting...");
  $("in").disabled = $("go").disabled = true;
  connect();
}
// a connection can die without a word (a phone switching networks, a laptop waking up): the page then
// shows the last thing it saw and nothing ever changes. The server beats every 5 seconds, so a page that
// hears nothing for much longer than that throws the connection away and reconnects
let lastHeard = 0, heardPulse = false;
const STALE = 14000;
function drop(){
  const ws = socket;
  if(!ws) return;
  ws.onmessage = ws.onclose = null;
  try{ ws.close(); }catch{}
  lost(ws);
}
setInterval(() => { if(heardPulse && socket?.readyState === 1 && performance.now() - lastHeard > STALE) drop(); }, 3000);
// the page's own heartbeat: the server counts a page that says nothing for 20 seconds as gone (a proxy can
// keep a dead connection looking alive), marks the seat as disconnected and lets the lobby be cleaned up
setInterval(() => { if(socket?.readyState === 1) socket.send('{"t":"ping"}'); }, 5000);
// back from sleep, back online, tab shown again: do not wait for the next beat, ask now
function probe(){
  if(!socket) return;
  if(socket.readyState !== 1){ if(!connecting) connect(); return; }
  if(!heardPulse) return;
  const asked = performance.now();
  send({t:"ping"});
  setTimeout(() => { if(socket?.readyState === 1 && lastHeard < asked) drop(); }, 3500);
}
document.addEventListener("visibilitychange", () => { if(!document.hidden) probe(); });
addEventListener("online", probe);
addEventListener("pageshow", probe);
// in a Discord Activity everyone in the call lands in the same lobby, without typing a name or a code
if(ACTIVITY.on) $("create").textContent = "JOIN THE GAME";
async function activityEnter(){
  await ACTIVITY.ready;
  if(!socket || socket.readyState !== 1 || me) return;
  $("name").value = ACTIVITY.name;
  if(ACTIVITY.session){ account.token = ACTIVITY.session; send({t:"auth", token:account.token}); }
  send({t:"create", activity:ACTIVITY.instance, name:ACTIVITY.name, character:face});
}

function ready(yes){
  $("create").disabled = $("joinbtn").disabled = !yes;
  if(!yes) $("lobbies").replaceChildren();
  $("refresh").disabled = !yes;
}

function receive(data){
  lastHeard = performance.now();
  let m;
  try{ m = JSON.parse(data); }catch{ return; }
  handlers[m.t]?.(m);
}

const handlers = {
  hello: m => { limits = m.limits; },
  pulse: () => { heardPulse = true; },
  pong: () => {},
  lobbies: m => {
    $("refresh").classList.remove("spin");
    if(!m.lobbies.length) return $("lobbies").replaceChildren(el("p", {textContent:"no lobbies yet, host one! (private ones are not listed)"}));
    $("lobbies").replaceChildren(...m.lobbies.map(l => {
      const lock = el("i", {className:"lock", title:"needs a password"});
      lock.innerHTML = l.lock ? Icons.svg("lock", 14) : "";
      return el("button", {type:"button", disabled:!l.open && !l.watchable, onclick:() => join(l.code, !l.open)},
        el("b", {textContent:l.code}), el("span", {textContent:l.host}), lock,
        el("em", {textContent:l.open ? `${l.players}/${l.max}` : l.watchable ? "WATCH" : "PLAYING"}));
    }));
  },
  joined: m => {
    const again = me === m.id;                 // the same seat after a reconnect
    me = m.id;
    watching = !!m.spectator;
    store.set("sessionStorage", SEAT_KEY, JSON.stringify({server, id:m.id, token:m.token}));
    if(again) resync();
    if(!watching) voiceHello();
  },
  state: m => { if(me) render(m.room); },
  chatlog: m => { chatLog = m.log; unread = 0; renderLog(); showDot(); },
  chat: m => addLine(m.entry),
  kicked: () => { goHome(); toast("You were voted out of that lobby"); },
  event: m => { if(room) happen(m.event); },
  typing: m => { if(room?.turnId === m.id) speak(m.id, m.text, false, 4000); },
  reply: m => {
    if(m.status === "fix"){
      $("in").value = m.suggestion;
      $("old").textContent = m.text;
      $("new").textContent = m.suggestion;
      clearHint();
      $("hint").classList.remove("hide");
      Sound.play("fix");
      FX.bump($("in"), 1.05);
      sendTyped();                 // so the clock running out plays the corrected answer
    }
    else if(m.status === "used") refuse(`${m.answer} was already said`);
    else if(m.status === "many") refuse(`"${m.text}" fits more than one answer, type more`);
    else if(m.status === "wrong"){
      refuse(`"${m.text.length > 14 ? m.text.slice(0, 13) + "..." : m.text}" is not on the list`);
      FX.quake($("game"), 5);
    }
    else if(m.status === "correct"){ $("in").value = ""; clearHint(); }
  },
  error: m => {
    if(m.need === "password" && pendingJoin) return askPassword(m.message);
    toast(m.message);
    if(room?.phase === "lobby"){ renderLobby(); syncCfg(true); }      // a refused setting goes back to what the lobby really has
  },
  gone: () => {                   // the seat expired: start again from the first address
    goHome();
    if(ACTIVITY.on) return activityEnter();
    if(server !== SERVERS[0]) socket.close();
  },
  voice: m => voiceSignal(m.from, m.data),
  left: () => goHome(),
  taken: () => { goHome(); toast("This seat is now open in another tab"); }
};

// ----- screens -----
function screen(name){
  if(!$(name).classList.contains("hide")) return;
  for(const id of ["home","lobby","game"]) $(id).classList.toggle("hide", id !== name);
  document.body.classList.toggle("at-home", name === "home");
  document.body.classList.toggle("in-game", name === "game");
  if(name !== "game") placeProfile(name);
  placeChat(name);
  FX.wipe();
}

function goHome(){
  voiceStop();
  chatLog = []; unread = 0; localMute.clear(); pendingJoin = null;
  $("votebox").classList.add("hide");
  for(const d of [$("folks"), $("cfg"), $("pin")]) if(d.open) d.close();
  $("vignette").className = "";
  me = room = null;
  watching = false;
  closeResults();
  store.set("sessionStorage", SEAT_KEY, null);
  clearBubble();
  $("alarm").className = "";
  screen("home");
}

// ----- profile (Discord Activity): your name and your character or Discord avatar -----
const PROFILE_KEY = "doritillion.profile", CDN = "https://cdn.discordapp.com/";
const profile = {customName:false, name:"", useAvatar:false, color:"#7a4ccf", ...(() => { try{ return JSON.parse(store.get("localStorage", PROFILE_KEY) || "{}"); }catch{ return {}; } })()};
const profileName = () => profile.customName && profile.name.trim() ? profile.name.trim().slice(0, 14) : ACTIVITY.name;
const profileAvatar = () => profile.useAvatar && ACTIVITY.avatar ? {p:ACTIVITY.avatar, c:profile.color} : null;
const avatarSrc = path => `${CDN}${path}.png?size=128`;

// what to draw for a player: a character sprite, or their Discord avatar in a box of their colour
function portrait(p){
  const c = charOf(p.character);
  if(p.avatar) return {key:`av:${p.avatar.p}:${p.avatar.c}`, src:avatarSrc(p.avatar.p), colour:p.avatar.c, box:p.avatar.c, name:p.name};
  return {key:c.id, src:`krills/${c.id}.png`, colour:c.colour, box:"", name:c.name};
}
function paint(img, pic){
  img.src = pic.src;
  img.alt = pic.name;
  img.classList.toggle("avatar", !!pic.box);
  img.style.background = pic.box;
}
function saveProfile(){ store.set("localStorage", PROFILE_KEY, JSON.stringify(profile)); }
function syncProfile(){
  $("customname").checked = profile.customName;
  $("pname").disabled = !profile.customName;
  $("pname").value = profile.customName ? profile.name : ACTIVITY.name;
  $("useavatar").checked = profile.useAvatar && !!ACTIVITY.avatar;
  $("useavatar").disabled = !ACTIVITY.avatar;
  $("avnote").classList.toggle("hide", !!ACTIVITY.avatar);
  const avatar = profileAvatar();
  $("avbox").classList.toggle("hide", !avatar);
  $("face").classList.toggle("hide", !!avatar);
  if(avatar){
    $("avimg").src = avatarSrc(avatar.p);
    $("avimg").style.background = $("avswatch").style.background = profile.color;
  }
}
// tell the server about a change made while sitting in a lobby
function pushProfile(){
  syncProfile();
  saveProfile();
  if(me && room?.phase === "lobby") send({t:"character", character:face, name:profileName(), avatar:profileAvatar()});
}
function placeProfile(where){
  if(!ACTIVITY.on) return;
  if(where === "lobby") $("people").parentElement.after($("profile"));
  else $("net").after($("profile"));
  syncProfile();
}
if(ACTIVITY.on){
  $("facehome").append($("face"));
  ACTIVITY.ready.then(() => { $("profile").classList.remove("hide"); syncProfile(); });
  $("customname").onchange = () => { profile.customName = $("customname").checked; if(profile.customName){ $("pname").disabled = false; $("pname").focus(); } pushProfile(); };
  $("pname").oninput = () => { profile.name = $("pname").value; saveProfile(); };
  $("pname").onchange = pushProfile;
  $("useavatar").onchange = () => { profile.useAvatar = $("useavatar").checked; pushProfile(); };
  $("avcolor").onclick = () => ColorWheel.open(profile.color, hex => { profile.color = hex; syncProfile(); });
  $("wheel").addEventListener("close", pushProfile);
}

function identity(){
  if(ACTIVITY.on && ACTIVITY.name) return {name:profileName(), character:face, avatar:profileAvatar()};
  const name = $("name").value.trim();
  if(!name){ toast("Type your name first"); $("name").focus(); return null; }
  store.set("localStorage", NAME_KEY, name);
  return {name, character:face};
}
let pendingJoin = null;
function join(code, spectate = false){
  if(!/^[A-Za-z]{4}$/.test(code)) return toast("A code is 4 letters");
  const who = identity();
  if(!who) return;
  pendingJoin = {t:"join", code:code.toUpperCase(), spectate, ...who};
  send(pendingJoin);
}
// a lobby with a password: ask for the number on the keypad, then try again with it
async function askPassword(message){
  const wrong = /Wrong|Too many/.test(message);
  const digits = await Widgets.askPin({title:`LOBBY ${pendingJoin?.code || ""}`, note:wrong ? message : "Enter the password", mask:true});
  if(digits && pendingJoin) send({...pendingJoin, password:digits});
  else pendingJoin = null;
}

// somebody who has never picked a character is shown a black silhouette with a dotted outline, so the
// button looks like something to press. They still play as their usual character until they choose
const chosen = () => !!store.get("localStorage", FACE_KEY);
let silURL = "";
function makeSilhouette(){
  const img = new Image();
  img.onload = () => {
    const n = 72, cv = document.createElement("canvas"), g = cv.getContext("2d", {willReadFrequently:true});
    cv.width = cv.height = n;
    g.drawImage(img, 0, 0, n, n);
    const src = g.getImageData(0, 0, n, n).data, out = g.createImageData(n, n), solid = (x, y) => x >= 0 && y >= 0 && x < n && y < n && src[(y * n + x) * 4 + 3] > 90;
    for(let y = 0; y < n; y++) for(let x = 0; x < n; x++){
      const at = (y * n + x) * 4;
      if(solid(x, y)){ out.data[at + 3] = 255; continue; }                         // black fill
      let near = false;
      for(let dy = -3; dy <= 3 && !near; dy++) for(let dx = -3; dx <= 3 && !near; dx++) near = solid(x + dx, y + dy);
      if(near && ((x >> 1) + (y >> 1)) % 2 === 0) out.data.set([255, 255, 255, 255], at);   // the outline, in dots
    }
    g.putImageData(out, 0, 0);
    silURL = cv.toDataURL();
    setFace(face);
    if(room?.phase === "lobby") renderLobby();
  };
  img.src = "krills/hitori-gotoh-kessoku-band.png";
}
function setFace(id){
  face = charOf(id).id;
  const sil = !chosen() && silURL;
  $("faceimg").src = sil || `krills/${face}.png`;
  $("faceimg").classList.toggle("sil", !!sil);
}
function openFaces(){
  store.set("localStorage", SEEN_KEY, "1");
  document.body.classList.remove("newface");
  if(me) face = charOf(room?.players.find(p => p.id === me)?.character).id;
  const bands = [...new Set(PICKABLE.map(c => c.band))];
  $("pickgrid").replaceChildren(...bands.flatMap(band => {
    const grid = el("div", {className:"grid"}, ...PICKABLE.filter(c => c.band === band).map(c => {
      const b = el("button", {type:"button", className:"char" + (c.id === face ? " now" : ""),
        onclick:() => {
          store.set("localStorage", FACE_KEY, c.id);
          setFace(c.id);
          if(me) send({t:"character", character:face});
          $("faces").close();
        }},
        el("img", {src:`krills/${c.id}.png`, alt:""}), el("span", {textContent:c.name}));
      b.style.setProperty("--hair", c.colour);
      return b;
    }));
    return [el("h3", {textContent:band}), grid];
  }));
  Sound.play("open");
  $("faces").showModal();
}

function renderLobby(){
  const host = room.hostId === me;
  $("lcode").textContent = room.code;
  $("people-title").textContent = `PLAYERS ${room.players.length}/16`;
  $("people").replaceChildren(...room.players.map(p => {
    const pic = portrait(p);
    if(p.id === me && !p.avatar && !chosen() && silURL) pic.src = silURL;
    const card = el("div", {className:"char" + (p.connected ? "" : " away")},
      el("img"), el("span", {textContent:p.name}),
      el("small", {textContent:p.id === room.hostId ? "HOST" : p.id === me ? "YOU" : "\u00a0"}));
    paint(card.firstChild, pic);
    card.style.setProperty("--hair", pic.colour);
    if(host && p.id !== me){              // the host can start a vote to kick someone, in the lobby only
      const voting = !!room.vote, few = room.players.filter(q => q.connected).length < 3;
      const kick = el("button", {type:"button", className:"kick", textContent:"KICK", disabled:voting || few,
        title:few ? "a kick vote needs 3 players" : voting ? "a vote is going on" : "start a vote to kick " + p.name,
        onclick:e => { e.stopPropagation(); send({t:"votekick", target:p.id}); }});
      card.append(kick);
    }
    if(p.id === me){                      // your own card opens the character picker
      card.classList.add("mine");
      card.tabIndex = 0;
      card.setAttribute("role", "button");
      const open = () => ACTIVITY.on ? $("profile").scrollIntoView({block:"nearest"}) : openFaces();
      card.onclick = open;
      card.onkeydown = e => { if(e.key === "Enter" || e.key === " "){ e.preventDefault(); open(); } };
    }
    return card;
  }));
  for(const [name, stepper] of Object.entries(steppers)){
    const [low, high] = limits[name] || [];
    if(low !== undefined) stepper.range(low, high);
    stepper.disable(!host);
    if(!settingsTimer) stepper.set(room.settings[name]);     // while somebody is tapping, their numbers stay put
  }
  const st = room.settings;
  $("access").textContent = {code:"CODE ONLY - NOT LISTED", password:"PASSWORD NEEDED"}[room.access] || "PUBLIC";
  $("summary").textContent = `${st.turnSeconds}s turns - ${st.startLives} lives (up to ${st.maxLives}) - ${st.categories} categories - bar ${st.barMax}`;
  syncCfg();
  const enough = room.players.filter(p => p.connected).length > 1;
  $("startbtn").classList.toggle("hide", !host);
  $("startbtn").disabled = !enough;
  $("waiting").textContent = !host ? "waiting for the host to start..." : enough ? "" : "waiting for one more player...";
}

// the lobby's numbers are arrows either side of a value; a burst of taps is sent as one change
const STEPS = {turnSeconds:1, startLives:1, maxLives:1, categories:1, barMax:50};
let settingsTimer = 0;
const steppers = Object.fromEntries([...$("settings").querySelectorAll(".stepper")].map(node => [node.dataset.name,
  Widgets.Stepper(node, {step:STEPS[node.dataset.name], label:node.previousElementSibling?.firstChild?.textContent || "", onchange:() => {
    clearTimeout(settingsTimer);
    settingsTimer = setTimeout(() => {
      settingsTimer = 0;
      send({t:"settings", settings:Object.fromEntries(Object.entries(steppers).map(([k, st]) => [k, st.value]))});
    }, 350);
  }})]));

// who may join
const ACCESS_CHOICES = [
  {value:"public", text:"Public", hint:"listed, anyone can join"},
  {value:"code", text:"Code only", hint:"not listed, join with the code"},
  {value:"password", text:"Password", hint:"listed, needs 4 to 8 digits"},
];
const accessDd = Widgets.Dropdown($("accessdd"), ACCESS_CHOICES, {inline:true, label:"Who can join", onchange: async mode => {
  if(room?.hostId !== me) return syncCfg(true);
  if(mode === "password" && !room.password){
    const digits = await Widgets.askPin({title:"SET A PASSWORD", note:"4 to 8 digits, tell your friends", mask:false});
    if(!digits) return syncCfg(true);
    return send({t:"access", mode, password:digits});
  }
  send({t:"access", mode});
}});
$("passchange").onclick = async () => {
  const digits = await Widgets.askPin({title:"NEW PASSWORD", note:"4 to 8 digits", mask:false});
  if(digits) send({t:"access", mode:"password", password:digits});
};
// follows the lobby, unless the host has the box open
function syncCfg(force){
  const host = room?.hostId === me;
  $("cfgnote").textContent = host ? "" : "Only the host can change these.";
  accessDd.disable(!host);
  if($("cfg").open && !force) return;
  const mode = room?.access || "public";
  accessDd.set(mode);
  $("passrow").classList.toggle("hide", !host || mode !== "password");
  $("passshow").textContent = host ? room?.password || "" : "";
}
$("cog").onclick = () => { syncCfg(true); Sound.play("open"); $("cfg").showModal(); };
$("cfg").addEventListener("click", e => { if(e.target === $("cfg")) $("cfg").close(); });

// ----- the match -----
function render(next){
  const before = room;
  room = next;
  endsAt = performance.now() + room.timeLeft;
  resultsSince = performance.now();
  if(room.phase === "lobby"){
    if(resultsAuto) closeResults();
    resultsShown = false;
    $("last").classList.toggle("hide", !room.history?.length);
    clearBubble();
    $("banner").replaceChildren();
    $("alarm").className = "";
    screen("lobby");
    renderLobby();
    renderVote();
    renderFolks();
    return;
  }
  screen("game");
  const over = room.phase === "over";
  $("game").classList.toggle("sudden", !!room.sudden);
  $("game").classList.toggle("watching", watching);
  $("watch").classList.toggle("hide", !watching);
  $("watch").textContent = `WATCHING - ${room.watching || 1} watching`;
  for(const b of document.querySelectorAll("#gametools .voicebtn, #gametools .voiceset, #gametools .peoplebtn")) b.classList.toggle("hide", watching);
  $("chatbar").classList.toggle("hide", watching);
  if(room.phase !== "reveal") hideResult();
  $("count").classList.toggle("hide", room.phase !== "intro");
  $("foot").classList.toggle("counting", room.phase === "intro");
  const began = room.phase === "turn" && before?.phase === "intro";
  const mine = room.phase === "turn" && room.turnId === me;
  const wasMine = before?.phase === "turn" && before.turnId === me && before.category?.number === room.category.number;
  $("gcode").textContent = room.code;
  $("prog").textContent = `CATEGORY ${room.category.number}${room.settings.categories ? "/" + room.settings.categories : ""} - ${room.category.left} ANSWERS LEFT${room.category.safe ? " - SAFE TURN" : ""}${room.sudden ? " - SUDDEN DEATH" : ""}`;
  $("game").classList.toggle("safe", !!room.category.safe);
  if($("q").dataset.text !== room.category.question){
    // a different question: say so loudly, so nobody answers the old one
    if($("q").dataset.text) newQuestion();
    $("q").dataset.text = room.category.question;
    $("q").replaceChildren(...room.category.question.split(" ").map((w, n) => {
      const span = el("span", {textContent:w});
      span.style.setProperty("--n", n);
      return span;
    }));
  }
  $("inwrap").classList.toggle("hide", over || watching);
  $("again").classList.toggle("hide", !over);
  $("again").textContent = watching || room.hostId !== me ? "LEAVE" : "BACK TO LOBBY";
  const self = room.players.find(p => p.id === me);
  const current = room.players.find(p => p.id === room.turnId);
  const dead = !!self && self.lives <= 0;
  // you can type your answer while somebody else is playing: it stays in the box until your turn.
  // A new category wipes it (it was meant for the old one), and so does going out
  $("in").disabled = watching || dead;
  $("go").disabled = !mine;
  $("in").placeholder = mine ? "type one answer" : dead ? "you're out, watching"
    : room.phase === "turn" ? `${current?.name}'s turn - type ahead` : "get ready - you can type ahead";
  if(dead || !before || before.category?.number !== room.category.number){
    $("in").value = "";
    clearHint();
  }
  if(mine && !wasMine){
    clearHint();
    if(document.activeElement !== $("chatin")) $("in").focus({preventScroll:true});
    sendTyped();                      // so the clock running out plays what was typed ahead
  }
  if(began || (mine && !wasMine)){
    Sound.play("go");
    if(mine) buzz([30, 40, 30]);
    const box = $("field").getBoundingClientRect();
    FX.word(mine ? "YOUR TURN!" : "GO!", box.left + box.width/2, box.top + box.height*.32, "#ffd166");
  }
  if(!mine && wasMine){ clearHint(); $("in").value = ""; }
  renderVote();
  renderFolks();
  if(room.phase === "turn" && before?.turnId !== room.turnId) clearBubble();
  renderSeats();
  heat();
  $("game").classList.toggle("crowd", room.players.filter(p => p.streak >= 2).length > 3);
  if(over){
    announceWinner(room.players.find(p => p.id === room.winnerId)?.name);
    if(!resultsShown){
      resultsShown = true;
      setTimeout(() => { if(room?.phase === "over") openResults(true); }, 1800);
    }
  }
}
let countTimer = 0, resultsShown = false, resultsAuto = false, resultsTimer = 0, resultsSince = 0;

// ----- the results of the last game -----
function openResults(auto){
  if(!room?.history) return;
  resultsAuto = auto;
  const winner = room.players.find(p => p.id === room.winnerId);
  $("restitle").textContent = winner ? `${winner.name} WINS!` : "NOBODY SURVIVED";
  const final = p => p.final ?? p.bar + Math.max(0, p.lives) * room.settings.barMax;
  const rows = [...room.players].sort((a, b) => final(b) - final(a) || b.lives - a.lives || b.score - a.score);
  const top = Math.max(1, ...rows.map(final));
  const counters = [];
  $("resbody").replaceChildren(
    el("p", {className:"rule", textContent:`FINAL = BAR + ${room.settings.barMax} PER HEART`}),
    el("div", {className:"standings"}, ...rows.map((p, n) => {
      const pic = portrait(p), total = final(p), counter = el("span", {className:"total", textContent:"0"});
          const fill = el("div", {className:"fill"},
        ...lifeBlocks(p),
        ...(p.segs || []).map(([tier, pts]) => { const seg = el("i", {style:`flex:${pts};background:${TIER_COLOURS[tier] || "var(--accent)"}`}); return seg; }));
      const track = el("div", {className:"track"}, fill);
      const row = el("div", {className:"row" + (p.id === room.winnerId ? " win" : "")},
        el("b", {textContent:String(n + 1)}), el("img", {src:pic.src, alt:"", className:pic.box ? "avatar" : "", style:pic.box ? `background:${pic.box}` : ""}),
        el("span", {className:"nm", textContent:p.name}), counter, track,
        el("small", {textContent:`\u2665${Math.max(0, p.lives)} x${room.settings.barMax} + bar ${p.bar} | ${p.answers} answers, best streak ${p.best}`}));
      row.style.setProperty("--hair", pic.colour);
      // the bar grows to its share of the best score while the points count up
      const delay = 400 + n * 350, grow = 1600;
      fill.style.width = "0";
      fill.style.transition = `width ${grow}ms cubic-bezier(.2,.8,.3,1) ${delay}ms`;
      requestAnimationFrame(() => requestAnimationFrame(() => { fill.style.width = `${total / top * 100}%`; }));
      counters.push({counter, total, delay, grow});
      return row;
    })));
  const began = performance.now();
  clearInterval(countTimer);
  countTimer = setInterval(() => {
    const t = performance.now() - began;
    let done = true;
    for(const {counter, total, delay, grow} of counters){
      const k = Math.min(1, Math.max(0, (t - delay) / grow));
      counter.textContent = `${Math.round(total * (1 - (1 - k) ** 3))} PTS`;
      if(k < 1) done = false;
    }
    if(done || !$("results").open) clearInterval(countTimer);
  }, 40);
  $("resbody").scrollTop = 0;
  if(!$("results").open) $("results").showModal();
  tickResults();
}
// every life in the final bar keeps the colours of the answers that bought it;
// lives you started with have no answers behind them and show in plain gold
function lifeBlocks(p){
  const L = Math.max(0, p.lives), paid = (p.paid || []).slice(-L), max = room.settings.barMax, blocks = [];
  if(L > paid.length) blocks.push(el("i", {className:"life start", style:`flex:${(L - paid.length) * max}`}));
  for(const spent of paid){
    const life = el("i", {className:"life", style:`flex:${max}`});
    life.append(...spent.map(([tier, pts]) => el("b", {style:`flex:${pts};background:${TIER_COLOURS[tier] || "var(--accent)"}`})));
    blocks.push(life);
  }
  return blocks;
}
function tickResults(){
  clearTimeout(resultsTimer);
  if(!$("results").open) return;
  const left = resultsAuto && room?.phase === "over" ? Math.max(0, Math.ceil(((room.resultsLeft || 0) - (performance.now() - resultsSince)) / 1000)) : 0;
  $("resleft").textContent = left ? `back to the lobby in ${left}s - you can read this again there` : "";
  if(left) resultsTimer = setTimeout(tickResults, 500);
}
function closeResults(){
  resultsAuto = false;
  clearTimeout(resultsTimer);
  if($("results").open) $("results").close();
}
$("last").onclick = () => { Sound.play("open"); openResults(false); };
// stays up until the lobby reopens, also for someone who reloads after the end
const announceWinner = name => banner(name ? `${name} WINS!` : "NOBODY SURVIVED", "#ffd166", 0);

function renderSeats(){
  for(const [id, node] of seats) if(!room.players.some(p => p.id === id)){ node.remove(); seats.delete(id); }
  room.players.forEach((p, n) => {
    const pic = portrait(p);
    let node = seats.get(p.id);
    if(node && node.dataset.character !== pic.key){ node.remove(); node = null; }
    if(!node){
      node = el("div", {}, el("img", {alt:""}), el("div", {className:"info"},
        el("span", {className:"n"}), el("span", {className:"h"}), el("span", {className:"m"})), el("div", {className:"last"}), el("b", {className:"streak"}), el("div", {className:"aura"}), el("div", {className:"flames"}, ...Array.from({length:9}, (_, k) => { const f = el("i"); f.style.setProperty("--k", k); return f; }),
        ...Array.from({length:6}, (_, k) => { const f = el("b"); f.style.setProperty("--k", k); return f; })));
      node.dataset.character = pic.key;
      node.style.setProperty("--hair", pic.colour);
      node.style.setProperty("--wait", `${-n * .37}s`);
      node.firstChild.onload = e => e.target.classList.toggle("square", e.target.naturalWidth === e.target.naturalHeight);
      paint(node.firstChild, pic);
      seats.set(p.id, node);
      $("seats").append(node);
    }
    const hopping = node.classList.contains("hop");
    node.className = "seat" + (p.id === me ? " me" : "") + (p.id === room.turnId && room.phase !== "over" ? " turn" : "")
      + (p.streak >= 2 ? ` onfire fire${Math.min(p.streak - 1, 11)}` : "") + (p.lives <= 0 ? " dead" : "") + (p.connected ? "" : " away") + (localMute.has(p.id) ? " muted" : "") + (hopping ? " hop" : "") + (node.classList.contains("talking") ? " talking" : "");
    node.querySelector(".n").textContent = p.name;
    node.querySelector(".streak").textContent = p.streak >= 2 ? `x${p.streak}` : "";
    node.querySelector(".h").textContent = p.lives <= 0 ? "OUT" : p.lives > 5 ? `♥x${p.lives}` : "♥".repeat(p.lives);
    node.querySelector(".m").title = `${p.bar}/${room.settings.barMax}`;
    // their latest accepted answer in this category (older servers only send the name)
    const said = room.category.said.findLast(s => s.id ? s.id === p.id : s.name === p.name);
    const last = node.querySelector(".last"), text = said?.answer || "";
    if(last.textContent !== text){
      last.textContent = last.title = text;
      last.classList.remove("fresh");
      void last.offsetWidth;
      if(text) last.classList.add("fresh");
    }
    // while a clever answer is still pretending, its colour must not give it away
    if(said) last.style.setProperty("--tier", TIER_COLOURS[fooled === p.id && said.tier === "clever" ? "nijika" : said.tier]);
    // the bar is made of the answers that filled it, each in its own tier's colour
    const segs = p.segs || [["", p.bar]];
    const key = segs.map(x => x.join(":")).join("|");
    const meter = node.querySelector(".m");
    if(meter.dataset.key !== key){
      meter.dataset.key = key;
      meter.replaceChildren(...segs.map(([tier, pts]) => {
      const seg = el("i");
      seg.style.width = `${Math.min(100, pts / room.settings.barMax * 100)}%`;
      seg.style.background = TIER_COLOURS[tier] || "var(--accent)";
      return seg;
    }));
    }
  });
  place();
}

// stands everyone in a ring on the grass around the Dorito, you at the front
function place(){
  if(!room || $("game").classList.contains("hide")) return;
  const w = $("field").clientWidth, h = $("field").clientHeight, n = room.players.length;
  const wide = w >= 800;
  $("seats").classList.toggle("roomy", n <= 4);
  const size = Math.max(28, Math.min(wide ? 130 : 76, w / (n > 10 ? 8 : n > 6 ? 6 : 4.8), h / (n > 10 ? 6.2 : n > 6 ? 5.4 : 4.6)));
  // height of a whole seat: picture, name, hearts and bar, then the latest answer underneath
  const width = Math.max(46, size * (wide ? 1.35 : 1.12)), info = parseFloat(getComputedStyle($("field").querySelector(".seat") || $("field")).fontSize) * 7.5;
  const tall = size * .78 + info;
  const top = h < 240 ? 0 : 24;                       // kept free for the announcements
  const rx = Math.max(40, Math.min((w - width * 1.3) / 2, wide ? 480 : 230));
  const ry = Math.max(30, Math.min((h - top - tall) / 2, rx * 1.4));
  const cx = w / 2, cy = top + (h - top) / 2 - 6;
  // hand out places by distance walked, giving more room where players stack above each other
  const walk = [0];
  for(let k = 1; k <= 360; k++){
    const a = k * Math.PI / 180, b = (k - 1) * Math.PI / 180;
    walk.push(walk[k-1] + Math.hypot(rx * (Math.sin(a) - Math.sin(b)), ry * (Math.cos(a) - Math.cos(b)) * .75));
  }
  const mine = Math.max(0, room.players.findIndex(p => p.id === me));
  room.players.forEach((p, i) => {
    const share = ((i - mine + n) % n) / n * walk[360];
    const angle = walk.findIndex(d => d >= share - 1e-6) * Math.PI / 180;
    const node = seats.get(p.id);
    node.style.left = `${cx + Math.sin(angle) * rx}px`;
    node.style.top = `${cy + Math.cos(angle) * ry}px`;
    node.style.zIndex = p.id === room.turnId ? 2 : "";
    node.style.setProperty("--size", `${size}px`);
    node.style.setProperty("--w", `${width}px`);
  });
  $("middle").style.left = `${cx}px`;
  $("middle").style.top = `${cy}px`;
  $("middle").style.setProperty("--chip", `${Math.max(30, Math.min(wide ? 160 : 110, rx * .6, ry * .6))}px`);
  $("field").classList.toggle("tight", h < 240);
  placeBubble();
}

function placeBubble(){
  if(!bubble) return;
  const seat = seats.get(bubble.id);
  if(!seat) return clearBubble();
  const field = $("field"), x = parseFloat(seat.style.left), y = parseFloat(seat.style.top);
  const half = bubble.node.offsetWidth / 2, under = y - seat.offsetHeight/2 - bubble.node.offsetHeight < 30;
  bubble.node.classList.toggle("under", under);
  bubble.node.style.left = `${Math.max(half, Math.min(field.clientWidth - half, x))}px`;
  bubble.node.style.top = `${under ? y + seat.offsetHeight/2 + 2 : y - seat.offsetHeight/2 - 2}px`;
}
function clearBubble(){ bubble?.node.remove(); bubble = null; }
function speak(id, text, bad, ms=1700){
  clearBubble();
  if(!text) return;
  const node = el("div", {className:"bubble" + (bad ? " bad" : ""), textContent:text});
  $("field").append(node);
  const mine = bubble = {id, node};
  placeBubble();
  setTimeout(() => { if(bubble === mine) clearBubble(); }, ms);
}

let bannerTimer = 0;
function banner(text, colour="#fff", ms=2400){
  const span = el("span", {textContent:text});
  span.style.setProperty("--tier", colour);
  $("banner").replaceChildren(span);
  clearTimeout(bannerTimer);
  if(ms) bannerTimer = setTimeout(() => $("banner").replaceChildren(), ms);
}

// the clock ran out: the Dorito bursts into a shower of little ones
function explode(){
  const [x, y] = FX.centre($("middle"));
  $("middle").classList.add("burst");
  FX.flash("#ffb833");
  FX.burst(x, y, {count:50, img:DORITO, spread:Math.max(200, innerWidth*.55)});
  FX.burst(x, y, {count:30, img:DORITO, spread:110});
  FX.burst(x, y, {count:40, colours:["#ffb833","#e8681c","#ffd166"], spread:240});
  FX.rain(35, {img:DORITO});
  FX.ring($("middle"), "#ffd166");
  FX.quake($("game"), 12);
  Sound.play("land");
  Sound.play("crunch", null, .05);
  Sound.play("crunch", null, .22);
  clearTimeout(burstTimer);
  burstTimer = setTimeout(() => $("middle").classList.remove("burst"), 1600);
}

// the result of a turn takes the question's place, as in single player
function showResult({tier, answer, points, name, auto, out, safe, streak, bonus}){
  const c = tier ? tierChar(tier) : null;
  $("res").className = "res" + (tier ? "" : " miss") + (tier === "nijika" ? " best" : "");
  $("res").style.setProperty("--tier", tier ? c.colour : "var(--warn)");
  const clever = tier === "clever", title = clever ? "FISHED OUT!" : tier ? c.name.toUpperCase() : safe ? "SAFE!" : "TIME'S UP";
  if(safe) $("res").style.setProperty("--tier", TIER_COLOURS.clever);
  if(clever) $("res").style.setProperty("--tier", TIER_COLOURS.clever);
  $("rpts").textContent = title;
  $("rpts").style.setProperty("--len", title.length);
  $("rband").textContent = clever ? "CLEVER ANSWER" : tier ? c.band.toUpperCase() : "";
  $("rband").classList.toggle("hide", !tier);
  $("rquote").textContent = tier ? `"${answer}"` : "nothing landed";
  $("rgain").textContent = tier ? `+${points} PTS` : safe ? `${name} keeps every life` : out ? `${name} is out` : `${name} loses a life`;
  $("rsub").textContent = tier ? `${name} - ${TIERS[tier].note}${auto ? " - auto-played" : ""}${bonus ? ` - STREAK x${streak} +${bonus}` : ""}` : "";
  $("head").classList.add("showing");
}
// a clever answer: shown as a doritillion, then hooked and reeled back down to what it is worth
let fooled = null, fooledTimers = [], fishing = null;
function endFishing(){
  fooledTimers.forEach(clearTimeout);
  fooledTimers = [];
  fishing?.remove();
  fishing = fooled = null;
}
function fishOut(e){
  fooled = e.id;
  const after = (ms, then) => fooledTimers.push(setTimeout(then, ms));
  showResult({...e, tier:"nijika", points:100});
  celebrate(seats.get(e.id), "nijika");
  // runs draw(0..1) over ms, giving up if the fishing is called off
  const run = (ms, draw) => {
    const began = performance.now(), mine = fooledTimers;
    const step = now => {
      if(mine !== fooledTimers || !fishing) return;
      const k = Math.min(1, (now - began) / ms);
      draw(k);
      if(k < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  };
  const grip = () => { const r = seats.get(e.id)?.firstChild.getBoundingClientRect(); return r ? [r.left + r.width/2, r.top + 8] : [innerWidth/2, 0]; };
  after(1500, () => {
    fishing = FX.hook();
    run(600, k => { const [x, y] = grip(); fishing.to(x, y*k); });
  });
  after(2150, () => {
    Sound.play("bite");
    Sound.play("reel", 1.4, .2);
    const seat = seats.get(e.id);
    if(seat) FX.word("HOOKED!", ...grip(), TIER_COLOURS.clever);
    seat?.firstChild.animate([{translate:"0 0"}, {translate:"0 -70px", rotate:"-14deg", offset:.35}, {translate:"0 -50px", rotate:"12deg", offset:.5},
      {translate:"0 -110px", rotate:"-8deg", offset:.8}, {translate:"0 0"}], {duration:1700, easing:"ease-in-out"});
    FX.quake($("game"), 9);
    run(1500, k => {
      fishing.to(...grip());
      $("rgain").textContent = `+${Math.round(100 + (e.points - 100)*k)} PTS`;
    });
  });
  after(3900, () => {
    endFishing();
    showResult(e);
    celebrate(seats.get(e.id), "clever");
    if(room) renderSeats();
    scored(e);
  });
}
function scored(e){
  const seat = seats.get(e.id);
  if(seat) FX.word(`+${e.points}`, FX.centre(seat)[0], seat.getBoundingClientRect().top, e.tier === "clever" ? TIER_COLOURS.clever : tierChar(e.tier).colour);
  if(e.hearts) banner(`${e.name} filled the bar: +${e.hearts} HEART`, "#ff7fbd");
  else if(e.filled) banner(`${e.name} filled the bar (hearts full)`, "#ffd166");
}

function hideResult(){
  endFishing();
  $("res").classList.add("hide");
  $("head").classList.remove("showing");
}

// more noise and more confetti for rarer answers
function celebrate(seat, tier){
  const rank = tier === "clever" ? 1 : Object.keys(TIERS).indexOf(tier), c = tierChar(tier), img = `krills/${c.id}.png`;
  Sound.play("land");
  Sound.play(tier, null, .08);
  FX.flash(c.colour);
  if(!seat) return;
  const at = FX.centre(seat);
  seat.classList.add("hop");
  setTimeout(() => seat.classList.remove("hop"), 600);
  FX.ring(seat, c.colour);
  FX.ring(seat, "#fff", 130);
  FX.burst(...at, {count:18 + rank*8, colours:[c.colour,"#fff","#ffd166"], spread:80 + rank*25});
  FX.burst(...at, {count:3 + rank*2, img, spread:100 + rank*25});
  if(rank >= 2) FX.quake($("game"), rank*3);
  const top = tier === "nijika";
  if(rank >= 3) FX.rain(top ? 50 : 30, top ? {img} : {colours:[c.colour,"#fff"]});
}

// your own streak heats the screen: a glowing vignette that grows and takes the fire's colour
function heat(){
  const self = room?.players.find(p => p.id === me), s = self?.lives > 0 && room.phase !== "over" ? self.streak : 0;
  const level = s >= 2 ? Math.min(s - 1, 11) : 0;
  if(shown.heat === level) return;          // nothing changed: do not restyle the full-screen layer
  shown.heat = level;
  const v = $("vignette");
  v.className = level ? `on fire${level}` : "";
  v.style.setProperty("--heat", level ? (Math.min(1, level / 8)).toFixed(2) : "0");
}

// a full bar: say whether it bought a life back
function gained(node, e){
  if(!node) return;
  const text = e.hearts ? `+${e.hearts > 1 ? e.hearts : ""}\u2665 LIFE!` : "BAR FULL";
  const pop = el("div", {className:"gain" + (e.hearts ? "" : " full"), textContent:text});
  node.append(pop);
  setTimeout(() => pop.remove(), 2200);
  const m = node.querySelector(".m"), h = node.querySelector(".h");
  for(const x of [m, h]){ x.classList.remove("pulse"); void x.offsetWidth; x.classList.add("pulse"); }
  if(e.hearts){
    Sound.play("open");
    FX.ring(node, "#ff7fbd");
    if(e.id === me) buzz([30, 40, 60]);
  }
}

function newQuestion(){
  const card = $("head").querySelector(".card");
  card.classList.remove("fresh");
  void card.offsetWidth;
  card.classList.add("fresh");
  const box = $("field").getBoundingClientRect();
  FX.flash("#ff7fbd");
  FX.word("NEW QUESTION!", box.left + box.width/2, box.top + box.height*.18, "#ff7fbd");
}

function happen(e){
  if(e.kind === "category"){ clearBubble(); Sound.play("appear"); banner("NEW CATEGORY", "#ff7fbd", 3200); }
  if(e.kind === "sudden"){
    Sound.play("appear");
    FX.flash("#ff2846");
    banner("SUDDEN DEATH! The clock shrinks every turn", "#ff6b6b", 3200);
  }
  if(e.kind === "correct"){
    if(e.id === me) buzz(40);
    if(e.filled) gained(seats.get(e.id), e);
    endFishing();
    if(e.tier === "clever") fishOut(e);
    else{
      showResult(e);
      celebrate(seats.get(e.id), e.tier);
      scored(e);
    }
  }
  // someone else's guess that was not accepted (your own shakes the answer box instead)
  if(e.kind === "nope" && e.id !== me) speak(e.id, `${e.text.slice(0, 40)} ?`, true);
  if(e.kind === "safe"){
    endFishing();
    showResult({...e, safe:true});
    Sound.play("soft");
    FX.ring($("middle"), "#7fe0c3");
    banner(`PHEW! ${e.name} was on a safe turn`, "#7fe0c3", 1900);
  }
  if(e.kind === "boom"){
    if(e.id === me) buzz([120, 60, 220]);
    endFishing();
    showResult(e);
    explode();
    Sound.play("miss", null, .3);
    const loss = e.out ? `BOOM! ${e.name} IS OUT` : `BOOM! ${e.name} loses a life`;
    banner(e.burnt ? `${loss}. The rest of this category is SAFE` : loss, "#ff6b6b", 2700);
  }
  if(e.kind === "skip") setTimeout(() => { if(room) banner("SKIPPING: " + e.reason, "#ffd166", 3000); }, 800);
  if(e.kind === "left") banner(`${e.name} left`, "#d9c4b4");
  if(e.kind === "over"){
    Sound.play("finale");
    announceWinner(e.name);
    FX.rain(60, {img:DORITO});
  }
}

// ----- answering -----
function clearHint(){
  $("hint").classList.add("hide");
  $("nope").classList.add("hide");
  $("inwrap").classList.remove("bad");
}
function refuse(message){
  clearHint();
  void $("inwrap").offsetWidth;   // restarts the shake
  $("inwrap").classList.add("bad");
  $("nope").textContent = message;
  $("nope").classList.remove("hide");
  Sound.play("wrong");
}
function submit(){
  if($("go").disabled){
    if(!$("in").disabled && $("in").value.trim()) toast("Kept for your turn");
    return;
  }
  if(!$("in").value.trim()) return refuse("type an answer first");
  Sound.play("strum");
  send({t:"guess", text:$("in").value});
}
// the server keeps what is in the box, so the clock running out can still play it. Sent at most
// every 120ms, and always once more after the last key
let typedAt = 0, typedLater = 0;
function sendTyped(){
  clearTimeout(typedLater);
  const wait = typedAt + 120 - performance.now();
  if(wait > 0){ typedLater = setTimeout(sendTyped, wait); return; }
  typedAt = performance.now();
  if(room?.turnId === me) send({t:"typing", text:$("in").value});
}
$("in").addEventListener("input", e => {
  clearHint();
  Sound.play(e.inputType?.startsWith("delete") ? "erase" : "type");
  sendTyped();
  const seat = seats.get(me);       // crumbs fly off you as you type
  if(seat) FX.burst(...FX.centre(seat), {count:2, colours:["#ffb833","#ffd166"], spread:40});
});
$("in").addEventListener("keydown", e => {
  if(e.key === "Enter" && !e.isComposing){
    e.preventDefault();
    if(!e.repeat) submit();       // holding Enter must not confirm a correction by itself
  }
});
$("in").addEventListener("focus", () => { if(room?.turnId === me) Sound.play("focus"); });
$("go").onclick = submit;
$("go").addEventListener("pointerdown", e => e.preventDefault());   // keeps the keyboard open

// ----- the clock everyone sees -----
const shown = {};      // what the clock last wrote to the page
function tick(){
  requestAnimationFrame(tick);
  if(!room || room.phase === "lobby") return;
  const running = room.phase === "turn", left = Math.max(0, endsAt - performance.now()) / 1000;
  const second = Math.ceil(left);
  // safe turns are shorter, and nothing is at stake on them
  const length = room.category?.seconds || room.settings.turnSeconds, risky = running && !room.category?.safe;
  $("bar").style.transform = `scaleX(${running ? Math.min(1, left / length) : 0})`;
  // only touch the page when something actually changed: every write here costs a style pass per frame
  const secsText = running || room.phase === "intro" ? second + "s" : "";
  if(shown.secs !== secsText) $("secs").textContent = shown.secs = secsText;
  const low = risky && left <= 7, alarm = risky && left <= 5 ? "on" : "";
  if(shown.low !== low) $("game").classList.toggle("low", shown.low = low);
  if(shown.alarm !== alarm) $("alarm").className = shown.alarm = alarm;
  const urgency = risky ? Math.max(0, 1 - left / Math.min(10, length)) : 0, steps = Math.round(urgency * 20) / 20;
  if(shown.u !== steps){
    $("middle").style.setProperty("--u", (shown.u = steps).toFixed(2));
    $("middle").classList.toggle("hot", urgency > .6);
  }
  if(room.phase === "intro" && second > 0){
    const text = `tuning up - clock starts in ${second}`;
    if($("count").textContent !== text){
      $("count").textContent = text;
      FX.bump($("count"), 1.12);
      Sound.play("count", second);
    }
  }
  if(!running) warned = 6;
  else if(second > 0 && second < warned){
    warned = second;
    Sound.play("warn", second);
    if(room.turnId === me && risky && second <= 5) buzz(second === 1 ? 160 : 25);
  }
  else if(second > 6) warned = 6;
}

// a short buzz on phones that support it, unless the person asked for less motion
function buzz(pattern){
  if(matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  try{ navigator.vibrate?.(pattern); }catch{}
}

// ----- chat: one log for the lobby and the match, kept until the lobby closes -----
// A new line pops up above the sender's character during a match, and a dot on the chat button says
// there is something unread while the log is shut.
let chatLog = [], unread = 0, chatAt = 0;
const localMute = new Set();                 // players you have muted (voice and chat), only for you
const chatOpen = () => !$("lobby").classList.contains("hide") || !$("chatpanel").classList.contains("closed");
function placeChat(name){
  const panel = $("chatpanel");
  if(name === "lobby"){ panel.className = "panel docked"; $("lobbychat").append(panel); }
  else if(name === "game"){ panel.className = "panel float closed"; $("game").append(panel); }
  else return;
  if(chatOpen()){ unread = 0; showDot(); scrollLog(); }
}
function showDot(){ $("chatdot").classList.toggle("hide", !unread); }
function scrollLog(){ $("chatlog").scrollTop = $("chatlog").scrollHeight; }
function lineNode(e){
  if(e.kind === "sys") return el("p", {className:"sys", textContent:e.text});
  const p = room?.players.find(x => x.id === e.id);
  const name = el("b", {className:"nm" + (e.id === me ? " me" : ""), textContent:e.name || "?"});
  if(p) name.style.setProperty("--hair", portrait(p).colour);
  return el("p", {}, name, ": " + e.text);
}
const hidden = e => e.kind === "chat" && localMute.has(e.id);
function renderLog(){
  $("chatlog").replaceChildren(...chatLog.filter(e => !hidden(e)).map(lineNode));
  scrollLog();
}
function addLine(e){
  if(chatLog.some(x => x.n === e.n)) return;
  chatLog.push(e);
  if(chatLog.length > 100) chatLog.shift();
  if(hidden(e)) return;
  const log = $("chatlog"), atEnd = log.scrollHeight - log.scrollTop - log.clientHeight < 40;
  log.append(lineNode(e));
  while(log.children.length > 100) log.firstChild.remove();
  if(atEnd || e.id === me) scrollLog();
  if(e.kind === "chat" && e.id !== me){
    Sound.play("soft");
    if(!chatOpen()){ unread++; showDot(); }
  }
  else if(e.kind === "sys" && !chatOpen()){ unread++; showDot(); }
  // in a match the line also pops up above the speaker
  const node = e.kind === "chat" && room && room.phase !== "lobby" ? seats.get(e.id) : null;
  if(node){
    node.querySelector(".chat")?.remove();
    const bub = el("div", {className:"chat", textContent:e.text.length > 40 ? e.text.slice(0, 39) + "..." : e.text});
    node.append(bub);
    setTimeout(() => bub.remove(), 4200);
  }
}
function toggleChat(open = $("chatpanel").classList.contains("closed")){
  $("chatpanel").classList.toggle("closed", !open);
  if(open){
    unread = 0;
    showDot();
    scrollLog();
    if(!watching) $("chatin").focus({preventScroll:true});
  }else $("chatin").blur();
}
$("chatbtn").onclick = () => toggleChat();
$("chatbar").onsubmit = e => {
  e.preventDefault();
  const text = $("chatin").value.trim();
  if(!text || watching || performance.now() - chatAt < 900) return;
  chatAt = performance.now();
  send({t:"chat", text});
  $("chatin").value = "";
};
$("chatin").addEventListener("keydown", e => { if(e.key === "Escape" && $("chatpanel").classList.contains("float")) toggleChat(false); });

// ----- players: mute somebody for yourself, or start a vote to kick them -----
function renderFolks(){
  if(!$("folks").open || !room) return;
  const voting = !!room.vote, enough = room.players.filter(p => p.connected).length >= 3;
  $("folklist").replaceChildren(...room.players.map(p => {
    const pic = portrait(p), row = el("div", {className:"folk"}, el("img", {alt:""}), el("span", {className:"nm", textContent:p.name + (p.id === me ? " (you)" : "")}));
    paint(row.firstChild, pic);
    if(p.id === me) return row;
    const mute = el("button", {type:"button", textContent:localMute.has(p.id) ? "UNMUTE" : "MUTE", onclick:() => toggleMute(p.id)});
    mute.setAttribute("aria-pressed", String(localMute.has(p.id)));
    const kick = el("button", {type:"button", textContent:"VOTE KICK", disabled:voting || !enough || watching,
      title:!enough ? "needs at least 3 players" : voting ? "a vote is already going" : "", onclick:() => { send({t:"votekick", target:p.id}); $("folks").close(); }});
    row.append(mute, kick);
    return row;
  }));
}
function toggleMute(id){
  localMute.has(id) ? localMute.delete(id) : localMute.add(id);
  const peer = voice.peers.get(id);
  if(peer?.audio) peer.audio.muted = localMute.has(id);
  seats.get(id)?.classList.toggle("muted", localMute.has(id));
  renderLog();
  renderFolks();
}
for(const b of document.querySelectorAll(".peoplebtn")) b.onclick = () => { if(!room) return; Sound.play("open"); $("folks").showModal(); renderFolks(); };
$("folks").addEventListener("click", e => { if(e.target === $("folks")) $("folks").close(); });

// ----- a vote to kick: everyone else sees it, 80% of them must agree -----
let voteEnds = 0, voteSeen = "";
const voteLine = v => `${v.yes.length} of ${Math.max(v.need, 1)} needed - ${Math.max(0, Math.ceil((voteEnds - performance.now()) / 1000))}s`;
function renderVote(){
  const v = room?.vote, box = $("votebox");
  if(!v){ box.classList.add("hide"); voteSeen = ""; return; }
  voteEnds = performance.now() + v.left;
  const target = v.target === me, said = v.yes.includes(me) ? "yes" : v.no.includes(me) ? "no" : "";
  $("votetext").textContent = target ? "The others are voting to kick you" : `Kick ${v.targetName}?`;
  $("votecount").textContent = voteLine(v);
  $("votebox").querySelector("div").classList.toggle("hide", target || watching);
  $("voteyes").setAttribute("aria-pressed", String(said === "yes"));
  $("voteno").setAttribute("aria-pressed", String(said === "no"));
  if(voteSeen !== v.target + v.by){
    voteSeen = v.target + v.by;
    Sound.play("appear");
    buzz([60, 40, 60]);
  }
  box.classList.remove("hide");
}
setInterval(() => { if(room?.vote) $("votecount").textContent = voteLine(room.vote); }, 500);
$("voteyes").onclick = () => send({t:"vote", yes:true});
$("voteno").onclick = () => send({t:"vote", yes:false});

// ----- after a reconnect: show only what the server says now -----
function resync(){
  clearHint();
  clearBubble();
  endFishing();
}

// ----- voice chat: the browsers talk to each other directly, the server only passes the handshakes -----
// Against echo and feedback: the browser's own echo cancellation and noise suppression, a high-pass
// filter, a noise gate that adapts to the room, and - when nobody wears headphones - half duplex:
// your microphone stays shut while somebody else is heard (unless you clearly talk over them).
// Everyone in a lobby is in the voice chat from the moment they arrive, with the microphone off: you hear
// the others, and nothing is asked of you until you tap the mic. The mic is only opened while you talk.
const voice = {stream:null, raw:null, ctx:null, analyser:null, gain:null, state:"muted", peers:new Map(), level:new Map(),
  open:false, floor:-70, db:-100, holdUntil:0, remoteUntil:0, headphones:false, loop:0};
const VOICE_KEY = "doritillion.voice";
const voiceOpts = {headphones:"auto", sensitivity:50, volume:100, ...(() => { try{ return JSON.parse(store.get("localStorage", VOICE_KEY) || "{}"); }catch{ return {}; } })()};
const saveVoiceOpts = () => store.set("localStorage", VOICE_KEY, JSON.stringify(voiceOpts));
const RTC_CONFIG = {iceServers:[{urls:"stun:stun.l.google.com:19302"}, {urls:"stun:stun1.l.google.com:19302"}]};
const voiceSay = (to, data) => send({t:"voice", to, data});
// sensitivity 0..100 -> the quietest sound that opens the gate, -25 dB (needs a loud voice) .. -60 dB (opens easily)
const gateDb = () => -25 - voiceOpts.sensitivity * .35;
const HEADSET = /head(phone|set)|ear(phone|bud|pod|piece)|airpod|buds|bluetooth|hands-?free|jabra|bose|wh-1000|wf-1000|galaxy buds|usb audio/i;

// does the current output look like headphones? Only browsers that list outputs can tell
async function detectHeadphones(){
  let found = false;
  try{
    const outs = (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === "audiooutput");
    found = outs.some(d => HEADSET.test(d.label)) && !outs.some(d => /speaker/i.test(d.label) && /default/i.test(d.label));
  }catch{}
  voice.headphones = found;
  voiceMeter();
}
navigator.mediaDevices?.addEventListener?.("devicechange", () => voice.state === "on" && detectHeadphones());
const wearing = () => voiceOpts.headphones === "auto" ? voice.headphones : voiceOpts.headphones === "yes";

function voiceButtons(){
  const text = voice.state === "on" ? "Microphone on, tap to mute" : "Muted, tap to talk";
  for(const b of document.querySelectorAll(".voicebtn")){
    b.dataset.state = voice.state;
    b.title = text;
    b.setAttribute("aria-label", text);
    b.setAttribute("aria-pressed", String(voice.state === "on"));
  }
}
let voiceTold = false;
// announce yourself to the room's voice chat (on arriving, and again after a reconnect: the others rebuild the link)
function voiceHello(){
  if(watching || ACTIVITY.on) return;
  voiceSay("*", {hello:true});
  if(!voiceTold){ voiceTold = true; toast("You are in voice chat, muted. Tap the mic to talk"); }
}
// the browser only lets sound start after a tap: the first one wakes up everything that was waiting
function unlockAudio(){
  if(voice.ctx?.state === "suspended") voice.ctx.resume();
  for(const peer of voice.peers.values()) if(peer.audio?.paused) peer.audio.play?.().catch(() => {});
}
for(const kind of ["pointerdown", "keydown", "touchend"]) addEventListener(kind, unlockAudio, {passive:true});

async function micStart(){
  if(!navigator.mediaDevices?.getUserMedia){ toast("This browser cannot use the microphone"); return false; }
  voice.ctx = voice.ctx || new AudioContext();      // made inside the tap, so the browser lets it play
  voice.ctx.resume?.();
  try{
    voice.raw = await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true, noiseSuppression:true, autoGainControl:true, channelCount:1}});
  }catch{ toast("Microphone blocked - allow it in the browser to talk"); return false; }
  // microphone -> high-pass (rumble, thumps) -> level meter -> gate -> what is sent
  const ctx = voice.ctx, source = ctx.createMediaStreamSource(voice.raw), high = ctx.createBiquadFilter();
  high.type = "highpass"; high.frequency.value = 120;
  voice.analyser = ctx.createAnalyser(); voice.analyser.fftSize = 1024;
  voice.gain = ctx.createGain(); voice.gain.gain.value = 0;
  const out = ctx.createMediaStreamDestination();
  source.connect(high); high.connect(voice.analyser); high.connect(voice.gain); voice.gain.connect(out);
  voice.stream = out.stream;
  voice.floor = -70;
  await detectHeadphones();
  voice.loop = setInterval(gateStep, 30);
  const track = voice.stream.getAudioTracks()[0];
  for(const peer of voice.peers.values()) peer.sender?.replaceTrack(track);
  return true;
}
// muting lets go of the microphone completely, so the browser stops showing that it is listening
function micStop(){
  clearInterval(voice.loop);
  for(const peer of voice.peers.values()) peer.sender?.replaceTrack(null).catch?.(() => {});
  voice.raw?.getTracks().forEach(t => t.stop());
  voice.stream?.getTracks().forEach(t => t.stop());
  voice.raw = voice.stream = voice.analyser = voice.gain = null;
  voice.open = false;
  seats.get(me)?.classList.remove("talking");
}
async function voiceClick(){
  if(watching) return;
  if(voice.state === "on"){ voice.state = "muted"; micStop(); }
  else if(await micStart()){
    voice.state = "on";
    toast(wearing() ? "Microphone on" : "Microphone on - no headphones found, so it pauses while others talk");
  }
  voiceButtons();
}
// leaving the lobby: hang up on everyone
function voiceStop(){
  voiceSay("*", {bye:true});
  micStop();
  for(const id of [...voice.peers.keys()]) voiceDrop(id);
  voice.state = "muted";
  voiceButtons();
}
function voiceDrop(id){
  const peer = voice.peers.get(id);
  if(!peer) return;
  voice.peers.delete(id);
  peer.pc.close();
  peer.audio?.remove();
  voice.level.delete(id);
  seats.get(id)?.classList.remove("talking");
}
// lights up the player who is speaking (one audio context for all of them)
function watchLevel(id, stream){
  try{
    voice.ctx = voice.ctx || new AudioContext();
    const analyser = voice.ctx.createAnalyser();
    analyser.fftSize = 256;
    voice.ctx.createMediaStreamSource(stream).connect(analyser);
    voice.level.set(id, {analyser, data:new Uint8Array(analyser.frequencyBinCount)});
  }catch{}
}
setInterval(() => {
  let anyone = false;
  for(const [id, l] of voice.level){
    l.analyser.getByteFrequencyData(l.data);
    const loud = l.data.reduce((a, b) => a + b, 0) / l.data.length > 18;
    anyone ||= loud;
    seats.get(id)?.classList.toggle("talking", loud && !localMute.has(id));
  }
  if(anyone && ![...voice.level.keys()].every(id => localMute.has(id))) voice.remoteUntil = performance.now() + 450;      // a little tail, so the end of a word is not cut off
}, 100);

// the noise gate: opens for speech, stays shut for background noise, and for the speakers' own echo
const rms = (() => { const data = new Float32Array(1024); return analyser => {
  analyser.getFloatTimeDomainData(data);
  let sum = 0;
  for(const x of data) sum += x * x;
  return 10 * Math.log10(sum / data.length + 1e-12);
}; })();
function gateStep(){
  if(!voice.analyser) return;
  const now = performance.now(), db = rms(voice.analyser);
  voice.db = db;
  // the room's noise floor: follows quiet moments, never speech
  if(!voice.open) voice.floor += (Math.min(db, -30) - voice.floor) * .02;
  const threshold = Math.max(gateDb(), voice.floor + 10);
  const heard = now < voice.remoteUntil;
  // with speakers, someone else being heard means the mic would only pick that up again: stay shut,
  // unless the player is clearly talking over them
  const echoRisk = heard && !wearing();
  const wants = db > (echoRisk ? Math.max(threshold + 14, -22) : threshold);
  if(wants) voice.holdUntil = now + 350;
  const open = voice.state === "on" && (wants || now < voice.holdUntil);
  if(open !== voice.open){
    voice.open = open;
    seats.get(me)?.classList.toggle("talking", open);
  }
  voice.gain.gain.setTargetAtTime(open ? 1 : 0, voice.ctx.currentTime, .015);
  voiceMeter(threshold, echoRisk);
}
function voiceMeter(threshold = gateDb(), echoRisk = false){
  if(!$("voiceopts").open) return;
  $("vmeter").style.width = `${Math.max(0, Math.min(100, (voice.db + 80) / 80 * 100))}%`;
  $("vmeter").classList.toggle("open", voice.open);
  $("vmark").style.left = `${Math.max(0, Math.min(100, (threshold + 80) / 80 * 100))}%`;
  $("vstatus").textContent = voice.state === "muted" ? "Muted: tap the mic to test it"
    : voice.open ? "Sending your voice"
    : echoRisk ? "Paused: hearing others (no headphones)" : "Quiet: background noise is not sent";
  $("vhead").textContent = voiceOpts.headphones === "auto" ? `Auto: ${voice.headphones ? "headphones found" : "speakers assumed"}` : "";
}

// Opus: silence costs nothing (DTX), packet loss is covered (FEC), speech needs little bandwidth
const tuned = d => ({type:d.type, sdp:d.sdp.replace(/a=fmtp:(\d+) ([^\r\n]*useinbandfec=1[^\r\n]*)/g,
  (m, pt, rest) => /usedtx/.test(rest) ? m : `a=fmtp:${pt} ${rest};usedtx=1;maxaveragebitrate=32000;stereo=0`)});

function voicePeer(id){
  let peer = voice.peers.get(id);
  if(peer) return peer;
  const pc = new RTCPeerConnection(RTC_CONFIG);
  peer = {pc, audio:null, sender:null};
  voice.peers.set(id, peer);
  // a two-way audio line is always set up, with nothing on it until the mic is switched on
  const line = pc.addTransceiver("audio", {direction:"sendrecv"});
  peer.sender = line.sender;
  const track = voice.stream?.getAudioTracks()[0];
  if(track) line.sender.replaceTrack(track);
  pc.onicecandidate = e => { if(e.candidate) voiceSay(id, {ice:e.candidate}); };
  pc.ontrack = e => {
    if(peer.audio) return;
    peer.audio = el("audio", {autoplay:true});
    peer.audio.playsInline = true;
    peer.audio.volume = voiceOpts.volume / 100;
    peer.audio.muted = localMute.has(id);
    peer.audio.srcObject = e.streams[0];
    document.body.append(peer.audio);
    peer.audio.play?.().catch(() => {});
    watchLevel(id, e.streams[0]);
  };
  pc.onconnectionstatechange = () => { if(["failed", "closed"].includes(pc.connectionState)) voiceDrop(id); };
  return peer;
}
async function voiceOffer(id){
  const {pc} = voicePeer(id);
  await pc.setLocalDescription(tuned(await pc.createOffer()));
  voiceSay(id, {sdp:pc.localDescription});
}
// the player with the smaller id always makes the offer, so two people joining at once cannot clash
async function voiceSignal(from, data){
  if(!room || from === me || watching) return;
  try{
    if(data.bye) return voiceDrop(from);
    if(data.hello){
      voiceDrop(from);
      return me < from ? voiceOffer(from) : voiceSay(from, {ready:true});
    }
    if(data.ready){ voiceDrop(from); return voiceOffer(from); }
    if(data.sdp){
      const {pc} = voicePeer(from);
      await pc.setRemoteDescription(data.sdp);
      if(data.sdp.type === "offer"){
        await pc.setLocalDescription(tuned(await pc.createAnswer()));
        voiceSay(from, {sdp:pc.localDescription});
      }
    }
    if(data.ice) await voice.peers.get(from)?.pc.addIceCandidate(data.ice);
  }catch{}
}
for(const b of document.querySelectorAll(".voicebtn")) b.onclick = voiceClick;
voiceButtons();
const vhp = Widgets.Dropdown($("vhp"), [
  {value:"auto", text:"Auto-detect"}, {value:"yes", text:"I wear headphones"}, {value:"no", text:"I use speakers"},
], {inline:true, label:"Headphones", onchange:v => { voiceOpts.headphones = v; saveVoiceOpts(); voiceMeter(); }});
const vsens = Widgets.Slider($("vsens"), {min:0, max:100, label:"Mic sensitivity", onchange:v => { voiceOpts.sensitivity = v; saveVoiceOpts(); }});
const vvol = Widgets.Slider($("vvol"), {min:0, max:100, label:"Others' volume", onchange:v => {
  voiceOpts.volume = v;
  saveVoiceOpts();
  for(const p of voice.peers.values()) if(p.audio) p.audio.volume = v / 100;
}});
for(const b of document.querySelectorAll(".voiceset")) b.onclick = () => {
  vhp.set(voiceOpts.headphones);
  vsens.set(voiceOpts.sensitivity);
  vvol.set(voiceOpts.volume);
  $("voiceopts").showModal();
  voiceMeter();
};

// ----- buttons -----
$("refresh").onclick = () => {
  if(socket?.readyState !== 1) return connecting ? toast("Still looking for the server...") : connect();
  $("refresh").classList.remove("spin");
  void $("refresh").offsetWidth;
  $("refresh").classList.add("spin");
  send({t:"lobbies"});
};
// the list also refreshes itself now and then while you look at it
setInterval(() => { if(!me && socket?.readyState === 1 && !document.hidden && !$("home").classList.contains("hide")) send({t:"lobbies"}); }, 6000);
$("retry").onclick = () => location.reload();   // also drops attempts the browser is holding back
$("back").onclick = () => { location.href = "index.html"; };
$("face").onclick = openFaces;
if(!store.get("localStorage", SEEN_KEY)) document.body.classList.add("newface");
$("change").onclick = openFaces;
$("faces").addEventListener("close", () => Sound.play("close"));
$("faces").addEventListener("click", e => { if(e.target === $("faces")) $("faces").close(); });
// who may join the lobby you are about to host
const createMode = Widgets.Dropdown($("createmode"), ACCESS_CHOICES, {label:"Who can join your lobby"});
$("create").onclick = async () => {
  const who = identity();
  if(!who) return;
  if(ACTIVITY.on) return send({t:"create", ...who, activity:ACTIVITY.instance});
  const mode = createMode.value;
  let access = null;
  if(mode === "password"){
    const digits = await Widgets.askPin({title:"SET A PASSWORD", note:"4 to 8 digits, tell your friends", mask:false});
    if(!digits) return;
    access = {mode, password:digits};
  }
  else if(mode === "code") access = {mode};
  send({t:"create", ...who, ...(access ? {access} : {})});
};
$("name").addEventListener("keydown", e => {
  if(e.key !== "Enter" || e.isComposing || $("create").disabled) return;
  $("code").value.trim() ? join($("code").value.trim()) : $("create").click();
});
$("joinform").onsubmit = e => { e.preventDefault(); join($("code").value.trim()); };
$("startbtn").onclick = () => { Sound.play("perform"); send({t:"start"}); };
// with no connection there is nobody to tell, so just walk away
function leaveSeat(){ socket?.readyState === 1 ? send({t:"leave"}) : goHome(); }
$("leave").onclick = leaveSeat;
$("quit").onclick = () => { if(room?.phase === "over" || confirm("Leave this game?")) leaveSeat(); };
$("again").onclick = () => room?.hostId === me && socket?.readyState === 1 ? send({t:"again"}) : leaveSeat();
$("copy").onclick = () => {
  const link = new URL("?join=" + room.code, location.href.split("?")[0].split("#")[0]).href;
  const copied = navigator.clipboard?.writeText(link);
  if(copied) copied.then(() => toast("Invite link copied"), () => toast(link));
  else toast(link);
};

function showMute(){
  for(const b of document.querySelectorAll(".mute")) b.setAttribute("aria-pressed", String(!Sound.muted));
}
for(const b of document.querySelectorAll(".mute")){
  b.addEventListener("pointerdown", e => e.preventDefault());
  b.onclick = () => { Sound.toggle(); showMute(); Sound.play("tap"); };
}
showMute();
// sound and sparkle for everything you can touch, as on the main page
document.addEventListener("click", e => {
  const button = e.target.closest("button");
  if(button){
    if(!["go","startbtn","face","change","faceclose"].includes(button.id) && !button.matches(".mute")) Sound.play("tap");
    if(e.clientX || e.clientY) FX.burst(e.clientX, e.clientY, {count:10, colours:["#ffd166","#fff","#ff5cab"], spread:55});
    return;
  }
  const toy = e.target.closest(".friend,.chip,h1,#chip,.seat");
  if(toy){
    const chip = toy.matches(".chip,#chip");
    Sound.play(chip ? "crunch" : "squeak");
    FX.bump(toy, 1.35);
    FX.burst(...FX.centre(toy), {count:12, colours:["#fff","#ffd166"], spread:70, img:chip ? DORITO : null});
  }
}, true);

// ----- Discord account and leaderboard -----
// Signing in sends the browser to Discord and back through the server, which hands over a long random
// session token in the #fragment. The token is all the page keeps: it proves who you are to the server
// (the Discord id is never taken from the page), so wins and games count for the right account.
const SESSION_KEY = "doritillion.session", LOGIN_STATE = "doritillion.loginstate";
const account = {token: store.get("localStorage", SESSION_KEY) || "", user: null, note: ""};
const apiBase = () => ACTIVITY.on ? `${location.origin}${ACTIVITY.proxy}`
  : (server || SERVERS.find(u => !isLocal(u)) || SERVERS[0] || "").replace(/^ws/, "http").replace(/\/ws$/, "");

(function comeBack(){                       // the page the server sends you back to after Discord
  const back = new URLSearchParams(location.hash.slice(1));
  if(!back.has("token") && !back.has("error")) return;
  history.replaceState(null, "", location.pathname + location.search);
  const want = store.get("sessionStorage", LOGIN_STATE);
  store.set("sessionStorage", LOGIN_STATE, null);
  if(!want || back.get("state") !== want) return;
  if(back.get("token")){ account.token = back.get("token"); store.set("localStorage", SESSION_KEY, account.token); }
  else account.note = back.get("error") === "denied" ? "Sign-in cancelled." : "Discord sign-in did not work, try again.";
})();

function renderAccount(){
  const {user, token, note} = account;
  $("whoami").classList.toggle("hide", !user);
  if(user){
    $("meimg").src = avatarSrc(user.avatar);
    $("mename").textContent = user.name;
    $("mestats").textContent = `${user.wins} WINS · ${user.games} PLAYED · ${user.nijika} AS NIJIKA`;
  }
  $("login").classList.toggle("hide", !!token);
  $("logout").classList.toggle("hide", !token);
  $("accnote").textContent = note || (token && !user ? "signing in..." : user ? "" : "Log in to count your wins on the leaderboard.");
}
handlers.user = m => {
  if(m.user){ account.user = m.user; account.note = ""; if(!$("name").value) $("name").value = m.user.name.slice(0, 14); }
  else if(m.unavailable) account.note = "Accounts are not available right now.";
  else if(!account.token) account.user = null;                  // the answer to our own log out
  else{ account.user = null; account.token = ""; store.set("localStorage", SESSION_KEY, null); account.note = "You were signed out, log in again."; }
  renderAccount();
};
$("login").onclick = () => {
  const base = apiBase();
  if(!base) return toast("No server to sign in with.");
  const state = crypto.randomUUID();
  store.set("sessionStorage", LOGIN_STATE, state);
  location.href = `${base}/auth/login?${new URLSearchParams({return: location.origin + location.pathname, state})}`;
};
$("logout").onclick = () => {
  if(socket?.readyState === 1) send({t:"logout", token:account.token});
  Object.assign(account, {token:"", user:null, note:""});
  store.set("localStorage", SESSION_KEY, null);
  renderAccount();
};

const BOARDS = [["wins", "WINS", "wins"], ["played", "PLAYED", "games"], ["nijika", "NIJIKAS", "nijika"]];
let board = "wins", boardAsk = 0;
async function loadBoard(by){
  board = by;
  const ask = ++boardAsk;
  for(const b of $("boardtabs").children) b.setAttribute("aria-selected", String(b.dataset.by === by));
  $("boardnote").textContent = "loading...";
  $("boardlist").replaceChildren();
  const col = BOARDS.find(b => b[0] === by)[2];
  try{
    const res = await fetch(`${apiBase()}/leaderboard?by=${by}`, {headers: account.token ? {authorization:`Bearer ${account.token}`} : {}});
    if(!res.ok) throw new Error();
    const data = await res.json();
    if(ask !== boardAsk) return;
    const row = (u, me) => el("li", {className: me ? "me" : ""},
      el("span", {className:"rank", textContent: u.rank ? "#" + u.rank : "-"}),
      el("img", {src:avatarSrc(u.avatar), alt:""}),
      el("span", {className:"nm", textContent:u.name}),
      el("span", {className:"val", textContent:u[col]}));
    const mine = data.me;
    const items = data.rows.map(u => row(u, mine && u.id === mine.id));
    if(mine?.rank && mine.rank > data.rows.length) items.push(el("li", {className:"gap", textContent:"..."}), row(mine, true));
    $("boardlist").replaceChildren(...items);
    $("boardnote").textContent = !data.rows.length ? "Nobody is on this board yet. Play a game while logged in!"
      : mine && !mine.rank ? "You are not on this board yet." : !account.token ? "Log in with Discord to get on the boards." : "";
    if(mine && account.user){ account.user = {...account.user, ...mine}; renderAccount(); }
  }catch{
    if(ask === boardAsk) $("boardnote").textContent = "The leaderboard is not available right now.";
  }
}
$("boardtabs").replaceChildren(...BOARDS.map(([by, label]) => el("button", {type:"button", className:"dark", role:"tab", textContent:label, onclick:() => loadBoard(by)}, )));
[...$("boardtabs").children].forEach((b, i) => b.dataset.by = BOARDS[i][0]);
$("boardbtn").onclick = () => { $("board").showModal(); loadBoard(board); };
renderAccount();

// a quiet lobby still says hello now and then, so a free Render service doesn't fall asleep under it
setInterval(() => { if(me) send({t:"ping"}); }, 4 * 60 * 1000);

// follow the visible area so the keyboard never hides the input
function fit(){
  const view = window.visualViewport, root = document.documentElement.style;
  const height = view ? view.height : innerHeight;
  root.setProperty("--height", height + "px");
  root.setProperty("--top", (view ? view.offsetTop : 0) + "px");
  $("app").classList.toggle("short", height < 520);
}
addEventListener("resize", fit);
window.visualViewport?.addEventListener("resize", fit);
window.visualViewport?.addEventListener("scroll", fit);
new ResizeObserver(place).observe($("field"));

setFace(face);
if(!chosen()) makeSilhouette();
$("name").value = store.get("localStorage", NAME_KEY) || "";
$("code").value = (new URLSearchParams(location.search).get("join") || "").slice(0, 4).toUpperCase();
fit();
connect();
tick();
