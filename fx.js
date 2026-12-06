// throwaway visual effects, drawn on a layer that never blocks taps
const FX = (() => {
  const layer = document.getElementById("fx");
  const still = matchMedia("(prefers-reduced-motion: reduce)");
  const rand = (a,b) => a + Math.random()*(b-a);
  const centre = el => { const r = el.getBoundingClientRect(); return [r.left + r.width/2, r.top + r.height/2]; };

  function add(cls, css, frames, timing){
    if(still.matches || layer.childElementCount > 220) return null;
    const el = document.createElement(cls.startsWith("img:") ? "img" : "i");
    if(cls.startsWith("img:")){ el.src = cls.slice(4); el.alt = ""; el.className = "bit"; }
    else el.className = cls;
    el.style.cssText = css;
    layer.append(el);
    el.animate(frames, {fill:"both", ...timing}).onfinish = () => el.remove();
    return el;
  }

  // pixels (and optionally pictures) thrown out from a point, then falling
  function burst(x, y, {count=16, colours=["#fff"], spread=140, img=null}={}){
    for(let n = 0; n < count; n++){
      const angle = rand(0, Math.PI*2), reach = rand(.35, 1)*spread;
      const dx = Math.cos(angle)*reach, dy = Math.sin(angle)*reach;
      const size = img ? rand(16, 34) : rand(5, 11);
      add(img ? "img:" + img : "bit",
        `left:${x - size/2}px;top:${y - size/2}px;width:${size}px;height:${size}px;${img ? "" : `background:${colours[n % colours.length]}`}`,
        [{transform:"translate(0,0) rotate(0) scale(.4)", opacity:1},
         {transform:`translate(${dx}px,${dy}px) rotate(${rand(-200,200)}deg) scale(1)`, opacity:1, offset:.55},
         {transform:`translate(${dx*1.15}px,${dy + 90}px) rotate(${rand(-360,360)}deg) scale(.7)`, opacity:0}],
        {duration:rand(650, 1100), easing:"cubic-bezier(.2,.7,.5,1)"});
    }
  }

  function ring(el, colour, delay=0){
    const [x,y] = centre(el);
    add("ring", `left:${x-40}px;top:${y-40}px;border-color:${colour}`,
      [{transform:"scale(.3)", opacity:1}, {transform:"scale(4)", opacity:0}],
      {duration:700, delay, easing:"ease-out"});
  }

  const flash = colour => add("flash", `background:${colour}`, [{opacity:.55}, {opacity:0}], {duration:450});

  // big short-lived words, such as GO!
  function word(text, x, y, colour){
    layer.querySelector(".word:not(.small)")?.remove();  // one at a time
    const el = add("word", `left:${x}px;top:${y}px;color:${colour}`,
      [{transform:"translate(-50%,-50%) scale(.3)", opacity:0},
       {transform:"translate(-50%,-50%) scale(1.25)", opacity:1, offset:.25},
       {transform:"translate(-50%,-50%) scale(1)", opacity:1, offset:.65},
       {transform:"translate(-50%,-110%) scale(1)", opacity:0}],
      {duration:750, easing:"ease-out"});
    if(el) el.textContent = text;
  }

  // streaks rushing upwards while falling
  function streak(){
    const h = rand(30, 110);
    add("streak", `left:${rand(0, innerWidth)}px;top:0;height:${h}px`,
      [{transform:`translateY(${innerHeight}px)`, opacity:.7}, {transform:`translateY(${-h}px)`, opacity:0}],
      {duration:rand(300, 550)});
  }

  // things tumbling down the whole screen
  function rain(count, {img=null, colours=["#ffd166","#ff5cab","#7d97ff","#fff"]}={}){
    for(let n = 0; n < count; n++){
      const size = img ? rand(18, 40) : rand(6, 11);
      add(img ? "img:" + img : "bit",
        `left:${rand(0, innerWidth)}px;top:${-size - 10}px;width:${size}px;height:${size}px;${img ? "" : `background:${colours[n % colours.length]}`}`,
        [{transform:"translate(0,0) rotate(0)"}, {transform:`translate(${rand(-60,60)}px,${innerHeight + 80}px) rotate(${rand(-540,540)}deg)`}],
        {duration:rand(1200, 2600), delay:rand(0, 600), easing:"cubic-bezier(.35,.2,.7,1)"});
    }
  }

  // a label that flies from one thing to another
  function fly(text, from, to, colour){
    const box = from.getBoundingClientRect();
    const x = box.left + box.width/2, y = box.bottom + 22, [tx,ty] = centre(to);
    const el = add("word small", `left:${x}px;top:${y}px;color:${colour}`,
      [{transform:"translate(-50%,-50%) scale(1.4)", opacity:1},
       {transform:`translate(calc(-50% + ${(tx-x)*.25}px),calc(-50% - 40px)) scale(1.2)`, opacity:1, offset:.35},
       {transform:`translate(calc(-50% + ${tx-x}px),calc(-50% + ${ty-y}px)) scale(.6)`, opacity:.4}],
      {duration:800, easing:"ease-in"});
    if(el) el.textContent = text;
  }

  // a green hill that sweeps away to reveal the next screen
  const wipe = () => add("wipe", "", [{transform:"translateY(0)"}, {transform:"translateY(-135%)"}],
    {duration:650, easing:"cubic-bezier(.7,0,.3,1)"});

  function quake(el, power){
    if(still.matches) return;
    const frames = Array.from({length:9}, (_,n) => {
      const k = power*(1 - n/8);
      return {translate:`${rand(-k,k)}px ${rand(-k,k)}px`};
    });
    el.animate(frames, {duration:450});
  }

  function bump(el, size=1.4){
    if(!still.matches) el.animate([{scale:size}, {scale:.92}, {scale:1}], {duration:380, easing:"ease-out"});
  }

  // a fishing line from the top of the screen with its hook at (x, y); move it with .to(x, y)
  function hook(){
    const el = document.createElement("i");
    el.className = "hook";
    if(!still.matches) layer.append(el);
    return {to(x, y){ el.style.left = x + "px"; el.style.height = Math.max(0, y) + "px"; }, remove(){ el.remove(); }};
  }

  const clear = () => layer.replaceChildren();

  return {hook, burst, ring, flash, word, streak, rain, fly, wipe, quake, bump, clear, centre};
})();
