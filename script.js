let playerName = localStorage.getItem('playerName') || '';
let roomCode = localStorage.getItem('roomCode') || '';
let targetScore = localStorage.getItem('targetScore') || 0;
let isReady = false;
let countdownStarted = false;
let selectedMyCards = [];
let selectedSource = null;
let selectedSourceType = null;
let selectedSourceIndex = null;
let declarationHandled = false;
let turnTimeoutId = null;
let turnTimerIntervalId = null;
let lastPlayedTurn = null;
let lastPlayedDeclaration = null;
const TURN_TIMEOUT_MS = 30000;

function persistScreen(screen) {
  localStorage.setItem('lastScreen', screen);
}

function showPlayerStartScreen() {
  if (!playerName) {
    hideAllScreens();
    document.getElementById('nameScreen').style.display = 'block';
    return false;
  }

  document.getElementById('welcomeText').textContent = 'Welcome, ' + playerName + '!';
  hideAllScreens();
  document.getElementById('optionScreen').style.display = 'block';
  persistScreen('option');
  return true;
}

function restoreSession() {
  if (!playerName) {
    showPlayerStartScreen();
    return;
  }

  if (!roomCode) {
    showPlayerStartScreen();
    return;
  }

  if (!window.db || !window.ref || !window.get) {
    showPlayerStartScreen();
    return;
  }

  window.get(window.ref(window.db, 'rooms/' + roomCode)).then((snapshot) => {
    if (!snapshot.exists()) {
      localStorage.clear();
      showPlayerStartScreen();
      return;
    }

    const data = snapshot.val();

    if (data.status === 'waiting') {
      document.getElementById('roomCodeDisplay').textContent = roomCode;
      goToWaitingRoom();
      return;
    }

    if (data.status === 'playing') {
      goToGameScreen();
      return;
    }

    if (data.status === 'declaring') {
      showDeclarationScreen(data);
      return;
    }

    if (data.status === 'finished') {
      showWinner(data.winner);
      return;
    }

    showPlayerStartScreen();
  }).catch(() => {
    showPlayerStartScreen();
  });
}

// ─── Name Screen ───────────────────────────────────────────
function submitName() {
  const name = document.getElementById('nameInput').value.trim();
  if (name === '') { alert('Please enter your name!'); return; }
  playerName = name;
  localStorage.setItem('playerName', playerName);
  document.getElementById('welcomeText').textContent = 'Welcome, ' + playerName + '!';
  document.getElementById('nameScreen').style.display = 'none';
  document.getElementById('optionScreen').style.display = 'block';
  persistScreen('option');
}

// ─── Create Game ───────────────────────────────────────────
function createGame() {
  document.getElementById('optionScreen').style.display = 'none';
  document.getElementById('createScreen').style.display = 'block';
  persistScreen('create');
}

function confirmCreateGame() {
  targetScore = document.getElementById('targetScore').value;
  roomCode = generateCode();
  localStorage.setItem('roomCode', roomCode);
  localStorage.setItem('targetScore', targetScore);
  window.set(window.ref(window.db, 'rooms/' + roomCode), {
    createdBy: playerName,
    targetScore: targetScore,
    status: 'waiting',
    round: 1,
    players: {
      [playerName]: { score: 0, ready: false, readyAt: null, eliminated: false, exited: false }
    }
  });
  document.getElementById('createScreen').style.display = 'none';
  document.getElementById('roomCodeDisplay').textContent = roomCode;
  goToWaitingRoom();
}

function generateCode() {
  return Math.floor(100000 + Math.random() * 900000).toString();
}

function copyCode() {
  navigator.clipboard.writeText(roomCode);
  alert('Code copied!');
}

// ─── Join Game ─────────────────────────────────────────────
function joinGame() {
  document.getElementById('optionScreen').style.display = 'none';
  document.getElementById('joinScreen').style.display = 'block';
  persistScreen('join');
}

function getUniquePlayerName(players, baseName) {
  if (!players || !players[baseName]) return baseName;
  
  let counter = 2;
  while (players[baseName + counter]) {
    counter++;
  }
  return baseName + counter;
}

function submitJoinCode() {
  const code = document.getElementById('joinCodeInput').value.trim();
  if (code.length !== 6) { alert('Please enter a valid 6-digit code!'); return; }
  window.get(window.ref(window.db, 'rooms/' + code)).then((snapshot) => {
    if (snapshot.exists()) {
      const data = snapshot.val();
      const players = data.players || {};
      
      const uniqueName = getUniquePlayerName(players, playerName);
      playerName = uniqueName;
      localStorage.setItem('playerName', playerName);
      
      roomCode = code;
      localStorage.setItem('roomCode', roomCode);
      window.update(window.ref(window.db), {
        ['rooms/' + roomCode + '/players/' + playerName]: {
          score: 0,
          ready: false,
          readyAt: null,
          eliminated: false,
          exited: false,
          cards: [],
          currentDropped: null,
          lastPicked: null,
          hasMadeMoveInRound: false
        }
      });
      document.getElementById('joinScreen').style.display = 'none';
      document.getElementById('roomCodeDisplay').textContent = roomCode;
      goToWaitingRoom();
    } else {
      alert('Room not found!');
    }
  });
}

// ─── Waiting Room ──────────────────────────────────────────
function goToWaitingRoom() {
  hideAllScreens();
  document.getElementById('waitingScreen').style.display = 'block';
  persistScreen('waiting');
  listenToRoom();
}

function listenToRoom() {
  window.onValue(window.ref(window.db, 'rooms/' + roomCode), (snapshot) => {
    const data = snapshot.val();
    if (!data) return;

    targetScore = data.targetScore;
    document.getElementById('targetScoreDisplay').textContent = 'Target: ' + targetScore + ' points';

    const players = data.players || {};
    const playerNames = getOrderedPlayerNames(players);
    const activePlayers = getActivePlayerNames(players);
    let allReady = activePlayers.length >= 2;
    let readyCount = 0;
    let html = '';

    playerNames.forEach(name => {
      const p = players[name];
      const status = p.exited
        ? '🚪 exited'
        : p.ready
          ? '✅'
          : '⏳';
      if (!p.exited && p.ready) readyCount++;
      else if (!p.exited) allReady = false;
      html += `<div class="player-row">
        <span>${name}</span>
        <span>${status}</span>
      </div>
      <div style="height: 7px;"></div>`;
    });

    document.getElementById('playersList').innerHTML = html;

    if (allReady && activePlayers.length >= 2) {
      startCountdown();
    } else {
      document.getElementById('waitingMsg').textContent = readyCount + '/' + activePlayers.length + ' players ready';
    }

    if (data.status === 'playing') {
      document.getElementById('waitingScreen').style.display = 'none';
      goToGameScreen();
    }
  });
}

function toggleReady() {
  isReady = !isReady;
  const btn = document.getElementById('readyBtn');
  btn.textContent = isReady ? 'Cancel Ready' : 'Ready';
  btn.style.backgroundColor = isReady ? '#16a34a' : '#4f46e5';
  window.update(window.ref(window.db), {
    ['rooms/' + roomCode + '/players/' + playerName + '/ready']: isReady,
    ['rooms/' + roomCode + '/players/' + playerName + '/readyAt']: isReady ? Date.now() : null
  });
}

function startCountdown() {
  if (countdownStarted) return;
  countdownStarted = true;
  let seconds = 5;
  document.getElementById('readyBtn').style.display = 'none';
  document.getElementById('waitingMsg').textContent = 'Game starting in ' + seconds + '...';
  const interval = setInterval(() => {
    seconds--;
    if (seconds === 0) {
      clearInterval(interval);
      startGame();
    } else {
      document.getElementById('waitingMsg').textContent = 'Game starting in ' + seconds + '...';
    }
  }, 1000);
}

function isPlayerActive(playerData) {
  return !!playerData && !playerData.eliminated && !playerData.exited;
}

function getOrderedPlayerNames(players) {
  return Object.keys(players || {}).sort((a, b) => {
    const aReadyAt = players[a]?.readyAt;
    const bReadyAt = players[b]?.readyAt;

    const aHasReadyAt = Number.isFinite(aReadyAt);
    const bHasReadyAt = Number.isFinite(bReadyAt);

    if (aHasReadyAt && bHasReadyAt) {
      if (aReadyAt !== bReadyAt) return aReadyAt - bReadyAt;
      return a.localeCompare(b);
    }

    if (aHasReadyAt) return -1;
    if (bHasReadyAt) return 1;
    return a.localeCompare(b);
  });
}

function getActivePlayerNames(players) {
  return getOrderedPlayerNames(players).filter(name => isPlayerActive(players[name]));
}

// ─── Deck Helpers ──────────────────────────────────────────
function createDeck() {
  const suits = ['S', 'H', 'D', 'C'];
  const values = ['A','2','3','4','5','6','7','8','9','10','J','Q','K'];
  const deck = [];
  for (let suit of suits)
    for (let value of values)
      deck.push({ suit, value });
  return deck;
}

function shuffleDeck(deck) {
  for (let i = deck.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  return deck;
}

function getFreshDeck() {
  return shuffleDeck(createDeck());
}

function drawCardFromDeck(deck) {
  if (!deck || deck.length === 0) {
    deck = getFreshDeck();
  }
  return {
    card: deck.pop(),
    deck
  };
}

function getCardValue(value) {
  if (value === 'A') return 1;
  if (['10', 'J', 'Q', 'K'].includes(value)) return 10;
  return parseInt(value);
}

function getHandScore(cards) {
  return cards.reduce((sum, card) => sum + getCardValue(card.value), 0);
}

function clearTurnTimer() {
  if (turnTimeoutId) {
    clearTimeout(turnTimeoutId);
    turnTimeoutId = null;
  }
  if (turnTimerIntervalId) {
    clearInterval(turnTimerIntervalId);
    turnTimerIntervalId = null;
  }
  const timerDisplay = document.getElementById('turnTimerDisplay');
  if (timerDisplay) {
    timerDisplay.style.display = 'none';
    timerDisplay.textContent = '';
  }
}

function startTurnTimer(data) {
  if (!data || data.status !== 'playing') {
    clearTurnTimer();
    return;
  }

  const myPlayer = data.players[playerName];
  if (!myPlayer || myPlayer.exited || data.currentTurn !== playerName) {
    clearTurnTimer();
    return;
  }

  clearTurnTimer();
  
  // Only play ting sound once per turn change
  if (lastPlayedTurn !== data.currentTurn) {
    lastPlayedTurn = data.currentTurn;
    playTing();
  }
  
  let remainingSeconds = 30;
  const timerDisplay = document.getElementById('turnTimerDisplay');
  
  if (timerDisplay) {
    timerDisplay.style.display = 'block';
    timerDisplay.textContent = 'Time: ' + remainingSeconds + 's';
  }

  turnTimerIntervalId = setInterval(() => {
    remainingSeconds--;
    if (timerDisplay) {
      timerDisplay.textContent = 'Time: ' + remainingSeconds + 's';
    }
  }, 1000);

  turnTimeoutId = setTimeout(() => {
    clearTurnTimer();
    autoPlayTurn();
  }, TURN_TIMEOUT_MS);
}

function getAutoSourceChoice(lastDropped, discardPile) {
  const options = [];

  if (Array.isArray(lastDropped) && lastDropped.length > 0) {
    lastDropped.forEach((card, index) => {
      options.push({ type: 'dropped', index, card });
    });
  }

  if (Array.isArray(discardPile) && discardPile.length > 0) {
    options.push({ type: 'discard', index: null, card: discardPile[discardPile.length - 1] });
  }

  if (options.length === 0) return null;

  return options.reduce((best, option) => {
    return getCardValue(option.card.value) < getCardValue(best.card.value) ? option : best;
  }, options[0]);
}

function getHighestCardIndex(cards) {
  if (!Array.isArray(cards) || cards.length === 0) return -1;

  return cards.reduce((bestIndex, card, index) => {
    if (bestIndex === -1) return index;
    return getCardValue(card.value) > getCardValue(cards[bestIndex].value) ? index : bestIndex;
  }, -1);
}

function buildMoveUpdates(data, selectedIndices, sourceType, sourceIndex) {
  const myPlayer = data.players[playerName];
  if (!myPlayer || myPlayer.exited) return null;

  const myCards = [...myPlayer.cards];
  let discardPile = [...(data.discardPile || [])];
  let deck = [...(data.deck || [])];
  let lastDropped = data.lastDroppedCards ? [...data.lastDroppedCards] : [];

  if (!Array.isArray(selectedIndices) || selectedIndices.length === 0) return null;
  if (selectedIndices.length > 1 && !isValidSelection(myCards, selectedIndices)) return null;

  let pickedCard;
  if (sourceType === 'discard') {
    pickedCard = discardPile[discardPile.length - 1];
  } else {
    pickedCard = lastDropped[sourceIndex];
  }

  if (!pickedCard) return null;

  const updates = {};

  if (selectedIndices.length === 1) {
    const idx = selectedIndices[0];
    const discardedCard = myCards[idx];
    myCards[idx] = pickedCard;

    if (sourceType !== 'discard') {
      lastDropped.splice(sourceIndex, 1);
    }

    const nextDiscard = drawCardFromDeck(deck);
    discardPile = [nextDiscard.card];
    deck = nextDiscard.deck;

    updates['rooms/' + roomCode + '/players/' + playerName + '/cards'] = myCards;
    updates['rooms/' + roomCode + '/players/' + playerName + '/lastPicked'] = pickedCard;
    updates['rooms/' + roomCode + '/players/' + playerName + '/currentDropped'] = [discardedCard];
    updates['rooms/' + roomCode + '/players/' + playerName + '/hasMadeMoveInRound'] = true;
    updates['rooms/' + roomCode + '/deck'] = deck;
    updates['rooms/' + roomCode + '/discardPile'] = discardPile;
    updates['rooms/' + roomCode + '/lastDroppedCards'] = [discardedCard];
    updates['rooms/' + roomCode + '/lastDroppedBy'] = playerName;
    updates['rooms/' + roomCode + '/currentTurn'] = getNextPlayer(data);
    return updates;
  }

  const droppedCards = selectedIndices.map(i => myCards[i]);
  const remainingCards = myCards.filter((_, i) => !selectedIndices.includes(i));
  remainingCards.push(pickedCard);

  if (sourceType !== 'discard') {
    lastDropped.splice(sourceIndex, 1);
  }

  const nextDiscard = drawCardFromDeck(deck);
  discardPile = [nextDiscard.card];
  deck = nextDiscard.deck;

  updates['rooms/' + roomCode + '/players/' + playerName + '/cards'] = remainingCards;
  updates['rooms/' + roomCode + '/players/' + playerName + '/lastPicked'] = pickedCard;
  updates['rooms/' + roomCode + '/players/' + playerName + '/currentDropped'] = droppedCards;
  updates['rooms/' + roomCode + '/players/' + playerName + '/hasMadeMoveInRound'] = true;
  updates['rooms/' + roomCode + '/deck'] = deck;
  updates['rooms/' + roomCode + '/discardPile'] = discardPile;
  updates['rooms/' + roomCode + '/lastDroppedCards'] = droppedCards;
  updates['rooms/' + roomCode + '/lastDroppedBy'] = playerName;
  updates['rooms/' + roomCode + '/currentTurn'] = getNextPlayer(data);

  return updates;
}

function autoPlayTurn() {
  window.get(window.ref(window.db, 'rooms/' + roomCode)).then((snapshot) => {
    const data = snapshot.val();
    if (!data || data.status !== 'playing' || data.currentTurn !== playerName) return;

    const myPlayer = data.players[playerName];
    if (!myPlayer || myPlayer.exited) return;

    const autoSource = getAutoSourceChoice(data.lastDroppedCards || [], data.discardPile || []);
    const highestCardIndex = getHighestCardIndex(myPlayer.cards || []);

    if (!autoSource || highestCardIndex === -1) return;

    const updates = buildMoveUpdates(data, [highestCardIndex], autoSource.type, autoSource.index);
    if (!updates) return;

    clearTurnTimer();
    window.update(window.ref(window.db), updates);
    unraiseAllSelections();
  });
}

// ─── Start Game ────────────────────────────────────────────
function startGame() {
  window.get(window.ref(window.db, 'rooms/' + roomCode)).then((snapshot) => {
    const data = snapshot.val();
    if (!data || data.createdBy !== playerName) return;

    let deck = getFreshDeck();
    const playerNames = getActivePlayerNames(data.players);
    if (playerNames.length < 2) return;

    const roundStartPlayer = playerNames[0];
    const updates = {};

    playerNames.forEach(name => {
      const cards = [];
      for (let i = 0; i < 5; i++) cards.push(deck.pop());
      updates['rooms/' + roomCode + '/players/' + name + '/cards'] = cards;
      updates['rooms/' + roomCode + '/players/' + name + '/currentDropped'] = null;
      updates['rooms/' + roomCode + '/players/' + name + '/lastPicked'] = null;
      updates['rooms/' + roomCode + '/players/' + name + '/hasMadeMoveInRound'] = false;
    });

    const topDiscard = drawCardFromDeck(deck);
    updates['rooms/' + roomCode + '/deck'] = topDiscard.deck;
    updates['rooms/' + roomCode + '/discardPile'] = [topDiscard.card];
    updates['rooms/' + roomCode + '/currentTurn'] = roundStartPlayer;
    updates['rooms/' + roomCode + '/roundStartPlayer'] = roundStartPlayer;
    updates['rooms/' + roomCode + '/status'] = 'playing';
    updates['rooms/' + roomCode + '/lastDroppedCards'] = null;
    updates['rooms/' + roomCode + '/lastDroppedBy'] = null;
    updates['rooms/' + roomCode + '/declaredBy'] = null;

    window.update(window.ref(window.db), updates);
  });
}

// ─── Game Screen ───────────────────────────────────────────
function goToGameScreen() {
  hideAllScreens();
  document.getElementById('gameScreen').style.display = 'block';
  persistScreen('playing');
  declarationHandled = false;
  lastPlayedTurn = null;
  listenToGameState();
}

function listenToGameState() {
  window.onValue(window.ref(window.db, 'rooms/' + roomCode), (snapshot) => {
    const data = snapshot.val();
    if (!data) return;

    if (data.status !== 'playing') {
      clearTurnTimer();
    }

    if (data.status === 'declaring' && data.declaredBy && !declarationHandled) {
      declarationHandled = true;
      showDeclarationScreen(data);
      return;
    }

    if (data.status === 'roundEnd') {
      hideAllScreens();
      showRoundResult(data, data.roundResult.isCorrect, data.roundResult.scores, data.roundResult.declarer);
      return;
    }

    if (data.status === 'finished') {
      showWinner(data.winner);
      return;
    }

    if (data.status === 'playing') {
      if (document.getElementById('declarationScreen').style.display === 'block') {
        goToGameScreen();
        return;
      }
    }

    if (data.status !== 'playing') return;

    declarationHandled = false;
    startTurnTimer(data);

    const myPlayer = data.players[playerName] || {};
    const myCards = myPlayer.cards || [];
    const currentTurn = data.currentTurn;
    const discardPile = data.discardPile || [];
    const lastDropped = data.lastDroppedCards;
    const lastDroppedBy = data.lastDroppedBy;
    const isExited = !!myPlayer.exited;
    const isMyTurn = !isExited && currentTurn === playerName;

    const currentHandScore = getHandScore(myCards);
    document.getElementById('yourScoreDisplay').textContent =
      'Your score: ' + currentHandScore;

    // Top discard card
    const topDiscard = discardPile[discardPile.length - 1];
    const discardEl = document.getElementById('discardTopCard');
    discardEl.innerHTML = '<img src="back.png" class="playing-card-img" alt="Card back" draggable="false">';
    discardEl.className = 'card black';
    if (!isMyTurn) discardEl.classList.remove('raised');

    // Previous player's dropped cards
    const lastDroppedEl = document.getElementById('lastDroppedCards');
    const prevLabel = document.getElementById('prevPlayerLabel');
    if (lastDropped && lastDropped.length > 0) {
      prevLabel.textContent = lastDroppedBy + "'s dropped cards";
      lastDroppedEl.innerHTML = lastDropped.map((c, i) =>
        `<div class="card ${getCardColor(c.suit)}"
          onclick="selectSourceCard(this, 'dropped', ${i})"
          data-index="${i}">
          ${renderCardHTML(c)}
        </div>`
      ).join('');
    } else {
      prevLabel.textContent = "Previous player's cards";
      lastDroppedEl.innerHTML = '<div class="card face-down" style="opacity:0.3;">?</div>';
    }

    // Your cards
    document.getElementById('yourCards').innerHTML = myCards.map((c, i) =>
      `<div class="card ${getCardColor(c.suit)}"
        onclick="selectMyCard(${i})"
        id="mycard-${i}">
        ${renderCardHTML(c)}
      </div>`
    ).join('');

    selectedMyCards.forEach(i => {
      const el = document.getElementById('mycard-' + i);
      if (el) el.classList.add('raised');
    });

    document.getElementById('moveBtn').style.display = isMyTurn ? 'block' : 'none';
    
    const canDeclare = isMyTurn && (myPlayer.hasMadeMoveInRound === true);
    const declareBtn = document.getElementById('declareBtn');
    declareBtn.style.display = isMyTurn ? 'block' : 'none';
    declareBtn.disabled = !canDeclare;
    declareBtn.title = canDeclare ? 'Declare' : 'Make a move first to declare';

    renderPlayersTable(data);
  });
}

function hideAllScreens() {
  ['nameScreen','optionScreen','createScreen','waitingScreen','joinScreen',
   'gameScreen','declarationScreen','resultScreen','winnerScreen']
    .forEach(id => document.getElementById(id).style.display = 'none');
}

function renderPlayersTable(data) {
  const players = data.players || {};
  const currentTurn = data.currentTurn;
  let html = '';
  getOrderedPlayerNames(players).forEach(name => {
    const p = players[name];
    const isTurn = name === currentTurn;
    const isMe = name === playerName;
    const status = p.exited
      ? '<span class="status-exited">exited</span>'
      : p.eliminated
        ? '<span class="status-eliminated">eliminated</span>'
        : isTurn
          ? '<span class="status-turn">▶ turn</span>'
          : '<span class="status-alive">alive</span>';

    const dropped = p.currentDropped && p.currentDropped.length > 0
      ? p.currentDropped.map(c => formatCardWithColor(c)).join(', ')
      : '—';

    const picked = p.lastPicked ? formatCardWithColor(p.lastPicked) : '—';

    const displayName = isMe ? `${name} (me)` : name;

    html += `<tr>
      <td>${displayName}</td>
      <td>${p.score}</td>
      <td>${dropped}</td>
      <td>${picked}</td>
      <td>${status}</td>
    </tr>`;
  });
  document.getElementById('playersTableBody').innerHTML = html;
}

function suitSymbol(suit) {
  return { S: '♠', H: '♥', D: '♦', C: '♣' }[suit];
}

function formatCardWithColor(card) {
  if (!card) return '—';
  const color = getCardColor(card.suit);
  return `<span class="${color}">${card.value}${suitSymbol(card.suit)}</span>`;
}

// ─── Card Helpers ──────────────────────────────────────────
function renderCardHTML(card) {
  return `
    <img
      src="cards/${card.suit}${card.value}.png"
      class="playing-card-img"
      alt="${card.value}${suitSymbol(card.suit)}"
      draggable="false"
    >
  `;
}

function getCardColor(suit) {
  return ['H', 'D'].includes(suit) ? 'red' : 'black';
}

// ─── Select Cards ──────────────────────────────────────────
function selectMyCard(index) {
  if (selectedMyCards.includes(index)) {
    selectedMyCards = selectedMyCards.filter(i => i !== index);
    const el = document.getElementById('mycard-' + index);
    if (el) el.classList.remove('raised');
  } else {
    selectedMyCards = [...selectedMyCards, index];
    const el = document.getElementById('mycard-' + index);
    if (el) el.classList.add('raised');
  }
}

function isValidSelection(cards, indices) {
  if (indices.length === 1) return true;

  const selected = indices.map(i => cards[i]);
  const valueOrder = ['A','2','3','4','5','6','7','8','9','10','J','Q','K'];
  const allSameValue = selected.every(c => c.value === selected[0].value);
  const orders = selected.map(c => valueOrder.indexOf(c.value)).sort((a, b) => a - b);
  const consecutive = orders.every((value, idx) => idx === 0 || value === orders[idx - 1] + 1);

  if (selected.length === 2 && (allSameValue || consecutive)) return true;
  if (allSameValue && selected.length === 4) return true;
  if (selected.length === 3 || selected.length === 5) return consecutive;

  return false;
}

function selectSourceCard(el, type, index = null) {
  if (selectedSource === el) {
    selectedSource.classList.remove('raised');
    selectedSource = null;
    selectedSourceType = null;
    selectedSourceIndex = null;
    return;
  }
  if (selectedSource) selectedSource.classList.remove('raised');
  selectedSource = el;
  selectedSourceType = type;
  selectedSourceIndex = index;
  el.classList.add('raised');
}

// ─── Make Move ─────────────────────────────────────────────
function makeMove() {
  if (selectedMyCards.length === 0 || !selectedSource) {
    playBuzz();
    return;
  }

  window.get(window.ref(window.db, 'rooms/' + roomCode)).then((snapshot) => {
    const data = snapshot.val();
    if (!data || data.currentTurn !== playerName) return;

    const myPlayer = data.players[playerName];
    if (!myPlayer || myPlayer.exited) return;

    if (!isValidSelection(myPlayer.cards || [], selectedMyCards)) {
      playBuzz();
      unraiseAllSelections();
      return;
    }

    const updates = buildMoveUpdates(data, selectedMyCards, selectedSourceType, selectedSourceIndex);
    if (!updates) {
      playBuzz();
      unraiseAllSelections();
      return;
    }

    clearTurnTimer();
    window.update(window.ref(window.db), updates);
    unraiseAllSelections();
  });
}

function getNextPlayer(data) {
  const players = getActivePlayerNames(data.players || {});
  if (players.length === 0) return null;
  const currentIndex = players.indexOf(data.currentTurn);
  if (currentIndex === -1) return players[0];
  return players[(currentIndex + 1) % players.length];
}

function getNextRoundStartPlayer(activePlayers, previousRoundStartPlayer) {
  if (!Array.isArray(activePlayers) || activePlayers.length === 0) return null;
  if (!previousRoundStartPlayer) return activePlayers[0];

  const currentIndex = activePlayers.indexOf(previousRoundStartPlayer);
  if (currentIndex === -1) return activePlayers[0];
  return activePlayers[(currentIndex + 1) % activePlayers.length];
}

// ─── Declare ───────────────────────────────────────────────
function declare() {
  window.get(window.ref(window.db, 'rooms/' + roomCode)).then((snapshot) => {
    const data = snapshot.val();
    if (!data || data.currentTurn !== playerName) return;
    document.getElementById('declareModal').style.display = 'flex';
  });
}

function confirmDeclare() {
  document.getElementById('declareModal').style.display = 'none';
  clearTurnTimer();
  window.update(window.ref(window.db), {
    ['rooms/' + roomCode + '/declaredBy']: playerName,
    ['rooms/' + roomCode + '/status']: 'declaring'
  });
}

function cancelDeclare() {
  document.getElementById('declareModal').style.display = 'none';
}

// ─── Declaration Screen ────────────────────────────────────
function showDeclarationScreen(data) {
  hideAllScreens();
  document.getElementById('declarationScreen').style.display = 'block';
  persistScreen('declaring');
  
  // Only play double ting sound once per declaration
  if (lastPlayedDeclaration !== data.declaredBy) {
    lastPlayedDeclaration = data.declaredBy;
    playDoubleTing();
  }

  const declarer = data.declaredBy;
  const players = data.players || {};
  const playerNames = getActivePlayerNames(players);

  const scores = {};
  playerNames.forEach(name => {
    scores[name] = getHandScore(players[name].cards || []);
  });

  const declarerScore = scores[declarer] ?? 0;
  const lowestScore = playerNames.length > 0 ? Math.min(...Object.values(scores)) : 0;
  const isCorrect = declarerScore <= lowestScore;

  document.getElementById('declarerLabel').textContent = declarer + ' has declared!';
  document.getElementById('declarerLabel').style.color = isCorrect ? '#16a34a' : '#dc2626';

  const scoreChanges = {};
  playerNames.forEach(name => {
    if (name === declarer) {
      scoreChanges[name] = isCorrect ? 0 : 20;
    } else {
      scoreChanges[name] = isCorrect ? Math.max(0, scores[name] - declarerScore) : 0;
    }
  });

  let html = '';
  playerNames.forEach(name => {
    const cards = players[name].cards || [];
    const cardsText = cards.map(c =>
      `<span class="${getCardColor(c.suit)}">${c.value}${suitSymbol(c.suit)}</span>`
    ).join(' ');
    const isDeclarerRow = name === declarer ? 'class="declarer-row"' : '';
    const change = scoreChanges[name];
    const changeText = change === 0 ? '0' : '+' + change;
    const changeColor = change === 0 ? '#16a34a' : '#dc2626';
    html += `<tr ${isDeclarerRow}>
      <td>${name}</td>
      <td>${scores[name]}</td>
      <td style="color:${changeColor}; font-weight:600;">${changeText}</td>
      <td>${cardsText}</td>
    </tr>`;
  });
  document.getElementById('declarationTableBody').innerHTML = html;

  let seconds = 7;
  document.getElementById('declarationCountdown').textContent = 'Next round in ' + seconds + '...';
  const interval = setInterval(() => {
    seconds--;
    document.getElementById('declarationCountdown').textContent = 'Next round in ' + seconds + '...';
    if (seconds === 0) {
      clearInterval(interval);
      window.get(window.ref(window.db, 'rooms/' + roomCode)).then(snapshot => {
        const freshData = snapshot.val();
        if (!freshData || freshData.status !== 'declaring') return;
        calculateAndApplyScoring(freshData, declarer, scores);
        goToGameScreen();
      });
    }
  }, 1000);
}

function calculateAndApplyScoring(data, declarer, scores) {
  const players = data.players || {};
  const activePlayers = getActivePlayerNames(players);

  if (!scores || Object.keys(scores).length === 0) {
    activePlayers.forEach(name => {
      scores[name] = getHandScore(players[name].cards || []);
    });
  }

  const declarerScore = scores[declarer] ?? 0;
  const lowestScore = activePlayers.length > 0 ? Math.min(...Object.values(scores)) : 0;
  const isCorrect = declarerScore <= lowestScore;

  const updates = {};

  activePlayers.forEach(name => {
    let added = 0;
    if (name === declarer) {
      added = isCorrect ? 0 : 20;
    } else {
      added = isCorrect ? Math.max(0, scores[name] - declarerScore) : 0;
    }
    updates['rooms/' + roomCode + '/players/' + name + '/score'] = (players[name].score || 0) + added;
  });

  activePlayers.forEach(name => {
    const newScore = updates['rooms/' + roomCode + '/players/' + name + '/score'];
    if (newScore >= targetScore) {
      updates['rooms/' + roomCode + '/players/' + name + '/eliminated'] = true;
    }
  });

  const nextActivePlayers = activePlayers.filter(name => {
    const score = updates['rooms/' + roomCode + '/players/' + name + '/score'];
    return score < targetScore;
  });

  if (nextActivePlayers.length <= 1) {
    updates['rooms/' + roomCode + '/status'] = 'finished';
    updates['rooms/' + roomCode + '/winner'] = nextActivePlayers[0] || null;
    window.update(window.ref(window.db), updates);
    return;
  }

  let deck = getFreshDeck();

  nextActivePlayers.forEach(name => {
    const cards = [];
    for (let i = 0; i < 5; i++) cards.push(deck.pop());
    updates['rooms/' + roomCode + '/players/' + name + '/cards'] = cards;
    updates['rooms/' + roomCode + '/players/' + name + '/currentDropped'] = null;
    updates['rooms/' + roomCode + '/players/' + name + '/lastPicked'] = null;
    updates['rooms/' + roomCode + '/players/' + name + '/hasMadeMoveInRound'] = false;
  });

  const topDiscard = drawCardFromDeck(deck);
  const nextRoundStartPlayer = getNextRoundStartPlayer(nextActivePlayers, data.roundStartPlayer);
  updates['rooms/' + roomCode + '/deck'] = topDiscard.deck;
  updates['rooms/' + roomCode + '/discardPile'] = [topDiscard.card];
  updates['rooms/' + roomCode + '/currentTurn'] = nextRoundStartPlayer;
  updates['rooms/' + roomCode + '/roundStartPlayer'] = nextRoundStartPlayer;
  updates['rooms/' + roomCode + '/status'] = 'playing';
  updates['rooms/' + roomCode + '/round'] = (data.round || 1) + 1;
  updates['rooms/' + roomCode + '/lastDroppedCards'] = null;
  updates['rooms/' + roomCode + '/lastDroppedBy'] = null;
  updates['rooms/' + roomCode + '/declaredBy'] = null;

  window.update(window.ref(window.db), updates);
}

// ─── Winner ────────────────────────────────────────────────
function showWinner(winner) {
  hideAllScreens();
  document.getElementById('winnerScreen').style.display = 'block';
  document.getElementById('winnerName').textContent = winner + ' wins the game! 🎉';
  persistScreen('winner');
  localStorage.clear();
}

// ─── Exit ──────────────────────────────────────────────────
function exitGame() {
  if (!confirm('Are you sure you want to exit?')) return;

  if (!roomCode || !playerName) {
    localStorage.clear();
    location.reload();
    return;
  }

  window.get(window.ref(window.db, 'rooms/' + roomCode)).then((snapshot) => {
    const data = snapshot.val();
    const updates = {
      ['rooms/' + roomCode + '/players/' + playerName + '/exited']: true,
      ['rooms/' + roomCode + '/players/' + playerName + '/ready']: false
    };

    if (data) {
      const updatedPlayers = {
        ...(data.players || {}),
        [playerName]: {
          ...(data.players?.[playerName] || {}),
          exited: true,
          ready: false
        }
      };
      const remainingPlayers = getActivePlayerNames(updatedPlayers);

      if (remainingPlayers.length <= 1) {
        updates['rooms/' + roomCode + '/status'] = 'finished';
        updates['rooms/' + roomCode + '/winner'] = remainingPlayers[0] || null;
      } else if (data.currentTurn === playerName) {
        updates['rooms/' + roomCode + '/currentTurn'] = getNextPlayer({
          currentTurn: data.currentTurn,
          players: updatedPlayers
        });
      }
    }

    window.update(window.ref(window.db), updates);
    localStorage.clear();
    location.reload();
  }).catch(() => {
    localStorage.clear();
    location.reload();
  });
}

// ─── Helpers ───────────────────────────────────────────────
function playBuzz() {
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = 'square';
    o.frequency.value = 120;
    g.gain.value = 0.15;
    o.connect(g);
    g.connect(ctx.destination);
    o.start();
    setTimeout(() => { o.stop(); ctx.close(); }, 180);
  } catch (e) { console.warn('Audio not available', e); }
}

function playTing() {
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = 'sine';
    o.frequency.value = 800;
    g.gain.value = 0.1;
    o.connect(g);
    g.connect(ctx.destination);
    o.start();
    setTimeout(() => { o.stop(); ctx.close(); }, 100);
  } catch (e) { console.warn('Audio not available', e); }
}

function playDoubleTing() {
  try {
    playTing();
    setTimeout(() => { playTing(); }, 150);
  } catch (e) { console.warn('Audio not available', e); }
}

function unraiseAllSelections() {
  selectedMyCards.forEach(i => {
    const el = document.getElementById('mycard-' + i);
    if (el) el.classList.remove('raised');
  });
  if (selectedSource) selectedSource.classList.remove('raised');
  selectedMyCards = [];
  selectedSource = null;
  selectedSourceType = null;
  selectedSourceIndex = null;
}

// ─── Restore on Reload ─────────────────────────────────────
window.onload = function () {
  restoreSession();
};