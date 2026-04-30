const DEFAULT_ROUND_SECONDS = 60;
const MIN_ROUND_SECONDS = 10;
const MAX_ROUND_SECONDS = 300;
const DEFAULT_LEVEL = "A1/A2";

const state = {
  allCards: [],
  cardsByLevel: new Map(),
  translations: {},
  usedCardIdsByDeck: new Map(),
  selectedLevels: new Set([DEFAULT_LEVEL]),
  drawPile: [],
  currentCard: null,
  score: 0,
  roundSeconds: DEFAULT_ROUND_SECONDS,
  remainingSeconds: DEFAULT_ROUND_SECONDS,
  timerId: null,
  endsAt: 0,
  isLoaded: false,
};

const elements = {
  screens: {
    select: document.querySelector("#select-screen"),
    game: document.querySelector("#game-screen"),
    summary: document.querySelector("#summary-screen"),
  },
  card: document.querySelector("#card"),
  cardHint: document.querySelector("#card-hint"),
  levelControls: document.querySelector("#level-controls"),
  startRound: document.querySelector("#start-round"),
  timeInput: document.querySelector("#round-time"),
  loadStatus: document.querySelector("#load-status"),
  backToLevels: document.querySelector("#back-to-levels"),
  scoreLabel: document.querySelector("#score-label"),
  timerDisplay: document.querySelector("#timer-display"),
  timerStart: document.querySelector("#timer-start"),
  timerPause: document.querySelector("#timer-pause"),
  timerReset: document.querySelector("#timer-reset"),
  targetWord: document.querySelector("#target-word"),
  targetTranslation: document.querySelector("#target-translation"),
  tabooList: document.querySelector("#taboo-list"),
  yesButton: document.querySelector("#yes-button"),
  passButton: document.querySelector("#pass-button"),
  finalScore: document.querySelector("#final-score"),
  newRound: document.querySelector("#new-round"),
  changeLevel: document.querySelector("#change-level"),
};

init();

async function init() {
  bindEvents();
  updateStartState();

  try {
    const [cardsResponse, translationsResponse] = await Promise.all([
      fetch("words.json"),
      fetch("translations.json"),
    ]);

    if (!cardsResponse.ok) {
      throw new Error(`Could not load words.json (${cardsResponse.status})`);
    }

    if (!translationsResponse.ok) {
      throw new Error(`Could not load translations.json (${translationsResponse.status})`);
    }

    const [cards, translations] = await Promise.all([
      cardsResponse.json(),
      translationsResponse.json(),
    ]);
    loadCards(cards, translations);
  } catch (error) {
    elements.loadStatus.textContent = "Could not load cards.";
    elements.startRound.disabled = true;
    console.error(error);
  }
}

function bindEvents() {
  elements.levelControls.addEventListener("click", (event) => {
    const button = event.target.closest("[data-level]");

    if (!button) {
      return;
    }

    toggleLevel(button.dataset.level);
  });

  elements.startRound.addEventListener("click", () => startRound());
  elements.backToLevels.addEventListener("click", () => showLevelSelect());
  elements.timerStart.addEventListener("click", () => startTimer());
  elements.timerPause.addEventListener("click", () => pauseTimer());
  elements.timerReset.addEventListener("click", () => resetTimer());
  elements.yesButton.addEventListener("click", () => scoreAndAdvance());
  elements.passButton.addEventListener("click", () => passCard());
  elements.newRound.addEventListener("click", () => startRound());
  elements.changeLevel.addEventListener("click", () => showLevelSelect());
  elements.timeInput.addEventListener("change", () => syncRoundTimeFromInput());
}

function loadCards(cards, translations) {
  state.allCards = cards.filter(isValidCard);
  state.translations = translations;
  state.cardsByLevel = state.allCards.reduce((groups, card) => {
    const group = groups.get(card.level) || [];
    group.push(card);
    groups.set(card.level, group);
    return groups;
  }, new Map());
  state.isLoaded = true;

  elements.loadStatus.textContent = `${state.allCards.length} cards ready`;
  updateStartState();
}

function isValidCard(card) {
  return Boolean(
    card &&
      typeof card.level === "string" &&
      typeof card.word === "string" &&
      Array.isArray(card.forbidden_words)
  );
}

function toggleLevel(level) {
  if (state.selectedLevels.has(level)) {
    state.selectedLevels.delete(level);
  } else {
    state.selectedLevels.add(level);
  }

  if (state.selectedLevels.size === 0) {
    state.selectedLevels.add(DEFAULT_LEVEL);
  }

  document.querySelectorAll("[data-level]").forEach((button) => {
    const isSelected = state.selectedLevels.has(button.dataset.level);
    button.classList.toggle("is-selected", isSelected);
    button.setAttribute("aria-pressed", String(isSelected));
  });

  updateStartState();
}

function updateStartState() {
  const hasSelection = state.selectedLevels.size > 0;
  elements.startRound.disabled = !state.isLoaded || !hasSelection;
}

function startRound() {
  if (!state.isLoaded || state.selectedLevels.size === 0) {
    return;
  }

  syncRoundTimeFromInput();
  state.score = 0;
  state.drawPile = [];
  state.currentCard = null;
  resetTimer();
  renderWaitingCard();
  setAnswerButtonsEnabled(false);
  updateScore();
  showScreen("game");
}

function showLevelSelect() {
  pauseTimer();
  setAnswerButtonsEnabled(false);
  showScreen("select");
}

function showScreen(name) {
  Object.entries(elements.screens).forEach(([screenName, screen]) => {
    screen.classList.toggle("is-active", screenName === name);
  });
}

function getSelectedCards() {
  return [...state.selectedLevels].flatMap((level) => state.cardsByLevel.get(level) || []);
}

function refillDrawPile() {
  const selectedCards = getSelectedCards();
  const deckKey = getDeckKey();
  let usedIds = state.usedCardIdsByDeck.get(deckKey);

  if (!usedIds) {
    usedIds = new Set();
    state.usedCardIdsByDeck.set(deckKey, usedIds);
  }

  let availableCards = selectedCards.filter((card) => !usedIds.has(card.id));

  if (availableCards.length === 0) {
    usedIds.clear();
    availableCards = selectedCards;
  }

  state.drawPile = shuffle(availableCards);
}

function nextCard() {
  if (state.drawPile.length === 0) {
    refillDrawPile();
  }

  const next = state.drawPile.pop();

  if (!next) {
    return;
  }

  state.currentCard = next;
  state.usedCardIdsByDeck.get(getDeckKey()).add(next.id);
  renderCard(next);
  return true;
}

function renderCard(card) {
  elements.card.classList.remove("is-waiting");
  elements.cardHint.hidden = true;
  elements.targetWord.hidden = false;
  elements.targetTranslation.hidden = false;
  elements.targetWord.textContent = card.word;
  elements.targetWord.dataset.word = card.word;
  elements.targetTranslation.textContent = getTranslation(card.word);
  elements.tabooList.replaceChildren(
    ...card.forbidden_words.map((word) => {
      const item = document.createElement("li");
      const button = document.createElement("button");
      const translation = document.createElement("p");

      button.className = "clue-button";
      button.type = "button";
      button.dataset.word = word;
      button.textContent = word;

      translation.className = "translation";
      translation.textContent = getTranslation(word);

      item.append(button, translation);
      return item;
    })
  );
  requestAnimationFrame(fitVisibleWords);
}

function renderWaitingCard() {
  elements.card.classList.add("is-waiting");
  elements.cardHint.hidden = false;
  elements.targetWord.hidden = true;
  elements.targetTranslation.hidden = true;
  elements.targetWord.textContent = "";
  elements.targetTranslation.textContent = "";
  elements.tabooList.replaceChildren();
}

function scoreAndAdvance() {
  if (!isTimerRunning()) {
    return;
  }

  playCorrectSound();
  state.score += 1;
  updateScore();
  nextCard();
}

function passCard() {
  if (!isTimerRunning()) {
    return;
  }

  playPassSound();
  nextCard();
}

function updateScore() {
  const label = state.score === 1 ? "1 point" : `${state.score} points`;
  elements.scoreLabel.textContent = label;
}

function startTimer() {
  if (state.timerId || state.remainingSeconds <= 0) {
    return;
  }

  ensureAudioContext();

  if (!state.currentCard && !nextCard()) {
    return;
  }

  state.endsAt = Date.now() + state.remainingSeconds * 1000;
  state.timerId = window.setInterval(tickTimer, 200);
  setAnswerButtonsEnabled(true);
  tickTimer();
}

function pauseTimer() {
  if (!state.timerId) {
    return;
  }

  window.clearInterval(state.timerId);
  state.timerId = null;
  state.remainingSeconds = Math.max(0, Math.ceil((state.endsAt - Date.now()) / 1000));
  setAnswerButtonsEnabled(false);
  renderTimer();
}

function resetTimer() {
  if (state.timerId) {
    window.clearInterval(state.timerId);
    state.timerId = null;
  }

  state.remainingSeconds = state.roundSeconds;
  state.endsAt = 0;
  state.currentCard = null;
  renderWaitingCard();
  setAnswerButtonsEnabled(false);
  renderTimer();
}

function tickTimer() {
  state.remainingSeconds = Math.max(0, Math.ceil((state.endsAt - Date.now()) / 1000));
  renderTimer();

  if (state.remainingSeconds <= 0) {
    finishRound();
  }
}

function renderTimer() {
  elements.timerDisplay.textContent = String(state.remainingSeconds);
  elements.timerDisplay.classList.toggle("is-low", state.remainingSeconds <= 10);
}

function finishRound() {
  pauseTimer();
  setAnswerButtonsEnabled(false);
  triggerRoundEndAlert();
  elements.finalScore.textContent = state.score === 1 ? "1 point" : `${state.score} points`;
  showScreen("summary");
}

function getTranslation(word) {
  return state.translations[word] || "Translation unavailable";
}

function getDeckKey() {
  return [...state.selectedLevels].sort().join("|");
}

function syncRoundTimeFromInput() {
  const parsedValue = Number.parseInt(elements.timeInput.value, 10);
  const fallbackValue = Number.isFinite(state.roundSeconds) ? state.roundSeconds : DEFAULT_ROUND_SECONDS;
  const seconds = clamp(Number.isFinite(parsedValue) ? parsedValue : fallbackValue, MIN_ROUND_SECONDS, MAX_ROUND_SECONDS);

  state.roundSeconds = seconds;
  elements.timeInput.value = String(seconds);
  state.remainingSeconds = seconds;
  renderTimer();
}

function setAnswerButtonsEnabled(isEnabled) {
  elements.yesButton.disabled = !isEnabled;
  elements.passButton.disabled = !isEnabled;
}

function isTimerRunning() {
  return Boolean(state.timerId);
}

function triggerRoundEndAlert() {
  if ("vibrate" in navigator) {
    navigator.vibrate([260, 90, 260]);
  }

  playRoundEndSound();
}

function ensureAudioContext() {
  if (!window.AudioContext && !window.webkitAudioContext) {
    return;
  }

  if (!state.audioContext) {
    const AudioContextConstructor = window.AudioContext || window.webkitAudioContext;
    state.audioContext = new AudioContextConstructor();
  }

  if (state.audioContext.state === "suspended") {
    state.audioContext.resume();
  }
}

function playRoundEndSound() {
  ensureAudioContext();

  if (!state.audioContext) {
    return;
  }

  const now = state.audioContext.currentTime;
  playTone(740, now, 0.18);
  playTone(980, now + 0.22, 0.24);
}

function playCorrectSound() {
  ensureAudioContext();

  if (!state.audioContext) {
    return;
  }

  const now = state.audioContext.currentTime;
  playTone(620, now, 0.08);
  playTone(820, now + 0.08, 0.1);
}

function playPassSound() {
  ensureAudioContext();

  if (!state.audioContext) {
    return;
  }

  const now = state.audioContext.currentTime;
  playTone(360, now, 0.09);
  playTone(260, now + 0.08, 0.11);
}

function playTone(frequency, startTime, duration) {
  const oscillator = state.audioContext.createOscillator();
  const gain = state.audioContext.createGain();

  oscillator.type = "sine";
  oscillator.frequency.setValueAtTime(frequency, startTime);
  gain.gain.setValueAtTime(0.0001, startTime);
  gain.gain.exponentialRampToValueAtTime(0.22, startTime + 0.02);
  gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);
  oscillator.connect(gain).connect(state.audioContext.destination);
  oscillator.start(startTime);
  oscillator.stop(startTime + duration + 0.03);
}

function fitVisibleWords() {
  fitTextToSingleLine(elements.targetWord, 30);

  document.querySelectorAll(".clue-button").forEach((button) => {
    fitTextToSingleLine(button, 17);
  });
}

function fitTextToSingleLine(element, minSize) {
  element.style.fontSize = "";

  while (element.scrollWidth > element.clientWidth && Number.parseFloat(getComputedStyle(element).fontSize) > minSize) {
    const currentSize = Number.parseFloat(getComputedStyle(element).fontSize);
    element.style.fontSize = `${currentSize - 1}px`;
  }
}

function clamp(value, min, max) {
  return Math.min(Math.max(value, min), max);
}

function shuffle(cards) {
  const copy = [...cards];

  for (let index = copy.length - 1; index > 0; index -= 1) {
    const randomIndex = Math.floor(Math.random() * (index + 1));
    [copy[index], copy[randomIndex]] = [copy[randomIndex], copy[index]];
  }

  return copy;
}
