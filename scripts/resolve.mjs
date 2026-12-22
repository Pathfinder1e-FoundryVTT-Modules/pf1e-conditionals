import { MODULE_ID } from "./constants.mjs";

/**
 * Targets the system evaluates early turn dice into their maximum, so all changes use one that is evaluated on roll.
 * This has no influence on what the change applies to, as the caller adds it to the correct roll.
 */
const DEFERRED_TARGET = "attack";

/**
 * Turn modifiers into changes, so that the system can apply stacking rules to them.
 *
 * @param {import("./collect.mjs").Entry} entry
 * @param {object} [rollData] - Defaults to the roll data when the entry was collected
 * @returns {pf1.models.components.Change[]}
 */
export function toChanges({ modifiers, ...entry }, rollData) {
  return modifiers.map((modifier) => toChange(entry, modifier, rollData)).filter(Boolean);
}

/**
 * @param {import("./collect.mjs").Entry} entry
 * @param {object} modifier
 * @param {object} [rollData]
 * @returns {pf1.models.components.Change | null} - Null if there is nothing to apply
 */
export function toChange(entry, { formula, type }, rollData) {
  if (!formula?.trim()) return null;
  try {
    const change = createChange(formula, type, entry.name);
    change.evaluate(rollData ? { ...rollData, source: entry.source } : entry.rollData);
    // Penalties always stack, but the system discards typed ones if there is a bonus of the same type
    if (change.value < 0) change.type = "untyped";
    return change;
  }
  catch (err) {
    // The other modifiers must still apply
    console.error(`${MODULE_ID} | Invalid formula "${formula}" in "${entry.label}"`, err);
    ui.notifications.warn("PF1C.InvalidFormula", { format: { name: entry.label, formula } });
    return null;
  }
}

/**
 * @param {string} formula
 * @param {string} type
 * @param {string} name
 * @returns {pf1.models.components.Change}
 */
export function createChange(formula, type, name) {
  return new pf1.models.components.MetaChange({
    formula,
    type,
    operator: "add",
    target: DEFERRED_TARGET,
    flavor: pf1.utils.formula.safeFlair(name),
  });
}

/**
 * Total of changes after applying stacking rules. Dice count as their minimum, as in the system's previews.
 *
 * @param {pf1.models.components.Change[]} changes
 * @returns {number}
 */
export function getMinimum(changes) {
  return pf1.utils.changes.getHighestChanges(changes).reduce((total, { value }) => total + minimize(value), 0);
}

/**
 * @param {string | number} formula
 * @param {object} [rollData]
 * @returns {number}
 */
export function minimize(formula, rollData) {
  if (typeof formula === "number") return formula;
  return pf1.dice.RollPF.safeRollSync(formula, rollData, undefined, undefined, { minimize: true }).total;
}

/**
 * Total of changes after applying stacking rules, with dice being rolled.
 *
 * @param {pf1.models.components.Change[]} changes
 * @returns {Promise<number>}
 */
export async function rollTotal(changes) {
  const formula = pf1.utils.changes.getHighestChanges(changes).map(({ value }) => `(${value})`).join(" + ");
  if (!formula) return 0;
  const roll = await pf1.dice.RollPF.safeRoll(formula, {}, undefined, undefined, { allowInteractive: false });
  return roll.total;
}

/**
 * Dice for a check affected by fortune, misfortune or both, which cancel each other out.
 *
 * @param {Set<string>} targets - Targets in effect
 * @returns {string | null} - Null for a normal check
 */
export function getFortuneDice(targets) {
  if (targets.has("fortune") === targets.has("misfortune")) return null;
  return targets.has("fortune") ? "2d20kh" : "2d20kl";
}

/** Notes with text that is not enriched yet: note => roll data */
const pending = new WeakMap();

/**
 * Notes for the chat card. Their text must be enriched with {@link enrichNotes} before the message is created.
 *
 * @param {import("./collect.mjs").Entry} entry
 * @param {object} [currentRollData] - Defaults to the roll data when the entry was collected
 * @returns {Array<{text: string, source: string}>}
 */
export function toNotes({ conditional, item, source, rollData }, currentRollData) {
  if (currentRollData) rollData = { ...currentRollData, source };
  return conditional.note
    .split(/[\r\n]+/)
    .filter((line) => line.trim())
    .map((text) => {
      const note = { text, source: item.name };
      pending.set(note, { rollData, relativeTo: item });
      return note;
    });
}

/**
 * Resolve links and inline rolls in notes created by this module. Other notes are left as they are.
 *
 * @param {Record<string, object[]>} [notes] - Note groups
 */
export async function enrichNotes(notes = {}) {
  const own = Object.values(notes).flatMap((group) => group ?? []).filter((note) => pending.has(note));
  await Promise.all(own.map(async (note) => {
    const options = pending.get(note);
    pending.delete(note);
    note.text = await foundry.applications.ux.TextEditor.implementation.enrichHTML(note.text, options);
  }));
}
