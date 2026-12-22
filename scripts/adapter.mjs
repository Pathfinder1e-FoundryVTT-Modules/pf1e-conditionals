/**
 * All functions of the system that are wrapped. If a system update breaks this module, look here and at the hooks in
 * d20.mjs and action.mjs first.
 */
import * as action from "./action.mjs";
import * as breakdown from "./breakdown.mjs";
import { MODULE_ID } from "./constants.mjs";
import { enrichNotes } from "./resolve.mjs";
import { createSection } from "./sheet-section.mjs";

export function register() {
  libWrapper.register(
    MODULE_ID,
    "pf1.applications.item.abstract.ItemSheetPF.prototype._renderHTML",
    renderItemSheet,
    "WRAPPER",
  );
  libWrapper.register(MODULE_ID, "pf1.dice.D20RollPF.prototype.toMessage", toMessage, "WRAPPER");

  const wrappers = {
    "pf1.applications.ActionDialog": {
      _initialize: action.initializeDialog,
      _calculateAttackBonuses: action.calculateAttackBonuses,
      _onToggleConditional: action.toggleConditional,
    },
    "pf1.applications.actor.abstract.ActorSheetPF": {
      _getTooltipContext: breakdown.getTooltipContext,
    },
    "pf1.documents.ItemPF": {
      getAttackSources: breakdown.getAttackSources,
    },
    "pf1.models.components.Action": {
      allDamageSources: breakdown.allDamageSources,
    },
    "pf1.components.ActionUse": {
      _updateExtraAttacksFromConfig: action.updateExtraAttacks,
      // These read the ammunition cost of the action
      _assignDefaultAmmo: action.withAmmoCost,
      getAmmo: action.withAmmoCost,
      getAmmoUsage: action.withAmmoCost,
      generateChatMetadata: action.withAmmoCost,
      setAttackAmmo: action.setAttackAmmo,
      subtractAmmo: action.subtractAmmo,
      updateAmmoUsage: action.updateAmmoUsage,
      applyConfig: action.applyConfig,
      handleConditionals: action.handleConditionals,
      _getConditionalParts: action.getConditionalParts,
      addAttacks: action.addAttacks,
      addFootnotes: action.addFootnotes,
      addGenericPropertyLabels: action.addPropertyLabels,
    },
    "pf1.components.ChatAttack": {
      addAttack: action.addAttack,
      addDamage: action.addDamage,
      addEffectNotes: action.addEffectNotes,
    },
  };
  for (const [path, methods] of Object.entries(wrappers)) {
    for (const [name, method] of Object.entries(methods)) {
      libWrapper.register(MODULE_ID, `${path}.prototype.${name}`, method, "WRAPPER");
    }
  }
}

/** The roll hooks are synchronous, so this is the first chance to enrich notes. */
async function toMessage(wrapped, messageData, options, ...args) {
  await enrichNotes(options?.notes);
  return wrapped(messageData, options, ...args);
}

/** Added before the tab is inserted into the sheet, so that its scroll position is kept. */
async function renderItemSheet(wrapped, ...args) {
  const parts = await wrapped(...args);
  const notes = parts.changes?.querySelector(".contextnotes-list");
  if (notes) notes.before(await createSection(this));
  return parts;
}
