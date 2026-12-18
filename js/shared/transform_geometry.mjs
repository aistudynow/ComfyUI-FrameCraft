// Match Pillow's expanded rotate, crop limits and Python's ties-to-even resize.
function evenRound(x) {
  const lower = Math.floor(x);
  return x - lower === 0.5 && lower % 2 === 0 ? lower : Math.round(x);
}

function snap(n, grid) {
  return Math.max(grid, evenRound(n / grid) * grid);
}

export function stageGeometry(width, height, get) {
  const num = key => Math.max(0, Number(get(key)) || 0);
  const degrees = Number(get("rotation_degrees")) || 0;
  const angle = degrees * Math.PI / 180;
  const c = Math.abs(Math.cos(angle)), s = Math.abs(Math.sin(angle));
  const expand = (size, extent) => Math.ceil((size + extent) / 2) - Math.floor((size - extent) / 2);
  const rightAngle = degrees % 90 === 0;
  const swap = degrees % 180 !== 0;
  const rw = rightAngle ? (swap ? height : width) : expand(width, width*c + height*s);
  const rh = rightAngle ? (swap ? width : height) : expand(height, width*s + height*c);
  const cx = Math.min(rw - 1, num("crop_x")), cy = Math.min(rh - 1, num("crop_y"));
  const cw = Math.min(rw - cx, num("crop_width") || rw);
  const ch = Math.min(rh - cy, num("crop_height") || rh);
  const grid = num("canvas_multiple") || 8;
  const w = cw + num("pad_left") + num("pad_right");
  const h = ch + num("pad_top") + num("pad_bottom");
  const outerW = Math.ceil(w / grid) * grid, outerH = Math.ceil(h / grid) * grid;
  const left = num("pad_left") + Math.floor((outerW - w) / 2);
  const top = num("pad_top") + Math.floor((outerH - h) / 2);
  const expanded = snap(w, grid) < w || snap(h, grid) < h;
  let outW = outerW, outH = outerH;
  if (get("resize_to_megapixels") && num("megapixels")) {
    const scale = Math.sqrt(num("megapixels") * 1048576 / (outerW * outerH));
    const step = num("resolution_steps") || 8;
    outW = snap(Math.max(8, evenRound(outerW * scale)), step);
    outH = snap(Math.max(8, evenRound(outerH * scale)), step);
  }
  return { angle, rw, rh, cx, cy, cw, ch, left, top, outerW, outerH, outW, outH, expanded };
}
