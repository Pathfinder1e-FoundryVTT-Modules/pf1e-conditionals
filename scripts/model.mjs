import { CONDITIONALS_FLAG, MODULE_ID } from "./constants.mjs";

export const FILTERS = [
  "actionTypes",
  "itemTypes",
  "weaponGroups",
  "baseTypes",
  "ammoTypes",
  "schools",
  "descriptors",
];

/** Named bundle of modifiers which is toggled as one. */
export class Conditional extends foundry.abstract.DataModel {
  static defineSchema() {
    const fields = foundry.data.fields;
    const text = (initial = "") => new fields.StringField({ required: true, blank: !initial, initial });
    return {
      _id: new fields.DocumentIdField(),
      name: text(),
      default: new fields.BooleanField(),
      // "actor" applies to everything the actor does, "self" only to actions of the item and of attacks linked to it
      scope: text("actor"),
      condition: text(),
      note: text(),
      // "footer" is once per use, "effect" is per attack. Has no influence on d20 rolls.
      notePosition: text("footer"),
      // Empty filters match everything. They narrow down actions, not d20 rolls.
      filters: new fields.SchemaField(
        Object.fromEntries(FILTERS.map((id) => [id, new fields.SetField(new fields.StringField({ blank: false }))])),
      ),
      modifiers: new fields.TypedObjectField(
        new fields.SchemaField({
          formula: text(),
          target: text(),
          subTarget: text("all"),
          type: text("untyped"),
          critical: text("normal"),
          damageType: new fields.SetField(new fields.StringField({ blank: false })),
        }),
      ),
    };
  }

  get id() {
    return this._id;
  }
}

/**
 * @param {Item} item
 * @returns {Conditional[]}
 */
export function getConditionals(item) {
  const result = [];
  for (const [id, data] of Object.entries(item.flags?.[MODULE_ID]?.[CONDITIONALS_FLAG] ?? {})) {
    try {
      result.push(new Conditional({ ...foundry.utils.deepClone(data), _id: id }));
    }
    catch (err) {
      console.error(`${MODULE_ID} | Invalid conditional "${id}" on "${item.name}"`, err);
    }
  }
  return result;
}

/**
 * @param {Item} item
 * @param {object} [data]
 * @returns {Promise<string>} - ID of the new conditional
 */
export async function createConditional(item, data = {}) {
  const id = foundry.utils.randomID();
  const { _id, ...source } = new Conditional({ ...foundry.utils.deepClone(data), _id: id }).toObject();
  source.name ||= _loc("PF1C.NewConditional");
  await updateConditional(item, id, source);
  return id;
}

/**
 * @param {Item} item
 * @param {string} id
 * @param {object} changes
 */
export function updateConditional(item, id, changes) {
  return item.update({ flags: { [MODULE_ID]: { [CONDITIONALS_FLAG]: { [id]: changes } } } });
}

/**
 * @param {Item} item
 * @param {string} id
 */
export function deleteConditional(item, id) {
  return updateConditional(item, id, _del);
}
