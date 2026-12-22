/** Attack and damage bonuses shown on actor sheets, which include conditionals that are on by default. */
import { getBab, getCoreChanges, getOwnEntries, isSameType, select, stacksOwn } from "./action.mjs";
import { collect } from "./collect.mjs";
import { createChange, minimize, toChange } from "./resolve.mjs";

/** The system uses IDs with this prefix for conditionals of the action. */
const ID_PREFIX = "conditional.";

/** Set while the system asks for sources to calculate something the module corrects by itself. */
let suspended = false;

/**
 * @template T
 * @param {() => T} callback
 * @returns {T}
 */
export function withoutBreakdown(callback) {
  const previous = suspended;
  suspended = true;
  try {
    return callback();
  }
  finally {
    suspended = previous;
  }
}

/** Conditionals of other items that apply to an action by default. */
function getGranted(action, rollData) {
  return collect(action.actor, { action }, rollData).filter(({ conditional }) => conditional.default);
}

function getOwn(action, source) {
  const ids = [...action.conditionals].filter((c) => c.default).map((c) => c.id);
  return getOwnEntries(action, ids, source);
}

/**
 * Changes for the modifiers with a target, and the entry each is from.
 *
 * @returns {Map<pf1.models.components.Change, import("./collect.mjs").Entry>}
 */
function getChanges(entries, rollData) {
  const changes = new Map();
  for (const entry of entries) {
    for (const modifier of entry.modifiers) {
      const change = toChange(entry, modifier, rollData);
      if (change?.value) changes.set(change, { ...entry, modifier });
    }
  }
  return changes;
}

/**
 * Compare which changes are in effect with and without conditionals.
 *
 * @param {pf1.models.components.Change[]} before - Changes without conditionals
 * @param {pf1.models.components.Change[]} after - The same with a modified enhancement bonus
 * @param {pf1.models.components.Change[]} conditional - Changes from conditionals
 * @returns {{ removed: Change[], added: Change[] }}
 */
function compare(before, after, conditional) {
  const { getHighestChanges } = pf1.utils.changes;
  const isSame = (a) => (b) => a === b || (a.type === b.type && a.value === b.value && a.flavor === b.flavor);
  const old = getHighestChanges(before);
  const current = getHighestChanges([...after, ...conditional]);
  return {
    removed: old.filter((change) => !current.some(isSame(change))),
    added: current.filter((change) => conditional.includes(change) || !old.some(isSame(change))),
  };
}

/** Bonus to the enhancement bonus, and the names of the conditionals granting it. */
function getEnhancement(entries, rollData, action) {
  const changes = getChanges(select(entries, "enhancement", { actionUse: { action } }), rollData);
  const highest = pf1.utils.changes.getHighestChanges([...changes.keys()]);
  return {
    bonus: highest.reduce((sum, { value }) => sum + minimize(value), 0),
    names: highest.map((change) => changes.get(change).label).join(", "),
  };
}

const removeFirst = (array, callback) => {
  const index = array.findIndex(callback);
  if (index >= 0) array.splice(index, 1);
};

const getTypeLabel = (type) => _loc(pf1.config.bonusTypes[type] ?? type);

/** @this {ItemPF} */
export function getAttackSources(wrapped, actionId, options, ...args) {
  const sources = wrapped(actionId, options, ...args);
  const action = this.actions.get(actionId ?? this.defaultAction?.id);
  if (suspended || !this.actor || !action?.hasAttack) return sources;

  const granted = getGranted(action, options?.rollData);
  const own = stacksOwn()
    ? getOwn(action).map((entry) => ({
        ...entry,
        modifiers: entry.modifiers.filter(
          (m) => m.target === "attack" && m.subTarget === "allAttack" && m.critical === "normal",
        ),
      }))
    : [];
  if (!granted.length && !own.some(({ modifiers }) => modifiers.length)) return sources;

  const rollData = options?.rollData ?? action.getRollData();
  const grantedChanges = getChanges(select(granted, "attack", { actionUse: { action } }), rollData);
  const ownChanges = getChanges(own, rollData);
  const enhancement = action.enhancementBonus ?? 0;
  const { bonus, names } = getEnhancement(granted, rollData, action);

  const before = getCoreChanges(action, enhancement);
  const after = bonus ? getCoreChanges(action, enhancement + bonus) : before;
  const { removed, added } = compare(before, after, [...grantedChanges.keys(), ...ownChanges.keys()]);

  for (const { type, value } of removed) {
    removeFirst(sources, (s) => !s.id?.startsWith(ID_PREFIX) && s.modifier === type && s.value === value);
  }
  for (const [{ value }, { key }] of ownChanges) {
    if (added.some((change) => ownChanges.get(change)?.key === key && change.value === value)) continue;
    removeFirst(sources, (s) => s.id === ID_PREFIX + key && s.value === value);
  }
  for (const change of added) {
    if (ownChanges.has(change)) continue; // Already listed by the system
    const { value, type } = change;
    const entry = grantedChanges.get(change);
    sources.push({
      value,
      name: entry?.label ?? `${_loc("PF1.Enhancement.Bonus")} (${names})`,
      modifier: type,
      typeLabel: getTypeLabel(type),
      sort: entry ? -5_000 : -300,
      id: entry ? ID_PREFIX + entry.key : "enhancement",
      builtIn: false,
    });
  }

  const babEntries = select(granted, "bab", { actionUse: { action } });
  if (babEntries.length) {
    const { bab } = action.getRollData();
    const value = getBab(babEntries, bab) - bab;
    if (value) {
      sources.push({
        value,
        name: `${_loc("PF1.BAB.Label")} (${babEntries.map(({ label }) => label).join(", ")})`,
        modifier: "untypedPerm",
        typeLabel: getTypeLabel("untypedPerm"),
        sort: -5_000,
        id: `${ID_PREFIX}bab`,
        builtIn: false,
      });
    }
  }
  return sources.sort((a, b) => b.sort - a.sort);
}

/** @this {Action} */
export function allDamageSources(wrapped, ...args) {
  const sources = wrapped(...args);
  if (suspended || !this.actor || !this.hasDamage) return sources;

  const granted = getGranted(this);
  // The system prepares lines for these, but then loses them when applying stacking rules
  const own = sources.some((s) => s.isConditional)
    ? []
    : getOwn(this).map((entry) => ({
        ...entry,
        modifiers: entry.modifiers.filter(
          (m) => m.target === "damage" && m.subTarget === "allDamage" && m.critical !== "crit",
        ),
      }));
  if (!granted.length && !own.some(({ modifiers }) => modifiers.length)) return sources;

  const rollData = this.getRollData();
  const primary = this.damage.parts?.[0]?.types;
  const options = { critical: ["normal", "nonCrit"] };
  const grantedChanges = getChanges(select(granted, "damage", { actionUse: { action: this } }, options), rollData);
  const { bonus, names: enhancers } = getEnhancement(granted, rollData, this);

  // Stacking rules apply to each type of damage separately
  const merged = [];
  const separate = new Map();
  for (const [change, { modifier }] of grantedChanges) {
    const { damageType } = modifier;
    if (this.isHealing || !damageType.size || isSameType(damageType, primary)) {
      merged.push(change);
      continue;
    }
    const key = [...damageType].sort().join(";");
    if (!separate.has(key)) separate.set(key, []);
    separate.get(key).push(change);
  }

  const getCore = (enhancement) => {
    const changes = [...this.damageSources];
    if (enhancement > 0) {
      const change = createChange(String(enhancement), "enh", _loc("PF1.Enhancement.Bonus"));
      change.evaluate({});
      changes.push(change);
    }
    return changes;
  };
  const enhancement = this.enhancementBonus ?? 0;
  const { removed, added } = compare(getCore(enhancement), getCore(enhancement + bonus), merged);
  for (const { type, value } of removed) removeFirst(sources, (s) => s.type === type && s.value === value);

  const { getHighestChanges } = pf1.utils.changes;
  const ownChanges = getChanges(own, rollData);
  const conditional = [...added, ...[...separate.values()].flatMap((group) => getHighestChanges(group)), ...ownChanges.keys()];
  for (const change of conditional) {
    const { value, type } = change;
    const entry = grantedChanges.get(change) ?? ownChanges.get(change);
    const damageTypes = [...(entry?.modifier.damageType ?? [])];
    const names = damageTypes.map((id) => pf1.registry.damageTypes.get(id)?.name ?? id);
    sources.push({
      flavor: entry?.label ?? `${_loc("PF1.Enhancement.Bonus")} (${enhancers})`,
      value,
      type,
      typeLabel: names.length ? pf1.utils.i18n.join(names) : getTypeLabel(type),
      formula: String(value),
      isConditional: !!entry,
      damageTypes: damageTypes.length ? new Set(damageTypes) : null,
    });
  }
  return sources;
}

/**
 * Show conditionals in a group of their own.
 *
 * @this {ActorSheetPF}
 */
export async function getTooltipContext(wrapped, id, context, ...args) {
  const result = await wrapped(id, context, ...args);
  const conditionals = [];
  const isConditional = (source) => source.isConditional || !!source.id?.startsWith?.(ID_PREFIX);
  for (const group of context.sources ?? []) {
    const found = group.sources?.filter(isConditional) ?? [];
    if (!found.length) continue;
    group.sources = group.sources.filter((source) => !isConditional(source));
    conditionals.push(...found);
  }
  if (conditionals.length) context.sources.push({ label: _loc("PF1.Conditionals.many"), sources: conditionals });
  return result;
}
