// The Res Arcana page: lays the shared components out for this game.
import { call, onMenu } from './gamelib-gui/transport.js';
import { h, clear } from './gamelib-gui/dom.js';
import { Model, openCollection, findZone, zoneView, decisionDialog, decidedOnCards, logView, scoreboard, poolView, hidePopup, playOpening, turnOrder } from './gamelib-gui/components.js';

// Zone roles, phases and counters of this game (the same ids the Rust side names).
const ZONE = { HAND: 1, TABLEAU: 3, MONUMENT_DECK: 10, PLACES: 11, MONUMENT_ROW: 12, ITEMS: 13, CANDIDATES: 14, DRAFT: 17, DECK: 0, DISCARD: 2 };
const COUNTER = { FIRST_TOKEN: 2 };
// Where an artifact of your deck can be, for the deck view (zone role -> badge).
const WHERE = {
  [ZONE.DECK]: { label: 'In deck', glyph: '\u25a4', cls: 'deck' },
  [ZONE.HAND]: { label: 'In hand', glyph: '\u2750', cls: 'hand' },
  [ZONE.TABLEAU]: { label: 'In play', glyph: '\u25a3', cls: 'placed' },
  [ZONE.DISCARD]: { label: 'Discarded', glyph: '\u2715', cls: 'discarded' },
  16: { label: 'Set aside', glyph: '\u25cc', cls: 'aside' },
};

const app = document.getElementById('app');
let model = null;
let snapshot = null;
let viewer = 0;
let error = null;
// True while the deck check before a game is open: the first decision waits behind it.
let checking = false;

const defaults = { players: 2, seed: 1, german: false, draft: false, difficulty: 5 };
function loadSettings() {
  try {
    return { ...defaults, ...JSON.parse(localStorage.getItem('res-arcana') ?? '{}') };
  } catch {
    return { ...defaults };
  }
}
function saveSettings(settings) {
  try {
    localStorage.setItem('res-arcana', JSON.stringify(settings));
  } catch {
    /* storage may be unavailable; the page works without it */
  }
}
let settings = loadSettings();

async function newGame() {
  try {
    snapshot = await call({ type: 'new_game', players: settings.players, seed: settings.seed, humans: [0], options: [...(settings.draft ? ['draft'] : []), `difficulty=${settings.difficulty}`] });
    viewer = 0;
    error = null;
    saveSettings(settings);
  } catch (e) {
    error = e.message;
  }
  // Before the game (and the choice of a mage): look through the whole deck, shown in random order.
  if (snapshot?.collection?.length) {
    checking = true;
    render();
    await openCollection(model, snapshot.collection, {
      title: 'Check your deck',
      note: 'These are your artifacts, in random order, before the game starts and before you choose your mage.',
      confirm: 'Start the game',
      blocking: true,
    });
    checking = false;
  }
  render();
  // Who starts was rolled by dice: show them being thrown.
  if (snapshot?.opening) {
    await playOpening(snapshot.opening, new Map(snapshot.board.players.map((p) => [p.id, p.human ? `${p.name} (you)` : p.name])));
  }
}

async function look(seat) {
  try {
    snapshot = await call({ type: 'snapshot', viewer: seat });
    viewer = seat;
    error = null;
  } catch (e) {
    error = e.message;
  }
  render();
}

async function act(action) {
  try {
    snapshot = await call({ type: 'act', viewer, revision: snapshot.revision, action: action.index });
    error = null;
  } catch (e) {
    error = e.message;
    try {
      snapshot = await call({ type: 'snapshot', viewer });
    } catch {
      /* keep the old screen */
    }
  }
  render();
}

/** The turn controls: `set_auto` (with `auto`), `next` (let the next player move) and `undo` (take back this turn). */
async function turn(request) {
  try {
    snapshot = await call({ ...request, viewer });
    error = null;
  } catch (e) {
    error = e.message;
  }
  render();
}

/** Planning: `plan_start`, `plan_undo`, `plan_redo`, `plan_run` (play the list for real) or `plan_stop`. */
async function plan(type) {
  try {
    snapshot = await call({ type, viewer });
    error = null;
  } catch (e) {
    error = e.message;
  }
  render();
}

/** The list of planned moves with undo, redo, "play them" and "leave". */
function planPanel(planned) {
  const done = planned.steps.filter((s) => s.done).length;
  return h(
    'section',
    { class: 'panel plan', id: 'plan' },
    h('h3', null, 'Planned moves'),
    h('p', { class: 'plan-note' }, 'Nothing here is played yet. The board shows what you would have; rivals do not move, and a card you would draw is a guess.'),
    planned.steps.length
      ? h(
          'ol',
          { class: 'plan-steps' },
          planned.steps.map((s) => h('li', { class: s.done ? 'planned' : 'planned undone' }, s.label, s.detail ? h('small', null, ` (${s.detail})`) : null)),
        )
      : h('p', { class: 'muted' }, 'Use your cards as usual: each move is added to this list.'),
    h(
      'div',
      { class: 'plan-buttons' },
      h('button', { id: 'plan-undo', disabled: !planned.can_undo, onclick: () => plan('plan_undo') }, 'Undo'),
      h('button', { id: 'plan-redo', disabled: !planned.can_redo, onclick: () => plan('plan_redo') }, 'Redo'),
      h('button', { id: 'plan-run', class: 'primary', disabled: done === 0, title: 'Plays the moves one after the other, with the rivals answering, and stops at the first one that is no longer possible', onclick: () => plan('plan_run') }, `Play ${done} move${done === 1 ? '' : 's'}`),
      h('button', { id: 'plan-stop', onclick: () => plan('plan_stop') }, 'Leave planning'),
    ),
  );
}

const LEVELS = ['Novice', 'Easy', 'Medium', 'Hard', 'Expert'];

/** The new game dialog: players, bot strength, seed and the draft variant. "Start" begins a game with them. */
function openSetup() {
  if (document.getElementById('setup')) return;
  const choice = { ...settings };
  const onKey = (e) => {
    if (e.key === 'Escape') close();
  };
  const close = () => {
    overlay.remove();
    document.removeEventListener('keydown', onKey);
  };
  const players = h(
    'div',
    { class: 'segmented', id: 'players', role: 'radiogroup', 'aria-label': 'Players' },
    [2, 3, 4].map((n) =>
      h('button', {
        type: 'button',
        role: 'radio',
        class: n === choice.players ? 'on' : '',
        'aria-checked': n === choice.players ? 'true' : 'false',
        onclick: (e) => {
          choice.players = n;
          for (const b of e.currentTarget.parentNode.children) {
            b.classList.toggle('on', b === e.currentTarget);
            b.setAttribute('aria-checked', b === e.currentTarget ? 'true' : 'false');
          }
        },
      }, `${n} players`),
    ),
  );
  const difficulty = h(
    'select',
    { id: 'difficulty', onchange: (e) => { choice.difficulty = Number(e.target.value); } },
    LEVELS.map((name, i) => h('option', { value: i + 1, selected: i + 1 === choice.difficulty }, name)),
  );
  const seed = h('input', { id: 'seed', type: 'number', value: choice.seed, onchange: (e) => { choice.seed = Number(e.target.value) || 1; } });
  const shuffle = h('button', { type: 'button', title: 'A new random seed', onclick: () => { choice.seed = 1 + Math.floor(Math.random() * 999999); seed.value = choice.seed; } }, 'Random');
  const start = h('button', { id: 'new-game-start', class: 'primary', onclick: () => {
    settings = choice;
    close();
    newGame();
  } }, 'Start game');
  const overlay = h(
    'div',
    { class: 'modal', id: 'setup', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'New game', onclick: (e) => { if (e.target === overlay) close(); } },
    h(
      'div',
      { class: 'modal-box setup-box' },
      h('h2', null, 'New game'),
      h('div', { class: 'field' }, h('span', null, 'Players'), players),
      h('label', { class: 'field' }, h('span', null, 'Bot strength'), difficulty),
      h('label', { class: 'field', title: 'The same seed gives the same shuffle and the same dice' }, h('span', null, 'Seed'), h('div', { class: 'seed-row' }, seed, shuffle)),
      h(
        'label',
        { class: 'check', title: 'Keep 1 of 4 artifacts and pass the rest (left, then right) instead of a random deck' },
        h('input', { id: 'draft', type: 'checkbox', checked: choice.draft, onchange: (e) => { choice.draft = e.target.checked; } }),
        h('span', null, 'Draft variant', h('small', null, 'Pick artifacts from passed hands')),
      ),
      h('div', { class: 'setup-actions' }, h('button', { onclick: close }, 'Cancel'), start),
    ),
  );
  document.addEventListener('keydown', onKey);
  document.body.append(overlay);
  start.focus();
}

function controls() {
  const seats = snapshot
    ? h(
        'select',
        { id: 'view-as', title: 'Whose cards you look at', onchange: (e) => look(Number(e.target.value)) },
        snapshot.board.players.map((p) => h('option', { value: p.id, selected: p.id === viewer }, `${p.name}${p.human ? ' (you)' : ' (bot)'}`)),
      )
    : null;
  return h(
    'div',
    { class: 'controls' },
    h(
      'label',
      { title: 'Show the German printed names next to the English ones' },
      h('input', {
        id: 'german',
        type: 'checkbox',
        checked: settings.german,
        onchange: (e) => {
          settings.german = e.target.checked;
          model.showAlt = settings.german;
          saveSettings(settings);
          render();
        },
      }),
      'German names',
    ),
    h(
      'label',
      { title: 'On: the next player moves right after your move. Off: you can undo your move, and press Next when you are done' },
      h('input', {
        id: 'auto-next',
        type: 'checkbox',
        checked: snapshot ? snapshot.auto : true,
        onchange: (e) => turn({ type: 'set_auto', auto: e.target.checked }),
      }),
      'Auto next',
    ),
    seats,
    snapshot && !snapshot.winners && snapshot.board.players.find((p) => p.id === viewer)?.human
      ? h(
          'button',
          {
            id: 'plan-toggle',
            class: snapshot.plan ? 'primary' : '',
            title: 'Try moves out and count your essences without playing them; then play the list or drop it',
            onclick: () => plan(snapshot.plan ? 'plan_stop' : 'plan_start'),
          },
          snapshot.plan ? 'Leave planning' : 'Plan moves',
        )
      : null,
    h('button', { id: 'new-game', class: 'primary', title: 'Ctrl+N', onclick: openSetup }, 'New game'),
  );
}

function status() {
  const b = snapshot.board;
  const who = b.active != null ? b.players.find((p) => p.id === b.active)?.name : null;
  return h(
    'div',
    { class: 'status' },
    h('span', { class: 'pill' }, 'Round ', h('b', null, b.round)),
    h('span', { class: 'pill' }, b.phase != null ? model.phaseName(b.phase) : '—'),
    who ? h('span', { class: 'pill turn' }, 'Turn ', h('b', null, who)) : null,
  );
}

/** Actions that concern a card nobody can see, or no card at all. */
function looseActions(actions, board) {
  const visible = new Set(board.zones.flatMap((z) => z.cards.map((c) => c.id)));
  return actions.filter((a) => a.kind !== 'decide' && (a.entity == null ? true : !visible.has(a.entity)));
}

// Which discard piles the viewer opened (by seat); kept across redraws.
const openDiscards = new Set();

/** A player's discard pile, face up: anyone can open it at any time. */
function discardPile(player, board, actions, onAct) {
  const zone = findZone(board, ZONE.DISCARD, player.id);
  if (!zone) return null;
  const ids = new Set(zone.cards.map((c) => c.id));
  const usable = actions.some((a) => a.entity != null && ids.has(a.entity));
  return h(
    'details',
    {
      class: 'discard-pile',
      'data-seat': player.id,
      open: usable || openDiscards.has(player.id),
      ontoggle: (e) => (e.target.open ? openDiscards.add(player.id) : openDiscards.delete(player.id)),
    },
    h('summary', null, `Discard pile (${zone.count})`),
    zone.cards.length ? zoneView(model, zone, actions, onAct, { title: `${player.name}'s discard`, compact: true }) : h('p', { class: 'muted' }, 'Empty.'),
  );
}

function opponent(player, board, actions, onAct) {
  const tableau = findZone(board, ZONE.TABLEAU, player.id);
  const hand = findZone(board, ZONE.HAND, player.id);
  const deck = findZone(board, ZONE.DECK, player.id);
  const token = player.counters.find((c) => c.counter === COUNTER.FIRST_TOKEN)?.value > 0;
  return h(
    'section',
    { class: `panel theirs${board.active === player.id ? ' active' : ''}`, 'data-seat': player.id },
    h(
      'div',
      { class: 'panel-head' },
      h('h2', null, player.name, player.human ? '' : ' (bot)'),
      poolView(model, player.pool),
      h('span', { class: 'counts' }, `hand ${hand?.count ?? 0} · deck ${deck?.count ?? 0}${token ? ' · first player token' : ''}${player.passed ? ' · passed' : ''}`),
    ),
    tableau ? zoneView(model, tableau, [], () => {}, { title: 'In play', compact: true }) : null,
    discardPile(player, board, actions, onAct),
  );
}

/** The deck icon: opens every artifact of your deck, wherever it is now. */
function deckButton() {
  if (!snapshot.collection?.length) return null;
  return h(
    'button',
    {
      id: 'deck-open',
      class: 'deck-button',
      title: 'Look at your whole deck: in the draw pile, your hand, in play or discarded',
      onclick: () => openCollection(model, snapshot.collection, { title: 'Your deck', note: 'Every artifact of your deck in random order, wherever it is now.', places: WHERE }),
    },
    h('span', { class: 'deck-icon', 'aria-hidden': 'true' }, h('i'), h('i'), h('i')),
    'Deck ',
    h('b', null, snapshot.collection.length),
  );
}

function mine(me, board, actions, onAct) {
  const tableau = findZone(board, ZONE.TABLEAU, me.id);
  const hand = findZone(board, ZONE.HAND, me.id);
  const candidates = findZone(board, ZONE.CANDIDATES, me.id);
  const draft = findZone(board, ZONE.DRAFT, me.id);
  const token = me.counters.find((c) => c.counter === COUNTER.FIRST_TOKEN)?.value > 0;
  return h(
    'section',
    { class: 'panel me', 'data-seat': me.id },
    h(
      'div',
      { class: 'panel-head' },
      h('h2', null, me.name, me.human ? ' (you)' : ' (bot)'),
      snapshot.awaiting_next ? h('button', { id: 'next-player', class: 'primary', title: 'Let the next player move', onclick: () => turn({ type: 'next' }) }, 'Next') : null,
      snapshot.can_undo ? h('button', { id: 'undo-turn', title: 'Take back what you did this turn', onclick: () => turn({ type: 'undo' }) }, 'Undo') : null,
      poolView(model, me.pool),
      deckButton(),
      token ? h('span', { class: 'counts' }, 'first player token') : null),
    draft?.cards.length ? zoneView(model, draft, actions, onAct, { title: 'Draft: keep one artifact, pass the rest' }) : null,
    candidates?.cards.length ? zoneView(model, candidates, actions, onAct, { title: 'Mages to choose from' }) : null,
    tableau ? zoneView(model, tableau, actions, onAct, { title: 'In play' }) : null,
    hand ? zoneView(model, hand, actions, onAct, { title: 'Hand' }) : null,
    discardPile(me, board, actions, onAct),
  );
}

function middle(board, actions, onAct) {
  const places = findZone(board, ZONE.PLACES);
  const row = findZone(board, ZONE.MONUMENT_ROW);
  const deck = findZone(board, ZONE.MONUMENT_DECK);
  const items = findZone(board, ZONE.ITEMS);
  const blind = looseActions(actions, board).filter((a) => a.kind === 'buy');
  return h(
    'section',
    { class: 'panel middle' },
    places ? zoneView(model, places, actions, onAct, { title: 'Places of power' }) : null,
    row ? zoneView(model, row, actions, onAct, { title: 'Monuments' }) : null,
    deck
      ? h(
          'div',
          { class: 'blind' },
          h('span', { class: 'counts' }, `Monument deck: ${deck.count} unseen`),
          blind.map((a) => h('button', { class: 'act act-buy', title: a.detail, onclick: () => onAct(a) }, `Claim the top monument (${a.detail || 'free'})`)),
        )
      : null,
    items ? zoneView(model, items, [], () => {}, { title: 'Magic items (swapped when you pass)', compact: true }) : null,
  );
}

function bar(actions, onAct, canAct, deciding, onCards) {
  const others = actions.filter((a) => a.kind === 'pass' || a.kind === 'end_turn');
  // A step done on the cards: each card carries its button, in the order you like; "Done" ends the step once
  // nothing is owed any more (the game does not offer it before).
  const done = onCards?.find((a) => a.skip);
  return h(
    'div',
    { class: 'bar' },
    checking
      ? h('span', { class: 'turn' }, 'Look through your deck, then start the game.')
      : onCards
      ? [
          h('span', { class: 'turn' }, done ? 'Use the highlighted buttons on your cards in any order, or' : 'Use the highlighted buttons on your cards, in the order you like.'),
          done ? h('button', { class: 'primary', id: 'act-done', onclick: () => onAct(done) }, done.label && done.label !== 'do nothing' ? `Done: ${done.label}` : 'Done') : null,
        ]
      : deciding
      ? h('span', { class: 'turn' }, 'Make your choice in the dialog.')
      : canAct
      ? [h('span', { class: 'turn' }, 'Your move: use a card action above, or'), others.map((a) => h('button', { class: 'primary', id: `act-${a.kind}`, onclick: () => onAct(a) }, a.label))]
      : h('span', { class: 'turn' }, snapshot.winners ? 'The game is over.' : 'Waiting…'),
  );
}

/** Appends nodes to the page, skipping empty slots (append(null) would write the text "null"). */
function put(...nodes) {
  app.append(...nodes.filter(Boolean));
}

function brand() {
  return h('div', { class: 'brand' }, h('span', { class: 'gem', 'aria-hidden': 'true' }), h('h1', null, 'Res Arcana'));
}

function render() {
  hidePopup();
  // The window itself does not scroll; the board and the side column do. Keep their places across redraws.
  const boardScroll = app.querySelector('.board')?.scrollTop ?? 0;
  const sideScroll = app.querySelector('.side')?.scrollTop ?? 0;
  clear(app);
  if (!snapshot) {
    put(h('header', { class: 'top' }, brand(), controls()), error ? h('div', { class: 'error' }, error) : null);
    return;
  }
  const board = snapshot.board;
  const me = board.players.find((p) => p.id === board.viewer);
  const human = me?.human;
  const actions = human ? snapshot.actions : [];
  const decisions = actions.filter((a) => a.kind === 'decide');
  // Collecting (and any step whose options are abilities of your cards) is played on the cards, not in a dialog.
  const onCards = human && decisions.length > 0 && decidedOnCards(decisions, board);
  const cardActions = onCards ? decisions.filter((a) => a.entity != null) : actions.filter((a) => a.kind !== 'decide');
  const canAct = human && actions.length > 0 && !snapshot.winners;
  const winners = snapshot.winners?.map((w) => board.players.find((p) => p.id === w)?.name).join(' & ');
  const banners = [
    error ? h('div', { class: 'error', role: 'alert' }, error) : null,
    winners ? h('div', { class: 'banner' }, `Game over — ${winners} won`) : null,
    snapshot.plan ? h('div', { class: 'banner planning', role: 'status' }, 'Planning — nothing you do now is played. Use the list on the right to undo, redo, play or drop your plan.') : null,
    snapshot.notice ? h('div', { class: `banner notice${snapshot.alert ? ' alert' : ''}`, role: snapshot.alert ? 'alert' : 'status' }, snapshot.notice) : null,
  ].filter(Boolean);

  put(
    h('header', { class: 'top' }, brand(), status(), controls()),
    banners.length ? h('div', { class: 'banners' }, banners) : null,
    h(
      'div',
      { class: 'layout' },
      h(
        'div',
        { class: 'board' },
        // The table, top to bottom: your own area (the viewer's seat stays on top), the cards everyone can reach,
        // then the rivals.
        me ? mine(me, board, cardActions, act) : null,
        middle(board, cardActions, act),
        h('div', { class: 'rivals' }, board.players.filter((p) => p.id !== board.viewer).map((p) => opponent(p, board, cardActions, act))),
      ),
      h(
        'aside',
        { class: 'side' },
        snapshot.plan ? planPanel(snapshot.plan) : null,
        h('section', { class: 'panel' }, h('h3', null, 'Score'), scoreboard(model, snapshot)),
        h('section', { class: 'panel' }, h('h3', null, 'Turn order'), turnOrder(snapshot)),
        h('section', { class: 'panel log-panel' }, h('h3', null, 'Log'), logView(model, snapshot.log)),
      ),
    ),
    bar(cardActions, act, canAct, decisions.length > 0 && human, onCards ? decisions : null),
    decisions.length && human && !onCards && !checking ? decisionDialog(model, decisions, act, { title: 'Your decision' }) : null,
  );
  const restore = app.querySelector('.board');
  if (restore) restore.scrollTop = boardScroll;
  const restoreSide = app.querySelector('.side');
  if (restoreSide) restoreSide.scrollTop = sideScroll;
}

async function main() {
  try {
    const description = await call({ type: 'describe' });
    model = new Model(description);
    model.showAlt = settings.german;
  } catch (e) {
    error = e.message;
    render();
    return;
  }
  // The desktop app's menu (Game > New game) starts a game with the current settings.
  onMenu((id) => {
    if (id === 'new-game') openSetup();
  });
  document.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'n') {
      e.preventDefault();
      openSetup();
    }
  });
  await newGame();
}

main();
