/**
 * @typedef {object} RollContext - Either a d20 roll or an action
 * @property {string} [target] - Key of {@link TARGETS}
 * @property {string} [id] - Skill, save, ability or spellcasting profile
 * @property {string} [ability] - Ability of the rolled skill
 * @property {pf1.models.components.Action} [action]
 */

/** Prefix of skill sub-targets covering all skills of an ability. */
const ABILITY_PREFIX = "ability:";

/** Prefix of sub-targets for the nth base, iterative or formula attack. */
export const SEQUENCE_PREFIX = "seq:";

/** Prefix of sub-targets for manually added attacks, followed by their name. */
export const MANUAL_PREFIX = "manual:";

/** Sub-target for the attacks added by the same conditional. */
export const GRANTED = "granted";

/** Sub-target of fortune for attack rolls but not d20 rolls. */
export const ALL_ATTACKS = "attack";
/** Sub-target of values that are replaced instead of being added to. */
export const SET = "set";
/** Sub-target of multipliers for the formulas of the action only. */
export const DICE = "dice";

/** Prefix of sub-targets of fortune for d20 rolls, followed by a target and optionally its sub-target. */
const ROLL_PREFIX = "roll:";

const SEQUENCE_LENGTH = 8;

const labels = (entries) => Object.fromEntries(Object.entries(entries).map(([k, v]) => [k, v.label ?? v]));

/**
 * What modifiers can apply to. `options` returns the sub-targets besides "all". Targets with `action` apply to actions
 * for which it returns true, those with `d20` or without `action` to d20 rolls.
 *
 * @type {Record<string, {
 *   label: string,
 *   options?: (item: Item | null) => Record<string, string | { label: string, group: string }>,
 *   action?: (action: pf1.models.components.Action, subTarget: string) => boolean,
 *   d20?: boolean,
 *   formula?: boolean - False if there is nothing to enter. Defaults to true.
 *   typed?: boolean - False if the bonus type has no meaning. Defaults to true.
 * }>}
 */
export const TARGETS = {
  attack: { label: "PF1C.Target.attack", options: getAttackOptions, action: (a) => a.hasAttack },
  damage: {
    label: "PF1C.Target.damage",
    options: (item) => getAttackOptions(item, { manyshot: true }),
    action: (a) => a.hasDamage,
  },
  critMult: {
    label: "PF1.Critical.Multiplier",
    options: (item) => getAttackOptions(item, { manyshot: true }),
    action: (a) => a.hasAttack && a.critMult !== null,
  },
  critRange: {
    label: "PF1.Critical.Range",
    options: getAttackOptions,
    action: (a) => a.hasAttack && a.critMult !== null,
  },
  bab: { label: "PF1.BAB.Label", options: getOverrideOptions, action: (a) => a.hasAttack },
  damageBase: { label: "PF1C.Target.damageBase", action: hasBaseDamage, typed: false },
  damageMult: {
    label: "PF1C.Target.damageMult",
    options: () => ({ all: "PF1C.Multiply.all", [DICE]: "PF1C.Multiply.dice" }),
    action: hasBaseDamage,
    typed: false,
  },
  enhancement: { label: "PF1.Enhancement.Bonus", action: (a) => a.hasAttack || a.hasDamage },
  size: { label: "PF1C.Target.size", options: getOverrideOptions, action: (a) => a.hasDamage },
  dc: { label: "PF1C.Target.dc", action: (a) => a.hasSave },
  cl: { label: "PF1C.Target.cl", action: (a) => a.item.type === "spell" },
  charges: { label: "PF1.Charge.Cost", action: (a) => a.isCharged },
  extraAttack: { label: "PF1.ExtraAttacks.Label", action: (a) => a.hasAttack, typed: false },
  // Actions which do not use up ammunition are left alone
  ammo: { label: "PF1C.Target.ammo", action: (a) => a.hasAttack && !!a.ammo?.type && a.ammo.cost > 0, typed: false },
  fortune: { label: "PF1C.Target.fortune", ...getFortuneConfig() },
  misfortune: { label: "PF1C.Target.misfortune", ...getFortuneConfig() },
  skill: { label: "PF1C.Target.skill", options: getSkillOptions },
  save: {
    label: "PF1C.Target.save",
    options: () => {
      const { fort, ref, will } = labels(pf1.config.savingThrows);
      return { fort, ref, will };
    },
  },
  abilityCheck: { label: "PF1C.Target.abilityCheck", options: () => ({ ...pf1.config.abilities }) },
  init: { label: "PF1C.Target.init" },
  babCheck: { label: "PF1C.Target.babCheck" },
  clCheck: { label: "PF1C.Target.clCheck", options: getProfileOptions },
  concentration: { label: "PF1C.Target.concentration", options: getProfileOptions },
};

/** Choices for when a modifier applies in relation to critical hits. */
export const CRITICAL = {
  attack: { normal: "PF1C.Critical.attack.normal", crit: "PF1C.Critical.attack.crit" },
  damage: {
    normal: "PF1C.Critical.damage.normal",
    nonCrit: "PF1C.Critical.damage.nonCrit",
    crit: "PF1C.Critical.damage.crit",
  },
};

/** Fortune and misfortune apply to attack rolls and d20 rolls, but not to anything else an action does. */
function getFortuneConfig() {
  return {
    options: getFortuneOptions,
    action: (action, subTarget) => action.hasAttack && !subTarget.startsWith(ROLL_PREFIX),
    d20: true,
    formula: false,
    typed: false,
  };
}

/** Values that can be replaced instead of being added to. */
function getOverrideOptions() {
  return { all: "PF1C.Override.add", [SET]: "PF1C.Override.set" };
}

function hasBaseDamage(action) {
  return action.hasDamage && action.damage.parts?.length > 0;
}

/** Does the bonus type of a modifier have a meaning? */
export const isTyped = ({ target, subTarget }) => TARGETS[target]?.typed !== false && subTarget !== SET;

/** Is the target one that changes how the d20 is rolled, instead of having a value? */
export const isFortune = (target) => target === "fortune" || target === "misfortune";

function getAttackOptions(item, { manyshot = false } = {}) {
  const options = {};
  const sequential = _loc("PF1C.Group.Sequential");
  for (let i = 0; i < SEQUENCE_LENGTH; i++) {
    options[SEQUENCE_PREFIX + i] = { label: _loc("PF1C.AttackNumber", { number: i + 1 }), group: sequential };
  }
  const group = _loc("PF1C.Group.Specific");
  for (const id of ["haste", "rapidShot", ...(manyshot ? ["manyshot"] : [])]) {
    options[id] = { label: _loc(`PF1.ChangeFlags.${id}`), group };
  }
  options[GRANTED] = { label: _loc("PF1C.GrantedAttacks"), group };
  for (const action of item?.actions ?? []) {
    for (const { name } of action.extraAttacks?.manual ?? []) {
      if (name) options[MANUAL_PREFIX + name] = { label: name, group };
    }
  }
  return options;
}

/** Attack rolls, and each d20 roll with its own sub-targets. */
function getFortuneOptions(item) {
  const options = { [ALL_ATTACKS]: _loc("PF1C.AllAttacks"), ...getAttackOptions(item) };
  for (const [target, config] of Object.entries(TARGETS)) {
    if (config.action) continue;
    const group = _loc(config.label);
    const choices = Object.entries(config.options?.(item) ?? {});
    options[ROLL_PREFIX + target] = { label: choices.length ? `${group}: ${_loc("PF1.All")}` : group, group };
    for (const [id, option] of choices) {
      options[`${ROLL_PREFIX}${target}:${id}`] = { label: _loc(option.label ?? option), group };
    }
  }
  return options;
}

function getSkillOptions(item) {
  const abilities = {};
  for (const [id, label] of Object.entries(pf1.config.abilities)) {
    abilities[ABILITY_PREFIX + id] = _loc("PF1C.AbilitySkills", { ability: label });
  }

  const skills = {};
  for (const [id, skill] of Object.entries(pf1.utils.packs.skills ?? {})) skills[id] = skill.fullName || skill.label || id;
  for (const { system } of item?.actor?.itemTypes.skill ?? []) skills[system.fullIdentifier] = system.fullName;
  const sorted = Object.entries(skills).sort(([, a], [, b]) => a.localeCompare(b, game.i18n.lang));

  return { ...abilities, ...Object.fromEntries(sorted) };
}

function getProfileOptions(item) {
  return Object.fromEntries((item?.actor?.itemTypes.spellcasting ?? []).map((i) => [i.system.identifier, i.name]));
}

/**
 * @param {string} target
 * @param {Item | null} item
 * @param {string} [current] - Selected value, kept available even if it is no longer available
 * @returns {Record<string, string | { label: string, group: string }> | null} - Choices, or null if the target has no sub-targets
 */
export function getSubTargets(target, item, current) {
  const options = TARGETS[target]?.options?.(item);
  if (!options) return null;
  const result = { all: _loc("PF1.All"), ...options };
  if (current && !(current in result)) result[current] = current.replace(MANUAL_PREFIX, "");
  return result;
}

/**
 * Does a modifier apply to a roll? For actions, sub-targets are not considered, as they differ for each attack.
 *
 * @param {object} modifier
 * @param {RollContext} context
 * @returns {boolean}
 */
export function matches({ target, subTarget }, context) {
  if (context.action) return !!TARGETS[target]?.action?.(context.action, subTarget);
  if (TARGETS[target]?.d20) {
    if (subTarget === "all") return true;
    if (!subTarget.startsWith(ROLL_PREFIX)) return false;
    const [rollTarget, ...rest] = subTarget.slice(ROLL_PREFIX.length).split(":");
    return matches({ target: rollTarget, subTarget: rest.join(":") }, context);
  }
  if (!target || target !== context.target) return false;
  if (!TARGETS[target].options || !subTarget || subTarget === "all") return true;
  if (target === "skill") {
    if (subTarget.startsWith(ABILITY_PREFIX)) return subTarget.slice(ABILITY_PREFIX.length) === context.ability;
    // Skills with subskills cover all of them
    return context.id === subTarget || context.id.startsWith(`${subTarget}.`);
  }
  return context.id === subTarget;
}

/**
 * @param {object} modifier
 * @param {Item | null} item
 * @returns {string} - Human readable summary
 */
export function describe({ formula, target, subTarget, type, damageType }, item) {
  if (!(target in TARGETS)) return _loc("PF1C.NoTarget");
  let label = _loc(TARGETS[target].label);
  if (subTarget && subTarget !== "all") {
    const option = getSubTargets(target, item, subTarget)?.[subTarget];
    // The group tells which roll it is
    const name = option?.label ?? option;
    const isRoll = subTarget.startsWith(ROLL_PREFIX) && option.group && !name.startsWith(option.group);
    if (name) label += ` (${isRoll ? `${option.group}: ` : ""}${_loc(name)})`;
  }
  if (TARGETS[target].formula === false) return label;
  if (!isTyped({ target, subTarget })) return `${label}: ${formula || "0"}`;
  let result = `${label}: ${formula || "0"} ${_loc(pf1.config.bonusTypes[type] ?? type)}`;
  if (target === "damage" && damageType.size) {
    result += `, ${[...damageType].map((id) => pf1.registry.damageTypes.get(id)?.name ?? id).join(", ")}`;
  }
  return result;
}
