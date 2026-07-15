import { PITCH, clamp } from "./physics.js";

export class InputController {
  constructor(canvas) {
    this.canvas = canvas;
    this.keys = new Set();
    this.mouse = { x: PITCH.centerX + 120, y: PITCH.centerY };
    this.shootRequested = false;

    window.addEventListener("keydown", (event) => {
      const key = event.key.toLowerCase();
      if (["w", "a", "s", "d", "arrowup", "arrowdown", "arrowleft", "arrowright", "shift", " "].includes(key)) {
        event.preventDefault();
      }
      this.keys.add(key);
      if (key === " ") this.shootRequested = true;
    });

    window.addEventListener("keyup", (event) => {
      this.keys.delete(event.key.toLowerCase());
    });

    canvas.addEventListener("pointermove", (event) => this.updatePointer(event));
    canvas.addEventListener("pointerdown", (event) => {
      this.updatePointer(event);
      this.shootRequested = true;
      canvas.setPointerCapture?.(event.pointerId);
    });
  }

  updatePointer(event) {
    const rect = this.canvas.getBoundingClientRect();
    const x = ((event.clientX - rect.left) / rect.width) * PITCH.width;
    const y = ((event.clientY - rect.top) / rect.height) * PITCH.height;
    this.mouse.x = clamp(x, 0, PITCH.width);
    this.mouse.y = clamp(y, 0, PITCH.height);
  }

  movement() {
    let x = 0;
    let y = 0;
    if (this.keys.has("a") || this.keys.has("arrowleft")) x -= 1;
    if (this.keys.has("d") || this.keys.has("arrowright")) x += 1;
    if (this.keys.has("w") || this.keys.has("arrowup")) y -= 1;
    if (this.keys.has("s") || this.keys.has("arrowdown")) y += 1;
    const length = Math.hypot(x, y);
    return length > 0 ? { x: x / length, y: y / length } : { x: 0, y: 0 };
  }

  sprintHeld() {
    return this.keys.has("shift");
  }

  consumeShoot() {
    const requested = this.shootRequested;
    this.shootRequested = false;
    return requested;
  }
}
