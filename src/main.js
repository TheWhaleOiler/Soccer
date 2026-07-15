import { Game } from "./game.js";
import { LEADERBOARD_METRICS } from "./leaderboard.js";
import { Renderer } from "./renderer.js";

const canvas = document.querySelector("#pitchCanvas");
const ui = {
  blueScore: document.querySelector("#blueScore"),
  redScore: document.querySelector("#redScore"),
  homeTeamName: document.querySelector("#homeTeamName"),
  awayTeamName: document.querySelector("#awayTeamName"),
  homeTeamDot: document.querySelector("#homeTeamDot"),
  awayTeamDot: document.querySelector("#awayTeamDot"),
  matchClock: document.querySelector("#matchClock"),
  periodLabel: document.querySelector("#periodLabel"),
  gameStatus: document.querySelector("#gameStatus"),
  lastCall: document.querySelector("#lastCall"),
  refereeState: document.querySelector("#refereeState"),
  possession: document.querySelector("#possession"),
  restartInfo: document.querySelector("#restartInfo"),
  advantageInfo: document.querySelector("#advantageInfo"),
  blueDiscipline: document.querySelector("#blueDiscipline"),
  redDiscipline: document.querySelector("#redDiscipline"),
  homeDisciplineTeam: document.querySelector("#homeDisciplineTeam"),
  awayDisciplineTeam: document.querySelector("#awayDisciplineTeam"),
  homeDisciplineLabel: document.querySelector("#homeDisciplineLabel"),
  awayDisciplineLabel: document.querySelector("#awayDisciplineLabel"),
  homeDisciplineDot: document.querySelector("#homeDisciplineDot"),
  awayDisciplineDot: document.querySelector("#awayDisciplineDot"),
  eventLog: document.querySelector("#eventLog"),
  sprintMeter: document.querySelector(".sprint-meter"),
  sprintEnergyFill: document.querySelector("#sprintEnergyFill"),
  sprintEnergyText: document.querySelector("#sprintEnergyText"),
  controlledPlayerName: document.querySelector("#controlledPlayerName"),
  controlledPlayerRole: document.querySelector("#controlledPlayerRole"),
  controlledPlayerRating: document.querySelector("#controlledPlayerRating"),
  controlledPlayerGoals: document.querySelector("#controlledPlayerGoals"),
  controlledPlayerPasses: document.querySelector("#controlledPlayerPasses"),
  controlledPlayerSprints: document.querySelector("#controlledPlayerSprints"),
  homeTeamSelect: document.querySelector("#homeTeamSelect"),
  awayTeamSelect: document.querySelector("#awayTeamSelect"),
  leaderboardOverlay: document.querySelector("#leaderboardOverlay"),
  leaderboardBody: document.querySelector("#leaderboardBody"),
  leaderboardScope: document.querySelector("#leaderboardScope"),
  leaderboardMetric: document.querySelector("#leaderboardMetric"),
  pauseButton: document.querySelector("#pauseButton"),
};

const renderer = new Renderer(canvas, ui);
const game = new Game(canvas, renderer, ui);

function populateTeamSelects() {
  for (const select of [ui.homeTeamSelect, ui.awayTeamSelect]) {
    select.replaceChildren(...game.teams.map((team) => {
      const option = document.createElement("option");
      option.value = team.id;
      option.textContent = team.name;
      return option;
    }));
  }
  ui.homeTeamSelect.value = game.homeTeamId;
  ui.awayTeamSelect.value = game.awayTeamId;
}

ui.leaderboardMetric.replaceChildren(...LEADERBOARD_METRICS.map((metric) => {
  const option = document.createElement("option");
  option.value = metric.id;
  option.textContent = metric.label;
  return option;
}));
populateTeamSelects();

ui.pauseButton.addEventListener("click", () => game.togglePause());
document.querySelector("#resetButton").addEventListener("click", () => game.resetMatch());
document.querySelector("#resetTeamsButton").addEventListener("click", () => {
  if (window.confirm("Reset all saved team attributes and career stats?")) {
    game.resetSavedTeams();
    populateTeamSelects();
  }
});
ui.homeTeamSelect.addEventListener("change", () => {
  if (!game.setTeamSelection(ui.homeTeamSelect.value, ui.awayTeamSelect.value)) populateTeamSelects();
});
ui.awayTeamSelect.addEventListener("change", () => {
  if (!game.setTeamSelection(ui.homeTeamSelect.value, ui.awayTeamSelect.value)) populateTeamSelects();
});
document.querySelector("#leaderboardButton").addEventListener("click", () => game.toggleLeaderboard());
document.querySelector("#closeLeaderboardButton").addEventListener("click", () => {
  if (game.leaderboardOpen) game.toggleLeaderboard();
});
window.addEventListener("keydown", (event) => {
  if (event.key.toLowerCase() === "l") game.toggleLeaderboard();
});
ui.leaderboardScope.addEventListener("change", () => renderer.render(game));
ui.leaderboardMetric.addEventListener("change", () => renderer.render(game));
document.querySelector("#debugToggle").addEventListener("change", (event) => {
  renderer.debug = event.target.checked;
});

game.start();
