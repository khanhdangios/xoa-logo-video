function basis(x, y) {
  return [1, x, y, x*x, x*y, y*y, x*x*x, x*x*y, x*y*y, y*y*y];
}

function solve(gram, targets) {
  const system = gram.map((row, i) => [...row, ...targets[i]]);
  for (let i = 0; i < gram.length; i++) {
    const pivot = system[i][i];
    if (Math.abs(pivot) < 1e-7) throw new Error('Vùng logo nằm quá sát mép khung hình.');
    for (let j = i; j < system[i].length; j++) system[i][j] /= pivot;
    for (let k = 0; k < system.length; k++) {
      if (k === i) continue;
      const scale = system[k][i];
      for (let j = i; j < system[k].length; j++) system[k][j] -= scale * system[i][j];
    }
  }
  return system.map(row => row.slice(gram.length));
}

export function calibrate(data, width, height, centerX, centerY, radius) {
  const gram = Array.from({length: 10}, () => Array(10).fill(0));
  const targets = Array.from({length: 10}, () => Array(3).fill(0));
  for (let i = 0; i < width * height; i++) {
    const x = (i % width - centerX) / radius;
    const y = (Math.floor(i / width) - centerY) / radius;
    if (Math.abs(x) + Math.abs(y) < 1.23) continue;
    const terms = basis(x, y);
    for (let j = 0; j < terms.length; j++) {
      for (let k = 0; k < terms.length; k++) gram[j][k] += terms[j] * terms[k];
      for (let c = 0; c < 3; c++) targets[j][c] += terms[j] * data[4*i+c];
    }
  }
  const coefficients = solve(gram, targets);
  const model = [];
  const ring = new Uint8Array(width * height);
  const solid = new Uint8Array(width * height);
  for (let i = 0; i < width * height; i++) {
    const x = (i % width - centerX) / radius;
    const y = (Math.floor(i / width) - centerY) / radius;
    if (Math.abs(x) + Math.abs(y) > 1.19) continue;
    const terms = basis(x, y);
    const background = [0, 1, 2].map(c => Math.max(0, Math.min(255,
      terms.reduce((sum, term, j) => sum + term * coefficients[j][c], 0))));
    const delta = background.map((base, c) => data[4*i+c] - base);
    const weights = [0.213, 0.715, 0.072];
    const brightness = background.reduce((sum, base, c) => sum + base * weights[c], 0);
    const contrast = delta.reduce((sum, value, c) => sum + value * weights[c], 0);
    const estimated = contrast / Math.max(30, 255 - brightness);
    const alpha = estimated > 0.10 ? Math.min(0.54, estimated) : 0;
    solid[i] = alpha > 0.12;
    model.push({i, alpha, extra: delta.map((value, c) =>
      Math.max(-22, Math.min(22, value - alpha * (255 - background[c]))))});
  }
  if (solid.reduce((a, b) => a + b, 0) < radius*radius*.19) {
    throw new Error('Chưa nhận ra logo. Hãy chỉnh tâm, kích thước hoặc chọn khung mẫu rõ hơn.');
  }
  const edge = Math.max(2, Math.round(radius / 9));
  for (const {i} of model) {
    const min = -edge;
    outer: for (let dy = min; dy <= edge; dy++) {
      for (let dx = min; dx <= edge; dx++) {
        if (solid[i + dx + dy*width] !== solid[i]) { ring[i] = 1; break outer; }
      }
    }
  }
  const edges = [];
  const directions = [[0,1],[1,0],[1,1],[1,-1],[1,2],[2,1],[1,-2],[2,-1]];
  for (const {i} of model) {
    if (!ring[i]) continue;
    const options = [];
    for (const [dy, dx] of directions) {
      const step = dy * width + dx;
      const limit = edge * 3 + 1;
      let left = 1, right = 1;
      const x = i % width, y = Math.floor(i / width);
      const inside = (d) => x+d*dx >= 0 && x+d*dx < width && y+d*dy >= 0 && y+d*dy < height;
      while (left <= limit && inside(-left) && ring[i-left*step]) left++;
      while (right <= limit && inside(right) && ring[i+right*step]) right++;
      if (left <= limit && right <= limit && inside(-left) && inside(right)) {
        options.push({a:4*(i-left*step), b:4*(i+right*step), weight:right/(left+right),
          penalty:.85*(left+right)*Math.hypot(dx,dy)});
      }
    }
    edges.push({i:4*i, options});
  }
  return {model, edges};
}

export function repair(data, calibration) {
  for (const {i, alpha, extra} of calibration.model) {
    for (let c = 0; c < 3; c++) data[4*i+c] = (data[4*i+c] - 255*alpha - extra[c]) / (1-alpha);
  }
  for (const {i, options} of calibration.edges) {
    let score = Infinity, selected;
    for (const option of options) {
      const distance = option.penalty + (
        Math.abs(data[option.a]-data[option.b]) +
        Math.abs(data[option.a+1]-data[option.b+1]) +
        Math.abs(data[option.a+2]-data[option.b+2])) / 3;
      if (distance < score) { score = distance; selected = option; }
    }
    if (!selected) continue;
    const limit = score < 22 ? .5 + score*.055 : score < 33 ? 2+score*.1 : 7+score*.12;
    for (let c = 0; c < 3; c++) {
      const expected = data[selected.a+c]*selected.weight + data[selected.b+c]*(1-selected.weight);
      data[i+c] = Math.min(expected+limit, Math.max(expected-limit, data[i+c]));
    }
  }
}
