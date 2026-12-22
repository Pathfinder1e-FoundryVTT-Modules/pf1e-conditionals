import { CONDITIONALS_FLAG, MODULE_ID } from "./constants.mjs";
import { FILTER_CHOICES } from "./filters.mjs";
import { FILTERS, getConditionals, updateConditional } from "./model.mjs";
import { CRITICAL, getSubTargets, isTyped, SET, TARGETS } from "./targets.mjs";

const { DocumentSheetV2, HandlebarsApplicationMixin } = foundry.applications.api;

/** Editor for a single conditional of an item. */
export class ConditionalEditor extends HandlebarsApplicationMixin(DocumentSheetV2) {
  static DEFAULT_OPTIONS = {
    id: "pf1c-editor-{id}",
    classes: ["pf1", "pf1c-editor"],
    window: {
      icon: "fa-solid fa-code-branch",
      resizable: true,
      contentClasses: ["standard-form"],
    },
    position: { width: 680 },
    form: { submitOnChange: true, closeOnSubmit: false },
    actions: {
      addModifier: ConditionalEditor.#onAddModifier,
      deleteModifier: ConditionalEditor.#onDeleteModifier,
    },
    sheetConfig: false,
    ownershipConfig: false,
  };

  static PARTS = {
    form: { template: `modules/${MODULE_ID}/templates/editor.hbs`, scrollable: [""] },
  };

  /** Whether the filters are expanded. Undefined until the first render. */
  #filtersOpen;

  /**
   * @param {Item} item
   * @param {string} conditionalId
   */
  static open(item, conditionalId) {
    const existing = Object.values(item.apps).find((app) => app instanceof this && app.conditional?.id === conditionalId);
    if (existing) return existing.bringToFront();
    return new this({ document: item, conditionalId }).render({ force: true });
  }

  _initializeApplicationOptions(options) {
    options = super._initializeApplicationOptions(options);
    options.uniqueId = `${options.document.uuid.replaceAll(".", "-")}-${options.conditionalId}`;
    return options;
  }

  /** @type {import("./model.mjs").Conditional | undefined} */
  get conditional() {
    return getConditionals(this.document).find((c) => c.id === this.options.conditionalId);
  }

  get title() {
    return `${_loc("PF1C.Conditional")}: ${this.conditional?.name ?? ""} – ${this.document.name}`;
  }

  _getFrameButtons(options) {
    return super._getFrameButtons(options).filter(({ action }) => !["importDocument", "copyUuid"].includes(action));
  }

  async render(options, _options) {
    // Deleted while open
    if (!this.conditional) return this.close();
    return super.render(options, _options);
  }

  async _prepareContext(options) {
    const conditional = this.conditional;
    return {
      ...(await super._prepareContext(options)),
      conditional,
      modifiers: Object.entries(conditional.modifiers).map(([id, modifier]) => ({
        id,
        ...modifier,
        subTargets: getSubTargets(modifier.target, this.document, modifier.subTarget),
        critical: { value: modifier.critical, choices: CRITICAL[modifier.target] },
        isDamage: modifier.target === "damage",
        hasFormula: TARGETS[modifier.target]?.formula !== false,
        isTyped: isTyped(modifier),
        hint: `PF1C.TargetHint.${modifier.target}${modifier.subTarget === SET ? "Set" : ""}`,
        // There is no room for a hint next to the bonus type
        formulaTooltip: modifier.target === "critRange" ? "PF1C.TargetHint.critRange" : null,
      })),
      targets: Object.fromEntries(Object.entries(TARGETS).map(([id, { label }]) => [id, label])),
      types: pf1.config.bonusTypes,
      damageTypes: Object.fromEntries(pf1.registry.damageTypes.map(({ id, name }) => [id, name])),
      scopes: { actor: "PF1C.Scope.actor", self: "PF1C.Scope.self" },
      notePositions: { footer: "PF1C.NotePosition.footer", effect: "PF1C.NotePosition.effect" },
      filters: FILTERS.map((id) => ({
        id,
        label: `PF1C.Filter.${id}`,
        value: [...conditional.filters[id]],
        choices: FILTER_CHOICES[id]?.(),
      })),
      filtersOpen: (this.#filtersOpen ??= FILTERS.some((id) => conditional.filters[id].size)),
    };
  }

  _onRender(context, options) {
    super._onRender(context, options);
    this.window.title.textContent = this.title;
    this.element.querySelector(".pf1c-filters").addEventListener("toggle", (event) => {
      this.#filtersOpen = event.target.open;
    });
  }

  _processFormData(event, form, formData) {
    const data = foundry.utils.expandObject(formData.object);
    // Choices differ for each target
    for (const [id, modifier] of Object.entries(data.modifiers ?? {})) {
      if (modifier.target === this.conditional.modifiers[id]?.target) continue;
      modifier.subTarget = "all";
      modifier.critical = "normal";
      if (TARGETS[modifier.target]?.typed === false) modifier.type = "untyped";
    }
    return { flags: { [MODULE_ID]: { [CONDITIONALS_FLAG]: { [this.options.conditionalId]: data } } } };
  }

  /** @this {ConditionalEditor} */
  static async #onAddModifier() {
    await this.submit(); // Keep a field that is still being edited
    await updateConditional(this.document, this.options.conditionalId, {
      modifiers: { [foundry.utils.randomID(8)]: { formula: "", target: "skill", subTarget: "all", type: "untyped" } },
    });
  }

  /** @this {ConditionalEditor} */
  static async #onDeleteModifier(event, target) {
    const { modifierId } = target.closest("[data-modifier-id]").dataset;
    await updateConditional(this.document, this.options.conditionalId, { modifiers: { [modifierId]: _del } });
  }
}
