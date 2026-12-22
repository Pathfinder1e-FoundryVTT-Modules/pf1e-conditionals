import { getCasterLevelChange } from "./card.mjs";
import { collect } from "./collect.mjs";
import { FORM_KEY } from "./constants.mjs";
import { getFortuneDice, toChanges, toNotes } from "./resolve.mjs";
import { isFortune } from "./targets.mjs";

/** System roll hooks (`pf1.roll.<name>.*`) and the targets they belong to. */
const ROLLS = {
  skill: "skill",
  save: "save",
  ability: "abilityCheck",
  initiative: "init",
  bab: "babCheck",
  cl: "clCheck",
  concentration: "concentration",
};

/** Rolls that include the caster level. */
const CASTER_LEVEL_ROLLS = new Set(["cl", "concentration"]);

/** Conditionals offered per roll: roll options => entries */
const offered = new WeakMap();

export function register() {
  for (const [name, target] of Object.entries(ROLLS)) {
    Hooks.on(`pf1.roll.${name}.configure`, (actor, ...args) => {
      const rollOptions = args.pop();
      onConfigure(actor, getContext(actor, target, args[0]), rollOptions);
    });
    Hooks.on(`pf1.roll.${name}.changes`, (_actor, ...args) => {
      const [rollOptions, changes] = args.slice(-2);
      onChanges(rollOptions, changes);
      if (!CASTER_LEVEL_ROLLS.has(name)) return;
      const change = getCasterLevelChange(args[0], rollOptions.reference);
      if (change) changes.push(change);
    });
  }
}

/**
 * @param {Actor} actor
 * @param {string} target
 * @param {string | object} [subject] - ID, or data model of the spellcasting profile
 * @returns {import("./targets.mjs").RollContext}
 */
function getContext(actor, target, subject) {
  const id = subject?.identifier ?? subject;
  const context = { target, id };
  if (target === "skill") {
    context.ability = actor.itemTypes.skill.find((i) => i.system.fullIdentifier === id)?.system.ability;
  }
  return context;
}

/** Before the dialog, which is optional. */
function onConfigure(actor, context, rollOptions) {
  const entries = collect(actor, context, rollOptions.rollData);
  if (!entries.length) return;
  offered.set(rollOptions, entries);

  const { onRender } = rollOptions;
  rollOptions.onRender = (app, event) => {
    onRender?.(app, event);
    addChoices(app.element, entries);
  };
}

/** After the dialog, but before stacking rules are applied. */
function onChanges(rollOptions, changes) {
  // Missing if there was no dialog
  const choices = rollOptions.formData?.[FORM_KEY];
  const fortune = new Set();
  for (const entry of offered.get(rollOptions) ?? []) {
    if (!(choices?.[entry.key] ?? entry.conditional.default)) continue;
    const [special, modifiers] = [true, false].map((v) => entry.modifiers.filter((m) => isFortune(m.target) === v));
    changes.push(...toChanges({ ...entry, modifiers }));
    for (const { target } of special) fortune.add(target);

    const notes = toNotes(entry);
    if (notes.length) {
      rollOptions.notes ??= {};
      (rollOptions.notes.generic ??= []).push(...notes);
    }
  }

  const dice = getFortuneDice(fortune);
  if (dice && !hasCustomDice(rollOptions)) rollOptions.dice = dice;
}

/** Did the user or the caller choose the dice, or take 10 or 20? */
function hasCustomDice({ dice, staticRoll, formData }) {
  const standard = pf1.dice.D20RollPF.STANDARD_ROLL;
  return !!formData?.d20 || Number.isFinite(staticRoll) || (dice ?? standard) !== standard;
}

/**
 * @param {HTMLElement} element - Dialog element
 * @param {import("./collect.mjs").Entry[]} entries
 */
function addChoices(element, entries) {
  if (element.querySelector(".pf1c-choices")) return;

  const fieldset = document.createElement("fieldset");
  fieldset.className = "pf1c-choices";
  const legend = document.createElement("legend");
  legend.textContent = _loc("PF1.Conditionals.many");
  fieldset.append(legend);

  for (const { key, label, conditional } of entries) {
    const row = document.createElement("label");
    row.className = "checkbox";
    const input = document.createElement("input");
    input.type = "checkbox";
    input.name = `${FORM_KEY}.${key}`;
    input.defaultChecked = conditional.default;
    row.append(input, label);
    fieldset.append(row);
  }

  element.querySelector("input[name='bonus']").closest(".form-group").after(fieldset);
}
