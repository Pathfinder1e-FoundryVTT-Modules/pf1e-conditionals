/** Checks made from chat cards of spells. */
import { createChange } from "./resolve.mjs";

/**
 * The caster level a spell was cast with can differ from that of its spellcasting profile, such as by conditionals or
 * the adjustment in the dialog. It is stored on the card, but the system does not consider it in checks made from there.
 *
 * @param {pf1.models.item.SpellcastingModel} profile - Profile the check is made with
 * @param {string} [reference] - UUID of the message the check was made from
 * @returns {pf1.models.components.Change | null} - Null if there is no difference
 */
export function getCasterLevelChange(profile, reference) {
  const message = reference ? fromUuidSync(reference) : null;
  if (!(message instanceof ChatMessage)) return null;

  const casterLevel = message.system?.config?.cl;
  const spell = message.itemSource;
  if (!Number.isFinite(casterLevel) || spell?.type !== "spell") return null;
  if (spell.system.getProfile()?.system !== profile) return null;

  const difference = casterLevel - profile.cl.total;
  if (!difference) return null;
  const change = createChange(String(difference), "untyped", _loc("PF1C.SpellCasterLevel"));
  change.evaluate({});
  return change;
}
