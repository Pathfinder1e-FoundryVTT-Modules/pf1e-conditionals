import { MODULE_ID } from "./constants.mjs";
import { getConditionals } from "./model.mjs";
import { passesFilters } from "./filters.mjs";
import { matches } from "./targets.mjs";

/**
 * Conditional offered on a roll.
 *
 * @typedef {object} Entry
 * @property {string} key - Unique within the roll. Contains no dots, as it is used in form field names.
 * @property {string} label
 * @property {string} name
 * @property {Item} item - Granting item
 * @property {import("./model.mjs").Conditional} conditional
 * @property {object[]} modifiers - Modifiers applying to the roll
 * @property {object} source - Roll data of the granting item, available as `@source`
 * @property {object} rollData - Roll data when the conditional was collected
 */

/**
 * @param {Actor} actor
 * @returns {Item[]} - Active items which can grant conditionals to the actor.
 */
function getSourceItems(actor) {
  const items = actor.items.filter((item) => item.isActive);

  const environment = game.modules.get("pf1-environmental-effects");
  if (environment?.active) items.push(...(environment.api?.getEffectItems?.(actor) ?? []));

  Hooks.callAll(`${MODULE_ID}.collectSources`, actor, items);
  return items;
}

/** Is the used item the granting item, or an attack linked to it? */
function isSelf(item, usedItem) {
  return usedItem === item || usedItem?.links?.parent === item;
}

/**
 * @param {Actor} actor
 * @param {import("./targets.mjs").RollContext} context
 * @param {object} [rollData] - Roll data of the roll
 * @returns {Entry[]}
 */
export function collect(actor, context, rollData) {
  const entries = [];
  const keys = new Set();

  const active = new Set(getSourceItems(actor));
  // An item can modify its own actions without being active
  const usedItem = context.action?.item;
  const items = new Set([...active, usedItem, usedItem?.links?.parent].filter(Boolean));

  for (const item of items) {
    let source;
    for (const conditional of getConditionals(item)) {
      if (conditional.scope === "self" ? !isSelf(item, usedItem) : !active.has(item)) continue;
      if (context.action && !passesFilters(conditional.filters, context.action)) continue;

      const modifiers = Object.values(conditional.modifiers).filter((m) => matches(m, context));
      if (!modifiers.length) continue;

      rollData ??= (context.action ?? actor).getRollData();
      source ??= item.getRollData().item;
      const data = { ...rollData, source };
      if (!isAvailable(conditional, data, item)) continue;

      // World items granted by other modules may share their ID with an item of the actor
      const base = `${item.id}-${conditional.id}`;
      let key = base;
      for (let i = 2; keys.has(key); i++) key = `${base}-${i}`;
      keys.add(key);

      // Do not reveal more than the item does
      const hidden = item.system.identified === false && !game.user.isGM;
      const name = hidden ? item.name : conditional.name || item.name;
      const label = name === item.name ? name : `${name} (${item.name})`;
      entries.push({ key, label, name, item, conditional, modifiers, source, rollData: data });
    }
  }

  return entries;
}

/** Does the activation formula, if any, result in something other than zero? */
function isAvailable({ condition, name }, rollData, item) {
  if (!condition.trim()) return true;
  const roll = pf1.dice.RollPF.safeRollSync(condition, rollData);
  if (roll.err) console.warn(`${MODULE_ID} | Activation formula of "${name}" on "${item.name}" failed:`, condition, roll.err);
  return !roll.err && !!roll.total;
}
