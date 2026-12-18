import test from "node:test";
import assert from "node:assert/strict";
import { stageGeometry } from "../js/shared/transform_geometry.mjs";

test("preview retains asymmetric values and matches a rotated Pillow crop", () => {
  const saved = { pad_left:24, pad_right:48, pad_top:8, rotation_degrees:90, crop_x:3, crop_height:72 };
  const g = stageGeometry(81, 49, k => saved[k]);
  assert.deepEqual([g.cw,g.ch,g.left,g.top,g.outW,g.outH], [46,72,25,8,120,80]);
  assert.equal(saved.pad_right,48);
});

test("outer grid rounds up, final resize keeps nearest-even snapping", () => {
  const opts = { canvas_multiple:16 };
  const g = () => stageGeometry(81,49,k => opts[k]);
  assert.deepEqual([g().outW, g().outH, g().left, g().top, g().expanded], [96,64,7,7,true]);
  Object.assign(opts, { resize_to_megapixels:true, megapixels:0.1 });
  assert.deepEqual([g().outW, g().outH], [400,264]);
});
