/**
 * Conditionals on attacks and other actions. The functions here are called by the wrappers in adapter.mjs in this order:
 * updateExtraAttacks, dialog, applyConfig, handleConditionals, and then for each attack getConditionalParts, addAttack
 * and addDamage.
 */
import { withoutBreakdown } from "./breakdown.mjs";
import { collect } from "./collect.mjs";
import { MODULE_ID, STACK_ACTIONS_KEY } from "./constants.mjs";
import {
  createChange,
  enrichNotes,
  getFortuneDice,
  getMinimum,
  minimize,
  rollTotal,
  toChange,
  toChanges,
  toNotes,
} from "./resolve.mjs";
import { ALL_ATTACKS, DICE, GRANTED, MANUAL_PREFIX, SEQUENCE_PREFIX, SET, TARGETS } from "./targets.mjs";

/** Attacks the system adds to a full attack. They have their own sub-targets and are not numbered. */
const EXTRA_ATTACKS = new Set(["haste", "rapidShot", "manyshot"]);

/** Targets that can be limited to certain attacks. */
const ATTACK_TARGETS = new Set(["attack", "damage", "critMult", "critRange", "fortune", "misfortune"]);

/** ID the system gives the change for BAB. */
const BAB_CHANGE_ID = "_bab";

/** Prevents a mistake in a formula from freezing the browser. */
const MAX_EXTRA_ATTACKS = 50;

/** Action types that gain the masterwork bonus to attack rolls. */
const MASTERWORK_TYPES = new Set(["mwak", "rwak", "twak", "mcman", "rcman"]);

/**
 * State of an action being used.
 *
 * @typedef {object} UseState
 * @property {ActionUse} actionUse
 * @property {import("./collect.mjs").Entry[]} entries - Offered conditionals
 * @property {Set<string>} active - Keys of those currently ticked, or on by default if there is no dialog
 * @property {import("./collect.mjs").Entry[]} enabled - Those in use, known after the dialog
 * @property {import("./collect.mjs").Entry[]} own - The action's own conditionals the module applies for the system
 * @property {Map<AttackInstance, number>} sequence - Number of each base, iterative and formula attack
 * @property {Map<AttackInstance, string>} granted - Attacks added by conditionals and the key of the conditional
 * @property {Set<AttackInstance>} unloaded - Attacks the user chose no ammunition for
 * @property {{ value: number | null } | null} ammoCost - Modified cost. Null if it has to be determined again.
 * @property {AttackInstance | null} attack - Attack being rolled
 * @property {boolean} critical - Whether the confirmation is being rolled
 * @property {number} critMultBonus - Bonus which is not from this module
 * @property {{ value: number, attributes: object } | null} baseBab - Original roll data. Null if BAB is not modified.
 * @property {DamageMultiplier | null} multiplier - For the damage being rolled
 */

/**
 * @typedef {object} DamageMultiplier
 * @property {number} base - For the damage formulas of the action
 * @property {number} all - For everything else a critical hit multiplies
 * @property {string[]} extraParts - Bonuses taken from the system to be multiplied
 * @property {string[]} fixed - Formulas in the first damage part that are not multiplied
 */

/** @type {WeakMap<ActionUseData, UseState>} */
const states = new WeakMap();

/**
 * @param {ActionUse} actionUse
 * @returns {UseState}
 */
function getState(actionUse) {
  const { shared, action, actor } = actionUse;
  let state = states.get(shared);
  if (!state) {
    const entries = actor ? collect(actor, { action }, shared.rollData) : [];
    state = {
      actionUse,
      entries,
      active: new Set(entries.filter(({ conditional }) => conditional.default).map(({ key }) => key)),
      enabled: [],
      own: [],
      sequence: new Map(),
      granted: new Map(),
      unloaded: new Set(),
      ammoCost: null,
      attack: null,
      critical: false,
      critMultBonus: 0,
      baseBab: null,
      multiplier: null,
    };
    states.set(shared, state);
  }
  return state;
}

/** Do stacking rules apply to conditionals of actions? */
export const stacksOwn = () => game.settings.get(MODULE_ID, STACK_ACTIONS_KEY);

/* ----- Attack selection ----- */

/** Number the attacks. Must be used before unselected attacks are removed. */
function getSequence(attacks, granted) {
  const numbered = attacks.filter(
    (attack) => !EXTRA_ATTACKS.has(attack.type) && attack.manualIndex === null && !granted.has(attack),
  );
  return new Map(numbered.map((attack, index) => [attack, index]));
}

/**
 * @param {string} subTarget
 * @param {string} key - Key of the conditional
 * @param {AttackInstance | null} attack
 * @param {UseState} state
 * @returns {boolean}
 */
function matchesAttack(subTarget, key, attack, { actionUse: { action }, sequence, granted }) {
  if (!subTarget || subTarget === "all" || subTarget === ALL_ATTACKS) return true;
  if (!attack) return false;
  if (subTarget === GRANTED) return granted.get(attack) === key;
  if (subTarget.startsWith(SEQUENCE_PREFIX)) {
    return sequence.get(attack) === Number(subTarget.slice(SEQUENCE_PREFIX.length));
  }
  if (subTarget.startsWith(MANUAL_PREFIX)) {
    const name = action.extraAttacks?.manual?.[attack.manualIndex]?.name;
    return !!name && name === subTarget.slice(MANUAL_PREFIX.length);
  }
  return subTarget === attack.type;
}

/** Restrict entries to the modifiers for a target and, if it depends on the attack, to the given attack. */
export function select(entries, target, state, { attack = null, critical = ["normal"] } = {}) {
  const ownTargets = attack ? state.actionUse.getAttackConditionalTargets(attack) : [];
  return entries.map((entry) => ({
    ...entry,
    modifiers: entry.modifiers.filter((m) => {
      if (m.target !== target) return false;
      if (!ATTACK_TARGETS.has(target)) return true;
      if (["attack", "damage"].includes(target) && !critical.includes(m.critical)) return false;
      if (entry.own) return ownTargets.includes(m.subTarget);
      return matchesAttack(m.subTarget, entry.key, attack, state);
    }),
  })).filter((entry) => entry.modifiers.length);
}

/** Conditionals of the action itself, in the same form as granted ones. */
export function getOwnEntries(action, ids, source) {
  return ids.map((id) => action.conditionals.get(id)).filter(Boolean).map((conditional) => ({
    own: true,
    key: conditional.id,
    name: conditional.name,
    label: conditional.name,
    source,
    modifiers: [...conditional.modifiers].filter((m) => m.formula && m.formula !== "0"),
  }));
}

/* ----- Overrides ----- */

/** Modifiers that replace a value, or those that add to it. */
function byMode(entries, isSet) {
  return entries
    .map((entry) => ({ ...entry, modifiers: entry.modifiers.filter(({ subTarget }) => (subTarget === SET) === isSet) }))
    .filter(({ modifiers }) => modifiers.length);
}

/** If there are several replacements, the last one wins. */
const getOverride = (entries, rollData) => entries.flatMap((entry) => toChanges(entry, rollData)).at(-1)?.value;

/**
 * @param {import("./collect.mjs").Entry[]} entries - Restricted to modifiers of BAB
 * @param {number} base - Unmodified value
 * @returns {number}
 */
export function getBab(entries, base) {
  // Always uses the roll data from before any modification
  const bonus = getMinimum(byMode(entries, false).flatMap((entry) => toChanges(entry)));
  return Math.floor(minimize(getOverride(byMode(entries, true)) ?? base) + bonus);
}

/** Modify BAB in roll data according to the active conditionals. Must be used before Power Attack is determined. */
function updateBab(state) {
  const { rollData } = state.actionUse.shared;
  const entries = select(state.entries, "bab", state).filter(({ key }) => state.active.has(key));
  if (!entries.length && !state.baseBab) return;

  state.baseBab ??= { value: rollData.bab, attributes: rollData.attributes };
  const { value, attributes } = state.baseBab;
  rollData.bab = entries.length ? getBab(entries, value) : value;
  // The original is shared with the rest of the actor's roll data
  rollData.attributes = { ...attributes, bab: { ...attributes?.bab, total: rollData.bab } };
}

/** Difference to the BAB the system uses. If the action has one of its own, the system takes it from roll data. */
function getBabDifference({ actionUse: { action, shared }, baseBab }) {
  return baseBab && !action.bab ? shared.rollData.bab - baseBab.value : 0;
}

/** Tell the user if only one of several replacements is in effect. */
function warnAboutOverrides(state) {
  for (const target of ["bab", "size", "damageBase"]) {
    let entries = select(state.enabled, target, state);
    if (target !== "damageBase") entries = byMode(entries, true);
    if (entries.flatMap(({ modifiers }) => modifiers).length < 2) continue;
    const format = { name: entries.at(-1).label, target: _loc(TARGETS[target].label) };
    ui.notifications.warn("PF1C.SeveralOverrides", { format });
  }
}

/* ----- Extra attacks ----- */

/**
 * Add and remove attacks to match the active conditionals. They are kept at the end, because the system expects haste
 * and the like after the first attack and identifies the others by their position.
 *
 * @param {UseState} state
 * @returns {AttackInstance[]} - New attacks
 */
function syncGrantedAttacks(state) {
  const { attacks } = state.actionUse.shared;
  const { granted, active } = state;

  for (let i = attacks.length - 1; i >= 0; i--) {
    if (granted.has(attacks[i]) && !active.has(granted.get(attacks[i]))) attacks.splice(i, 1);
  }

  const present = new Set(attacks.map((attack) => granted.get(attack)));
  const added = [];
  for (const entry of select(state.entries, "extraAttack", state)) {
    if (!active.has(entry.key) || present.has(entry.key)) continue;
    const { rollData } = state.actionUse.shared;
    const total = toChanges(entry, rollData).reduce((sum, { value }) => sum + minimize(value), 0);
    const count = Math.min(Math.floor(total), MAX_EXTRA_ATTACKS);
    for (let i = 1; i <= count; i++) {
      const label = count > 1 ? _loc("PF1C.GrantedAttackLabel", { name: entry.name, number: i }) : entry.name;
      const attack = new pf1.components.AttackInstance(label, { abstract: true, type: "extra" });
      granted.set(attack, entry.key);
      added.push(attack);
    }
  }
  attacks.push(...added);
  return added;
}

/**
 * Called when attacks are generated for a full attack, and when haste or the like is toggled.
 *
 * @this {ActionUse}
 */
export function updateExtraAttacks(wrapped, ...args) {
  return [...wrapped(...args), ...syncGrantedAttacks(getState(this))];
}

/* ----- Ammunition ----- */

/**
 * The cost is determined once and then kept, as the system may ask for it many times during one use. Dice count as
 * their minimum, so that the dialog shows what will be used.
 *
 * @param {UseState} state
 * @returns {number | null} - Ammunition used per attack, or null if it is not modified
 */
function getAmmoCost(state) {
  if (state.ammoCost !== null) return state.ammoCost.value;
  const { action, shared } = state.actionUse;
  const entries = select(state.entries, "ammo", state).filter(({ key }) => state.active.has(key));
  const changes = entries.flatMap((entry) => toChanges(entry, shared.rollData));
  const value = changes.length ? Math.max(0, Math.floor(action.ammo.cost + getMinimum(changes))) : null;
  state.ammoCost = { value };
  return value;
}

/**
 * Let a system function see the modified cost. It must be synchronous, as the action is shared by all of its uses.
 *
 * @this {ActionUse}
 */
export function withAmmoCost(wrapped, ...args) {
  const cost = getAmmoCost(getState(this));
  if (cost === null) return wrapped(...args);

  const { ammo } = this.action;
  const previous = ammo.cost;
  ammo.cost = cost;
  try {
    return wrapped(...args);
  }
  finally {
    ammo.cost = previous;
  }
}

/** @this {ActionUse} */
export function setAttackAmmo(wrapped, attack, ammoId, ...args) {
  const { unloaded } = getState(this);
  if (ammoId === null) unloaded.add(attack);
  else unloaded.delete(attack);
  return withAmmoCost.call(this, wrapped, attack, ammoId, ...args);
}

/** @this {ActionUse} */
export function subtractAmmo(wrapped, value, ...args) {
  return wrapped(getAmmoCost(getState(this)) ?? value, ...args);
}

/** @this {ActionUse} */
export function updateAmmoUsage(wrapped, ...args) {
  wrapped(...args);
  const cost = getAmmoCost(getState(this));
  if (cost === null) return;
  for (const { chatAttack } of this.shared.attacks) if (chatAttack?.ammo) chatAttack.ammo.quantity = cost;
}

/** Take away ammunition there is no longer enough of, and load attacks that had to do without. */
function reloadAttacks(state) {
  const { actionUse } = state;
  const { attacks } = actionUse.shared;
  const cost = getAmmoCost(state) ?? actionUse.action.ammo.cost;
  const used = {};
  for (const attack of attacks) {
    const { ammo } = attack;
    if (!ammo || ammo.abundant) continue;
    used[ammo.id] = (used[ammo.id] ?? 0) + cost;
    if (used[ammo.id] > ammo.quantity) attack.ammo = null;
  }
  actionUse._assignDefaultAmmo(attacks.filter((attack) => !attack.hasAmmo && !state.unloaded.has(attack)));
}

/* ----- Dialog ----- */

/**
 * Called when a checkbox of a conditional changes.
 *
 * @this {ActionDialog}
 */
export function toggleConditional(wrapped, ...args) {
  const result = wrapped(...args);

  const { actionUse, shared } = this;
  const state = getState(actionUse);
  state.active = new Set(state.entries.map(({ key }) => key).filter((key) => this.conditionals[key]?.enabled));
  state.ammoCost = null;
  updateBab(state);

  // Removing an attack changes the IDs of those after it
  const { config } = shared;
  const selected = shared.attacks.filter(({ selectionId }) => config.attacks?.includes(selectionId));
  syncGrantedAttacks(state);
  actionUse._indexAttacks();
  config.attacks = selected.filter((attack) => shared.attacks.includes(attack)).map(({ selectionId }) => selectionId);

  if (actionUse.usesAmmo) {
    reloadAttacks(state);
    // Supplies which are too small for the new cost would stay listed
    for (const id of Object.keys(this.ammoUsage)) delete this.ammoUsage[id];
    this.refreshAmmoUsage();
  }
  return result;
}

/** @this {ActionDialog} */
export function initializeDialog(wrapped, ...args) {
  const result = wrapped(...args);
  const state = getState(this.actionUse);
  const { entries } = state;
  updateBab(state);
  for (const { key, label, conditional } of entries) {
    // The system must not apply the modifiers, so it does not get to see them
    this.conditionals[key] = { enabled: conditional.default, conditional: { id: key, name: label, modifiers: [] } };
  }
  if (entries.length) this._refreshAttackBonuses();
  return result;
}

/**
 * Totals shown in the dialog. The system adds up its own conditionals regardless of their type.
 *
 * @this {ActionDialog}
 */
export function calculateAttackBonuses(wrapped, attacks, fullAttack, ...args) {
  // The system counts sources from conditionals by itself
  const result = withoutBreakdown(() => wrapped(attacks, fullAttack, ...args));
  const { action, actionUse, shared } = this;
  const state = getState(actionUse);

  const ownIds = [...action.conditionals.keys()].filter((id) => this.conditionals[id]?.enabled);
  const own = getOwnEntries(action, ownIds, shared.rollData.item);
  const granted = state.entries.filter(({ key }) => this.conditionals[key]?.enabled);
  const relevant = [...own, ...granted].some((e) => e.modifiers.some((m) => ["attack", "enhancement"].includes(m.target)));
  const babDifference = getBabDifference(state);
  if (babDifference) for (const attack of attacks) attack.bonus += babDifference;
  if (!relevant) return result;

  state.sequence = getSequence(shared.attacks, state.granted);
  const enhancement = shared.overrides.enhancement ?? shared.baseline.enhancement;

  for (const attack of attacks) {
    const rollData = { ...shared.rollData, fullAttack: Number(fullAttack), attackCount: attack.index };
    const pick = (entries, target) => select(entries, target, state, { attack });
    const changes = (entries, target) => pick(entries, target).flatMap((entry) => toChanges(entry, rollData));

    const enhancementBonus = getMinimum(changes(granted, "enhancement"))
      + changes(own, "enhancement").reduce((sum, { value }) => sum + minimize(value), 0);

    const before = getCoreChanges(action, enhancement);
    const after = [...getCoreChanges(action, enhancement + enhancementBonus), ...changes(granted, "attack")];
    let counted = 0;
    if (stacksOwn()) {
      for (const { modifiers } of pick(own, "attack")) {
        for (const { formula } of modifiers) counted += minimize(formula, rollData);
      }
      after.push(...changes(own, "attack"));
    }
    attack.bonus += getMinimum(after) - getMinimum(before) - counted;
  }

  return result;
}

/** Changes the system itself applies to attack rolls. */
export function getCoreChanges(action, enhancement) {
  const changes = action.attackSources.filter((change) => {
    change.safeEvaluate(action.actor);
    return change.operator !== "set";
  });
  const enhancements = [];
  if (MASTERWORK_TYPES.has(action.actionType) && action.item.system.masterwork) enhancements.push(1);
  if (enhancement > 0) enhancements.push(enhancement);
  for (const value of enhancements) {
    const change = createChange(String(value), "enh", "");
    change.evaluate({});
    changes.push(change);
  }
  return changes;
}

/* ----- Use ----- */

/** @this {ActionUse} */
export function applyConfig(wrapped, ...args) {
  const { shared } = this;
  const state = getState(this);
  // Missing if there was no dialog
  const choices = shared.config.conditionals;
  state.active = new Set(state.entries.map(({ key }) => key).filter((key) => choices?.[key] ?? state.active.has(key)));
  state.enabled = state.entries.filter(({ key, modifiers }) => {
    if (!state.active.has(key)) return false;
    // Extra attacks have no influence on a single attack
    return shared.config.fullAttack !== false || modifiers.some(({ target }) => target !== "extraAttack");
  });
  state.sequence = getSequence(shared.attacks, state.granted);
  updateBab(state);
  warnAboutOverrides(state);

  const result = wrapped(...args);

  // The system looks up all of these on the action
  const keys = new Set(state.entries.map(({ key }) => key));
  shared.conditionals = shared.conditionals.filter((id) => !keys.has(id));
  return result;
}

/** @this {ActionUse} */
export async function handleConditionals(wrapped, ...args) {
  await wrapped(...args);

  const { shared, action } = this;
  const { rollData, conditionalPartsCommon: parts } = shared;
  const state = getState(this);

  const own = getOwnEntries(action, shared.conditionals ?? [], rollData.item);
  mergeOwnDamage(action, own, parts);
  if (stacksOwn()) state.own = takeOverAttackBonuses(own, parts);

  // Caster level comes first, as the others may refer to it
  for (const target of ["cl", "size", "enhancement", "dc", "charges"]) {
    const entries = select(state.enabled, target, state);
    if (target === "size") setSize(byMode(entries, true), rollData);
    const changes = byMode(entries, false).flatMap((entry) => toChanges(entry, rollData));
    const total = await rollTotal(changes);
    if (!total) continue;
    switch (target) {
      case "cl":
        rollData.cl += total;
        break;
      case "size":
        rollData.size += total;
        if (rollData.item) rollData.item.size += total;
        break;
      case "enhancement":
        (parts.enhancement ??= []).push(total);
        break;
      case "dc":
        rollData.dcBonus += total;
        break;
      case "charges":
        rollData.chargeCostBonus += total;
        break;
    }
  }

  state.critMultBonus = rollData.critMultBonus ?? 0;
}

/** Replace the size used by damage formulas. */
function setSize(entries, rollData) {
  const value = getOverride(entries, rollData);
  if (value === undefined) return;
  const size = Math.clamp(Math.floor(minimize(value)), 0, pf1.utils.Size.max);
  rollData.size = size;
  if (rollData.item) rollData.item.size = size;
}

/** Add damage of the same type as the action's first damage part to it instead of listing it separately. */
function mergeOwnDamage(action, own, parts) {
  const primary = action.damage.parts?.[0]?.types;
  if (!primary) return;
  for (const { name, modifiers } of own) {
    for (const { target, partID, formula, damageType } of modifiers) {
      if (target !== "damage" || !isSameType(damageType, primary)) continue;
      const part = parts[partID]?.find((p) => !p[2] && p[0] === formula && p[1] === damageType);
      if (!part) continue;
      if (!/\[.*\]/.test(formula)) part[0] = `(${formula})[${pf1.utils.formula.safeFlair(name)}]`;
      part[2] = true;
    }
  }
}

/**
 * The system adds attack bonuses to the formula without considering their type. Remove them, so that they can be added
 * as changes instead.
 */
function takeOverAttackBonuses(own, parts) {
  const entries = own
    .map((entry) => ({
      ...entry,
      // Those which are missing had an invalid formula and the user has been warned already
      modifiers: entry.modifiers.filter((m) => m.target === "attack" && parts[m.partID]),
    }))
    .filter(({ modifiers }) => modifiers.length);
  for (const { modifiers } of entries) for (const { partID } of modifiers) delete parts[partID];
  return entries;
}

/**
 * Called once for each attack before it is rolled.
 *
 * @this {ActionUse}
 */
export function getConditionalParts(wrapped, attack, ...args) {
  const state = getState(this);
  state.attack = attack;

  const { rollData } = this.shared;
  const changes = select(state.enabled, "critMult", state, { attack })
    .flatMap((entry) => toChanges(entry, rollData));
  rollData.critMultBonus = state.critMultBonus + getMinimum(changes);

  return wrapped(attack, ...args);
}

/** @this {ActionUse} */
export async function addAttacks(wrapped, ...args) {
  const state = getState(this);
  try {
    return await wrapped(...args);
  }
  finally {
    state.attack = null;
    this.shared.rollData.critMultBonus = state.critMultBonus;
  }
}

/** @this {ChatAttack} */
export async function addAttack(wrapped, options, ...args) {
  const state = states.get(this.actionUse?.shared);
  if (!state) return wrapped(options, ...args);

  // Confirmation is rolled within the attack
  const previous = state.critical;
  state.critical = options?.critical === true;

  // Dice entered by the user win. The confirmation is rolled within the attack, so it has the same dice.
  const { config } = state.actionUse.shared;
  const { dice } = config;
  if (!dice) config.dice = getFortuneDice(getFortune(state)) ?? dice;
  try {
    return await wrapped(options, ...args);
  }
  finally {
    state.critical = previous;
    config.dice = dice;
  }
}

/** Which of fortune and misfortune apply to the attack being rolled. */
function getFortune(state) {
  const targets = ["fortune", "misfortune"];
  return new Set(targets.filter((target) => select(state.enabled, target, state, { attack: state.attack }).length));
}

/** Add typed attack bonuses, and apply BAB and threat range. */
function onAttack(action, _config, rollOptions, { rollData, changes, options }) {
  const state = states.get(options?.shared);
  if (!state) return;
  const { attack } = state;
  // Whatever applies to the attack applies to its confirmation too
  const critical = state.critical ? ["normal", "crit"] : ["normal"];
  const entries = select([...state.own, ...state.enabled], "attack", state, { attack, critical });
  changes.push(...entries.flatMap((entry) => toChanges(entry, rollData)));

  if (getBabDifference(state)) replaceBab(changes, rollData.bab);
  // The threat range of broken weapons is fixed, and it has no meaning for the confirmation
  if (!state.critical && !action.item.system.isBroken) extendThreatRange(state, rollOptions, rollData);
}

function replaceBab(changes, value) {
  const change = new pf1.models.components.MetaChange({
    _id: BAB_CHANGE_ID,
    formula: String(value),
    operator: "add",
    target: "~attackCore",
    type: "untypedPerm",
    flavor: _loc("PF1.BAB.Label"),
    builtIn: true,
  });
  const index = changes.findIndex(({ _id }) => _id === BAB_CHANGE_ID);
  // The system leaves it out if it is zero
  if (index < 0) changes.unshift(change);
  else changes[index] = change;
}

function extendThreatRange(state, rollOptions, rollData) {
  const { critical } = rollOptions;
  if (!Number.isFinite(critical)) return;
  const data = { ...rollData, threat: 21 - critical };
  const changes = select(state.enabled, "critRange", state, { attack: state.attack })
    .flatMap((entry) => toChanges(entry, data));
  // A natural 1 always misses
  if (changes.length) rollOptions.critical = Math.clamp(critical - Math.floor(getMinimum(changes)), 2, 20);
}

/* ----- Damage ----- */

/** Several multipliers are added up, so two doublings make a tripling. Reductions are applied one after another. */
function combineMultipliers(values) {
  const boosts = values.filter((value) => value > 1).reduce((total, value) => total + value - 1, 1);
  return values.filter((value) => value < 1).reduce((total, value) => total * value, boosts);
}

/** @returns {{ base: number, all: number }} */
function getMultipliers(state, rollData) {
  const base = [];
  const all = [];
  for (const entry of select(state.enabled, "damageMult", state)) {
    for (const modifier of entry.modifiers) {
      const change = toChange(entry, modifier, rollData);
      if (!change) continue;
      const value = Math.max(0, minimize(change.value));
      base.push(value);
      if (modifier.subTarget !== DICE) all.push(value);
    }
  }
  return { base: combineMultipliers(base), all: combineMultipliers(all) };
}

/**
 * Multipliers do not apply to critical damage, as it is rolled separately and added to the normal damage.
 *
 * @this {ChatAttack}
 */
export async function addDamage(wrapped, options = {}, ...args) {
  const state = states.get(this.actionUse?.shared);
  if (!state || options.critical || !this.action.damage.parts?.length) return wrapped(options, ...args);

  const { base, all } = getMultipliers(state, this.rollData);
  if (base === 1 && all === 1) return wrapped(options, ...args);

  const multiplier = { base, all, extraParts: [], fixed: [] };
  if (all !== 1) {
    // The system adds these after the hook
    multiplier.extraParts = options.extraParts ?? [];
    options = { ...options, extraParts: [] };
    const nonCrit = options.conditionalParts?.["damage.nonCrit"] ?? [];
    multiplier.fixed = nonCrit.filter(([, , isExtra]) => isExtra).map(([formula]) => formula);
  }
  state.multiplier = multiplier;
  try {
    return await wrapped(options, ...args);
  }
  finally {
    state.multiplier = null;
  }
}

const multiply = (formula, multiplier) => (multiplier === 1 ? formula : `floor((${formula}) * ${multiplier})`);

/** Intentionally matches "0" and "" */
const isEmpty = (formula) => formula == 0;

/**
 * @param {Action} action
 * @param {DamageMultiplier} multiplier
 * @param {object} context - Parameters of the damage hook
 * @param {Set<Change>} fixedChanges - Changes that are not multiplied
 */
function multiplyDamage(action, { base, all, extraParts, fixed }, { rollData, parts, changes }, fixedChanges) {
  const count = action.damage.parts.length;
  for (const [index, part] of parts.entries()) {
    // Damage that is not multiplied on a critical hit is not multiplied here either
    if (part.type !== "normal" || isEmpty(part.base) || (index === 0 && all !== 1)) continue;
    part.base = multiply(part.base, index < count ? base : all);
  }
  if (all === 1) return;

  // Everything in the first part is multiplied together, so that it is rounded only once
  const [first] = parts;
  const multiplied = [...first.extra];
  const rest = [];
  for (const formula of fixed) {
    const index = multiplied.lastIndexOf(formula);
    if (index >= 0) rest.push(...multiplied.splice(index, 1));
  }

  const effective = changes.filter((change) => {
    change.safeEvaluate(action.actor);
    return change.operator !== "set";
  });
  for (const change of pf1.utils.changes.getHighestChanges(effective)) {
    const target = fixedChanges.has(change) ? rest : multiplied;
    target.push(`(${change.value})[${pf1.utils.formula.safeFlair(change.flavor)}]`);
  }
  changes.length = 0;

  // The roll data is a copy for this roll, and without the ability the system does not add its modifier
  const { ability } = rollData.action;
  const modifier = rollData.abilities?.[ability.damage]?.mod;
  if (modifier !== undefined) {
    const value = Math.min(ability.max ?? Infinity, modifier);
    rollData.ablDamage = modifier < 0 ? value : Math.floor(value * rollData.ablMult);
    multiplied.push(`@ablDamage[${pf1.config.abilities[ability.damage]}]`);
  }
  ability.damage = "";

  multiplied.push(...extraParts.filter((formula) => !isEmpty(formula)));
  if (base === all || isEmpty(first.base)) {
    first.base = multiply([first.base, ...multiplied].filter((formula) => !isEmpty(formula)).join(" + ") || "0", all);
  }
  else {
    const bonus = multiplied.length ? ` + (${multiplied.join(" + ")}) * ${all}` : "";
    first.base = `floor((${first.base}) * ${base}${bonus})`;
  }
  first.extra = rest;
}

/** Add damage bonuses, replace the damage of the action and multiply everything. */
function onDamage(action, options, context) {
  const { rollData, parts, changes } = context;
  const state = states.get(options?.shared);
  if (!state || !parts.length) return;
  const { attack, multiplier } = state;
  if (action.damage.parts?.length) {
    parts[0].base = String(getOverride(select(state.enabled, "damageBase", state), rollData) ?? parts[0].base);
  }

  const critical = rollData.critCount > 0 ? ["normal", "crit"] : ["normal", "nonCrit"];
  const entries = select(state.enabled, "damage", state, { attack, critical });

  /** Damage of other types than the first damage part */
  const separate = new Map();
  /** Changes that are not multiplied */
  const fixed = new Set();
  for (const entry of entries) {
    for (const modifier of entry.modifiers) {
      const change = toChange(entry, modifier, rollData);
      if (!change) continue;
      if (modifier.critical === "nonCrit") fixed.add(change);
      const { damageType } = modifier;
      if (action.isHealing || !damageType.size || isSameType(damageType, parts[0].damageType)) {
        changes.push(change);
        continue;
      }
      const key = [...damageType].sort().join(";");
      if (!separate.has(key)) separate.set(key, { damageType, changes: [] });
      separate.get(key).changes.push(change);
    }
  }

  if (multiplier) multiplyDamage(action, multiplier, context, fixed);

  for (const { damageType, changes } of separate.values()) {
    const formulas = pf1.utils.changes.getHighestChanges(changes).map((c) => {
      const formula = `(${c.value})[${c.flavor}]`;
      return fixed.has(c) ? formula : multiply(formula, multiplier?.all ?? 1);
    });
    if (!formulas.length) continue;
    const existing = parts.slice(1).find((part) => isSameType(part.damageType, damageType));
    if (existing) existing.base = [existing.base, ...formulas].filter(Boolean).join(" + ");
    else parts.push({ base: formulas.join(" + "), extra: [], damageType, type: "normal" });
  }
}

/** @returns {boolean} - Whether the damage types are equal. No types are only equal to no types. */
export function isSameType(a, b) {
  const [first, second] = [new Set(a ?? []), new Set(b ?? [])];
  return first.size === second.size && first.isSubsetOf(second);
}

export function registerHooks() {
  Hooks.on("pf1.action.attack.configure", onAttack);
  Hooks.on("pf1.action.damage.configure", onDamage);
}

/* ----- Chat card ----- */

/** @this {ActionUse} */
export function addPropertyLabels(wrapped, ...args) {
  const properties = wrapped(...args);
  properties.push(...getState(this).enabled.map(({ name }) => name));
  return properties;
}

/** @this {ActionUse} */
export async function addFootnotes(wrapped, ...args) {
  await wrapped(...args);
  const { shared } = this;
  const notes = getState(this).enabled
    .filter(({ conditional }) => conditional.notePosition !== "effect")
    .flatMap((entry) => toNotes(entry, shared.rollData));
  if (!notes.length) return;
  await enrichNotes({ notes });
  (shared.templateData.footnotes ??= []).push(...notes);
}

/** @this {ChatAttack} */
export async function addEffectNotes(wrapped, ...args) {
  await wrapped(...args);
  const state = states.get(this.actionUse?.shared);
  if (!state) return;
  const { shared } = this.actionUse;
  const attack = shared.attacks.find(({ chatAttack }) => chatAttack === this) ?? null;

  const notes = state.enabled
    .filter(({ key, conditional, modifiers }) => {
      if (conditional.notePosition !== "effect") return false;
      // Leave out attacks the conditional has no influence on
      return modifiers.some(({ target, subTarget }) => {
        if (target === "extraAttack") return matchesAttack(GRANTED, key, attack, state);
        return !ATTACK_TARGETS.has(target) || matchesAttack(subTarget, key, attack, state);
      });
    })
    .flatMap((entry) => toNotes(entry, shared.rollData));
  if (!notes.length) return;
  await enrichNotes({ notes });
  this.effectNotes.push(...notes);
}
