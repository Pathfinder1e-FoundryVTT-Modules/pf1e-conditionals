/** Lower case, so that custom entries match regardless of their spelling. */
const normalize = (value) => String(value).trim().toLowerCase();

/** What an action offers for each filter. */
const VALUES = {
  actionTypes: (action) => [action.actionType],
  itemTypes: (action) => [action.item.type],
  weaponGroups: (action) => action.item.system.weaponGroups?.base ?? action.item.system.weaponGroups ?? [],
  baseTypes: (action) => action.item.system.baseTypes ?? [],
  ammoTypes: (action) => [action.ammo?.type ?? ""],
  schools: (action) => [action.item.type === "spell" ? action.item.system.school : ""],
  descriptors: (action) => action.item.system.descriptors?.base ?? action.item.system.descriptors ?? [],
};

/**
 * @param {Record<string, Set<string>>} filters
 * @param {pf1.models.components.Action} action
 * @returns {boolean} - Whether one value of each filter in use matches.
 */
export function passesFilters(filters, action) {
  return Object.entries(filters).every(([id, wanted]) => {
    if (!wanted.size) return true;
    const values = new Set([...VALUES[id](action)].map(normalize));
    return [...wanted].some((value) => values.has(normalize(value)));
  });
}

/** Choices for filters. Those without choices accept any text. */
export const FILTER_CHOICES = {
  actionTypes: () => pf1.config.itemActionTypes,
  itemTypes: () =>
    Object.fromEntries(
      Object.entries(CONFIG.Item.dataModels)
        .filter(([, model]) => model.schema?.has("actions"))
        .map(([type]) => [type, CONFIG.Item.typeLabels[type]]),
    ),
  weaponGroups: () => pf1.config.weaponGroups,
  baseTypes: null,
  ammoTypes: () => pf1.config.ammoTypes,
  schools: () => pf1.config.spellSchools,
  descriptors: () => pf1.config.spellDescriptors,
};
