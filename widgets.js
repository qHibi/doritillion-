// Little pixel widgets in the style of the rest of the page, in place of the browser's own
// drop-downs, sliders, number boxes and password fields.
//   Dropdown(root, options, {value, onchange, inline})   a button that opens a list of choices
//   Slider(root, {min, max, step, value, onchange})      a bar you drag
//   Stepper(root, {min, max, step, value, onchange})     arrows either side of a whole number
//   askPin({title, note, mask, min, max})                a cash-machine keypad, resolves to the digits or null
const Widgets = (() => {
  const make = (tag, props = {}, ...kids) => {
    const node = Object.assign(document.createElement(tag), props);
    node.append(...kids);
    return node;
  };
  const icon = (name, size) => { const i = make("i"); i.innerHTML = Icons.svg(name, size); return i; };

  // ----- Dropdown -----
  // inline: the list opens in the flow of the page (inside a dialog), otherwise it floats over what is below
  function Dropdown(root, options, {value, onchange = () => {}, inline = false, label = ""} = {}){
    root.classList.add("dd");
    root.classList.toggle("inline", inline);
    const button = make("button", {type:"button", className:"dd-btn"});
    button.setAttribute("aria-haspopup", "listbox");
    if(label) button.setAttribute("aria-label", label);
    const text = make("span", {className:"dd-text"});
    button.append(text, icon("chev", 16));
    const list = make("div", {className:"dd-list", role:"listbox", hidden:true});
    root.replaceChildren(button, list);
    let current = value ?? options[0].value, locked = false;
    const rows = options.map(o => {
      const row = make("button", {type:"button", className:"dd-opt", role:"option"}, make("b", {textContent:o.text}), o.hint ? make("small", {textContent:o.hint}) : "");
      row.dataset.value = o.value;
      row.onclick = () => { choose(o.value); close(); button.focus(); };
      row.onkeydown = e => {
        const at = rows.indexOf(row);
        if(e.key === "ArrowDown"){ e.preventDefault(); rows[(at + 1) % rows.length].focus(); }
        else if(e.key === "ArrowUp"){ e.preventDefault(); rows[(at + rows.length - 1) % rows.length].focus(); }
        else if(e.key === "Escape"){ e.stopPropagation(); close(); button.focus(); }
      };
      return row;
    });
    list.append(...rows);
    const show = () => {
      const o = options.find(x => x.value === current) || options[0];
      text.textContent = o.text;
      for(const r of rows) r.setAttribute("aria-selected", String(r.dataset.value === current));
    };
    function choose(v){
      if(v === current) return;
      current = v;
      show();
      onchange(v);
    }
    function open(){
      if(locked) return;
      list.hidden = false;
      root.classList.add("open");
      button.setAttribute("aria-expanded", "true");
      (rows.find(r => r.dataset.value === current) || rows[0]).focus();
    }
    function close(){
      list.hidden = true;
      root.classList.remove("open");
      button.setAttribute("aria-expanded", "false");
    }
    button.onclick = () => list.hidden ? open() : close();
    button.onkeydown = e => { if(e.key === "ArrowDown" && list.hidden){ e.preventDefault(); open(); } };
    document.addEventListener("pointerdown", e => { if(!root.contains(e.target)) close(); });
    show();
    return {
      get value(){ return current; },
      set(v){ current = v; show(); },                          // does not call onchange
      disable(on){ locked = !!on; button.disabled = !!on; if(on) close(); },
    };
  }

  // ----- Slider -----
  function Slider(root, {min = 0, max = 100, step = 1, value = min, onchange = () => {}, label = ""} = {}){
    root.classList.add("sl");
    root.tabIndex = 0;
    root.setAttribute("role", "slider");
    if(label) root.setAttribute("aria-label", label);
    root.setAttribute("aria-valuemin", min);
    root.setAttribute("aria-valuemax", max);
    const fill = make("div", {className:"sl-fill"}), thumb = make("i", {className:"sl-thumb"});
    root.replaceChildren(fill, thumb);
    let current = value, locked = false;
    const show = () => {
      const share = (current - min) / (max - min);
      fill.style.width = `${share * 100}%`;
      thumb.style.left = `${share * 100}%`;
      root.setAttribute("aria-valuenow", current);
    };
    const to = v => {
      v = Math.min(max, Math.max(min, Math.round(v / step) * step));
      if(v === current) return;
      current = v;
      show();
      onchange(v);
    };
    const drag = e => { const box = root.getBoundingClientRect(); to(min + (e.clientX - box.left) / box.width * (max - min)); };
    root.addEventListener("pointerdown", e => { if(locked) return; root.setPointerCapture(e.pointerId); root.classList.add("drag"); drag(e); });
    root.addEventListener("pointermove", e => { if(root.hasPointerCapture(e.pointerId)) drag(e); });
    for(const kind of ["pointerup", "pointercancel"]) root.addEventListener(kind, () => root.classList.remove("drag"));
    root.addEventListener("keydown", e => {
      if(locked) return;
      const big = (max - min) / 10, moves = {ArrowRight:step, ArrowUp:step, ArrowLeft:-step, ArrowDown:-step, PageUp:big, PageDown:-big};
      if(e.key in moves){ e.preventDefault(); to(current + moves[e.key]); }
      else if(e.key === "Home"){ e.preventDefault(); to(min); }
      else if(e.key === "End"){ e.preventDefault(); to(max); }
    });
    show();
    return {
      get value(){ return current; },
      set(v){ current = Math.min(max, Math.max(min, v)); show(); },
      disable(on){ locked = !!on; root.classList.toggle("locked", !!on); root.tabIndex = on ? -1 : 0; },
    };
  }

  // ----- Stepper: [<]  25  [>] -----
  // holding an arrow keeps stepping, faster the longer it is held
  function Stepper(root, {min = 0, max = 100, step = 1, value = min, onchange = () => {}, label = ""} = {}){
    root.classList.add("stepper");
    const less = make("button", {type:"button", className:"st-b"}, icon("left", 16)), more = make("button", {type:"button", className:"st-b"}, icon("right", 16));
    const out = make("output", {className:"st-v"});
    less.setAttribute("aria-label", `${label} less`.trim());
    more.setAttribute("aria-label", `${label} more`.trim());
    root.setAttribute("role", "group");
    if(label) root.setAttribute("aria-label", label);
    root.replaceChildren(less, out, more);
    let current = value, locked = false;
    const show = () => {
      out.textContent = current;
      less.disabled = locked || current <= min;
      more.disabled = locked || current >= max;
    };
    const to = v => {
      v = Math.min(max, Math.max(min, v));
      if(v === current) return false;
      current = v;
      show();
      onchange(v);
      return true;
    };
    function hold(button, dir){
      let timer = 0, interval = 0, ticks = 0;
      const stop = () => { clearTimeout(timer); clearInterval(interval); };
      const go = () => {
        ticks++;
        const jump = ticks > 30 ? 10 : ticks > 14 ? 5 : 1;       // a long hold speeds up
        if(!to(current + dir * step * jump)) stop();
      };
      button.addEventListener("pointerdown", e => {
        if(button.disabled) return;
        e.preventDefault();
        ticks = 0;
        go();
        timer = setTimeout(() => { interval = setInterval(go, 90); }, 420);
      });
      for(const kind of ["pointerup", "pointerleave", "pointercancel"]) button.addEventListener(kind, stop);
      button.addEventListener("keydown", e => { if(e.key === "Enter" || e.key === " "){ e.preventDefault(); to(current + dir * step); } });
      button.addEventListener("contextmenu", e => e.preventDefault());
    }
    hold(less, -1);
    hold(more, 1);
    show();
    return {
      get value(){ return current; },
      set(v){ current = Math.min(max, Math.max(min, v)); show(); },
      range(lo, hi){ min = lo; max = hi; show(); },
      disable(on){ locked = !!on; root.classList.toggle("locked", !!on); show(); },
    };
  }

  // ----- the cash-machine keypad -----
  const pin = {dialog:null, digits:"", opts:null, done:null};
  function pinDraw(){
    const {max, mask, min} = pin.opts;
    const slots = document.getElementById("pinslots");
    slots.replaceChildren(...Array.from({length:max}, (_, n) => {
      const have = n < pin.digits.length;
      return make("span", {className:"slot" + (have ? " on" : n === pin.digits.length ? " next" : ""), textContent:have ? (mask ? "*" : pin.digits[n]) : ""});
    }));
    document.getElementById("pinenter").disabled = pin.digits.length < min;
  }
  function pinPress(key){
    if(!pin.opts) return;
    if(key === "clear") pin.digits = "";
    else if(key === "back") pin.digits = pin.digits.slice(0, -1);
    else if(key === "enter"){ if(pin.digits.length >= pin.opts.min) return pinFinish(pin.digits); }
    else if(pin.digits.length < pin.opts.max) pin.digits += key;
    pinDraw();
  }
  function pinFinish(result){
    const done = pin.done;
    pin.done = null;
    if(pin.dialog.open) pin.dialog.close();
    pin.opts = null;
    done?.(result);
  }
  function pinInit(){
    if(pin.dialog) return;
    pin.dialog = document.getElementById("pin");
    const pad = document.getElementById("keypad");
    const keys = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "clear", "0", "enter"];
    pad.replaceChildren(...keys.map(k => {
      const b = make("button", {type:"button", className:"key " + (/\d/.test(k) ? "num" : k), textContent:/\d/.test(k) ? k : k.toUpperCase()});
      if(k === "enter") b.id = "pinenter";
      b.onclick = () => pinPress(k);
      return b;
    }));
    document.getElementById("pinback").onclick = () => pinPress("back");
    document.getElementById("pincancel").onclick = () => pinFinish(null);
    pin.dialog.addEventListener("close", () => { if(pin.done) pinFinish(null); });
    pin.dialog.addEventListener("keydown", e => {
      if(/^\d$/.test(e.key)){ e.preventDefault(); pinPress(e.key); }
      else if(e.key === "Backspace"){ e.preventDefault(); pinPress("back"); }
      else if(e.key === "Enter"){ e.preventDefault(); pinPress("enter"); }
    });
  }
  // resolves to the digits, or null when the person backs out
  function askPin({title = "PASSWORD", note = "", mask = true, min = 4, max = 8} = {}){
    pinInit();
    if(pin.done) pinFinish(null);
    pin.digits = "";
    pin.opts = {mask, min, max};
    document.getElementById("pintitle").textContent = title;
    document.getElementById("pinnote").textContent = note || `${min} to ${max} digits`;
    pin.dialog.classList.remove("wrong");
    if(note && /wrong|too many/i.test(note)){ void pin.dialog.offsetWidth; pin.dialog.classList.add("wrong"); }
    pinDraw();
    return new Promise(resolve => {
      pin.done = resolve;
      if(!pin.dialog.open) pin.dialog.showModal();
    });
  }

  return {Dropdown, Slider, Stepper, askPin};
})();
