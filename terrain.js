// Decorative landscape. This never reads report data. Project the mesh on
// the CPU so even Slack clients without GPU acceleration can show the view.
import { PerspectiveCamera, Vector3 } from "three";

const canvas = document.getElementById("landscape");
const ctx = canvas.getContext("2d");
const camera = new PerspectiveCamera(32, 2, .1, 100);
camera.position.set(0, 2.15, 7);
camera.lookAt(0, .75, 0);
camera.updateMatrixWorld();
const point = new Vector3();
const still = matchMedia("(prefers-reduced-motion: reduce)");
const { sin, cos, exp } = Math;
const hill = (x, z, w) => exp(-(x * x + z * z) / w);
function render(t) {
  ctx.clearRect(0, 0, 800, 400);
  const tilt = .13 * sin(t * .45);
  let back;
  for (let i = 0; i <= 54; i++) {
    const z = i * .132 - 4;
    const row = [];
    for (let j = 0; j <= 88; j++) {
      const x = j * .145 - 6.4;
      const peaks = 2.19 * hill(x - 1 + tilt, z + 1.1, 1.78)
        + 1.56 * hill(x + 1.52, z + 1.54, 1.25)
        + 1.48 * hill(x - 3.4, z + .2, 1.3);
      const detail = sin(4*x + 2*z + tilt) * cos(3*z) * .09 + sin(11*x - z*7) * .046;
      const h = peaks * (1 + detail) + .18 * sin(2*x - 2*z + t*.55) + .13 * sin(z*4 + x);
      point.set(x, h, z).project(camera);
      row.push([400 + point.x * 400, 200 - point.y * 200]);
    }
    ctx.beginPath();
    row.forEach(([x,y]) => ctx.lineTo(x,y));
    ctx.lineTo(900,420);
    ctx.lineTo(-100,420);
    ctx.fillStyle = "#081724";
    ctx.fill();
    ctx.beginPath();
    row.forEach(([x,y]) => ctx.lineTo(x,y));
    if (back) row.forEach(([x,y],j) => {
      ctx.moveTo(x,y);
      ctx.lineTo(...back[j]);
    });
    const ink = ctx.createLinearGradient(0, 40, 0, 380);
    ink.addColorStop(0, "#bbfff5");
    ink.addColorStop(.4, "#47d6ca99");
    ink.addColorStop(1, "#21557922");
    ctx.strokeStyle = ink;
    ctx.lineWidth = 1.22;
    ctx.stroke();
    back = row;
  }
}

let timer;
function refresh() {
  clearInterval(timer);
  if (!ctx || document.hidden || !canvas.clientWidth) return;
  render(0);
  if (!still.matches) timer = setInterval(() => render(performance.now() / 1000), 60);
}
new ResizeObserver(refresh).observe(canvas);
still.addEventListener("change", refresh);
document.addEventListener("visibilitychange", refresh);
