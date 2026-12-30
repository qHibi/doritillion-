// A colour wheel (hue around, saturation outwards) with a brightness slider, instead of the browser's own picker.
const ColorWheel = (() => {
  const SIZE = 220, R = SIZE / 2;
  let hue = 0, sat = 1, val = 1, onChange = null, drawn = -1;

  const toHex = (h, s, v) => {
    const f = n => { const k = (n + h / 60) % 6; return v - v * s * Math.max(0, Math.min(k, 4 - k, 1)); };
    return "#" + [f(5), f(3), f(1)].map(x => Math.round(x * 255).toString(16).padStart(2, "0")).join("");
  };
  const fromHex = hex => {
    const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255);
    const max = Math.max(r, g, b), d = max - Math.min(r, g, b);
    const h = d === 0 ? 0 : max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
    return {h: h * 60, s: max === 0 ? 0 : d / max, v: max};
  };

  // the wheel only changes when the brightness does, so it is painted once per brightness step
  function paint(){
    const step = Math.round(val * 100);
    if(step === drawn) return;
    drawn = step;
    const ctx = $("wheelcv").getContext("2d"), image = ctx.createImageData(SIZE, SIZE);
    for(let y = 0; y < SIZE; y++) for(let x = 0; x < SIZE; x++){
      const dx = x - R + .5, dy = y - R + .5, d = Math.hypot(dx, dy), i = (y * SIZE + x) * 4;
      if(d > R) continue;
      const h = (Math.atan2(dy, dx) * 180 / Math.PI + 360) % 360, hex = toHex(h, Math.min(1, d / (R - 1)), val);
      image.data.set([parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16), 255], i);
    }
    ctx.putImageData(image, 0, 0);
  }
  function show(emit = true){
    paint();
    const angle = hue * Math.PI / 180, pin = $("wheelpin").style;
    pin.left = `${(R + Math.cos(angle) * sat * (R - 1)) / SIZE * 100}%`;
    pin.top = `${(R + Math.sin(angle) * sat * (R - 1)) / SIZE * 100}%`;
    const hex = toHex(hue, sat, val);
    $("wheelprev").style.background = hex;
    $("wheelhex").textContent = hex.toUpperCase();
    $("wheelhex").style.color = val > .6 && sat < .6 ? "#111" : "#fff";
    if(emit) onChange?.(hex);
  }
  function pick(e){
    const box = $("wheelcv").getBoundingClientRect();
    const dx = (e.clientX - box.left) / box.width * SIZE - R, dy = (e.clientY - box.top) / box.height * SIZE - R;
    hue = (Math.atan2(dy, dx) * 180 / Math.PI + 360) % 360;
    sat = Math.min(1, Math.hypot(dx, dy) / (R - 1));
    show();
  }
  let dragging = false;
  $("wheelcv").addEventListener("pointerdown", e => { dragging = true; $("wheelcv").setPointerCapture(e.pointerId); pick(e); });
  $("wheelcv").addEventListener("pointermove", e => { if(dragging) pick(e); });
  $("wheelcv").addEventListener("pointerup", () => { dragging = false; });
  $("wheelcv").addEventListener("pointercancel", () => { dragging = false; });
  const bright = Widgets.Slider($("wheelv"), {min:25, max:100, value:100, label:"Brightness", onchange:v => { val = v / 100; show(); }});

  return {
    open(hex, change){
      ({h: hue, s: sat, v: val} = fromHex(/^#[0-9a-f]{6}$/i.test(hex) ? hex : "#7a4ccf"));
      onChange = null;
      bright.set(Math.round(Math.max(.25, val) * 100));
      val = bright.value / 100;
      $("wheel").showModal();
      show(false);
      onChange = change;
    },
  };
})();
