const PITCH_BASE = {
  width: 1100,
  height: 700,
  goalWidth: 180,
  goalDepth: 28,
  penaltyDepth: 180,
  penaltyWidth: 280,
  sixYardDepth: 64,
  sixYardWidth: 130,
  penaltySpotDistance: 115,
  cornerInset: 8,
  touchlineInset: 6,
};

export const PITCH = Object.freeze({
  ...PITCH_BASE,
  centerX: PITCH_BASE.width / 2,
  centerY: PITCH_BASE.height / 2,
});

const centered = (height) => PITCH.centerY - height / 2;

export const PITCH_GEOMETRY = Object.freeze({
  centerY: PITCH.centerY,
  goals: Object.freeze({
    left: Object.freeze({ lineX: 0, y: centered(PITCH.goalWidth), depth: PITCH.goalDepth, width: PITCH.goalWidth, direction: -1 }),
    right: Object.freeze({ lineX: PITCH.width, y: centered(PITCH.goalWidth), depth: PITCH.goalDepth, width: PITCH.goalWidth, direction: 1 }),
  }),
  penaltyAreas: Object.freeze({
    left: Object.freeze({ lineX: 0, x: 0, y: centered(PITCH.penaltyWidth), depth: PITCH.penaltyDepth, width: PITCH.penaltyWidth, direction: 1 }),
    right: Object.freeze({ lineX: PITCH.width, x: PITCH.width, y: centered(PITCH.penaltyWidth), depth: PITCH.penaltyDepth, width: PITCH.penaltyWidth, direction: -1 }),
  }),
  goalAreas: Object.freeze({
    left: Object.freeze({ lineX: 0, x: 0, y: centered(PITCH.sixYardWidth), depth: PITCH.sixYardDepth, width: PITCH.sixYardWidth, direction: 1 }),
    right: Object.freeze({ lineX: PITCH.width, x: PITCH.width, y: centered(PITCH.sixYardWidth), depth: PITCH.sixYardDepth, width: PITCH.sixYardWidth, direction: -1 }),
  }),
  penaltySpots: Object.freeze({ left: PITCH.penaltySpotDistance, right: PITCH.width - PITCH.penaltySpotDistance }),
});

export const GOAL_TOP = centered(PITCH.goalWidth);
export const GOAL_BOTTOM = GOAL_TOP + PITCH.goalWidth;

export function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

export function distance(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

export function vectorLength(x, y) {
  return Math.hypot(x, y);
}

export function normalize(x, y, fallbackX = 1, fallbackY = 0) {
  const length = Math.hypot(x, y);
  if (length < 0.0001) return { x: fallbackX, y: fallbackY };
  return { x: x / length, y: y / length };
}

export function add(a, b) {
  return { x: a.x + b.x, y: a.y + b.y };
}

export function scale(vector, amount) {
  return { x: vector.x * amount, y: vector.y * amount };
}

export function approach(current, target, amount) {
  if (current < target) return Math.min(current + amount, target);
  return Math.max(current - amount, target);
}

export function movePlayer(player, dt) {
  player.x = clamp(player.x + player.vx * dt, player.radius, PITCH.width - player.radius);
  player.y = clamp(player.y + player.vy * dt, player.radius, PITCH.height - player.radius);
}

export function updateBallMotion(ball, dt) {
  ball.previousX = ball.x;
  ball.previousY = ball.y;
  ball.x += ball.vx * dt;
  ball.y += ball.vy * dt;

  const damping = Math.exp(-2.35 * dt);
  ball.vx *= damping;
  ball.vy *= damping;

  if (Math.hypot(ball.vx, ball.vy) < 4) {
    ball.vx = 0;
    ball.vy = 0;
  }
}

export function goalMouthContains(y) {
  return y >= GOAL_TOP && y <= GOAL_BOTTOM;
}

export function isInPenaltyArea(point, defendingTeam) {
  const area = PITCH_GEOMETRY.penaltyAreas[defendingTeam === "blue" ? "left" : "right"];
  const minX = Math.min(area.x, area.x + area.direction * area.depth);
  const maxX = Math.max(area.x, area.x + area.direction * area.depth);
  return point.x >= minX && point.x <= maxX
    && point.y >= area.y && point.y <= area.y + area.width;
}

export function penaltySpotFor(defendingTeam) {
  return {
    x: defendingTeam === "blue" ? PITCH_GEOMETRY.penaltySpots.left : PITCH_GEOMETRY.penaltySpots.right,
    y: PITCH.centerY,
  };
}

export function restartPoint(type, point = { x: PITCH.centerX, y: PITCH.centerY }) {
  if (type === "goal_kick") {
    return { x: point.x < PITCH.centerX ? 82 : PITCH.width - 82, y: clamp(point.y, GOAL_TOP + 25, GOAL_BOTTOM - 25) };
  }
  if (type === "corner_kick") {
    return {
      x: point.x < PITCH.centerX ? PITCH.cornerInset : PITCH.width - PITCH.cornerInset,
      y: point.y < PITCH.centerY ? PITCH.cornerInset : PITCH.height - PITCH.cornerInset,
    };
  }
  if (type === "throw_in") {
    return {
      x: clamp(point.x, 18, PITCH.width - 18),
      y: point.y < PITCH.centerY ? PITCH.touchlineInset : PITCH.height - PITCH.touchlineInset,
    };
  }
  if (type === "penalty_kick") return penaltySpotFor(point.x < PITCH.centerX ? "blue" : "red");
  return { x: clamp(point.x, 18, PITCH.width - 18), y: clamp(point.y, 18, PITCH.height - 18) };
}
