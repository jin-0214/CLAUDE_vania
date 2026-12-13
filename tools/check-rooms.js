// ルームデータの整合性チェック:  node tools/check-rooms.js
const ROOMS = require('../src/rooms.js');
const W = 32, H = 18;
let errors = 0;
const err = (m) => { console.error('NG: ' + m); errors++; };
const at = {};
for (const r of ROOMS) {
  if (at[r.gx + ',' + r.gy]) err(`${r.id}: グリッド位置が重複 (${r.gx},${r.gy})`);
  at[r.gx + ',' + r.gy] = r;
  if (r.map.length !== H) err(`${r.id}: 行数が ${r.map.length} (期待 ${H})`);
  r.map.forEach((row, y) => { if (row.length !== W) err(`${r.id}: ${y}行目の幅が ${row.length} (期待 ${W})`); });
}
const open = (r, x, y) => !'#b^'.includes(r.map[y][x]);
for (const r of ROOMS) {
  const R = at[(r.gx + 1) + ',' + r.gy], D = at[r.gx + ',' + (r.gy + 1)];
  for (let y = 0; y < H; y++) {
    const a = open(r, W - 1, y), b = R ? open(R, 0, y) : false;
    if (a !== b) err(`${r.id}→右: 行${y} の開口部が隣 (${R ? R.id : 'なし'}) と不一致`);
  }
  for (let x = 0; x < W; x++) {
    const a = open(r, x, H - 1), b = D ? open(D, x, 0) : false;
    if (a !== b) err(`${r.id}→下: 列${x} の開口部が隣 (${D ? D.id : 'なし'}) と不一致`);
  }
  // 左・上方向で隣がない部屋に開口部が残っていないか
  if (!at[(r.gx - 1) + ',' + r.gy]) for (let y = 0; y < H; y++) if (open(r, 0, y)) err(`${r.id}: 左に隣室がないのに開口部 (行${y})`);
  if (!at[r.gx + ',' + (r.gy - 1)]) for (let x = 0; x < W; x++) if (open(r, x, 0)) err(`${r.id}: 上に隣室がないのに開口部 (列${x})`);
}
const count = (c) => ROOMS.reduce((n, r) => n + r.map.join('').split(c).length - 1, 0);
if (count('P') !== 1) err("'P'(開始位置) はちょうど1つ必要");
if (count('C') < 1) err("'C'(ゴール) が必要");
console.log(errors ? `${errors} 件のエラー` : `OK: ${ROOMS.length} ルーム検証済み`);
process.exit(errors ? 1 : 0);
