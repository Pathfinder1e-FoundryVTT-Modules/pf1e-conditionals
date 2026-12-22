/** Conversion between this module's conditionals and those the system stores on actions, for drag & drop. */
import { SEQUENCE_PREFIX } from "./targets.mjs";

/** Targets the system knows. */
const SYSTEM_TARGETS = new Set(["attack", "damage", "critMult", "enhancement", "size", "dc", "cl", "charges"]);

const SUFFIX = { attack: "Attack", damage: "Damage" };

/**
 * @param {object} data - Source data of a module conditional
 * @returns {object} - Source data for an action. Modifiers that actions do not support are left out.
 */
export function toSystem({ name, default: enabled, modifiers }) {
  const result = { name, default: enabled, modifiers: {} };
  for (const [id, modifier] of Object.entries(modifiers)) {
    const { target, subTarget, formula, type, critical, damageType } = modifier;
    if (!SYSTEM_TARGETS.has(target)) continue;
    const converted = { target, formula };
    if (target in SUFFIX) {
      if (["all", "haste", "rapidShot"].includes(subTarget)) {
        converted.subTarget = subTarget + SUFFIX[target];
      }
      else if (subTarget.startsWith(SEQUENCE_PREFIX)) {
        converted.subTarget = `attack_${subTarget.slice(SEQUENCE_PREFIX.length)}`;
      }
      else continue;
      converted.critical = critical;
      if (target === "attack") converted.type = type;
      else converted.damageType = [...damageType];
    }
    // Actions always apply these to all attacks
    else if (subTarget !== "all") continue;
    result.modifiers[id.slice(0, 8)] = converted;
  }
  return result;
}

/**
 * @param {object} data - Source data of a conditional of an action
 * @returns {{ data: object, skipped: number }} - Source data for this module and the number of unsupported modifiers
 */
export function fromSystem({ name, default: enabled, modifiers }) {
  const data = { name, default: enabled ?? false, modifiers: {} };
  let skipped = 0;
  for (const [id, modifier] of Object.entries(modifiers ?? {})) {
    const { target, subTarget, formula, type, critical, damageType } = modifier;
    const converted = {
      target,
      formula: formula ?? "",
      type: type || "untyped",
      critical: critical || "normal",
      damageType: [...(damageType ?? [])],
    };
    if (target in SUFFIX) {
      converted.subTarget = convertSubTarget(subTarget || `all${SUFFIX[target]}`, SUFFIX[target]);
    }
    else converted.subTarget = "all";
    if (SYSTEM_TARGETS.has(target) && converted.subTarget) data.modifiers[id] = converted;
    else skipped++;
  }
  return { data, skipped };
}

/** Manual attacks are only known by their number, which has no meaning outside of the action. */
function convertSubTarget(subTarget, suffix) {
  const number = subTarget.match(/^attack_(\d+)$/)?.[1];
  if (number) return SEQUENCE_PREFIX + number;
  const id = subTarget.replace(new RegExp(`${suffix}$`), "");
  return ["all", "haste", "rapidShot"].includes(id) ? id : null;
}
